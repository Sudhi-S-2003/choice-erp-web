// Tally sync → Names: this book's names in Tally, as a form (PUT /tally/mapping). Only what changed is sent. A name Tally does not
// hold is refused when the app knows Tally's list (NOT_IN_TALLY). Another company name is typed a second time: every document goes
// to the company it names.
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { TALLY_LEDGER_KEYS, TALLY_OPTIONAL_LEDGER_KEYS, TALLY_VOUCHER_KEYS, type ApiTallyMapping } from '../../../api/tallyAdmin';
import { Button, Dialog, ErrorBox, Select } from '../../../components/ui';
import { mappingEdit, mappingForm, mappingProblem, type MappingForm as Form } from '../../../domain/tallyMapping';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';

export const VOUCHER_LABEL: Record<(typeof TALLY_VOUCHER_KEYS)[number], string> = {
  salesInstitutional: 'Institutional invoice',
  salesRetail: 'Retail invoice',
  salesLulu: 'Lulu invoice',
  creditNote: 'Credit note',
  purchase: 'Supplier bill',
  receipt: 'Receipt',
  payment: 'Payment',
  contra: 'Contra',
  stockJournal: 'Stock journal',
};
export const LEDGER_LABEL: Record<(typeof TALLY_LEDGER_KEYS)[number], string> = { sales: 'Sales', purchaseLocal: 'Local purchase', purchaseInterstate: 'Interstate purchase', cgst: 'CGST', sgst: 'SGST', igst: 'IGST', roundOff: 'Round-off' };
export const OPTIONAL_LEDGER_LABEL: Record<(typeof TALLY_OPTIONAL_LEDGER_KEYS)[number], string> = { creditNoteWithoutRef: 'Credit note without reference' };

/** The service's words where they name a field of the request. */
export function mappingRefusal(e: Error): Error {
  const code = (e as { code?: string }).code;
  if (code === 'TALLY_COMPANY_CONFIRM') return new Error('The company name was not repeated exactly. Type it again when asked.');
  if (code === 'VALIDATION_FAILED') return new Error('One of the names or figures was refused. Check each box and save again.');
  return e;
}

const HEAD = 'mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500';

