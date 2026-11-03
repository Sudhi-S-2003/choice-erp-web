// Rules & settings → Document numbering (ADMIN). Tally keeps billing until cut-over, so the
// go-live invoice, receipt and challan numbers move up with it. A series can only be set above
// every number it has already used this financial year.
// A1: per company. The screen shows the open company's series with its own prefixes (CTL CW / CR / CLU,
// FS FW / FR / FLU); the credit-note series is listed read-only until A4.
import { Info, Lock, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCompanies, useNumbering } from '../../hooks/useApi';
import { api } from '../../services/api';
import { formatNo } from '../../services/numbering';
import { numberingSchema, type EditableSeries } from '../../services/schemas';
import { toast } from '../../store/toast';
import { AdminOnly, SettingsShell } from './SettingsPage';

export default function DocumentNumbering() {
  return (
    <AdminOnly>
      <NumberingForm />
    </AdminOnly>
  );
}

const NONE: never[] = [];

function NumberingForm() {
  const { data: all = NONE } = useNumbering();
  const { data: companies = NONE } = useCompanies();
  const actor = useActor();
  const rows = all.filter((r): r is (typeof all)[number] & { key: EditableSeries } => !r.readOnly);
  const readOnly = all.filter((r) => r.readOnly);
  const [form, setForm] = useState<Partial<Record<EditableSeries, string>>>({});
  useEffect(() => {
    setForm(Object.fromEntries(all.filter((r) => !r.readOnly).map((r) => [r.key, String(r.next)])));
  }, [all]);

  const errorFor = (key: EditableSeries, used: number): string | null => {
    const raw = form[key] ?? '';
    const n = Number(raw);
    if (!/^\d+$/.test(raw.trim())) return 'Enter a whole number';
    const r = numberingSchema.safeParse({ [key]: n });
    if (!r.success) return r.error.issues[0]?.message ?? 'Invalid number';
    if (n <= used) return `Must be above ${used} — the lowest allowed is ${used + 1}`;
    return null;
  };
  const changed = rows.filter((r) => form[r.key] !== undefined && Number(form[r.key]) !== r.next);
  const invalid = changed.some((r) => errorFor(r.key, r.highestUsed));
  const fy = /\/(\d\d-\d\d)$/.exec(all[0]?.preview ?? '')?.[1] ?? '';

  const save = useAction(() => api.updateNumbering(Object.fromEntries(changed.map((r) => [r.key, Number(form[r.key])])), actor.id));

  return (
    <SettingsShell subtitle={`Next numbers to issue for ${companies[0]?.name ?? 'this company'}. Raise them to follow Tally until cut-over.`}>
      <div className="mb-4 flex gap-2.5 rounded-xl bg-sky-50 p-3 text-xs text-sky-900 ring-1 ring-inset ring-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Each company numbers its own documents, and every series restarts at 1 in a new financial year (the year of the document's date in India). A series
          can only move above the highest number already used this year — invoices, opening bills, receipts and challans all count — so a number can never be
          issued twice. Every change is written to the activity log.
        </span>
      </div>
      <section className="card divide-y divide-slate-100">
        {rows.map((r) => {
          const err = form[r.key] !== undefined && Number(form[r.key]) !== r.next ? errorFor(r.key, r.highestUsed) : null;
          const n = Number(form[r.key]);
          const preview = Number.isInteger(n) && n > 0 && n <= 99999 ? formatNo({ prefix: { INST: r.prefix, RET: r.prefix, LULU: r.prefix, CN: r.prefix } }, r.key, n, fy) : '—';
          return (
            <label key={r.key} className="grid gap-3 p-5 sm:grid-cols-[1fr_200px] sm:items-start">
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">
                  <span className="font-mono">{r.prefix}</span> · {r.label}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  Last used: <span className="font-mono">{r.lastUsed ?? 'none this year'}</span>
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  Next to issue: <b className="font-mono text-slate-800">{preview}</b>
                </span>
              </span>
              <span className="block">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  className={`input text-right font-mono font-semibold ${err ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
                  value={form[r.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [r.key]: e.target.value })}
                />
                {err && <span className="mt-1 block text-xs text-rose-600">{err}</span>}
              </span>
            </label>
          );
        })}
        {readOnly.map((r) => (
          <div key={r.key} className="grid gap-3 p-5 sm:grid-cols-[1fr_200px] sm:items-start">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">
                <span className="font-mono">{r.prefix}</span> · {r.label}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Defined now, not zero-filled; first issued with credit notes in A4. Next: <b className="font-mono text-slate-800">{r.preview}</b>
              </span>
            </span>
            <span className="inline-flex items-center justify-end gap-1.5 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5" /> Read-only
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-end gap-3 p-5">
          <Button disabled={!changed.length || invalid || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.success('Numbering updated.') })}>
            <Save className="h-4 w-4" /> Save numbering
          </Button>
        </div>
      </section>
    </SettingsShell>
  );
}
