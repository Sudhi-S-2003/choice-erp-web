// Customer groups (0.2.0 step 5-11, GROUPS.md section 3; "every piece of data has a home"): named sets of this book's customers
// that a notice or a statement goes to, kept beside Customers & dues. The list and one group are read with customer:read; the
// members and every write need customer:group_manage, statements email:notice_send (auth/deskAccess.ts).
// /billing/customer-groups: the list (by name, part by part; search and the shown filter in the address), "New group" (Alt+C).
// /billing/customer-groups/:id: one group: rename and describe (with the version it was opened at), deactivate (asked first,
// D2-50: it keeps its customers and reaches no one) or bring back, never deleted; "Send statements" of a finished month on an
// active group; and its members, newest first, searched by name or code on the server, part by part with "Load more". "Add
// customers" picks them from the server's customer search (as chips) and sends them in calls of 100, saying who was not added
// and why; "Add from the customer list's filters" (area, collection owner, customer type) adds every matching customer a page
// of 100 at a time, following the server's cursor, with a running total; "Take off" the ticked ones asks first (D2-50).
import { FileText, Filter, Power, PowerOff, UserPlus, UserX, UsersRound } from 'lucide-react';
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CUSTOMER_GROUP_LIMITS, CUSTOMER_TYPES, customerGroupRefusal, filtersBody, notAddedWords, type ApiCustomerGroup, type ApiCustomerGroupMember, type CustomerAddResult, type FromFiltersTotal, type GroupCustomerType } from '../../api/customerGroups';
import { emailRefusal, noticeGroupRefusal, type ApiStatementRun } from '../../api/email';
import { isApiError } from '../../api/errors';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadMore } from '../../components/LoadMore';
import { LoadFailed } from '../../components/messages';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { Badge, Button, Dialog, EmptyState, ErrorBox, MonthField, Notice, PageHeader, PageLoadingIndicator, ResultsRegion, Select, SkeletonForm, SkeletonTable, Table, TableScroll, TBody, TD, TextArea, TH, THead, TR } from '../../components/ui';
import { tableSpacer, VirtualList, type RowMeasure } from '../../components/VirtualList';
import { oneOf, withParam } from '../../domain/listParams';
import { UNASSIGNED } from '../../domain/owners';
import { useActor } from '../../hooks/useActor';
import { useCustomerSearch } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useCustomerGroup, useCustomerGroupActions, useCustomerGroupList, useCustomerGroupMembers } from '../../hooks/useCustomerGroups';
import { useEmailActions } from '../../hooks/useEmailActions';
import { sameMeasure, totalOfPages, useRows } from '../../hooks/useInfiniteKeyset';
import { useOwnerSearch } from '../../hooks/useOwners';
import { useKeys } from '../../keyboard/useKeys';
import { countOf, countText } from '../../lib/format';
import { newRequestId } from '../../lib/requestId';
import { useScrollRestore } from '../../lib/scrollRestore';
import { useSettledText } from '../../lib/settle';
import { addMonths, businessToday, formatInstant, monthOf, monthStart } from '../../lib/time';
import { confirmDelete, type DeleteRequest } from '../../store/confirm';
import { toast } from '../../store/toast';
import type { CustomerType } from '../../types';
import { Chip, ChipList } from '../admin/guides/AudiencePicker';
import { clearShowAndSearch, showChips } from '../admin/guides/showChips';
import { CUSTOMER_TYPE_LABEL } from './Customers';

const LIST_PATH = '/billing/customer-groups';
export const customerGroupPath = (id: string) => `${LIST_PATH}/${encodeURIComponent(id)}`;
const BACK = 'inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]';
const NO_ACCESS = <Notice tone="neutral">Your role cannot see customer groups. Ask the supervisor if you need it.</Notice>;
const GROUP_NOUN = ['group', 'groups'] as const;
const MEMBER_NOUN = ['customer', 'customers'] as const;
const groupKey = (g: ApiCustomerGroup) => g.id;
const memberKey = (m: ApiCustomerGroupMember) => m.customerId;
const membersWords = (g: Pick<ApiCustomerGroup, 'memberCount'>) => countOf(g.memberCount, 'customer', 'customers');
/** A refusal in words: the service's own for the codes of these routes, else the app's usual message. */
const refusalOf = (e: unknown) => customerGroupRefusal(e) ?? (e as Error);
const typeLabel = (t: string | null | undefined) => (t && t in CUSTOMER_TYPE_LABEL ? CUSTOMER_TYPE_LABEL[t as CustomerType] : t || null);