export function MappingDialog({ mapping, onClose }: { mapping: ApiTallyMapping; onClose: () => void }) {
  const [f, setForm] = useState<Form>(() => mappingForm(mapping));
  const [problem, setProblem] = useState<string | null>(null);
  const tally = useTallyActions();
  const save = useAppMutation(tally.editMapping, { quietError: true });
  const edit = mappingEdit(f, mapping);
  const changed = Object.keys(edit).length > 0;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setProblem(null);
    setForm((x) => ({ ...x, [k]: v }));
  };
  const submit = async () => {
    const wrong = mappingProblem(f);
    if (wrong) return setProblem(wrong);
    if (edit.tallyCompany) {
      const typed = await askNote({
        title: 'Send to another Tally company?',
        message: `From now on every document goes to "${edit.tallyCompany}" in Tally. It is refused while documents wait to be sent.`,
        label: 'Type the company’s name again, exactly',
        confirmLabel: 'Change the company',
        tone: 'warning',
      });
      if (!typed) return;
      edit.confirmTallyCompany = typed;
    }
    save.mutate(edit, {
      onSuccess: () => {
        toast.success('Names in Tally saved.');
        onClose();
      },
    });
  };
  return (
    <Dialog
      open
      size="xl"
      title="Names in Tally"
      subtitle="Exactly as Tally spells them, spaces and capitals included."
      onClose={onClose}
      dirty={changed}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!changed} busy={save.isPending} busyLabel="Saving…" onClick={() => void submit()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) void submit();
        }}
      >
        <ErrorBox error={problem ? new Error(problem) : save.error ? mappingRefusal(save.error) : null} />
        <Group title="Company">
          <Text label="Company in Tally" value={f.tallyCompany} onChange={(v) => set('tallyCompany', v)} max={200} autoFocus />
          <Text label="Customers’ group" value={f.debtorsGroup} onChange={(v) => set('debtorsGroup', v)} />
          <Text label="Suppliers’ group" value={f.creditorsGroup} onChange={(v) => set('creditorsGroup', v)} />
          <Text label="Godown" value={f.godown} onChange={(v) => set('godown', v)} />
          <Text label="Batch" value={f.batch} onChange={(v) => set('batch', v)} />
        </Group>
        <Group title="Voucher types">
          {TALLY_VOUCHER_KEYS.map((k) => (
            <Text key={k} label={VOUCHER_LABEL[k]} value={f.voucherTypes[k] ?? ''} onChange={(v) => set('voucherTypes', { ...f.voucherTypes, [k]: v })} />
          ))}
        </Group>
        <Group title="Ledgers">
          {TALLY_LEDGER_KEYS.map((k) => (
            <Text key={k} label={LEDGER_LABEL[k]} value={f.ledgers[k] ?? ''} onChange={(v) => set('ledgers', { ...f.ledgers, [k]: v })} />
          ))}
          {/* 0.2.0 D2-52: may stay empty; the discount ledger then takes a credit note without reference (no GST, no stock) */}
          {TALLY_OPTIONAL_LEDGER_KEYS.map((k) => (
            <Text key={k} label={OPTIONAL_LEDGER_LABEL[k]} hint="empty: the discount ledger" value={f.ledgers[k] ?? ''} onChange={(v) => set('ledgers', { ...f.ledgers, [k]: v })} />
          ))}
        </Group>
        <Group title="World Market and customer prices">
          <Text label="World Market prefix" value={f.wmPrefix} onChange={(v) => set('wmPrefix', v)} max={20} />
          <Text label="World Market stock group" value={f.wmStockGroup} onChange={(v) => set('wmStockGroup', v)} />
          <Text label="Price field’s tag in Tally" hint="Letters, digits and underscores" value={f.priceTag} onChange={(v) => set('priceTag', v)} max={60} />
          <Text label="Price field’s index" value={f.priceIndex} onChange={(v) => set('priceIndex', v)} max={9} numeric />
        </Group>

        <fieldset>
          <legend className={HEAD}>Units</legend>
          {mapping.units.some((u) => u.auto) && (
            <p className="mb-2 text-xs text-slate-600">
              Read from Tally: {mapping.units.filter((u) => u.auto).map((u) => `${u.name} (${u.decimals})`).join(', ')}. These stay. Add a unit only where the name differs from the app’s.
            </p>
          )}
          <div className="space-y-2">
            {f.units.map((u, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <Text label="Name in Tally" value={u.name} onChange={(v) => set('units', f.units.map((x, j) => (j === i ? { ...x, name: v } : x)))} />
                <Text label="Decimals" value={u.decimals} onChange={(v) => set('units', f.units.map((x, j) => (j === i ? { ...x, decimals: v } : x)))} max={1} numeric narrow />
                <Text label="The app’s unit" hint="When the names differ" value={u.erp} onChange={(v) => set('units', f.units.map((x, j) => (j === i ? { ...x, erp: v } : x)))} />
                <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => set('units', f.units.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" /> Remove<span className="sr-only"> unit {u.name || i + 1}</span>
                </Button>
              </div>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => set('units', [...f.units, { name: '', decimals: '0', erp: '' }])}>
            <Plus className="h-4 w-4" /> Add a unit
          </Button>
        </fieldset>

        <fieldset>
          <legend className={HEAD}>Backup times on the Tally PC (Indian time): nothing is sent then</legend>
          <div className="space-y-2">
            {f.backupWindows.map((w, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <Time label="From" value={w.from} onChange={(v) => set('backupWindows', f.backupWindows.map((x, j) => (j === i ? { ...x, from: v } : x)))} />
                <Time label="To" value={w.to} onChange={(v) => set('backupWindows', f.backupWindows.map((x, j) => (j === i ? { ...x, to: v } : x)))} />
                <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => set('backupWindows', f.backupWindows.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" /> Remove<span className="sr-only"> backup time {i + 1}</span>
                </Button>
              </div>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="mt-2" disabled={f.backupWindows.length >= 10} onClick={() => set('backupWindows', [...f.backupWindows, { from: '', to: '' }])}>
            <Plus className="h-4 w-4" /> Add a backup time
          </Button>
        </fieldset>

        <Group title="Rules">
          <div>
            <label className="label" htmlFor="tally-type-check">
              A voucher type whose numbers can change
            </label>
            <Select
              id="tally-type-check"
              value={f.typeCheck}
              onChange={(v) => set('typeCheck', v as Form['typeCheck'])}
              options={[
                { value: 'OFF', label: 'Send anyway' },
                { value: 'WARN', label: 'Send, with a warning here' },
                { value: 'HOLD', label: 'Hold its documents' },
              ]}
            />
          </div>
          <label className="flex min-h-[40px] items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={f.sendSalesCancel} onChange={(e) => set('sendSalesCancel', e.target.checked)} />
            Send the cancellation of an invoice to Tally
          </label>
        </Group>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset>
    <legend className={HEAD}>{title}</legend>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
  </fieldset>
);

function Text({ label, value, onChange, max = 100, hint, numeric, narrow, autoFocus }: { label: string; value: string; onChange: (v: string) => void; max?: number; hint?: string; numeric?: boolean; narrow?: boolean; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div className={narrow ? 'w-24' : undefined}>
      <label className="label" htmlFor={id}>
        {label}
        {hint && <span className="ml-1 font-normal text-slate-500">({hint})</span>}
      </label>
      <input id={id} className="input" value={value} maxLength={max} inputMode={numeric ? 'numeric' : undefined} onChange={(e) => onChange(e.target.value)} data-autofocus={autoFocus || undefined} />
    </div>
  );
}

function Time({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input id={id} type="time" className="input w-32" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
