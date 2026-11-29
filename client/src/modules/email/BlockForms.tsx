// The body of a template: its blocks from the closed catalogue (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 5.4), each
// with a form of its own. Add a block, move it up or down (buttons, or Alt+Up and Alt+Down from inside it), remove it; the
// same for a details panel's rows and a table's columns. No HTML is written anywhere: a text block takes plain paragraphs
// with **bold** and [label](https://...) links, and the service renders every block itself.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { TemplateIssue } from '../../api/email';
import { Button, IconButton, Menu, NumberInput, Select, confirm, cx } from '../../components/ui';
import { BLOCK_HINT, BLOCK_LABEL, FORMAT_LABEL, TYPE_FORMATS, type BlockType } from '../../domain/email';
import { InsertableField } from './ValuePicker';
import {
  blockToRaw,
  emptyBlock,
  fieldId,
  insertItem,
  moveItem,
  newColumn,
  newRow,
  removeItem,
  within,
  type ColumnForm,
  type DataVariable,
  type DetailsRowForm,
  type EditorBlock,
} from './templateModel';

export interface Issues {
  errors: readonly TemplateIssue[];
  warnings: readonly TemplateIssue[];
}

const at = (issues: readonly TemplateIssue[], path: string) => issues.filter((i) => i.path === path);

/** Whether a block holds anything a person typed (removing it then asks first). */
export const blockHasContent = (b: EditorBlock) => {
  const { id: _id, ...empty } = emptyBlock(b.type);
  void _id;
  return JSON.stringify(blockToRaw({ ...empty, id: '' } as EditorBlock)) !== JSON.stringify(blockToRaw(b));
};

function ConditionSelect({ id, value, options, onChange, disabled, label = 'Show only when' }: { id: string; value: string; options: readonly { value: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean; label?: string }) {
  const known = options.some((o) => o.value === value);
  const choices = [{ value: '', label: 'Always' }, ...options, ...(value && !known ? [{ value, label: `${value} (not declared)` }] : [])];
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <Select id={id} value={value} onChange={onChange} options={choices} disabled={disabled} />
    </div>
  );
}

export interface BlockListProps {
  blocks: readonly EditorBlock[];
  onChange: (blocks: EditorBlock[]) => void;
  addable: readonly BlockType[];
  conditions: readonly { value: string; label: string }[];
  /** The data values of type list: a table's source. */
  lists: readonly DataVariable[];
  issues: Issues;
  readOnly?: boolean;
}

