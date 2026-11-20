// A2: Rules & settings → Collection owners. The company's owners are its Tally Sundry Debtors sub-groups (display
// names tidied, the Tally group kept as the sync target). The supervisor links an owner to a person in Staff &
// roles, who then gets "My customers" in Customers & dues; assigning customers happens there (one or in bulk).
// The MD may view.
import { ArrowRight, Loader2, UserRound } from 'lucide-react';
import { useId, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { LoadFailed } from '../../components/messages';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, SkeletonTable } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOwners, useStaffDirectory } from '../../hooks/useApi';
import { countOf, formatINR } from '../../lib/format';
import { useAdminActions } from '../../hooks/useAdminActions';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

export default function CollectionOwners() {
  const admin = useAdminActions();
  const { data, error, isLoading, refetch } = useOwners();
  const users = useStaffDirectory();
  const actor = useActor();
  const canEdit = actor.can(DESK_ACCESS.ownerStaffLink);
  // Assigning customers is its own route (PUT /customers/owner), held apart from linking an owner to a person
  const canAssign = actor.can(DESK_ACCESS.ownerAssign);
  const link = useAction(({ ownerId, userId }: { ownerId: string; userId: string | null }) => admin.setOwnerStaff(ownerId, userId, actor.id));
  const owners = data?.owners ?? [];
  // One list for every owner's picker: "Not linked" first, then each person (the username is searched too)
  const fieldId = useId();
  const staffOptions = useMemo<SelectOption[]>(() => [{ value: '', label: 'Not linked' }, ...users.map((u) => ({ value: u.id, label: u.fullName, hint: u.username }))], [users]);

  return (
    <SettingsShell subtitle="Who chases each customer's dues: the Tally Sundry Debtors sub-groups. Customers directly under Sundry Debtors are Unassigned.">
      {error && !data && <LoadFailed error={error} onRetry={refetch} what="the collection owners" />}
      {isLoading && <SkeletonTable columns={2} rows={4} widths={[2, 1]} tableOnly label="Loading the collection owners…" />}
      {data && (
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
                  Tally group <span className="font-mono">{o.tallyGroup}</span> · {countOf(o.customerCount, 'customer')} · outstanding {formatINR(o.totals.outstanding)}
                  {o.totals.overdue > 0 && <span className="text-rose-700"> · overdue {formatINR(o.totals.overdue)}</span>}
                </div>
              </div>
              {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
              {canEdit ? (
                <div className="text-xs text-slate-500">
                  <label htmlFor={`${fieldId}-${o.id}`} className="mb-1 flex items-center justify-between gap-2">
                    Staff member (gets “My customers”)
                    {link.isPending && link.variables?.ownerId === o.id && (
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-600" role="status">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Saving…
                      </span>
                    )}
                  </label>
                  <SearchSelect
                    id={`${fieldId}-${o.id}`}
                    className="min-h-[40px]"
                    busy={link.isPending}
                    value={o.staffUserId ?? ''}
                    options={staffOptions}
                    // A person linked but not in this book's active staff list still shows by name
                    selectedLabel={o.staff?.fullName}
                    onChange={(v) =>
                      link.mutate(
                        { ownerId: o.id, userId: v || null },
                        { onSuccess: (r) => toast.success(r.staffUserId ? `${o.name} linked to ${users.find((u) => u.id === r.staffUserId)?.fullName ?? o.staff?.fullName ?? 'the chosen person'}.` : `${o.name} unlinked.`) },
                      )
                    }
                  />
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  <span className="mb-1 block">Staff member (gets “My customers”)</span>
                  <span className="text-sm font-medium text-slate-800">{o.staff?.fullName ?? 'Not linked'}</span>
                </div>
              )}
            </div>
          ))}
          {data && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 text-sm">
              <span className="text-slate-600">
                <b>Unassigned:</b> {countOf(data.unassigned.customerCount, 'customer')}{data.unassigned.totals ? ` · outstanding ${formatINR(data.unassigned.totals.outstanding)}` : ''}
              </span>
              <Link to="/billing/customers?owner=UNASSIGNED" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                {canAssign ? 'Assign in Customers & dues' : 'See them in Customers & dues'} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </section>
      )}
      <p className="mt-3 text-xs text-slate-500">An owner change moves the customer's ledger to another Tally group. The ERP records it now (audited); A5's sync applies it in Tally.</p>
    </SettingsShell>
  );
}
