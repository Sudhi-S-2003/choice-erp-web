// The template editor's model, without React: a version's content (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 5)
// turned into editable forms and back, the block and row moves, the variable picker's groups, placing a {{...}} at the
// caret, and where each of the service's issues belongs on screen. Nothing here writes HTML: the editor edits the
// structured blocks only, and the service renders them.
//
// A built-in (SYSTEM) template's variables come from its event and go back exactly as they came (the service refuses any
// change, SYSTEM_VARIABLES_FIXED); a custom one's are edited as forms here. Blocks keep only the keys the catalogue has
// (the service refuses any other), an optional part only when it holds something.
import type { ApiContent, ApiVariables, ContentBody, TemplateAudience, TemplateIssue, TemplateOrigin } from '../../api/email';
import { BLOCK_LABEL, isSecurityCategory, ITEM_FIELD_TYPES, TYPE_FORMATS, VARIABLE_TYPES, type BlockType, type VariableType } from '../../domain/email';

// ---------------------------------------------------------------- ids for the lists on screen

let seq = 0;
/** A key for a block, row, column or variable on screen; never sent. */
export const newId = () => `e${++seq}`;

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- blocks

export interface DetailsRowForm {
  id: string;
  label: string;
  value: string;
  emphasis: boolean;
  /** Shown only when this value is present ("data.orderNo"); '' for always. */
  if: string;
}

export interface ColumnForm {
  id: string;
  label: string;
  /** An item field of the table's list. */
  field: string;
  align: '' | 'left' | 'right';
  format: string;
}

interface BlockBase {
  id: string;
  /** The block shows only when this value is present; '' for always. */
  if: string;
}

export type EditorBlock =
  | (BlockBase & { type: 'text'; text: string })
  | (BlockBase & { type: 'note'; text: string; tone: 'info' | 'warning' })
  | (BlockBase & { type: 'details'; rows: DetailsRowForm[] })
  | (BlockBase & { type: 'table'; source: string; columns: ColumnForm[]; total: { label: string; value: string } | null; maxRows: string })
  | (BlockBase & { type: 'button'; label: string; url: string })
  | (BlockBase & { type: 'code'; value: string; hint: string })
  | (BlockBase & { type: 'divider' });

export const newRow = (): DetailsRowForm => ({ id: newId(), label: '', value: '', emphasis: false, if: '' });
export const newColumn = (): ColumnForm => ({ id: newId(), label: '', field: '', align: '', format: '' });

/** A new block of a type, empty, ready for its form. */
export function emptyBlock(type: BlockType): EditorBlock {
  const base = { id: newId(), if: '' };
  switch (type) {
    case 'text':
      return { ...base, type, text: '' };
    case 'note':
      return { ...base, type, text: '', tone: 'info' };
    case 'details':
      return { ...base, type, rows: [newRow()] };
    case 'table':
      return { ...base, type, source: '', columns: [newColumn()], total: null, maxRows: '' };
    case 'button':
      return { ...base, type, label: '', url: '' };
    case 'code':
      return { ...base, type, value: '', hint: '' };
    case 'divider':
      return { ...base, type };
  }
}

/** A stored block as a form. A type the catalogue does not have reads as an empty text block (the service lists it as an error). */
export function blockFromRaw(raw: Record<string, unknown>): EditorBlock {
  const base = { id: newId(), if: str(raw.if) };
  switch (raw.type) {
    case 'note':
      return { ...base, type: 'note', text: str(raw.text), tone: raw.tone === 'warning' ? 'warning' : 'info' };
    case 'details':
      return { ...base, type: 'details', rows: list(raw.rows).map((r) => ({ id: newId(), label: str(rec(r).label), value: str(rec(r).value), emphasis: rec(r).emphasis === true, if: str(rec(r).if) })) };
    case 'table': {
      const total = raw.total ? rec(raw.total) : null;
      return {
        ...base,
        type: 'table',
        source: str(raw.source),
        columns: list(raw.columns).map((c) => {
          const col = rec(c);
          return { id: newId(), label: str(col.label), field: str(col.field), align: col.align === 'left' || col.align === 'right' ? col.align : '', format: str(col.format) };
        }),
        total: total ? { label: str(total.label), value: str(total.value) } : null,
        maxRows: raw.maxRows === undefined || raw.maxRows === null ? '' : str(raw.maxRows),
      };
    }
    case 'button':
      return { ...base, type: 'button', label: str(raw.label), url: str(raw.url) };
    case 'code':
      return { ...base, type: 'code', value: str(raw.value), hint: str(raw.hint) };
    case 'divider':
      return { ...base, type: 'divider' };
    default:
      return { ...base, type: 'text', text: str(raw.text) };
  }
}