/** The block list with its add, move and remove controls. */
export function BlockList({ blocks, onChange, addable, conditions, lists, issues, readOnly }: BlockListProps) {
  const set = (id: string, patch: (b: EditorBlock) => EditorBlock) => onChange(blocks.map((b) => (b.id === id ? patch(b) : b)));
  const add = (type: BlockType) => {
    onChange(insertItem(blocks, blocks.length, emptyBlock(type)));
    // The new block's card takes the focus, so typing goes on from there
    setTimeout(() => document.getElementById(fieldId(`blocks[${blocks.length}]`))?.focus(), 0);
  };
  const remove = async (i: number) => {
    const b = blocks[i];
    if (blockHasContent(b)) {
      const ok = await confirm({ title: `Remove block ${i + 1} (${BLOCK_LABEL[b.type]})?`, message: 'What it holds goes with it. The draft keeps it until you save.', confirmLabel: 'Remove block', tone: 'danger' });
      if (!ok) return;
    }
    onChange(removeItem(blocks, i));
  };
  const blockErrors = issues.errors.filter((e) => e.path === 'blocks');
  return (
    <div className="space-y-3" id={fieldId('blocks')} tabIndex={-1}>
      {blockErrors.map((e, n) => (
        <p key={n} className="text-xs text-rose-700">
          {e.message}
        </p>
      ))}
      {blocks.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">No blocks yet: an e-mail needs at least one. Add a text block to start.</p>}
      {blocks.map((b, i) => (
        <BlockCard
          key={b.id}
          block={b}
          index={i}
          count={blocks.length}
          onChange={(patch) => set(b.id, patch)}
          onMove={(delta) => onChange(moveItem(blocks, i, delta))}
          onRemove={() => void remove(i)}
          conditions={conditions}
          lists={lists}
          issues={issues}
          readOnly={readOnly}
        />
      ))}
      {!readOnly && (
        <Menu
          label={
            <span className="inline-flex items-center gap-1.5">
              <Plus className="h-4 w-4" aria-hidden="true" /> Add a block
            </span>
          }
          ariaLabel="Add a block"
          align="start"
          buttonClassName="inline-flex h-9 items-center rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 [@media(pointer:coarse)]:h-12"
          items={addable.map((t) => ({ key: t, label: BLOCK_LABEL[t], text: BLOCK_LABEL[t], hint: BLOCK_HINT[t], onSelect: () => add(t) }))}
        />
      )}
    </div>
  );
}

interface CardProps {
  block: EditorBlock;
  index: number;
  count: number;
  onChange: (patch: (b: EditorBlock) => EditorBlock) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
  conditions: readonly { value: string; label: string }[];
  lists: readonly DataVariable[];
  issues: Issues;
  readOnly?: boolean;
}

/** One block: its heading and controls, its condition, its own form, and the issues the service lists for it. */
export function BlockCard({ block: b, index: i, count, onChange, onMove, onRemove, conditions, lists, issues, readOnly }: CardProps) {
  const base = `blocks[${i}]`;
  const field = (part: string) => {
    const path = `${base}.${part}`;
    return { id: fieldId(path), errors: at(issues.errors, path), warnings: at(issues.warnings, path) };
  };
  const patch = <K extends EditorBlock['type']>(type: K, change: Partial<Extract<EditorBlock, { type: K }>>) => onChange((x) => (x.type === type ? ({ ...x, ...change } as EditorBlock) : x));
  const cond = field('if');
  const errorsHere = issues.errors.filter((e) => within(e.path, base));
  const body = <BlockBody b={b} base={base} field={field} patch={patch} conditions={conditions} lists={lists} issues={issues} readOnly={readOnly} />;
  // What the service says of the block as a whole (its shape, its type); every issue is also in the list beside the preview
  const leftover = [...issues.errors, ...issues.warnings].filter((x) => x.path === base || x.path === `${base}.type`);
  return (
    <section
      id={fieldId(base)}
      tabIndex={-1}
      data-move="blocks"
      data-index={i}
      aria-label={`Block ${i + 1}: ${BLOCK_LABEL[b.type]}`}
      className={cx('rounded-2xl border bg-white p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', errorsHere.length ? 'border-rose-300' : 'border-slate-200')}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">
          Block {i + 1}: {BLOCK_LABEL[b.type]}
        </h3>
        {!readOnly && (
          <div className="ml-auto flex items-center gap-0.5">
            <IconButton label={`Move block ${i + 1} up`} disabled={i === 0} onClick={() => onMove(-1)}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </IconButton>
            <IconButton label={`Move block ${i + 1} down`} disabled={i === count - 1} onClick={() => onMove(1)}>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </IconButton>
            <IconButton label={`Remove block ${i + 1}`} onClick={onRemove} danger>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </div>
      <div className="space-y-3">
        {body}
        <div className="sm:max-w-sm">
          <ConditionSelect id={cond.id} value={b.if} options={conditions} disabled={readOnly} onChange={(v) => onChange((x) => ({ ...x, if: v }))} />
          {[...cond.errors, ...cond.warnings].map((x, n) => (
            <p key={n} className={cx('mt-1 text-xs', cond.errors.includes(x) ? 'text-rose-700' : 'text-amber-800')}>
              {x.message}
            </p>
          ))}
        </div>
        {leftover.length > 0 && (
          <ul className="space-y-0.5 text-xs">
            {leftover.map((x, n) => (
              <li key={n} className={issues.errors.includes(x) ? 'text-rose-700' : 'text-amber-800'}>
                {x.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

type FieldOf = (part: string) => { id: string; errors: TemplateIssue[]; warnings: TemplateIssue[] };
type PatchOf = <K extends EditorBlock['type']>(type: K, change: Partial<Extract<EditorBlock, { type: K }>>) => void;

function BlockBody({ b, base, field, patch, conditions, lists, issues, readOnly }: { b: EditorBlock; base: string; field: FieldOf; patch: PatchOf; conditions: CardProps['conditions']; lists: CardProps['lists']; issues: Issues; readOnly?: boolean }) {
  switch (b.type) {
    case 'text': {
      const f = field('text');
      return <InsertableField {...f} label="Text" multiline rows={5} value={b.text} readOnly={readOnly} onChange={(text) => patch('text', { text })} help="A blank line starts a new paragraph. **bold**, [label](https://address) and plain https addresses become links; nothing else is markup." />;
    }
    case 'note': {
      const f = field('text');
      const tone = field('tone');
      return (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <InsertableField {...f} label="Text" multiline rows={3} value={b.text} readOnly={readOnly} onChange={(text) => patch('note', { text })} />
          <div>
            <label htmlFor={tone.id} className="label">
              Look
            </label>
            <Select id={tone.id} value={b.tone} disabled={readOnly} onChange={(v) => patch('note', { tone: v === 'warning' ? 'warning' : 'info' })} options={[{ value: 'info', label: 'Information' }, { value: 'warning', label: 'Warning (amber)' }]} />
          </div>
        </div>
      );
    }
    case 'button': {
      const label = field('label');
      const url = field('url');
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <InsertableField {...label} label="Label" value={b.label} maxLength={80} readOnly={readOnly} onChange={(v) => patch('button', { label: v })} placeholder="View the invoice" />
          <InsertableField {...url} label="Link" mono value={b.url} readOnly={readOnly} onChange={(v) => patch('button', { url: v })} placeholder="https://… or {{data.link}}" help="An https address on the link allow-list (e-mail settings), or a web address value." />
        </div>
      );
    }
    case 'code': {
      const value = field('value');
      const hint = field('hint');
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <InsertableField {...value} label="Code" mono value={b.value} readOnly={readOnly} onChange={(v) => patch('code', { value: v })} placeholder="{{data.code}}" />
          <InsertableField {...hint} label="Hint (optional)" value={b.hint} readOnly={readOnly} onChange={(v) => patch('code', { hint: v })} />
        </div>
      );
    }
    case 'divider':
      return <p className="text-xs text-slate-600">A thin line across the e-mail.</p>;
    case 'details':
      return <DetailsRows rows={b.rows} base={base} conditions={conditions} issues={issues} readOnly={readOnly} onChange={(rows) => patch('details', { rows })} field={field} />;
    case 'table':
      return <TableForm b={b} base={base} lists={lists} issues={issues} readOnly={readOnly} field={field} patch={patch} />;
  }
}

function DetailsRows({ rows, base, conditions, issues, readOnly, onChange, field }: { rows: DetailsRowForm[]; base: string; conditions: CardProps['conditions']; issues: Issues; readOnly?: boolean; onChange: (rows: DetailsRowForm[]) => void; field: FieldOf }) {
  const list = field('rows');
  const set = (id: string, change: Partial<DetailsRowForm>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  return (
    <div className="space-y-2" id={list.id} tabIndex={-1}>
      {list.errors.map((e, n) => (
        <p key={n} className="text-xs text-rose-700">
          {e.message}
        </p>
      ))}
      {/* Said once for the panel (29 Nov 2026: it was under every row's value) */}
      <p className="text-xs text-slate-600">A row whose value comes out empty is left out of the e-mail.</p>
      <ol className="space-y-2">
        {rows.map((r, j) => {
          const p = `rows[${j}]`;
          const label = field(`${p}.label`);
          const value = field(`${p}.value`);
          const emphasis = field(`${p}.emphasis`);
          const cond = field(`${p}.if`);
          const rowIssues = [...issues.errors, ...issues.warnings].filter((x) => x.path === `${base}.${p}`);
          return (
            <li key={r.id} data-move="rows" data-index={j} className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Row {j + 1}</span>
                {!readOnly && (
                  <div className="ml-auto flex items-center gap-0.5">
                    <IconButton label={`Move row ${j + 1} up`} disabled={j === 0} onClick={() => onChange(moveItem(rows, j, -1))}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton label={`Move row ${j + 1} down`} disabled={j === rows.length - 1} onClick={() => onChange(moveItem(rows, j, 1))}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton label={`Remove row ${j + 1}`} disabled={rows.length === 1} onClick={() => onChange(removeItem(rows, j))} danger>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                  </div>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <InsertableField {...label} label="Label" value={r.label} maxLength={80} readOnly={readOnly} onChange={(v) => set(r.id, { label: v })} placeholder="Invoice" />
                <InsertableField {...value} label="Value" value={r.value} readOnly={readOnly} onChange={(v) => set(r.id, { value: v })}  placeholder="{{data.invoiceNo}}" />
                <ConditionSelect id={cond.id} value={r.if} options={conditions} disabled={readOnly} onChange={(v) => set(r.id, { if: v })} />
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 self-end text-sm text-slate-700">
                  <input id={emphasis.id} type="checkbox" className="h-4 w-4 cursor-pointer" checked={r.emphasis} disabled={readOnly} onChange={(e) => set(r.id, { emphasis: e.target.checked })} />
                  Bold (the amount to pay)
                </label>
              </div>
              {[...cond.errors, ...rowIssues].map((x, n) => (
                <p key={n} className="mt-1 text-xs text-rose-700">
                  {x.message}
                </p>
              ))}
            </li>
          );
        })}
      </ol>
      {!readOnly && (
        <Button size="sm" variant="secondary" onClick={() => onChange([...rows, newRow()])}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a row
        </Button>
      )}
    </div>
  );
}

function TableForm({ b, base, lists, issues, readOnly, field, patch }: { b: Extract<EditorBlock, { type: 'table' }>; base: string; lists: CardProps['lists']; issues: Issues; readOnly?: boolean; field: FieldOf; patch: PatchOf }) {
  const source = field('source');
  const maxRows = field('maxRows');
  const columnsList = field('columns');
  const totalLabel = field('total.label');
  const totalValue = field('total.value');
  const chosen = lists.find((l) => `data.${l.name}` === b.source);
  const sourceOptions = [
    { value: '', label: lists.length ? 'Choose a list value' : 'No list value declared' },
    ...lists.map((l) => ({ value: `data.${l.name}`, label: `${l.label || l.name} (data.${l.name})` })),
    ...(b.source && !chosen ? [{ value: b.source, label: `${b.source} (not a declared list)` }] : []),
  ];
  const setColumns = (columns: ColumnForm[]) => patch('table', { columns });
  const setColumn = (id: string, change: Partial<ColumnForm>) => setColumns(b.columns.map((c) => (c.id === id ? { ...c, ...change } : c)));
  void issues;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div>
          <label htmlFor={source.id} className="label">
            Rows from
          </label>
          <Select id={source.id} value={b.source} disabled={readOnly} onChange={(v) => patch('table', { source: v })} options={sourceOptions} invalid={source.errors.length > 0} />
          {source.errors.map((e, n) => (
            <p key={n} className="mt-1 text-xs text-rose-700">
              {e.message}
            </p>
          ))}
        </div>
        <div>
          <label htmlFor={maxRows.id} className="label">
            Most rows
          </label>
          <NumberInput id={maxRows.id} inputMode="numeric" min={1} max={100} className="text-right" value={b.maxRows} disabled={readOnly} placeholder="50" onChange={(e) => patch('table', { maxRows: e.target.value })} />
        </div>
      </div>
      <div className="space-y-2" id={columnsList.id} tabIndex={-1}>
        <span className="label">Columns</span>
        {columnsList.errors.map((e, n) => (
          <p key={n} className="text-xs text-rose-700">
            {e.message}
          </p>
        ))}
        <ol className="space-y-2">
          {b.columns.map((c, j) => {
            const p = `columns[${j}]`;
            const label = field(`${p}.label`);
            const fieldSel = field(`${p}.field`);
            const align = field(`${p}.align`);
            const format = field(`${p}.format`);
            const item = chosen?.item.find((x) => x.name === c.field);
            const formats = TYPE_FORMATS[item?.type ?? ''] ?? [];
            const itemOptions = [
              { value: '', label: chosen ? 'Choose a field' : 'Choose the list first' },
              ...(chosen?.item ?? []).map((x) => ({ value: x.name, label: `${x.label || x.name} (${x.name})` })),
              ...(c.field && !item ? [{ value: c.field, label: `${c.field} (not in the list)` }] : []),
            ];
            const colIssues = [...issues.errors, ...issues.warnings].filter((x) => within(x.path, `${base}.${p}`));
            return (
              <li key={c.id} data-move="columns" data-index={j} className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-700">Column {j + 1}</span>
                  {!readOnly && (
                    <div className="ml-auto flex items-center gap-0.5">
                      <IconButton label={`Move column ${j + 1} up`} disabled={j === 0} onClick={() => setColumns(moveItem(b.columns, j, -1))}>
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Move column ${j + 1} down`} disabled={j === b.columns.length - 1} onClick={() => setColumns(moveItem(b.columns, j, 1))}>
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Remove column ${j + 1}`} disabled={b.columns.length === 1} onClick={() => setColumns(removeItem(b.columns, j))} danger>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor={label.id} className="label">
                      Heading
                    </label>
                    <input id={label.id} className="input" value={c.label} maxLength={40} readOnly={readOnly} onChange={(e) => setColumn(c.id, { label: e.target.value })} placeholder="Bill" />
                  </div>
                  <div>
                    <label htmlFor={fieldSel.id} className="label">
                      Field
                    </label>
                    <Select id={fieldSel.id} value={c.field} disabled={readOnly} onChange={(v) => setColumn(c.id, { field: v, format: '' })} options={itemOptions} />
                  </div>
                  <div>
                    <label htmlFor={align.id} className="label">
                      Lined up
                    </label>
                    <Select id={align.id} value={c.align} disabled={readOnly} onChange={(v) => setColumn(c.id, { align: v === 'left' || v === 'right' ? v : '' })} options={[{ value: '', label: 'As the field' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} />
                  </div>
                  <div>
                    <label htmlFor={format.id} className="label">
                      Shown as
                    </label>
                    <Select
                      id={format.id}
                      value={c.format}
                      disabled={readOnly || formats.length === 0}
                      onChange={(v) => setColumn(c.id, { format: v })}
                      options={[{ value: '', label: formats.length ? 'Its own format' : 'As it is' }, ...formats.map((f) => ({ value: f, label: FORMAT_LABEL[f] ?? f }))]}
                    />
                  </div>
                </div>
                {colIssues.map((x, n) => (
                  <p key={n} className={cx('mt-1 text-xs', issues.errors.includes(x) ? 'text-rose-700' : 'text-amber-800')}>
                    {x.message}
                  </p>
                ))}
              </li>
            );
          })}
        </ol>
        {!readOnly && (
          <Button size="sm" variant="secondary" onClick={() => setColumns([...b.columns, newColumn()])}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a column
          </Button>
        )}
      </div>
      <div className="space-y-2">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={!!b.total} disabled={readOnly} onChange={(e) => patch('table', { total: e.target.checked ? { label: 'Total', value: '' } : null })} />
          A total row under the table
        </label>
        {b.total && (
          <div className="grid gap-2 sm:grid-cols-2">
            <InsertableField {...totalLabel} label="Total's words" value={b.total.label} readOnly={readOnly} onChange={(v) => patch('table', { total: { label: v, value: b.total?.value ?? '' } })} />
            <InsertableField {...totalValue} label="Total" value={b.total.value} readOnly={readOnly} onChange={(v) => patch('table', { total: { label: b.total?.label ?? '', value: v } })} placeholder="{{data.total}}" />
          </div>
        )}
      </div>
    </div>
  );
}
