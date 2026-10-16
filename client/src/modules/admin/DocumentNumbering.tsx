// Rules & settings → Document numbering (ADMIN). Tally keeps billing until cut-over, so the
// go-live invoice, receipt and challan numbers move up with it. A series can only be set above
// every number it has already used this financial year.
import { Info, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useNumbering } from '../../hooks/useApi';
import { api } from '../../services/api';
import { numberingSchema, type EditableSeries } from '../../services/schemas';
import { formatDocNo } from '../../services/settings';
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
  const { data: rows = NONE } = useNumbering();
  const actor = useActor();
  const [form, setForm] = useState<Partial<Record<EditableSeries, string>>>({});
  useEffect(() => {
    setForm(Object.fromEntries(rows.map((r) => [r.key, String(r.next)])));
  }, [rows]);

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

  const save = useAction(() => api.updateNumbering(Object.fromEntries(changed.map((r) => [r.key, Number(form[r.key])])), actor.id));

  return (
    <SettingsShell subtitle="Next numbers to issue. Raise them to follow Tally until cut-over.">
      <div className="mb-4 flex gap-2.5 rounded-xl bg-sky-50 p-3 text-xs text-sky-900 ring-1 ring-inset ring-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Each series can only move above the highest number already used this financial year — invoices, opening bills, receipts and challans all
          count — so a number can never be issued twice. Every change is written to the activity log.
        </span>
      </div>
      <section className="card divide-y divide-slate-100">
        {rows.map((r) => {
          const err = form[r.key] !== undefined && Number(form[r.key]) !== r.next ? errorFor(r.key, r.highestUsed) : null;
          const n = Number(form[r.key]);
          const preview = Number.isInteger(n) && n > 0 && n <= 99999 ? formatDocNo(r.key, n) : '—';
          return (
            <label key={r.key} className="grid gap-3 p-5 sm:grid-cols-[1fr_200px] sm:items-start">
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">
                  <span className="font-mono">{r.key}</span> · {r.label}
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
        <div className="flex flex-wrap items-center justify-end gap-3 p-5">
          <Button disabled={!changed.length || invalid || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.success('Numbering updated.') })}>
            <Save className="h-4 w-4" /> Save numbering
          </Button>
        </div>
      </section>
    </SettingsShell>
  );
}