/** A form as the block the service stores: the catalogue's keys only, each optional one only when it holds something. */
export function blockToRaw(b: EditorBlock): Record<string, unknown> {
  const when = b.if.trim() ? { if: b.if.trim() } : {};
  switch (b.type) {
    case 'text':
      return { type: 'text', ...when, text: b.text };
    case 'note':
      return { type: 'note', ...when, text: b.text, ...(b.tone === 'warning' ? { tone: 'warning' } : {}) };
    case 'details':
      return {
        type: 'details',
        ...when,
        rows: b.rows.map((r) => ({ label: r.label, value: r.value, ...(r.emphasis ? { emphasis: true } : {}), ...(r.if.trim() ? { if: r.if.trim() } : {}) })),
      };
    case 'table': {
      const rows = Number(b.maxRows);
      return {
        type: 'table',
        ...when,
        source: b.source,
        columns: b.columns.map((c) => ({ label: c.label, field: c.field, ...(c.align ? { align: c.align } : {}), ...(c.format ? { format: c.format } : {}) })),
        ...(b.total && (b.total.label.trim() || b.total.value.trim()) ? { total: { label: b.total.label, value: b.total.value } } : {}),
        // A number typed in the box; anything else goes as typed, for the service to name
        ...(b.maxRows.trim() ? { maxRows: Number.isFinite(rows) && /^\d+$/.test(b.maxRows.trim()) ? rows : b.maxRows.trim() } : {}),
      };
    }
    case 'button':
      return { type: 'button', ...when, label: b.label, url: b.url };
    case 'code':
      return { type: 'code', ...when, value: b.value, ...(b.hint.trim() ? { hint: b.hint } : {}) };
    case 'divider':
      return { type: 'divider', ...when };
  }
}

/** The block types a template may add: a code block only in a security template, which is never edited here. */
export const addableBlocks = (category: string): BlockType[] => (['text', 'details', 'table', 'button', 'note', 'divider', 'code'] as BlockType[]).filter((t) => t !== 'code' || isSecurityCategory(category));

// ---------------------------------------------------------------- moving and removing in a list

/** The list with the item at `index` moved by `delta` (-1 up, +1 down); the same list when it cannot move. */
export function moveItem<T>(items: readonly T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [it] = next.splice(index, 1);
  next.splice(to, 0, it);
  return next;
}

export const removeItem = <T>(items: readonly T[], index: number): T[] => items.filter((_, i) => i !== index);

export const insertItem = <T>(items: readonly T[], index: number, item: T): T[] => {
  const at = Math.max(0, Math.min(index, items.length));
  return [...items.slice(0, at), item, ...items.slice(at)];
};

export const replaceById = <T extends { id: string }>(items: readonly T[], id: string, patch: (item: T) => T): T[] => items.map((x) => (x.id === id ? patch(x) : x));

// ---------------------------------------------------------------- variables

export interface ItemFieldForm {
  id: string;
  name: string;
  type: (typeof ITEM_FIELD_TYPES)[number];
  label: string;
  required: boolean;
  maxLength: string;
  min: string;
  max: string;
  integer: boolean;
  format: string;
}

export interface OptionForm {
  id: string;
  value: string;
  label: string;
}

/** A custom template's variable as a form: every field as typed, read back to the declaration by variableFromForm. */
export interface VariableForm {
  id: string;
  name: string;
  type: VariableType;
  required: boolean;
  label: string;
  description: string;
  /** As typed: a list's rows as JSON, a yes or no as true or false. */
  example: string;
  format: string;
  maxLength: string;
  min: string;
  max: string;
  integer: boolean;
  maxItems: string;
  options: OptionForm[];
  item: ItemFieldForm[];
}

const asType = (v: unknown): VariableType => (VARIABLE_TYPES as readonly string[]).includes(str(v)) ? (str(v) as VariableType) : 'text';
const asItemType = (v: unknown): ItemFieldForm['type'] => ((ITEM_FIELD_TYPES as readonly string[]).includes(str(v)) ? (str(v) as ItemFieldForm['type']) : 'text');

