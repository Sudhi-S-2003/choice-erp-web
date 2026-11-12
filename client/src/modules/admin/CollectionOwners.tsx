// A2: Rules & settings → Collection owners. The company's owners are its Tally Sundry Debtors sub-groups (display
// names tidied, the Tally group kept as the sync target). The supervisor links an owner to a person in Staff &
// roles, who then gets "My customers" in Customers & dues; assigning customers happens there (one or in bulk).
// The MD may view.
import { ArrowRight, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOwners, useUsers } from '../../hooks/useApi';
import { formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

export default function CollectionOwners() {
  const { data } = useOwners();
  const { data: users = [] } = useUsers();
  const actor = useActor();
  const canEdit = actor.can(DEMO_ACCESS.ownerStaffLink);
  const link = useAction(({ ownerId, userId }: { ownerId: string; userId: string | null }) => api.setOwnerStaff(ownerId, userId, actor.id));
  const owners = data?.owners ?? [];

  return (
    <SettingsShell subtitle="Who chases each customer's dues: the Tally Sundry Debtors sub-groups. Customers directly under Sundry Debtors are Unassigned.">
      <section className="card divide-y divide-slate-100">
        {owners.length === 0 && <p className="p-5 text-sm text-slate-500">This company's Tally has no Sundry Debtors sub-groups: every customer is Unassigned.</p>}
        {owners.map((o) => (
          <div key={o.id} className="grid gap-3 p-5 sm:grid-cols-[1fr_240px] sm:items-center">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                <UserRound className="h-4 w-4 text-slate-400" /> {o.name}
                {o.title && <Badge tone="slate">{o.title}</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                Tally group <span className="font-mono">{o.tallyGroup}</span> · {o.customerCount} customer(s) · outstanding {formatINR(o.totals.outstanding)}
                {o.totals.overdue > 0 && <span className="text-rose-700"> · overdue {formatINR(o.totals.overdue)}</span>}
              </div>
            </div>
            <label className="text-xs text-slate-500">
              <span className="mb-1 block">Staff member (gets “My customers”)</span>
              <select
                className="input min-h-[40px]"
                disabled={!canEdit || link.isPending}
                value={o.staffUserId ?? ''}
                onChange={(e) =>
                  link.mutate(
                    { ownerId: o.id, userId: e.target.value || null },
                    { onSuccess: (r) => toast.success(r.staffUserId ? `${o.name} linked to ${users.find((u) => u.id === r.staffUserId)?.fullName}.` : `${o.name} unlinked.`) },
                  )
                }
              >
                <option value="">Not linked</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ))}
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-5 text-sm">
            <span className="text-slate-600">
              <b>Unassigned:</b> {data.unassigned.customerCount} customer(s){data.unassigned.totals ? ` · outstanding ${formatINR(data.unassigned.totals.outstanding)}` : ''}
            </span>
            <Link to="/billing/customers?owner=UNASSIGNED" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
              {canEdit ? 'Assign in Customers & dues' : 'See them in Customers & dues'} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </section>
      <p className="mt-3 text-xs text-slate-500">An owner change moves the customer's ledger to another Tally group. The ERP records it now (audited); A5's sync applies it in Tally.</p>
    </SettingsShell>
  );
}