export default function CustomerGroups() {
  const actor = useActor();
  const canView = actor.can(DESK_ACCESS.customerGroupsView);
  const canManage = actor.can(DESK_ACCESS.customerGroupsManage);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const shown = oneOf(params, 'show', ['inactive', 'all'] as const) || 'active';
  const filters = useMemo(() => ({ q, status: shown === 'all' ? ('ALL' as const) : shown === 'inactive' ? ('INACTIVE' as const) : ('ACTIVE' as const) }), [q, shown]);
  const list = useCustomerGroupList(filters, 50, canView);
  const rows = useRows(list.data, groupKey);
  const total = totalOfPages(list.data);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useScrollRestore(!!list.data);
  const [creating, setCreating] = useState(false);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Group name…', label: 'Search the customer groups' }), [typed, set]);
  const chips = useMemo(() => showChips(shown, (v) => set('show', v)), [shown, set]);
  const clear = useCallback(() => setParams(clearShowAndSearch, { replace: true }), [setParams]);
  useKeys('Customer groups', [{ id: 'create', run: () => setCreating(true) }], canManage);
  const open = useCallback((id: string) => navigate(customerGroupPath(id)), [navigate]);
  if (!canView) return <div className="space-y-4"><PageHeader eyebrow="Collections" title="Customer groups" />{NO_ACCESS}</div>;
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Collections"
        title="Customer groups"
        subtitle="Named sets of this book's customers, chosen when a notice or the month's statements go out, so they reach a set of customers without listing each one. Groups are never deleted: deactivate one to stop it reaching anyone."
        actions={
          canManage && (
            <Button offline="pause" onClick={() => setCreating(true)}>
              <UsersRound className="h-4 w-4" aria-hidden="true" /> New group
            </Button>
          )
        }
      />
      <SearchFilterBar search={searchBox} chips={chips} onClear={clear} keysName="Customer groups" />
      <ResultsRegion>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the customer groups" />
        ) : !list.data ? (
          <SkeletonTable columns={3} rows={6} widths={[2, 1, 1]} label="Loading the customer groups…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={UsersRound} title={typed || shown !== 'active' ? 'No group matches' : 'No customer groups yet'} description={canManage ? 'Make one with New group, then add its customers.' : 'The supervisor makes them.'} />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Customer groups" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[640px]">
                <THead>
                  <TH>Group</TH>
                  <TH width="10rem">Customers</TH>
                  <TH width="8rem">Status</TH>
                </THead>
                <TBody ref={body}>
                  <VirtualList rows={rows} scrollRef={box} estimate={60} getKey={groupKey} spacer={tableSpacer(3)}>
                    {(g, measure) => <GroupRow key={g.id} group={g} onOpen={open} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={GROUP_NOUN} total={total} listRef={body} />
          </div>
        )}
      </ResultsRegion>
      {creating && <GroupDialog onClose={() => setCreating(false)} onSaved={(g) => navigate(customerGroupPath(g.id))} />}
    </div>
  );
}

const GroupRow = memo(
  function GroupRow({ group: g, onOpen, measure = {} }: { group: ApiCustomerGroup; onOpen: (id: string) => void; measure?: RowMeasure }) {
    return (
      <TR {...measure} onOpen={() => onOpen(g.id)} muted={!g.active} className="align-top" aria-label={g.name}>
        <TD className="min-w-[14rem]">
          <span className="break-words font-medium text-slate-900">{g.name}</span>
          {g.description && <span className="block break-words text-xs text-slate-600">{g.description}</span>}
        </TD>
        <TD nowrap className="text-sm text-slate-700">{membersWords(g)}</TD>
        <TD>{g.active ? <Badge tone="emerald" dot>Active</Badge> : <Badge>Inactive</Badge>}</TD>
      </TR>
    );
  },
  (a, b) => a.group === b.group && a.onOpen === b.onOpen && sameMeasure(a.measure, b.measure),
);