/** The types a constraint means something for (engine compile.ts constraints). */
export const TAKES_MAX_LENGTH: readonly string[] = ['text', 'multiline', 'secret'];
export const TAKES_RANGE: readonly string[] = ['number', 'percent', 'money'];

export const newOption = (): OptionForm => ({ id: newId(), value: '', label: '' });
export const newItemField = (): ItemFieldForm => ({ id: newId(), name: '', type: 'text', label: '', required: true, maxLength: '', min: '', max: '', integer: false, format: '' });
export const newVariable = (): VariableForm => ({
  id: newId(),
  name: '',
  type: 'text',
  required: true,
  label: '',
  description: '',
  example: '',
  format: '',
  maxLength: '',
  min: '',
  max: '',
  integer: false,
  maxItems: '',
  options: [],
  item: [],
});

const exampleText = (type: VariableType, example: unknown): string => {
  if (example === undefined || example === null) return '';
  if (type === 'list' || (typeof example === 'object' && example !== null)) return JSON.stringify(example, null, 2);
  return String(example);
};

export function formFromVariable(raw: Record<string, unknown>): VariableForm {
  const type = asType(raw.type);
  return {
    id: newId(),
    name: str(raw.name),
    type,
    required: raw.required !== false,
    label: str(raw.label),
    description: str(raw.description),
    example: exampleText(type, raw.example),
    format: str(raw.format),
    maxLength: raw.maxLength === undefined ? '' : str(raw.maxLength),
    min: raw.min === undefined ? '' : str(raw.min),
    max: raw.max === undefined ? '' : str(raw.max),
    integer: raw.integer === true,
    maxItems: raw.maxItems === undefined ? '' : str(raw.maxItems),
    options: list(raw.options).map((o) => ({ id: newId(), value: str(rec(o).value), label: str(rec(o).label) })),
    item: list(raw.item).map((f) => {
      const x = rec(f);
      return {
        id: newId(),
        name: str(x.name),
        type: asItemType(x.type),
        label: str(x.label),
        required: x.required !== false,
        maxLength: x.maxLength === undefined ? '' : str(x.maxLength),
        min: x.min === undefined ? '' : str(x.min),
        max: x.max === undefined ? '' : str(x.max),
        integer: x.integer === true,
        format: str(x.format),
      };
    }),
  };
}

/** A whole number typed in a box, or what was typed (for the service to name), or nothing. */
const wholeOrText = (s: string): number | string | undefined => {
  const t = s.trim();
  if (!t) return undefined;
  return /^-?\d+$/.test(t) ? Number(t) : t;
};
/** A number typed in a box (a number or a percentage), or what was typed. */
const numberOrText = (s: string): number | string | undefined => {
  const t = s.trim();
  if (!t) return undefined;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
};

/** The example as the service reads it, by type: a number, true or false, a list's rows, or the text typed. */
export function exampleValue(type: VariableType, typed: string): unknown {
  const t = typed.trim();
  if (!t) return undefined;
  if (type === 'number' || type === 'percent') return numberOrText(t);
  if (type === 'boolean') return t === 'true' ? true : t === 'false' ? false : t;
  if (type === 'list') {
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return t;
    }
  }
  // Money goes as the decimal string typed ("10540.00"): exact, never a float
  return type === 'multiline' ? typed : t;
}

/** A list's example rows that cannot be read: a sentence for the form, null when they read. */
export function listExampleProblem(typed: string): string | null {
  if (!typed.trim()) return null;
  try {
    const v = JSON.parse(typed) as unknown;
    return Array.isArray(v) && v.every((r) => r && typeof r === 'object' && !Array.isArray(r)) ? null : 'Write the example rows as a list of objects: [{ "billNo": "CW-01", "amount": "120.00" }].';
  } catch {
    return 'The example rows are not valid JSON. Write them as [{ "billNo": "CW-01", "amount": "120.00" }].';
  }
}

const range = (type: string, typed: string): number | string | undefined => (type === 'money' ? typed.trim() || undefined : numberOrText(typed));

