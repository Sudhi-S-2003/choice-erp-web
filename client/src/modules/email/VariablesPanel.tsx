// The values a template takes from its caller (`data.`, choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 6.3). A built-in
// template's come from its event and are shown read only; a custom template's are declared here: a name, a type, whether
// it is required, a label, an example (every value needs one, as WhatsApp asks for a sample) and the rules of its type.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TemplateIssue } from '../../api/email';
import { Badge, Button, Field, NumberInput, Select, Table, TableScroll, TBody, TD, TextArea, TH, THead, TR, confirm, cx } from '../../components/ui';
import { FORMAT_LABEL, ITEM_FIELD_TYPES, TYPE_FORMATS, VARIABLE_TYPE_LABEL, VARIABLE_TYPES, type VariableType } from '../../domain/email';
import type { Issues } from './BlockForms';
import {
  fieldId,
  listExampleProblem,
  moveItem,
  newItemField,
  newOption,
  newVariable,
  removeItem,
  TAKES_MAX_LENGTH,
  TAKES_RANGE,
  within,
  type ItemFieldForm,
  type OptionForm,
  type VariableForm,
} from './templateModel';

const typeWords = (t: string) => VARIABLE_TYPE_LABEL[t as VariableType] ?? t;
const exampleWords = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** A built-in template's values: what its event sends, read only. */
export function FixedVariables({ variables }: { variables: readonly Record<string, unknown>[] }) {
  if (!variables.length) return <p className="text-sm text-slate-600">This template takes no values from its event: everything in it is filled in by the system.</p>;
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600">What the event sends with every e-mail. A built-in template&rsquo;s values come from its event and cannot change; its wording and blocks can.</p>
      <TableScroll label="Values the event sends" className="rounded-xl border border-slate-200">
        <Table density="compact" className="min-w-[640px]">
          <THead>
            <TH width="13rem">Value</TH>
            <TH width="10rem">Type</TH>
            <TH>Meaning</TH>
            <TH width="12rem">Example</TH>
          </THead>
          <TBody>
            {variables.map((v) => (
              <TR key={String(v.name)} hover={false} className="align-top">
                <TD className="font-mono text-xs [overflow-wrap:anywhere]">
                  data.{String(v.name)}
                  {v.required === false && <span className="ml-1 font-sans text-slate-500">(may be empty)</span>}
                </TD>
                <TD className="text-xs">{typeWords(String(v.type))}</TD>
                <TD className="break-words text-xs text-slate-700">{String(v.label ?? '')}</TD>
                <TD className="text-xs text-slate-600 [overflow-wrap:anywhere]">{exampleWords(v.example)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </TableScroll>
    </div>
  );
}

const at = (list: readonly TemplateIssue[], path: string) => list.filter((i) => i.path === path);

/**
 * A value's field: the shared Field with this form's ways. The template check's issues under it, each on its own line, after
 * the hint (which stays); a box that never pushes the grid wider; `wide` spans the whole row (three columns from 1024 px). A
 * control named by its `id` has its label beside it; one without (a checkbox in its own label) has the label as a caption.
 */
function ValueField({ id, label, children, issues, hint, wide }: { id?: string; label: string; children: ReactNode; issues?: readonly TemplateIssue[]; hint?: ReactNode; wide?: boolean }) {
  return (
    <Field htmlFor={id} ownLabel={!id} label={label} hint={hint} problem={issues?.map((i) => i.message)} keepHint className={cx('min-w-0', wide && 'sm:col-span-2 lg:col-span-3')}>
      {children}
    </Field>
  );
}

/** A custom template's values, each as a form. */
export function CustomVariables({ forms, onChange, issues, readOnly }: { forms: VariableForm[]; onChange: (forms: VariableForm[]) => void; issues: Issues; readOnly?: boolean }) {
  const set = (id: string, change: Partial<VariableForm>) => onChange(forms.map((f) => (f.id === id ? { ...f, ...change } : f)));
  const remove = async (i: number) => {
    const f = forms[i];
    const ok = await confirm({ title: `Remove the value ${f.name ? `data.${f.name}` : i + 1}?`, message: 'Text that still uses it will be listed as a problem until it is changed.', confirmLabel: 'Remove value', tone: 'danger' });
    if (ok) onChange(removeItem(forms, i));
  };
  const listErrors = issues.errors.filter((e) => e.path === 'variables');
  return (
    <div className="space-y-3" id={fieldId('variables')} tabIndex={-1}>
      <p className="text-xs text-slate-600">
        The values the calling service sends with each e-mail, used as {'{{data.name}}'}. Every value needs an example: the preview and the test e-mail are filled with them.
      </p>
      {listErrors.map((e, n) => (
        <p key={n} className="text-xs text-rose-700">
          {e.message}
        </p>
      ))}
      {forms.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">No values yet. Add one for each fact the caller sends (a number, a date, an amount).</p>}
      <ol className="space-y-3">
        {forms.map((f, i) => (
          <VariableCard key={f.id} f={f} index={i} count={forms.length} issues={issues} readOnly={readOnly} onChange={(change) => set(f.id, change)} onMove={(d) => onChange(moveItem(forms, i, d))} onRemove={() => void remove(i)} />
        ))}
      </ol>
      {!readOnly && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            onChange([...forms, newVariable()]);
            setTimeout(() => document.getElementById(fieldId(`variables[${forms.length}].name`))?.focus(), 0);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a value
        </Button>
      )}
    </div>
  );
}

function VariableCard({ f, index: i, count, issues, readOnly, onChange, onMove, onRemove }: { f: VariableForm; index: number; count: number; issues: Issues; readOnly?: boolean; onChange: (c: Partial<VariableForm>) => void; onMove: (d: number) => void; onRemove: () => void }) {
  const base = `variables[${i}]`;
  const id = (part: string) => fieldId(`${base}.${part}`);
  const errs = (part: string) => at(issues.errors, `${base}.${part}`);
  const formats = TYPE_FORMATS[f.type] ?? [];
  const exampleProblem = f.type === 'list' ? listExampleProblem(f.example) : null;
  const errorsHere = issues.errors.filter((e) => within(e.path, base));
  const warningsHere = issues.warnings.filter((w) => within(w.path, base));
  return (
    <li id={fieldId(base)} tabIndex={-1} className={cx('rounded-2xl border bg-white p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', errorsHere.length ? 'border-rose-300' : 'border-slate-200')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h4 className="font-mono text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">data.{f.name || '…'}</h4>
        <Badge>{typeWords(f.type)}</Badge>
        {!readOnly && (
          <div className="ml-auto flex items-center gap-0.5">
            <Button size="sm" variant="ghost" className="px-2" aria-label={`Move value ${i + 1} up`} tooltip={`Move value ${i + 1} up`} disabled={i === 0} onClick={() => onMove(-1)}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button size="sm" variant="ghost" className="px-2" aria-label={`Move value ${i + 1} down`} tooltip={`Move value ${i + 1} down`} disabled={i === count - 1} onClick={() => onMove(1)}>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button size="sm" variant="ghost" className="px-2 text-rose-700 hover:bg-rose-50" aria-label={`Remove value ${i + 1}`} tooltip={`Remove value ${i + 1}`} onClick={onRemove}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <ValueField id={id('name')} label="Name" issues={errs('name')} hint="camelCase, as invoiceNo">
          <input id={id('name')} className="input font-mono" value={f.name} maxLength={40} readOnly={readOnly} onChange={(e) => onChange({ name: e.target.value.replace(/\s+/g, '') })} placeholder="invoiceNo" />
        </ValueField>
        <ValueField id={id('label')} label="Label" issues={errs('label')}>
          <input id={id('label')} className="input" value={f.label} maxLength={80} readOnly={readOnly} onChange={(e) => onChange({ label: e.target.value })} placeholder="Invoice number" />
        </ValueField>
        <ValueField id={id('type')} label="Type" issues={errs('type')}>
          <Select id={id('type')} value={f.type} disabled={readOnly} onChange={(v) => onChange({ type: v as VariableType, format: '' })} options={VARIABLE_TYPES.filter((t) => t !== 'secret').map((t) => ({ value: t, label: typeWords(t) }))} />
        </ValueField>
        <ValueField label="Required">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input id={id('required')} type="checkbox" className="h-4 w-4 cursor-pointer" checked={f.required} disabled={readOnly} onChange={(e) => onChange({ required: e.target.checked })} />
            Always sent (else it may be left out)
          </label>
        </ValueField>
        <ValueField id={id('example')} label="Example" issues={[...errs('example'), ...(exampleProblem ? [{ path: `${base}.example`, rule: 'LOCAL', message: exampleProblem }] : [])]} wide={f.type === 'list' || f.type === 'multiline'} hint={exampleHint(f.type)}>
          <ExampleInput f={f} id={id('example')} readOnly={readOnly} onChange={(example) => onChange({ example })} />
        </ValueField>
        {formats.length > 0 && (
          <ValueField id={id('format')} label="Shown as" issues={errs('format')}>
            <Select id={id('format')} value={f.format} disabled={readOnly} onChange={(v) => onChange({ format: v })} options={[{ value: '', label: `${FORMAT_LABEL[formats[0]] ?? formats[0]} (the usual)` }, ...formats.map((x) => ({ value: x, label: FORMAT_LABEL[x] ?? x }))]} />
          </ValueField>
        )}
        {TAKES_MAX_LENGTH.includes(f.type) && (
          <ValueField id={id('maxLength')} label="Longest (characters)" issues={errs('maxLength')}>
            <NumberInput id={id('maxLength')} inputMode="numeric" className="text-right" value={f.maxLength} disabled={readOnly} onChange={(e) => onChange({ maxLength: e.target.value })} placeholder="No limit" />
          </ValueField>
        )}
        {TAKES_RANGE.includes(f.type) && (
          <>
            <ValueField id={id('min')} label="Least" issues={errs('min')}>
              <input id={id('min')} className="input text-right" inputMode="decimal" value={f.min} readOnly={readOnly} onChange={(e) => onChange({ min: e.target.value })} placeholder="None" />
            </ValueField>
            <ValueField id={id('max')} label="Most" issues={errs('max')}>
              <input id={id('max')} className="input text-right" inputMode="decimal" value={f.max} readOnly={readOnly} onChange={(e) => onChange({ max: e.target.value })} placeholder="None" />
            </ValueField>
          </>
        )}
        {f.type === 'number' && (
          <ValueField label="Whole numbers">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input id={id('integer')} type="checkbox" className="h-4 w-4 cursor-pointer" checked={f.integer} disabled={readOnly} onChange={(e) => onChange({ integer: e.target.checked })} />
              Only whole numbers (a count of days, of bills)
            </label>
          </ValueField>
        )}
        {f.type === 'list' && (
          <ValueField id={id('maxItems')} label="Most rows" issues={errs('maxItems')}>
            <NumberInput id={id('maxItems')} inputMode="numeric" className="text-right" value={f.maxItems} disabled={readOnly} onChange={(e) => onChange({ maxItems: e.target.value })} placeholder="50" />
          </ValueField>
        )}
        <ValueField id={id('description')} label="Description (optional)" issues={errs('description')} wide>
          <input id={id('description')} className="input" value={f.description} maxLength={300} readOnly={readOnly} onChange={(e) => onChange({ description: e.target.value })} placeholder="For whoever writes the calling service" />
        </ValueField>
      </div>
      {f.type === 'choice' && <OptionsEditor base={base} options={f.options} issues={issues} readOnly={readOnly} onChange={(options) => onChange({ options })} />}
      {f.type === 'list' && <ItemFieldsEditor base={base} item={f.item} issues={issues} readOnly={readOnly} onChange={(item) => onChange({ item })} />}
      {warningsHere.map((w, n) => (
        <p key={n} className="mt-2 text-xs text-amber-800">
          {w.message}
        </p>
      ))}
    </li>
  );
}

const exampleHint = (type: VariableType): string | undefined =>
  ({
    date: 'A calendar date as YYYY-MM-DD: 2026-11-23.',
    datetime: 'With its offset: 2026-11-23T10:30:00+05:30.',
    money: 'Rupees as a plain figure: 10540.00.',
    number: 'A plain figure: 15.',
    percent: 'A plain figure: 75.',
    url: 'An https address on the link allow-list.',
    list: 'The example rows, as JSON: [{ "billNo": "CW-01", "amount": "120.00" }].',
    choice: 'One of the options below.',
  })[type as string];

function ExampleInput({ f, id, readOnly, onChange }: { f: VariableForm; id: string; readOnly?: boolean; onChange: (v: string) => void }) {
  if (f.type === 'boolean') return <Select id={id} value={f.example} disabled={readOnly} onChange={onChange} options={[{ value: '', label: 'Choose' }, { value: 'true', label: 'Yes (true)' }, { value: 'false', label: 'No (false)' }]} />;
  if (f.type === 'choice')
    return <Select id={id} value={f.example} disabled={readOnly} onChange={onChange} options={[{ value: '', label: f.options.length ? 'Choose an option' : 'Add the options first' }, ...f.options.filter((o) => o.value).map((o) => ({ value: o.value, label: o.value }))]} />;
  if (f.type === 'list' || f.type === 'multiline') return <TextArea id={id} mono minRows={f.type === 'list' ? 5 : 3} value={f.example} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />;
  return <input id={id} className="input" value={f.example} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />;
}

function OptionsEditor({ base, options, issues, readOnly, onChange }: { base: string; options: OptionForm[]; issues: Issues; readOnly?: boolean; onChange: (o: OptionForm[]) => void }) {
  const set = (id: string, change: Partial<OptionForm>) => onChange(options.map((o) => (o.id === id ? { ...o, ...change } : o)));
  const listId = fieldId(`${base}.options`);
  return (
    <div className="mt-3 space-y-2" id={listId} tabIndex={-1}>
      <span className="label">Options</span>
      {at(issues.errors, `${base}.options`).map((e, n) => (
        <p key={n} className="text-xs text-rose-700">
          {e.message}
        </p>
      ))}
      {options.map((o, k) => {
        const p = `${base}.options[${k}]`;
        return (
          <div key={o.id} className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
            <ValueField id={fieldId(`${p}.value`)} label={`Option ${k + 1}: what the caller sends`} issues={at(issues.errors, `${p}.value`)}>
              <input id={fieldId(`${p}.value`)} className="input font-mono" value={o.value} maxLength={40} readOnly={readOnly} onChange={(e) => set(o.id, { value: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} placeholder="ON_ACCOUNT" />
            </ValueField>
            <ValueField id={fieldId(`${p}.label`)} label="What the reader sees" issues={at(issues.errors, `${p}.label`)}>
              <input id={fieldId(`${p}.label`)} className="input" value={o.label} maxLength={150} readOnly={readOnly} onChange={(e) => set(o.id, { label: e.target.value })} placeholder="On account" />
            </ValueField>
            {!readOnly && (
              <Button size="sm" variant="ghost" className="px-2 text-rose-700 hover:bg-rose-50" aria-label={`Remove option ${k + 1}`} tooltip={`Remove option ${k + 1}`} onClick={() => onChange(removeItem(options, k))}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        );
      })}
      {!readOnly && (
        <Button size="sm" variant="secondary" onClick={() => onChange([...options, newOption()])}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add an option
        </Button>
      )}
    </div>
  );
}

function ItemFieldsEditor({ base, item, issues, readOnly, onChange }: { base: string; item: ItemFieldForm[]; issues: Issues; readOnly?: boolean; onChange: (i: ItemFieldForm[]) => void }) {
  const set = (id: string, change: Partial<ItemFieldForm>) => onChange(item.map((x) => (x.id === id ? { ...x, ...change } : x)));
  return (
    <div className="mt-3 space-y-2" id={fieldId(`${base}.item`)} tabIndex={-1}>
      <span className="label">Each row&rsquo;s fields (a table block shows them as columns)</span>
      {at(issues.errors, `${base}.item`).map((e, n) => (
        <p key={n} className="text-xs text-rose-700">
          {e.message}
        </p>
      ))}
      {item.map((x, k) => {
        const p = `${base}.item[${k}]`;
        const formats = TYPE_FORMATS[x.type] ?? [];
        return (
          <div key={x.id} className="grid gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_10rem_9rem_auto] lg:items-end">
            <ValueField id={fieldId(`${p}.name`)} label={`Field ${k + 1}: name`} issues={at(issues.errors, `${p}.name`)}>
              <input id={fieldId(`${p}.name`)} className="input font-mono" value={x.name} maxLength={40} readOnly={readOnly} onChange={(e) => set(x.id, { name: e.target.value.replace(/\s+/g, '') })} placeholder="billNo" />
            </ValueField>
            <ValueField id={fieldId(`${p}.label`)} label="Label" issues={at(issues.errors, `${p}.label`)}>
              <input id={fieldId(`${p}.label`)} className="input" value={x.label} maxLength={80} readOnly={readOnly} onChange={(e) => set(x.id, { label: e.target.value })} placeholder="Bill number" />
            </ValueField>
            <ValueField id={fieldId(`${p}.type`)} label="Type">
              <Select id={fieldId(`${p}.type`)} value={x.type} disabled={readOnly} onChange={(v) => set(x.id, { type: v as ItemFieldForm['type'], format: '' })} options={ITEM_FIELD_TYPES.map((t) => ({ value: t, label: typeWords(t) }))} />
            </ValueField>
            <ValueField id={fieldId(`${p}.format`)} label="Shown as">
              <Select id={fieldId(`${p}.format`)} value={x.format} disabled={readOnly || formats.length === 0} onChange={(v) => set(x.id, { format: v })} options={[{ value: '', label: formats.length ? 'The usual' : 'As it is' }, ...formats.map((y) => ({ value: y, label: FORMAT_LABEL[y] ?? y }))]} />
            </ValueField>
            {!readOnly && (
              <Button size="sm" variant="ghost" className="px-2 text-rose-700 hover:bg-rose-50" aria-label={`Remove field ${k + 1}`} tooltip={`Remove field ${k + 1}`} onClick={() => onChange(removeItem(item, k))}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700 sm:col-span-2 lg:col-span-5">
              <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={x.required} disabled={readOnly} onChange={(e) => set(x.id, { required: e.target.checked })} />
              Every row has it
            </label>
          </div>
        );
      })}
      {!readOnly && (
        <Button size="sm" variant="secondary" onClick={() => onChange([...item, newItemField()])}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a field
        </Button>
      )}
    </div>
  );
}
