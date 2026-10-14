// Blueprint Module M: configurable credit / compliance rules, editable by the supervisor.
import { Save, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, PageHeader } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useSettings } from '../../hooks/useApi';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import { api } from '../../services/api';
import { toast } from '../../store/toast';

const FIELDS = [
  { key: 'creditWarnPct', label: 'Credit warning at', unit: '% of limit', hint: 'Stage 1 (Warn): the order is released but the desk and supervisor see a warning.' },
  { key: 'overdueGraceDays', label: 'Overdue grace', unit: 'days past due', hint: 'Stage 2 (Block): any bill overdue longer than this holds new credit orders for approval.' },
  { key: 'ewayThreshold', label: 'e-Way Bill threshold', unit: '₹ invoice value', hint: 'Dispatched invoices above this value get an e-Way Bill at dispatch. 0 = every dispatched bill (current policy).' },
  { key: 'nearExpiryDays', label: 'Near-expiry alert', unit: 'days', hint: 'Batches expiring within this window are flagged at billing and in the godown.' },
] as const;

type Key = (typeof FIELDS)[number]['key'];

export default function SettingsPage() {
  const { data: settings } = useSettings();
  const actor = useActor();
  const [form, setForm] = useState<Record<Key, string>>({ creditWarnPct: '', overdueGraceDays: '', ewayThreshold: '', nearExpiryDays: '' });
  useEffect(() => {
    if (settings)
      setForm({
        creditWarnPct: String(settings.creditWarnPct),
        overdueGraceDays: String(settings.overdueGraceDays),
        ewayThreshold: String(settings.ewayThreshold),
        nearExpiryDays: String(settings.nearExpiryDays),
      });
  }, [settings]);
  const save = useAction(() =>
    api.updateSettings(
      {
        creditWarnPct: Number(form.creditWarnPct),
        overdueGraceDays: Number(form.overdueGraceDays),
        ewayThreshold: Number(form.ewayThreshold),
        nearExpiryDays: Number(form.nearExpiryDays),
      },
      actor.id,
    ),
  );

  return (
    <div className="max-w-3xl">
      <PageHeader eyebrow="Supervisor" title="Rules & settings" subtitle="Changes apply immediately to every desk and are written to the audit log." />
      <section className="card divide-y divide-slate-100">
        {FIELDS.map((f) => (
          <label key={f.key} className="grid gap-3 p-5 sm:grid-cols-[1fr_220px] sm:items-center">
            <span>
              <span className="block text-sm font-semibold text-slate-900">{f.label}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{f.hint}</span>
            </span>
            <span className="flex items-center gap-2">
              <input type="number" min={0} className="input text-right font-semibold" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              <span className="w-28 shrink-0 text-xs text-slate-500">{f.unit}</span>
            </span>
          </label>
        ))}
        <div className="flex items-center justify-between gap-3 p-5">
          <span className="flex items-center gap-2 text-xs text-slate-500">
            <Settings2 className="h-4 w-4" /> Supplier state for place of supply: <b>{settings ? placeOfSupplyLabel(settings.companyStateCode) : ''}</b>
          </span>
          <Button disabled={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.success('Rules updated.') })}>
            <Save className="h-4 w-4" /> Save rules
          </Button>
        </div>
      </section>
    </div>
  );
}