/** A variable form as the declaration the service stores (section 6.3): each constraint only on the types it means something for. */
export function variableFromForm(f: VariableForm): Record<string, unknown> {
  const out: Record<string, unknown> = { name: f.name.trim(), type: f.type, required: f.required, label: f.label.trim() };
  if (f.description.trim()) out.description = f.description;
  const example = exampleValue(f.type, f.example);
  if (example !== undefined) out.example = example;
  if (f.format && TYPE_FORMATS[f.type]?.includes(f.format)) out.format = f.format;
  if (TAKES_MAX_LENGTH.includes(f.type) && f.maxLength.trim()) out.maxLength = wholeOrText(f.maxLength);
  if (TAKES_RANGE.includes(f.type)) {
    const min = range(f.type, f.min);
    const max = range(f.type, f.max);
    if (min !== undefined) out.min = min;
    if (max !== undefined) out.max = max;
  }
  if (f.type === 'number' && f.integer) out.integer = true;
  if (f.type === 'list') {
    if (f.maxItems.trim()) out.maxItems = wholeOrText(f.maxItems);
    out.item = f.item.map((i) => {
      const field: Record<string, unknown> = { name: i.name.trim(), type: i.type, label: i.label.trim(), required: i.required };
      if (i.type === 'text' && i.maxLength.trim()) field.maxLength = wholeOrText(i.maxLength);
      if (TAKES_RANGE.includes(i.type)) {
        const min = range(i.type, i.min);
        const max = range(i.type, i.max);
        if (min !== undefined) field.min = min;
        if (max !== undefined) field.max = max;
      }
      if (i.type === 'number' && i.integer) field.integer = true;
      if (i.format && TYPE_FORMATS[i.type]?.includes(i.format)) field.format = i.format;
      return field;
    });
  }
  if (f.type === 'choice') out.options = f.options.map((o) => ({ value: o.value.trim(), label: o.label }));
  return out;
}

/** A data value the picker and the forms offer: its name, type and label, from a fixed declaration or a form. */
export interface DataVariable {
  name: string;
  type: string;
  label: string;
  required: boolean;
  /** A list's item fields, for a table's columns. */
  item: { name: string; type: string; label: string }[];
}

// ---------------------------------------------------------------- the whole version

export type EditorVariables = { kind: 'fixed'; raw: Record<string, unknown>[] } | { kind: 'custom'; forms: VariableForm[] };

/** The editor's state: the version's six parts as forms. */
export interface EditorState {
  subject: string;
  preheader: string;
  header: string;
  footer: string;
  blocks: EditorBlock[];
  variables: EditorVariables;
}

/** A version's content as the editor's forms. A built-in template keeps its variables exactly as they came. */
export function editorFromContent(content: ApiContent, origin: TemplateOrigin): EditorState {
  return {
    subject: content.subject,
    preheader: content.preheader ?? '',
    header: content.header?.text ?? '',
    footer: content.footer ?? '',
    blocks: content.blocks.map(blockFromRaw),
    variables: origin === 'SYSTEM' ? { kind: 'fixed', raw: content.variables } : { kind: 'custom', forms: content.variables.map(formFromVariable) },
  };
}

/** The editor's forms as the content the service takes: the six parts, nothing else; an empty optional part as null. */
export function contentFromEditor(s: EditorState): ContentBody {
  return {
    subject: s.subject,
    preheader: s.preheader.trim() ? s.preheader : null,
    header: s.header.trim() ? { text: s.header } : null,
    blocks: s.blocks.map(blockToRaw),
    footer: s.footer.trim() ? s.footer : null,
    variables: s.variables.kind === 'fixed' ? s.variables.raw : s.variables.forms.map(variableFromForm),
  };
}

/** A stored version's content in the shape the service takes back, empty optional parts as null. */
export const bodyOf = (c: ApiContent): ContentBody => ({
  subject: c.subject,
  preheader: c.preheader ?? null,
  header: c.header ?? null,
  blocks: c.blocks,
  footer: c.footer ?? null,
  variables: c.variables,
});

/** Whether the forms say something other than the saved content (the same reading on both sides, so a reload is never "changed"). */
export const sameContent = (a: ContentBody, b: ContentBody) => JSON.stringify(a) === JSON.stringify(b);

/** The data values a version declares, for the picker, the conditions and a table's list. */
export function dataVariables(v: EditorVariables): DataVariable[] {
  const raw = v.kind === 'fixed' ? v.raw : v.forms.map(variableFromForm);
  return raw
    .filter((x) => typeof x.name === 'string' && x.name)
    .map((x) => ({
      name: str(x.name),
      type: str(x.type),
      label: str(x.label),
      required: x.required !== false,
      item: list(x.item).map((i) => ({ name: str(rec(i).name), type: str(rec(i).type), label: str(rec(i).label) })),
    }));
}

