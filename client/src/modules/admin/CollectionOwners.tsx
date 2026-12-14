// A2: Rules & settings → Collection owners. The company's owners are its Tally Sundry Debtors sub-groups (display
// names tidied, the Tally group kept as the sync target). The supervisor links an owner to a person in Staff &
// roles, who then gets "My customers" in Customers & dues; assigning customers happens there (one or in bulk).
// The MD may view. 0.1.0 (M1): paged and searched on the server; an owner is added, changed, deactivated with a reason (no
// active customer left) and brought back here, never deleted. Renaming one never changes its Tally group.
import { ArrowRight, Loader2, Pencil, Plus, Power, RotateCcw, UserRound } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, ButtonKey, Field, Dialog, ErrorBox, ResultsRegion, SkeletonTable } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { StaffPicker } from '../../components/StaffPicker';
import { useNamesById } from '../../hooks/useNames';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useOwnerActions, useOwnerPage, type OwnerRow } from '../../hooks/useOwners';
import { flag, text, useListFilters } from '../../hooks/useListFilters';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { countOf, formatINR } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { useAdminActions } from '../../hooks/useAdminActions';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

export default function CollectionOwners() {
  const admin = useAdminActions();
  const master = useOwnerActions();
  // The search and "Show deactivated" in the address (27 Nov 2026: both were lost on refresh and Back)
  const f = useListFilters({ q: text(), all: flag('all') });
  const search = f.values.q;
  const showAll = f.values.all;
  const settled = useSettled(search.trim());
  const pages = usePageState(`${settled}|${showAll}`);
  const { data, error, isLoading, isFetching, refetch } = useOwnerPage({ page: pages.page, limit: pages.pageSize, search: settled, includeInactive: showAll });
  const actor = useActor();
  const canLink = actor.can(DESK_ACCESS.ownerStaffLink);
  const canManage = actor.can(DESK_ACCESS.ownerManage);
  // Assigning customers is its own route (PUT /customers/owner), held apart from linking an owner to a person
  const canAssign = actor.can(DESK_ACCESS.ownerAssign);
  const link = useAction(({ ownerId, userId }: { ownerId: string; userId: string | null }) => admin.setOwnerStaff(ownerId, userId, actor.id));
  // 409 OWNER_IN_USE says how many active customers it still has
  const status = useAppMutation((v: { owner: OwnerRow; reason: string }) => (v.owner.active ? master.deactivate(v.owner.id, v.reason) : master.reactivate(v.owner.id, v.reason)), {
    success: (o) => (o.active ? `${o.name} is in use again.` : `${o.name} is deactivated.`),
  });
  const [editing, setEditing] = useState<OwnerRow | 'new' | null>(null);
  useKeys('Collection owners', canManage ? [{ id: 'create', run: () => setEditing('new') }] : []);
  const owners = data?.rows ?? [];
  // One list for every owner's picker: "Not linked" first, then each person (the username is searched too)
  const fieldId = useId();
  // The people linked, named by id (0.2.0 B2): the picker itself searches the staff on the server (StaffPicker)
  const linked = useNamesById('users', owners.map((o) => o.staffUserId ?? ''));
  const NOT_LINKED: SelectOption[] = [{ value: '', label: 'Not linked' }];

  const onStatus = async (o: OwnerRow) => {
    const reason = await askReason(
      o.active
        ? { title: `Deactivate ${o.name}?`, message: 'It leaves the owner lists and pickers. Its active customers must belong to another owner first. You can bring it back later.', confirmLabel: 'Deactivate', tone: 'danger' }
        : { title: `Bring ${o.name} back?`, message: 'Customers can be assigned to it again.', confirmLabel: 'Bring back', tone: 'primary' },
    );
    if (reason) status.mutate({ owner: o, reason });
  };

  return (
    <SettingsShell subtitle="Who chases each customer's dues: the Tally Sundry Debtors sub-groups. Customers directly under Sundry Debtors are Unassigned.">
      <SearchFilterBar
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Name or Tally group', label: 'Search the collection owners' }}
        toggles={[{ id: 'all', label: 'Show deactivated', value: showAll, onChange: (v) => f.set('all', v) }]}
        count={{ total: data?.total, capped: data?.capped, noun: ['owner', 'owners'], loading: isLoading }}
        onClear={f.clear}
        keysName="Collection owners"
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add an owner <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />
      <ResultsRegion aria-busy={isFetching || undefined} className="mt-3">
        {error && !data && <LoadFailed error={error} onRetry={refetch} what="the collection owners" />}
        {isLoading && <SkeletonTable columns={2} rows={4} widths={[2, 1]} tableOnly label="Loading the collection owners…" />}
        {data && (
          <section className="card divide-y divide-slate-100">
            {owners.length === 0 && (
              <FilteredEmpty
                compact
                filtered={!!settled}
                noun="owners"
                onClear={f.clear}
                empty={{ icon: UserRound, title: 'No collection owner yet', description: 'Every customer is Unassigned until an owner is added and customers are given to it.' }}
              />
            )}
            {owners.map((o) => (
              <div key={o.id} className={`grid gap-3 p-5 sm:grid-cols-[1fr_240px_auto] sm:items-center ${o.active ? '' : 'opacity-75'}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                    <UserRound className="h-4 w-4 text-slate-400" /> {o.name}
                    {o.title && <Badge tone="slate">{o.title}</Badge>}
                    {!o.active && <Badge tone="rose">Deactivated</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Tally group <span className="font-mono">{o.tallyGroup}</span> · {countOf(o.customerCount, 'customer')} · outstanding {formatINR(o.totals.outstanding)}
                    {o.totals.overdue > 0 && <span className="text-rose-700"> · overdue {formatINR(o.totals.overdue)}</span>}
                  </div>
                  {!o.active && (
                    <div className="mt-0.5 text-xs text-slate-600">
                      Since {o.deactivatedAt ? formatInstant(o.deactivatedAt) : ''}
                      {o.deactivateReason ? `: ${o.deactivateReason}` : ''}
                    </div>
                  )}
                </div>
                {/* The label sits beside the field, not around it: a click in the open list must not reach the field again.
                    An inactive owner takes no new person, only an unlink */}
                {canLink && (o.active || o.staffUserId) ? (
                  <div className="text-xs text-slate-500">
                    <label htmlFor={`${fieldId}-${o.id}`} className="mb-1 flex items-center justify-between gap-2">
                      Staff member (gets “My customers”)
                      {link.isPending && link.variables?.ownerId === o.id && (
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-600" role="status">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Saving…
                        </span>
                      )}
                    </label>
                    {o.active ? (
                      // Searched on the server (this book's active staff); a person linked but no longer active still shows by name
                      <StaffPicker
                        id={`${fieldId}-${o.id}`}
                        className="min-h-[40px]"
                        value={o.staffUserId ?? ''}
                        none="Not linked"
                        name={o.staff?.fullName ?? linked.get(o.staffUserId ?? '')?.fullName}
                        disabled={link.isPending}
                        onChange={(v) => link.mutate({ ownerId: o.id, userId: v || null }, { onSuccess: (r) => toast.success(r.staffUserId ? `${o.name} is linked.` : `${o.name} unlinked.`) })}
                      />
                    ) : (
                      // A deactivated owner can only be unlinked
                      <SearchSelect
                        id={`${fieldId}-${o.id}`}
                        className="min-h-[40px]"
                        busy={link.isPending}
                        value={o.staffUserId ?? ''}
                        options={o.staffUserId ? [...NOT_LINKED, { value: o.staffUserId, label: o.staff?.fullName ?? linked.get(o.staffUserId)?.fullName ?? 'The linked person' }] : NOT_LINKED}
                        onChange={(v) => link.mutate({ ownerId: o.id, userId: v || null }, { onSuccess: () => toast.success(`${o.name} unlinked.`) })}
                      />
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">
                    <span className="mb-1 block">Staff member (gets “My customers”)</span>
                    <span className="text-sm font-medium text-slate-800">{o.staff?.fullName ?? 'Not linked'}</span>
                  </div>
                )}
                {canManage && (
                  <div className="flex flex-wrap gap-1 sm:justify-end">
                    <Button size="sm" variant="ghost" offline="pause" onClick={() => setEditing(o)}>
                      <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {o.name}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      offline="pause"
                      className={o.active ? 'text-rose-700' : undefined}
                      busy={status.isPending && status.variables?.owner.id === o.id}
                      busyLabel="Saving…"
                      onClick={() => void onStatus(o)}
                    >
                      {o.active ? <Power className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />} {o.active ? 'Deactivate' : 'Bring back'}
                      <span className="sr-only"> {o.name}</span>
                    </Button>
                  </div>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 text-sm">
              <span className="text-slate-600">
                <b>Unassigned:</b> {countOf(data.unassigned.customerCount, 'customer')}
                {data.unassigned.totals ? ` · outstanding ${formatINR(data.unassigned.totals.outstanding)}` : ''}
              </span>
              <Link to="/billing/customers?owner=UNASSIGNED" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                {canAssign ? 'Assign in Customers & dues' : 'See them in Customers & dues'} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>
        )}
        {data && <Pagination page={pages.page} pageSize={pages.pageSize} total={data.total} more={data.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="owners" loading={isFetching} />}
      </ResultsRegion>
      <p className="mt-3 text-xs text-slate-500">An owner change moves the customer's ledger to another Tally group. The ERP records it now (audited); the next Tally sync applies it.</p>
      {editing && <OwnerDialog owner={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </SettingsShell>
  );
}

function OwnerDialog({ owner, onClose }: { owner: OwnerRow | null; onClose: () => void }) {
  const [name, setName] = useState(owner?.name ?? '');
  const [title, setTitle] = useState(owner?.title ?? '');
  const [group, setGroup] = useState(owner?.tallyGroup ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const master = useOwnerActions();
  const clean = { name: name.trim(), title: title.trim(), tallyGroup: group.trim() };
  const changed = {
    ...(clean.name !== (owner?.name ?? '') && { name: clean.name }),
    ...(clean.title !== (owner?.title ?? '') && { title: clean.title }),
    ...(clean.tallyGroup !== (owner?.tallyGroup ?? '') && { tallyGroup: clean.tallyGroup }),
  };
  const dirty = Object.keys(changed).length > 0;
  const groupMoves = !!owner && changed.tallyGroup !== undefined && clean.tallyGroup.toUpperCase() !== owner.tallyGroup.toUpperCase();
  const save = useAppMutation(() => (owner ? master.update(owner.id, changed) : master.create(clean)), { quietError: true });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (owner && !dirty) return onClose();
    if (clean.name.length < 2) return setProblem('Give the owner a name of at least 2 letters.');
    if (owner && !clean.tallyGroup) return setProblem('Give the Tally group its customers’ ledgers sit under.');
    setProblem(null);
    save.mutate(undefined, {
      onSuccess: (o) => {
        toast.success(owner ? `${o.name} saved.` : `${o.name} added, Tally group ${o.tallyGroup}.`);
        onClose();
      },
    });
  };
  useKeys('Collection owner', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      onClose={onClose}
      dirty={dirty}
      dismissible={!save.isPending}
      title={owner ? `Change ${owner.name}` : 'Add a collection owner'}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="owner-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            {owner ? 'Save' : 'Add'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="owner-form" noValidate onSubmit={submit} className="grid gap-4">
        <Field label="Name">
          <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="off" data-autofocus />
        </Field>
        <Field label="Title (optional)" hint="Shown after the name, as Field collections.">
          <input className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Tally group" hint={owner ? 'Renaming the owner never changes this.' : 'The Sundry Debtors sub-group its customers sit under. Left empty: the name in capitals.'}>
          <input className="input font-mono" value={group} maxLength={100} onChange={(e) => setGroup(e.target.value)} autoComplete="off" />
        </Field>
        {groupMoves && (
          <p role="status" className="rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
            {owner.customerCount > 0 ? `${countOf(owner.customerCount, 'customer')} of this owner ${owner.customerCount === 1 ? 'moves' : 'move'} to this Tally group at the next Tally sync.` : 'Its customers sit under this Tally group from now on.'}
          </p>
        )}
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <ErrorBox error={save.error} />
      </form>
    </Dialog>
  );
}
