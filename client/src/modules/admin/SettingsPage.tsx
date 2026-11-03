// Blueprint Module M: configurable credit / compliance rules, editable by the supervisor.
import { Building2, Hash, Save, Settings2, SlidersHorizontal, Store, Upload, UsersRound, Warehouse } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, NavLink } from 'react-router-dom';
import { Button, cx, PageHeader } from '../../components/ui';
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
  { key: 'changeFloat', label: 'Counter change float', unit: '₹ in the drawer', hint: 'Counted at opening and set aside at closing; kept out of the books. Takes effect from the next opening.' },
  { key: 'poApprovalLimit', label: 'Purchase order approval limit', unit: '₹ PO total', hint: 'A purchase order with a total above this needs the supervisor’s approval before it can be sent.' },
] as const;

type Key = (typeof FIELDS)[number]['key'];

const TABS = [
  { to: '/admin/settings', label: 'Credit & compliance', icon: SlidersHorizontal, roles: ['ADMIN'] },
  { to: '/admin/settings/company', label: 'Company master', icon: Building2, roles: ['ADMIN', 'MANAGEMENT'] },
  { to: '/admin/settings/godowns', label: 'Godowns', icon: Warehouse, roles: ['ADMIN', 'MANAGEMENT'] },
  { to: '/admin/settings/numbering', label: 'Document numbering', icon: Hash, roles: ['ADMIN'] },
  { to: '/admin/settings/opening', label: 'Opening balances', icon: Upload, roles: ['ADMIN'] },
  // A2: WM- links (CTL; the tab says when a company has no World Market) and collection owners.
  { to: '/admin/settings/world-market', label: 'World Market items', icon: Store, roles: ['ADMIN', 'MANAGEMENT'] },
  { to: '/admin/settings/owners', label: 'Collection owners', icon: UsersRound, roles: ['ADMIN', 'MANAGEMENT'] },
] as const;

/** Page frame shared by the Rules & settings screens; the MD only sees the company master. */
export function SettingsShell({ subtitle, children }: { subtitle: ReactNode; children: ReactNode }) {
  const { role } = useActor();
  const tabs = TABS.filter((t) => (t.roles as readonly string[]).includes(role));
  return (
    <div className="max-w-3xl">
      <PageHeader eyebrow="Supervisor" title="Rules & settings" subtitle={subtitle} />
      {tabs.length > 1 && (
        <nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1 scrollbar-none">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end
              className={({ isActive }) =>
                cx(
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset',
                  isActive ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-white text-slate-600 ring-slate-200 hover:text-slate-900',
                )
              }
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </NavLink>
          ))}
        </nav>
      )}
      {children}
    </div>
  );
}

/** ADMIN-only settings screens send the MD to the company master, which they may view. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { role } = useActor();
  return role === 'ADMIN' ? <>{children}</> : <Navigate to="/admin/settings/company" replace />;
}

export default function SettingsPage() {
  return (
    <AdminOnly>
      <RulesForm />
    </AdminOnly>
  );
}

function RulesForm() {
  const { data: settings } = useSettings();
  const actor = useActor();
  const [form, setForm] = useState<Record<Key, string>>({ creditWarnPct: '', overdueGraceDays: '', ewayThreshold: '', nearExpiryDays: '', changeFloat: '', poApprovalLimit: '' });
  useEffect(() => {
    if (settings)
      setForm({
        creditWarnPct: String(settings.creditWarnPct),
        overdueGraceDays: String(settings.overdueGraceDays),
        ewayThreshold: String(settings.ewayThreshold),
        nearExpiryDays: String(settings.nearExpiryDays),
        changeFloat: String(settings.changeFloat),
        poApprovalLimit: String(settings.poApprovalLimit),
      });
  }, [settings]);
  const save = useAction(() =>
    api.updateSettings(
      {
        creditWarnPct: Number(form.creditWarnPct),
        overdueGraceDays: Number(form.overdueGraceDays),
        ewayThreshold: Number(form.ewayThreshold),
        nearExpiryDays: Number(form.nearExpiryDays),
        changeFloat: Number(form.changeFloat),
        poApprovalLimit: Number(form.poApprovalLimit),
      },
      actor.id,
    ),
  );

  return (
    <SettingsShell subtitle="Changes apply immediately to every desk and are written to the audit log.">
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
    </SettingsShell>
  );
}