// ---------------------------------------------------------------- the variable picker and the caret

/** `{{data.invoiceNo}}`, or `{{data.dueDate | long}}` with a format. */
export const placeholder = (path: string, format?: string) => `{{${path}${format ? ` | ${format}` : ''}}}`;

/** The text with `token` put in place of the selection (or at the caret), and where the caret goes after it. */
export function insertAt(text: string, start: number | null | undefined, end: number | null | undefined, token: string): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start ?? text.length, text.length));
  const to = Math.max(from, Math.min(end ?? from, text.length));
  return { text: text.slice(0, from) + token + text.slice(to), caret: from + token.length };
}

export interface PickerItem {
  /** The placeholder's path: `company.name`, `data.invoiceNo`. */
  path: string;
  label: string;
  /** In words: "Text", "Date". */
  type: string;
  description: string;
  example: string;
}

export interface PickerGroup {
  key: 'system' | 'data';
  title: string;
  items: PickerItem[];
}

const matches = (item: PickerItem, words: string[]) => words.every((w) => `${item.path} ${item.label} ${item.description}`.toLowerCase().includes(w));

/**
 * The picker's two groups: the values the system fills in (the roots this template's audience may use) and the values the
 * caller sends (its data variables), each narrowed by the words typed (all must appear, in any order).
 */
export function pickerGroups(catalog: ApiVariables | undefined, audience: TemplateAudience, data: readonly DataVariable[], typed: string, typeLabel: (t: string) => string): PickerGroup[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const system: PickerItem[] = (catalog?.providers ?? [])
    .filter((p) => p.audiences.includes(audience))
    .flatMap((p) => p.fields.map((f) => ({ path: f.path, label: f.description, type: typeLabel(f.type), description: p.description, example: f.example })));
  const caller: PickerItem[] = data
    // A list is shown only through a table, and a yes or no only decides whether a block shows: neither goes in a sentence
    .filter((d) => d.type !== 'list' && d.type !== 'boolean')
    .map((d) => ({ path: `data.${d.name}`, label: d.label || d.name, type: typeLabel(d.type), description: d.required ? 'Always sent' : 'May be left out', example: '' }));
  return [
    { key: 'system' as const, title: 'Filled in by the system', items: system.filter((i) => matches(i, words)) },
    { key: 'data' as const, title: 'Sent by the caller (data)', items: caller.filter((i) => matches(i, words)) },
  ];
}

/**
 * The values a block or a row may wait for (its "Show only when"): every data value (present: not empty, not false, not an
 * empty list), then the system values of the audience that may be missing.
 */
export function conditionOptions(catalog: ApiVariables | undefined, audience: TemplateAudience, data: readonly DataVariable[]): { value: string; label: string }[] {
  return [
    ...data.map((d) => ({ value: `data.${d.name}`, label: `${d.label || d.name} (data.${d.name})` })),
    ...(catalog?.providers ?? []).filter((p) => p.audiences.includes(audience)).flatMap((p) => p.fields.filter((f) => !f.required).map((f) => ({ value: f.path, label: `${f.description} (${f.path})` }))),
  ];
}