/** Trimmed, single spaces: as the service keeps a name. */
const cleanName = (v: string) => v.trim().replace(/\s+/g, ' ');

/** What keeps a group's name and description from saving, in words (the service's own limits). */
export function customerGroupProblem(f: { name: string; description: string }): string | null {
  const n = cleanName(f.name);
  if (n.length < CUSTOMER_GROUP_LIMITS.nameMin) return `Give the group a name of at least ${CUSTOMER_GROUP_LIMITS.nameMin} characters.`;
  if (n.length > CUSTOMER_GROUP_LIMITS.nameMax) return `The name is at most ${CUSTOMER_GROUP_LIMITS.nameMax} characters.`;
  if (!/[\p{L}\p{N}]/u.test(n)) return 'Give the group a name with a letter or a number.';
  if (f.description.trim().length > CUSTOMER_GROUP_LIMITS.description) return `The description is at most ${CUSTOMER_GROUP_LIMITS.description} characters.`;
  return null;
}

/** New group, or rename and describe one (with the version it was opened at). */
function GroupDialog({ group, onClose, onSaved }: { group?: ApiCustomerGroup; onClose: () => void; onSaved: (g: ApiCustomerGroup) => void }) {
  const actions = useCustomerGroupActions();
  const ids = useId();
  const [f, setF] = useState({ name: group?.name ?? '', description: group?.description ?? '' });
  const [tried, setTried] = useState(false);
  const problem = customerGroupProblem(f);
  const body = { name: cleanName(f.name), description: f.description.trim() };
  const save = useAppMutation(() => (group ? actions.patch(group.id, group.version, body) : actions.create(body)), {
    success: (g) => (group ? `${g.name} saved.` : `${g.name} made. Add its customers next.`),
    quietError: true,
    onSuccess: (g) => {
      onSaved(g);
      onClose();
    },
  });
  const submit = () => {
    setTried(true);
    if (!problem && !save.isPending) save.mutate();
  };
  return (
    <Dialog
      open
      size="md"
      title={group ? `Rename ${group.name}` : 'New customer group'}
      dirty={f.name !== (group?.name ?? '') || f.description !== (group?.description ?? '')}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            {group ? 'Save' : 'Make the group'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label htmlFor={`${ids}-name`} className="label">
            Name
          </label>
          <input id={`${ids}-name`} className="input" value={f.name} maxLength={CUSTOMER_GROUP_LIMITS.nameMax} data-autofocus onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Hotels on the coast road" />
        </div>
        <div>
          <label htmlFor={`${ids}-desc`} className="label">
            Description (optional)
          </label>
          <TextArea id={`${ids}-desc`} minRows={2} maxRows={6} maxLength={CUSTOMER_GROUP_LIMITS.description} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </div>
        {tried && problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={save.error}>{customerGroupRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- one group and its members

export function CustomerGroupPage() {
  const { id } = useParams();
  const actor = useActor();
  const canView = actor.can(DESK_ACCESS.customerGroupsView);
  const group = useCustomerGroup(canView ? id : undefined);
  const back = (
    <Link to={LIST_PATH} className={BACK}>
      Back to the customer groups
    </Link>
  );
  if (!canView) return <div className="space-y-4">{back}{NO_ACCESS}</div>;
  if (group.error && !group.data) {
    return (
      <div className="space-y-4">
        {back}
        {isApiError(group.error) && group.error.status === 404 ? <EmptyState icon={UsersRound} title="No such customer group" description="Pick it from the list." /> : <LoadFailed error={group.error} onRetry={group.refetch} what="this group" />}
      </div>
    );
  }
  if (!group.data) return <SkeletonForm fields={4} />;
  return (
    <div className="space-y-4">
      {back}
      <GroupHeader group={group.data} reload={() => void group.refetch()} />
      {actor.can(DESK_ACCESS.customerGroupMembers) ? <Members group={group.data} canManage={actor.can(DESK_ACCESS.customerGroupsManage)} /> : <Notice tone="neutral">Only someone who keeps customer groups sees who is in one.</Notice>}
    </div>
  );
}

/** The question before deactivating a group (D2-50): it is kept, with its customers, and reaches no one until brought back. */
export const customerGroupDeactivateWords = (g: Pick<ApiCustomerGroup, 'name' | 'memberCount'>): DeleteRequest => ({
  what: 'customer group',
  name: g.name,
  referenced: true,
  effect: `Notices and statements can no longer be sent to its ${membersWords(g)}. It keeps them, and can be brought back.`,
});

function GroupHeader({ group: g, reload }: { group: ApiCustomerGroup; reload: () => void }) {
  const actor = useActor();
  const canManage = actor.can(DESK_ACCESS.customerGroupsManage);
  const canStatements = actor.can(DESK_ACCESS.statementsSend);
  const actions = useCustomerGroupActions();
  const [renaming, setRenaming] = useState(false);
  const [statements, setStatements] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (g.active && !(await confirmDelete(customerGroupDeactivateWords(g)))) return;
    setBusy(true);
    try {
      await (g.active ? actions.deactivate(g.id, g.version) : actions.reactivate(g.id, g.version));
      toast.success(g.active ? `${g.name} is inactive.` : `${g.name} is active again.`);
    } catch (e) {
      toast.error(refusalOf(e), { prefix: g.active ? 'Not deactivated' : 'Not brought back' });
      if (isApiError(e) && e.code === 'VERSION_CONFLICT') reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        eyebrow="Customer group"
        title={g.name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            {g.active ? <Badge tone="emerald" dot>Active</Badge> : <Badge>Inactive</Badge>}
            <span>{membersWords(g)}</span>
            {g.description && <span className="break-words">{g.description}</span>}
            {g.updatedAt && <span className="text-xs text-slate-500">Changed {formatInstant(g.updatedAt)}{g.updatedByName ? ` by ${g.updatedByName}` : ''}</span>}
          </span>
        }
        actions={
          <>
            {canStatements && g.active && (
              <Button variant="secondary" offline="pause" onClick={() => setStatements(true)}>
                <FileText className="h-4 w-4" aria-hidden="true" /> Send statements
              </Button>
            )}
            {canManage && (
              <>
                <Button variant="secondary" offline="pause" onClick={() => setRenaming(true)}>
                  Rename
                </Button>
                <Button variant="ghost" offline="pause" busy={busy} busyLabel="Saving…" onClick={() => void toggle()}>
                  {g.active ? <PowerOff className="h-4 w-4" aria-hidden="true" /> : <Power className="h-4 w-4" aria-hidden="true" />} {g.active ? 'Deactivate' : 'Bring back'}
                </Button>
              </>
            )}
          </>
        }
      />
      {renaming && <GroupDialog group={g} onClose={() => setRenaming(false)} onSaved={() => undefined} />}
      {statements && <StatementsDialog group={g} onClose={() => setStatements(false)} />}
    </>
  );
}

/** The question before taking customers off a group (D2-50): "Remove", the customers themselves stay. */
export const customerMemberRemoveWords = (count: number, oneName: string | null, group: string): DeleteRequest => ({
  what: count === 1 ? 'customer' : 'customers',
  name: count === 1 && oneName ? oneName : countOf(count, 'customer'),
  referenced: false,
  verb: 'Remove',
  effect: `${count === 1 ? 'It stops' : 'They stop'} receiving what is sent to ${group}. The customer records stay as they are.`,
});

function Members({ group: g, canManage }: { group: ApiCustomerGroup; canManage: boolean }) {
  const actions = useCustomerGroupActions();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const filters = useMemo(() => ({ q }), [q]);
  const list = useCustomerGroupMembers(g.id, filters, CUSTOMER_GROUP_LIMITS.pageMax);
  const rows = useRows(list.data, memberKey);
  const total = totalOfPages(list.data);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useScrollRestore(!!list.data);
  const [adding, setAdding] = useState<'one' | 'filters' | null>(null);
  const [ticks, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Only the ticked customers the list shows count (a new search hides the others, and none is taken off unseen)
  const selected = useMemo(() => new Set(rows.map(memberKey).filter((id) => ticks.has(id))), [rows, ticks]);
  const [removing, setRemoving] = useState(false);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Customer name or code…', label: 'Search the customers in the group' }), [typed, set]);
  const toggle = useCallback((id: string, on: boolean) => setSelected((s) => {
    const n = new Set(s);
    if (on) n.add(id);
    else n.delete(id);
    return n;
  }), []);
  const allTicked = rows.length > 0 && rows.every((m) => selected.has(m.customerId));
  const removeSelected = async () => {
    const ids = [...selected];
    const one = ids.length === 1 ? (rows.find((m) => m.customerId === ids[0])?.name ?? null) : null;
    if (!ids.length || !(await confirmDelete(customerMemberRemoveWords(ids.length, one, g.name)))) return;
    setRemoving(true);
    try {
      const r = await actions.removeMembers(g.id, ids);
      toast.info(`${countOf(r.removed, 'customer')} taken off ${g.name}.`);
      setSelected(new Set());
    } catch (e) {
      toast.error(refusalOf(e), { prefix: 'Not taken off' });
    } finally {
      setRemoving(false);
    }
  };
  return (
    <section className="space-y-3" aria-labelledby="members-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="members-title" className="text-title-md font-semibold text-slate-900">
          Customers in the group
        </h2>
        {total && <span className="text-sm text-slate-600">{countText(total.total, total.capped)}</span>}
        {canManage && (
          <span className="ml-auto flex flex-wrap gap-2">
            {selected.size > 0 && (
              <Button variant="ghost" offline="pause" className="text-rose-700 hover:bg-rose-50" busy={removing} busyLabel="Taking off…" onClick={() => void removeSelected()}>
                <UserX className="h-4 w-4" aria-hidden="true" /> Take off {countOf(selected.size, 'customer')}
              </Button>
            )}
            <Button variant="secondary" offline="pause" onClick={() => setAdding('filters')}>
              <Filter className="h-4 w-4" aria-hidden="true" /> Add from the customer list's filters
            </Button>
            <Button offline="pause" onClick={() => setAdding('one')}>
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Add customers
            </Button>
          </span>
        )}
      </div>
      <SearchFilterBar onClear={() => set('q', '')} search={searchBox} keysName="Customers in the group" />
      <ResultsRegion>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the customers in the group" />
        ) : !list.data ? (
          <SkeletonTable columns={3} rows={6} widths={[2, 1.4, 1]} label="Loading the customers in the group…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={UsersRound} title={typed ? 'No customer matches' : 'No customers in the group yet'} description={canManage ? 'Add them one by one with Add customers, or many at once from the customer list’s filters.' : undefined} />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Customers in the group" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[640px]">
                <THead>
                  {canManage && (
                    <TH width="3rem">
                      <input type="checkbox" className="cursor-pointer" aria-label="Tick every customer shown" checked={allTicked} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map(memberKey)) : new Set())} />
                    </TH>
                  )}
                  <TH>Customer</TH>
                  <TH width="13rem">Added</TH>
                </THead>
                <TBody ref={body}>
                  <VirtualList rows={rows} scrollRef={box} estimate={56} getKey={memberKey} spacer={tableSpacer(canManage ? 3 : 2)}>
                    {(m, measure) => <MemberRow key={m.customerId} member={m} ticked={selected.has(m.customerId)} onTick={canManage ? toggle : undefined} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={MEMBER_NOUN} total={total} listRef={body} />
          </div>
        )}
      </ResultsRegion>
      {adding === 'one' && <AddCustomersDialog group={g} onClose={() => setAdding(null)} />}
      {adding === 'filters' && <FromFiltersDialog group={g} onClose={() => setAdding(null)} />}
    </section>
  );
}

const MemberRow = memo(
  function MemberRow({ member: m, ticked, onTick, measure = {} }: { member: ApiCustomerGroupMember; ticked: boolean; onTick?: (id: string, on: boolean) => void; measure?: RowMeasure }) {
    const line = [m.code, typeLabel(m.customerType), m.area].filter(Boolean).join(' · ');
    return (
      <TR {...measure} hover={false} className="align-top">
        {onTick && (
          <TD>
            <input type="checkbox" className="cursor-pointer" checked={ticked} onChange={(e) => onTick(m.customerId, e.target.checked)} aria-label={`Tick ${m.name}`} />
          </TD>
        )}
        <TD className="min-w-[12rem]">
          <span className="break-words font-medium text-slate-900">{m.name}</span>
          {m.active === false && (
            <Badge className="ml-2" tone="amber">
              Deactivated
            </Badge>
          )}
          {m.sisterCompany && (
            <Badge className="ml-2" tone="amber">
              Sister company
            </Badge>
          )}
          {m.hasEmail === false && <span className="ml-2 text-xs text-slate-600">no e-mail</span>}
          {line && <span className="block font-mono text-xs text-slate-500">{line}</span>}
        </TD>
        <TD className="text-xs text-slate-600">
          {formatInstant(m.addedAt)}
          {m.addedByName && <span className="block break-words">by {m.addedByName}</span>}
        </TD>
      </TR>
    );
  },
  (a, b) => a.member === b.member && a.ticked === b.ticked && a.onTick === b.onTick && sameMeasure(a.measure, b.measure),
);

/** What an add did, in one line: added, already in, and who was not added, by name, with the reason in words. */
export function customerAddedWords(r: Pick<CustomerAddResult, 'added' | 'already' | 'refused'>, names: ReadonlyMap<string, string>, group: string): { tone: 'success' | 'warning'; text: string } {
  const parts = [`${countOf(r.added, 'customer')} added to ${group}.`];
  if (r.already.length) parts.push(`${r.already.length.toLocaleString('en-IN')} ${r.already.length === 1 ? 'was' : 'were'} in it already.`);
  if (r.refused.length) parts.push(`Not added: ${r.refused.map((x) => `${names.get(x.customerId) ?? x.customerId} (${notAddedWords(x.reason)})`).join(', ')}.`);
  return { tone: r.refused.length ? 'warning' : 'success', text: parts.join(' ') };
}

interface PickedCustomer {
  id: string;
  name: string;
}

/** Customers searched on the server; choosing one adds a chip (the picker clears for the next). Ones already chosen are left out. */
function CustomerPicker({ id, chosen, onAdd }: { id: string; chosen: ReadonlySet<string>; onAdd: (c: PickedCustomer) => void }) {
  const [text, setText] = useState('');
  const search = useCustomerSearch(text);
  const rows = search.data?.rows;
  const options = useMemo<SelectOption[]>(() => (rows ?? []).filter((c) => !chosen.has(c.id)).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') })), [rows, chosen]);
  const byId = useMemo(() => new Map((rows ?? []).map((c) => [c.id, c.name])), [rows]);
  return (
    <SearchSelect
      id={id}
      value=""
      onChange={(v) => v && onAdd({ id: v, name: byId.get(v) ?? v })}
      options={options}
      onSearch={setText}
      loading={search.isFetching}
      search
      placeholder="Add a customer"
      searchPlaceholder="Name, code, phone or GSTIN"
      more={moreMatches(rows?.length ?? 0, search.data?.total, search.data?.capped)}
    />
  );
}

/** Customers one by one: picked on the server's customer search as chips, sent in calls of 100. */
function AddCustomersDialog({ group: g, onClose }: { group: ApiCustomerGroup; onClose: () => void }) {
  const actions = useCustomerGroupActions();
  const ids = useId();
  const [picked, setPicked] = useState<PickedCustomer[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  const chosen = useMemo(() => new Set(picked.map((c) => c.id)), [picked]);
  const add = useCallback((c: PickedCustomer) => setPicked((list) => (list.some((x) => x.id === c.id) ? list : [...list, c])), []);
  const remove = useCallback((id: string) => setPicked((list) => list.filter((c) => c.id !== id)), []);
  const save = useAppMutation(() => actions.addMembers(g.id, picked.map((c) => c.id)), {
    quietError: true,
    onSuccess: (r) => {
      const words = customerAddedWords(r, new Map(picked.map((c) => [c.id, c.name])), g.name);
      if (words.tone === 'warning') {
        // Kept open so the reasons can be read; the ones refused stay picked, the rest are cleared
        setSaid(words.text);
        const refused = new Set(r.refused.map((x) => x.customerId));
        setPicked((list) => list.filter((c) => refused.has(c.id)));
        return;
      }
      toast.success(words.text);
      onClose();
    },
  });
  return (
    <Dialog
      open
      size="lg"
      title={`Add customers to ${g.name}`}
      subtitle="Search by name, code, phone or GSTIN; each one you pick is added to the list below. Customers already in the group are left as they are."
      dirty={picked.length > 0 && !said}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            {said ? 'Close' : 'Cancel'}
          </Button>
          <Button disabled={!picked.length} busy={save.isPending} busyLabel="Adding…" onClick={() => save.mutate()}>
            Add {picked.length ? countOf(picked.length, 'customer') : 'customers'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label htmlFor={`${ids}-customer`} className="label">
          Customer
        </label>
        <CustomerPicker id={`${ids}-customer`} chosen={chosen} onAdd={add} />
        {picked.length > 0 ? <ChipList label="Customers to add" items={picked} render={(c) => <Chip key={c.id} id={c.id} label={c.name} onRemove={remove} />} /> : <p className="text-xs text-slate-500">No customer picked yet.</p>}
        {said && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
            {said}
          </p>
        )}
        {save.error && <ErrorBox error={save.error}>{customerGroupRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}

/** The running total of an add from the filters, in one line. */
export const fromFiltersWords = (t: Pick<FromFiltersTotal, 'added' | 'alreadyMembers' | 'scanned'>) =>
  `${t.added.toLocaleString('en-IN')} added · ${t.alreadyMembers.toLocaleString('en-IN')} already in it · ${t.scanned.toLocaleString('en-IN')} looked at`;

/** Every customer matching the customer list's filters, a page of 100 a call, following the server's cursor. */
function FromFiltersDialog({ group: g, onClose }: { group: ApiCustomerGroup; onClose: () => void }) {
  const actions = useCustomerGroupActions();
  const ids = useId();
  const [area, setArea] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [ownerName, setOwnerName] = useState<string | undefined>();
  const [ownerText, setOwnerText] = useState('');
  const [customerType, setCustomerType] = useState<GroupCustomerType | ''>('');
  const owners = useOwnerSearch(ownerText, true, 'active');
  const ownerOptions: SelectOption[] = [{ value: '', label: 'Any owner' }, ...(owners.data?.rows ?? []).map((o) => ({ value: o.id, label: o.name, hint: o.title ?? undefined })), { value: UNASSIGNED, label: 'Unassigned (no owner)' }];
  const [running, setRunning] = useState(false);
  const [total, setTotal] = useState<FromFiltersTotal | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const stopping = useRef(false);
  const filters = { area, ownerId, customerType };
  const noFilter = filtersBody(filters) === null;
  const start = async () => {
    if (noFilter || running) return;
    stopping.current = false;
    setRunning(true);
    setError(null);
    setTotal({ scanned: 0, added: 0, alreadyMembers: 0, memberCount: null, done: false });
    try {
      const t = await actions.addFromFilters(g.id, filters, setTotal, () => stopping.current);
      setTotal(t);
      toast.success(`${g.name}: ${fromFiltersWords(t)}.`);
    } catch (e) {
      setError(e as Error);
    } finally {
      setRunning(false);
    }
  };
  return (
    <Dialog
      open
      size="lg"
      title={`Add to ${g.name} from the customer list's filters`}
      subtitle="Every active customer matching all the filters you set is added, a page of 100 at a time. Customers already in the group are left as they are; the sister company's ledger is never added."
      dismissible={!running}
      onClose={onClose}
      footer={
        <>
          {running ? (
            <Button variant="secondary" onClick={() => (stopping.current = true)}>
              Stop after this page
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              {total ? 'Close' : 'Cancel'}
            </Button>
          )}
          <Button disabled={noFilter || running} busy={running} busyLabel="Adding…" onClick={() => void start()}>
            {total?.done ? 'Add again' : 'Add the matching customers'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={`${ids}-area`} className="label">
            Area
          </label>
          <input id={`${ids}-area`} className="input" value={area} maxLength={100} disabled={running} onChange={(e) => setArea(e.target.value)} placeholder="Any area" data-autofocus />
        </div>
        <div>
          <label htmlFor={`${ids}-owner`} className="label">
            Collection owner
          </label>
          <SearchSelect
            id={`${ids}-owner`}
            value={ownerId}
            onChange={(v) => {
              setOwnerId(v);
              setOwnerName(ownerOptions.find((o) => o.value === v)?.label);
            }}
            options={ownerOptions}
            onSearch={setOwnerText}
            loading={owners.isFetching}
            search
            placeholder="Any owner"
            searchPlaceholder="Owner name or Tally group"
            selectedLabel={ownerName}
            more={moreMatches(owners.data?.rows.length ?? 0, owners.data?.total, owners.data?.capped)}
            disabled={running}
          />
        </div>
        <div>
          <label htmlFor={`${ids}-type`} className="label">
            Customer type
          </label>
          <Select id={`${ids}-type`} value={customerType} onChange={(v) => setCustomerType(v as GroupCustomerType | '')} options={[{ value: '', label: 'Any type' }, ...CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABEL[t] }))]} disabled={running} />
        </div>
      </div>
      <div className="mt-3 space-y-2">
        {noFilter && <p className="text-xs text-slate-600">Choose an area, a collection owner or a customer type.</p>}
        {total && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800" role="status" aria-live="polite">
            {total.done ? 'Done: ' : running ? 'Adding… ' : 'Stopped: '}
            {fromFiltersWords(total)}
            {total.memberCount !== null ? `. The group has ${countOf(total.memberCount, 'customer')}.` : '.'}
          </p>
        )}
        {error && <ErrorBox error={error}>{customerGroupRefusal(error) ?? error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}

/** Last month, YYYY-MM, in the business zone: the newest month a statement can be for (the month still running is refused). */
export const lastMonthOf = (today: string) => monthOf(addMonths(monthStart(today), -1));

/** A statement run's answer, in one line: how many customers, e-mails to go and skipped (no address). */
export function statementRunWords(r: Pick<ApiStatementRun, 'noticeNo' | 'month' | 'matchingCustomerCount' | 'queued' | 'skipped' | 'countsCapped' | 'duplicate'>): string {
  const about = r.countsCapped ? 'about ' : '';
  const parts = [`${r.noticeNo}: statements for ${r.month} to ${about}${countOf(r.matchingCustomerCount, 'customer')}`, `${about}${countOf(r.queued, 'e-mail')} to go`];
  if (r.skipped) parts.push(`${about}${countOf(r.skipped, 'customer')} without an address skipped`);
  return `${r.duplicate ? 'Already sent: ' : ''}${parts.join(', ')}.`;
}

/** A newly made request id for one open dialog: the same id again answers the first run instead of sending twice. */
const requestIdOf = () => (typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : newRequestId('statements'));

/** Statements of a finished month to every active customer of the group (POST /notices/statements). */
function StatementsDialog({ group: g, onClose }: { group: ApiCustomerGroup; onClose: () => void }) {
  const email = useEmailActions();
  const latest = lastMonthOf(businessToday());
  const [month, setMonth] = useState(latest);
  const [clientRequestId] = useState(requestIdOf);
  const send = useAppMutation(() => email.sendStatements({ groupId: g.id, month, clientRequestId }), { quietError: true, success: (r) => statementRunWords(r) });
  const answer = send.data;
  return (
    <Dialog
      open
      size="md"
      title={`Send statements to ${g.name}`}
      subtitle={`The group has ${countOf(g.memberCount, 'customer')}. Each active one gets the statement of the month chosen, with its PDF. A customer without an e-mail address is skipped and counted. Sent statements cannot be called back.`}
      dismissible={!send.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={send.isPending}>
            {answer ? 'Close' : 'Cancel'}
          </Button>
          {!answer && (
            <Button busy={send.isPending} busyLabel="Sending…" onClick={() => send.mutate()}>
              <FileText className="h-4 w-4" aria-hidden="true" /> Send statements
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <span className="label">Month</span>
          <MonthField value={month} onChange={setMonth} max={latest} ariaLabel="Statement month" disabled={send.isPending || !!answer} />
          <p className="mt-1 text-xs text-slate-500">A finished month only: last month or one before it.</p>
        </div>
        {answer && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
            {statementRunWords(answer)} They are listed with the notices on the e-mail outbox.
          </p>
        )}
        {send.error && <ErrorBox error={send.error}>{noticeGroupRefusal(send.error) ?? emailRefusal(send.error) ?? send.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}