/** A short stamp of some text (djb2), so a check or a preview is keyed by the content it drew without the content itself. */
export function hashText(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(36)}-${s.length}`;
}

/** What differs between two versions' contents, in words, the parts first (as the service's audit says it). */
export function contentChanges(before: ContentBody, after: ContentBody): string[] {
  const out: string[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const parts: [keyof ContentBody, string][] = [
    ['subject', 'Subject'],
    ['preheader', 'Preview line'],
    ['header', 'Header'],
    ['footer', 'Footer'],
  ];
  for (const [k, label] of parts) if (!same(before[k], after[k])) out.push(label);
  if (before.blocks.length !== after.blocks.length) out.push(`Blocks: ${before.blocks.length} then ${after.blocks.length}`);
  else {
    const changed = after.blocks.map((b, i) => (same(b, before.blocks[i]) ? null : i + 1)).filter((i): i is number => i !== null);
    if (changed.length) out.push(`${changed.length === 1 ? 'Block' : 'Blocks'} ${changed.join(', ')} changed`);
  }
  const names = (c: ContentBody) => new Set(c.variables.map((v) => str(v.name)));
  const was = names(before);
  const now = names(after);
  const added = [...now].filter((n) => !was.has(n));
  const removed = [...was].filter((n) => !now.has(n));
  if (added.length) out.push(`Values added: ${added.join(', ')}`);
  if (removed.length) out.push(`Values removed: ${removed.join(', ')}`);
  if (!added.length && !removed.length && !same(before.variables, after.variables)) out.push('Value rules changed');
  return out;
}

/**
 * A field's id after its block, row or column moved: `tpl-blocks-2-rows-1-label` with `tpl-blocks-2` moved to
 * `tpl-blocks-1` is `tpl-blocks-1-rows-1-label`. Ids outside the moved part stay as they are.
 */
export function shiftFieldId(id: string, fromPrefix: string, toPrefix: string): string {
  if (id === fromPrefix) return toPrefix;
  return id.startsWith(`${fromPrefix}-`) ? `${toPrefix}${id.slice(fromPrefix.length)}` : id;
}

// ---------------------------------------------------------------- the service's issues on screen

/** The element id of a part of the version: `blocks[2].rows[1].value` is `tpl-blocks-2-rows-1-value`. */
export const fieldId = (path: string) => `tpl-${path.replace(/\[(\d+)\]/g, '-$1').replace(/\./g, '-')}`;

/** The parts an issue may point at, the most exact first: the field, its row, its block, the list. */
export function pathCandidates(path: string): string[] {
  const out: string[] = [];
  let p = path;
  while (p) {
    out.push(p);
    const cut = Math.max(p.lastIndexOf('.'), p.lastIndexOf('['));
    if (cut <= 0) break;
    p = p.slice(0, cut);
  }
  return out;
}

/** Whether an issue is about this part of the version (`blocks[1]` is not `blocks[10]`). */
export const within = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`);

export const issuesWithin = (issues: readonly TemplateIssue[], prefix: string) => issues.filter((i) => within(i.path, prefix));

const PART_LABEL: Record<string, string> = { subject: 'Subject', preheader: 'Preview line', header: 'Header', footer: 'Footer', blocks: 'Body', variables: 'Values' };
const FIELD_LABEL: Record<string, string> = {
  text: 'text',
  rows: 'rows',
  label: 'label',
  value: 'value',
  url: 'link',
  source: 'list',
  columns: 'columns',
  field: 'field',
  total: 'total',
  maxRows: 'most rows',
  tone: 'look',
  if: 'show only when',
  name: 'name',
  type: 'type',
  example: 'example',
  options: 'options',
  item: 'item fields',
  format: 'format',
  hint: 'hint',
  emphasis: 'bold',
  maxLength: 'longest',
  min: 'least',
  max: 'most',
  description: 'description',
  required: 'required',
  maxItems: 'most items',
  integer: 'whole numbers',
};

/** Where an issue is, in words: "Block 3 (Details panel), row 2, value". */
export function issueWhere(path: string, s: Pick<EditorState, 'blocks' | 'variables'>): string {
  const parts = path.match(/[A-Za-z]+|\[\d+\]/g) ?? [];
  const head = parts[0] ?? '';
  const words: string[] = [];
  if (head === 'blocks' && parts[1]?.startsWith('[')) {
    const i = Number(parts[1].slice(1, -1));
    const b = s.blocks[i];
    words.push(`Block ${i + 1}${b ? ` (${BLOCK_LABEL[b.type]})` : ''}`);
    for (let k = 2; k < parts.length; k++) {
      const p = parts[k];
      if (p.startsWith('[')) continue;
      const next = parts[k + 1];
      const n = next?.startsWith('[') ? Number(next.slice(1, -1)) + 1 : null;
      words.push(p === 'rows' && n ? `row ${n}` : p === 'columns' && n ? `column ${n}` : FIELD_LABEL[p] ?? p);
    }
  } else if (head === 'variables' && parts[1]?.startsWith('[')) {
    const i = Number(parts[1].slice(1, -1));
    const name = dataVariables(s.variables)[i]?.name;
    words.push(`Value ${name ? `data.${name}` : i + 1}`);
    for (let k = 2; k < parts.length; k++) {
      const p = parts[k];
      if (p.startsWith('[')) continue;
      const next = parts[k + 1];
      const n = next?.startsWith('[') ? Number(next.slice(1, -1)) + 1 : null;
      words.push(p === 'options' && n ? `option ${n}` : p === 'item' && n ? `item field ${n}` : FIELD_LABEL[p] ?? p);
    }
  } else {
    words.push(PART_LABEL[head] ?? (head || 'The template'));
  }
  return words.join(', ');
}
