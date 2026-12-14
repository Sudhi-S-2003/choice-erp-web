// Staff groups (0.2.0 part 3, GROUPS.md section 3; "every piece of data has a home"): named sets of staff used wherever people are
// chosen (who reads a guide, who receives a notification), kept beside Staff and Roles behind staff:group_manage (auth/access.ts).
// /admin/staff-groups: the list (by name, part by part; search and the shown filter in the address), "New group" (Alt+C).
// /admin/staff-groups/:id: one group: rename and describe (with the version it was opened at), deactivate (asked first, D2-50:
// it keeps its members and reaches no one) or bring back, never deleted; and its members, newest first, searched by name or
// sign-in code on the server, part by part with "Load more" and rows virtualised when long. "Add people" picks many staff at
// once from the server's staff search (as chips) and sends them in calls of 100; Take off asks first (D2-50) and offers Undo.
import { Power, PowerOff, UserPlus, UserX, UsersRound } from 'lucide-react';
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { isApiError } from '../../api/errors';
import { STAFF_GROUP_LIMITS, staffGroupRefusal, type ApiStaffGroup, type ApiStaffGroupMember } from '../../api/staffGroups';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { LoadMore } from '../../components/LoadMore';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { TextArea } from '../../components/TextArea';
import { Badge, Button, Dialog, EmptyState, ErrorBox, Notice, PageHeader, PageLoadingIndicator, ResultsRegion, SkeletonForm, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { tableSpacer, VirtualList, type RowMeasure } from '../../components/VirtualList';
import { oneOf, withParam } from '../../domain/listParams';
import { useAppMutation } from '../../hooks/useAppMutation';
import { sameMeasure, totalOfPages, useRows } from '../../hooks/useInfiniteKeyset';
import { useStaffGroup, useStaffGroupActions, useStaffGroupList, useStaffGroupMembers } from '../../hooks/useStaffGroups';
import { useKeys } from '../../keyboard/useKeys';
import { countOf, countText } from '../../lib/format';
import { useScrollRestore } from '../../lib/scrollRestore';
import { useSettledText } from '../../lib/settle';
import { formatInstant } from '../../lib/time';
import { confirmDelete, type DeleteRequest } from '../../store/confirm';
import { toast } from '../../store/toast';
import { Chip, ChipList, PeoplePicker } from './guides/AudiencePicker';
import type { AudiencePerson } from './guides/editorModel';
import { clearShowAndSearch, showChips } from './guides/showChips';

const LIST_PATH = '/admin/staff-groups';
export const staffGroupPath = (id: string) => `${LIST_PATH}/${encodeURIComponent(id)}`;
const BACK = 'inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]';
const NO_ACCESS = <Notice tone="neutral">Your role cannot keep staff groups. Ask the supervisor if you need it.</Notice>;
const GROUP_NOUN = ['group', 'groups'] as const;
const MEMBER_NOUN = ['member', 'members'] as const;
const groupId = (g: ApiStaffGroup) => g.id;
const memberId = (m: ApiStaffGroupMember) => m.userId;
const membersWords = (g: Pick<ApiStaffGroup, 'memberCount'>) => countOf(g.memberCount, 'member', 'members');
/** A refusal in words: the service's own for the codes of these routes, else the app's usual message. */
const refusalOf = (e: unknown) => staffGroupRefusal(e) ?? (e as Error);

export function StaffGroupsPage() {
  const may = useAllows();
  const canManage = may(ACCESS.staffGroupsManage);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const shown = oneOf(params, 'show', ['inactive', 'all'] as const) || 'active';
  const filters = useMemo(() => ({ q, status: shown === 'all' ? ('ALL' as const) : shown === 'inactive' ? ('INACTIVE' as const) : ('ACTIVE' as const) }), [q, shown]);
  const list = useStaffGroupList(filters, 50);
  const rows = useRows(list.data, groupId);
  const total = totalOfPages(list.data);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useScrollRestore(!!list.data);
  const [creating, setCreating] = useState(false);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Group name…', label: 'Search the staff groups' }), [typed, set]);
  const chips = useMemo(() => showChips(shown, (v) => set('show', v)), [shown, set]);
  const clear = useCallback(() => setParams(clearShowAndSearch, { replace: true }), [setParams]);
  useKeys('Staff groups', [{ id: 'create', run: () => setCreating(true) }], canManage);
  const open = useCallback((id: string) => navigate(staffGroupPath(id)), [navigate]);
  if (!canManage) return <div className="space-y-4"><PageHeader eyebrow="Supervisor" title="Staff groups" />{NO_ACCESS}</div>;
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="Staff groups"
        subtitle="Named sets of staff, chosen wherever people are chosen, so a guide or a notification reaches a team without listing each person. Groups are never deleted: deactivate one to stop it reaching anyone."
        actions={
          <Button offline="pause" onClick={() => setCreating(true)}>
            <UsersRound className="h-4 w-4" aria-hidden="true" /> New group
          </Button>
        }
      />
      <SearchFilterBar search={searchBox} chips={chips} onClear={clear} keysName="Staff groups" />
      <ResultsRegion>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the staff groups" />
        ) : !list.data ? (
          <SkeletonTable columns={3} rows={6} widths={[2, 1, 1]} label="Loading the staff groups…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={UsersRound} title={typed || shown !== 'active' ? 'No group matches' : 'No staff groups yet'} description="Make one with New group, then add its people." />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Staff groups" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[640px]">
                <THead>
                  <TH>Group</TH>
                  <TH width="10rem">Members</TH>
                  <TH width="8rem">Status</TH>
                </THead>
                <TBody ref={body}>
                  <VirtualList rows={rows} scrollRef={box} estimate={60} getKey={groupId} spacer={tableSpacer(3)}>
                    {(g, measure) => <GroupRow key={g.id} group={g} onOpen={open} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={GROUP_NOUN} total={total} listRef={body} />
          </div>
        )}
      </ResultsRegion>
      {creating && <GroupDialog onClose={() => setCreating(false)} onSaved={(g) => navigate(staffGroupPath(g.id))} />}
    </div>
  );
}

const GroupRow = memo(
  function GroupRow({ group: g, onOpen, measure = {} }: { group: ApiStaffGroup; onOpen: (id: string) => void; measure?: RowMeasure }) {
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
export const cleanGroupName = (v: string) => v.trim().replace(/\s+/g, ' ');

/** What keeps a group's name and description from saving, in words (the service's own limits). */
export function staffGroupProblem(f: { name: string; description: string }): string | null {
  const n = cleanGroupName(f.name);
  if (n.length < STAFF_GROUP_LIMITS.nameMin) return `Give the group a name of at least ${STAFF_GROUP_LIMITS.nameMin} characters.`;
  if (n.length > STAFF_GROUP_LIMITS.nameMax) return `The name is at most ${STAFF_GROUP_LIMITS.nameMax} characters.`;
  if (!/[\p{L}\p{N}]/u.test(n)) return 'Give the group a name with a letter or a number.';
  if (f.description.trim().length > STAFF_GROUP_LIMITS.description) return `The description is at most ${STAFF_GROUP_LIMITS.description} characters.`;
  return null;
}

/** New group, or rename and describe one (with the version it was opened at). */
function GroupDialog({ group, onClose, onSaved }: { group?: ApiStaffGroup; onClose: () => void; onSaved: (g: ApiStaffGroup) => void }) {
  const actions = useStaffGroupActions();
  const ids = useId();
  const [f, setF] = useState({ name: group?.name ?? '', description: group?.description ?? '' });
  const [tried, setTried] = useState(false);
  const problem = staffGroupProblem(f);
  const body = { name: cleanGroupName(f.name), description: f.description.trim() };
  const save = useAppMutation(() => (group ? actions.patch(group.id, group.version, body) : actions.create(body)), {
    success: (g) => (group ? `${g.name} saved.` : `${g.name} made. Add its people next.`),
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
      title={group ? `Rename ${group.name}` : 'New staff group'}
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
          <input id={`${ids}-name`} className="input" value={f.name} maxLength={STAFF_GROUP_LIMITS.nameMax} data-autofocus onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Tally PC operators" />
        </div>
        <div>
          <label htmlFor={`${ids}-desc`} className="label">
            Description (optional)
          </label>
          <TextArea id={`${ids}-desc`} minRows={2} maxRows={6} maxLength={STAFF_GROUP_LIMITS.description} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </div>
        {tried && problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={save.error}>{staffGroupRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- one group and its members

export function StaffGroupPage() {
  const { id } = useParams();
  const may = useAllows();
  const canManage = may(ACCESS.staffGroupsManage);
  const group = useStaffGroup(canManage ? id : undefined);
  const back = (
    <Link to={LIST_PATH} className={BACK}>
      Back to the staff groups
    </Link>
  );
  if (!canManage) return <div className="space-y-4">{back}{NO_ACCESS}</div>;
  if (group.error && !group.data) {
    return (
      <div className="space-y-4">
        {back}
        {isApiError(group.error) && group.error.status === 404 ? <EmptyState icon={UsersRound} title="No such staff group" description="Pick it from the list." /> : <LoadFailed error={group.error} onRetry={group.refetch} what="this group" />}
      </div>
    );
  }
  if (!group.data) return <SkeletonForm fields={4} />;
  return (
    <div className="space-y-4">
      {back}
      <GroupHeader group={group.data} reload={() => void group.refetch()} />
      <Members group={group.data} />
    </div>
  );
}

/** The question before deactivating a group (D2-50): it is kept, with its members, and reaches no one until brought back. */
export const groupDeactivateWords = (g: Pick<ApiStaffGroup, 'name' | 'memberCount'>): DeleteRequest => ({
  what: 'staff group',
  name: g.name,
  referenced: true,
  effect: `Guides and notifications that name it stop reaching its ${membersWords(g)}. It keeps them, and can be brought back.`,
});

function GroupHeader({ group: g, reload }: { group: ApiStaffGroup; reload: () => void }) {
  const actions = useStaffGroupActions();
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (g.active && !(await confirmDelete(groupDeactivateWords(g)))) return;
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
        eyebrow="Staff group"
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
            <Button variant="secondary" offline="pause" onClick={() => setRenaming(true)}>
              Rename
            </Button>
            <Button variant="ghost" offline="pause" busy={busy} busyLabel="Saving…" onClick={() => void toggle()}>
              {g.active ? <PowerOff className="h-4 w-4" aria-hidden="true" /> : <Power className="h-4 w-4" aria-hidden="true" />} {g.active ? 'Deactivate' : 'Bring back'}
            </Button>
          </>
        }
      />
      {renaming && <GroupDialog group={g} onClose={() => setRenaming(false)} onSaved={() => undefined} />}
    </>
  );
}

/** The question before taking a member off a staff group (D2-50): "Remove", their account stays. */
export const staffMemberRemoveWords = (person: string, group: string): DeleteRequest => ({
  what: 'member',
  name: person,
  referenced: false,
  verb: 'Remove',
  effect: `They stop receiving what is sent to ${group}. Their account stays, and Undo puts them back.`,
});

function Members({ group: g }: { group: ApiStaffGroup }) {
  const actions = useStaffGroupActions();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const filters = useMemo(() => ({ q }), [q]);
  const list = useStaffGroupMembers(g.id, filters, STAFF_GROUP_LIMITS.pageMax);
  const rows = useRows(list.data, memberId);
  const total = totalOfPages(list.data);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useScrollRestore(!!list.data);
  const [adding, setAdding] = useState(false);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Name or user name…', label: 'Search the members' }), [typed, set]);
  const remove = useCallback(
    async (m: ApiStaffGroupMember) => {
      // Asked first (D2-50), with the Undo toast kept after: taking someone off a group removes no person or account
      if (!(await confirmDelete(staffMemberRemoveWords(m.fullName, g.name)))) return;
      try {
        await actions.removeMembers(g.id, [m.userId]);
        toast.info(`${m.fullName} taken off ${g.name}.`, {
          key: `staff-member-${m.userId}`,
          action: { label: 'Undo', onSelect: () => void actions.addMembers(g.id, [m.userId]).then(() => toast.success(`${m.fullName} is back in ${g.name}.`), (e: Error) => toast.error(refusalOf(e))) },
        });
      } catch (e) {
        toast.error(refusalOf(e), { prefix: 'Not taken off' });
      }
    },
    [actions, g.id, g.name],
  );
  return (
    <section className="space-y-3" aria-labelledby="members-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="members-title" className="text-title-md font-semibold text-slate-900">
          Members
        </h2>
        {total && <span className="text-sm text-slate-600">{countText(total.total, total.capped)}</span>}
        <Button className="ml-auto" offline="pause" onClick={() => setAdding(true)}>
          <UserPlus className="h-4 w-4" aria-hidden="true" /> Add people
        </Button>
      </div>
      <SearchFilterBar onClear={() => set('q', '')} search={searchBox} keysName="Members" />
      <ResultsRegion>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the members" />
        ) : !list.data ? (
          <SkeletonTable columns={3} rows={6} widths={[2, 1.4, 1]} label="Loading the members…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={UsersRound} title={typed ? 'No member matches' : 'No members yet'} description="Add people with Add people: several at once." />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Members" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[600px]">
                <THead>
                  <TH>Person</TH>
                  <TH width="13rem">Added</TH>
                  <TH width="8rem">
                    <span className="sr-only">Take off</span>
                  </TH>
                </THead>
                <TBody ref={body}>
                  <VirtualList rows={rows} scrollRef={box} estimate={56} getKey={memberId} spacer={tableSpacer(3)}>
                    {(m, measure) => <MemberRow key={m.userId} member={m} onRemove={remove} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={MEMBER_NOUN} total={total} listRef={body} />
          </div>
        )}
      </ResultsRegion>
      {adding && <AddPeopleDialog group={g} onClose={() => setAdding(false)} />}
    </section>
  );
}

const MemberRow = memo(
  function MemberRow({ member: m, onRemove, measure = {} }: { member: ApiStaffGroupMember; onRemove: (m: ApiStaffGroupMember) => void; measure?: RowMeasure }) {
    return (
      <TR {...measure} hover={false} className="align-top">
        <TD className="min-w-[12rem]">
          <span className="break-words font-medium text-slate-900">{m.fullName}</span>
          {m.isActive === false && (
            <Badge className="ml-2" tone="amber">
              Account disabled
            </Badge>
          )}
          {m.username && <span className="block font-mono text-xs text-slate-500">{m.username}</span>}
        </TD>
        <TD className="text-xs text-slate-600">
          {formatInstant(m.addedAt)}
          {m.addedByName && <span className="block break-words">by {m.addedByName}</span>}
        </TD>
        <TD>
          <Button size="sm" variant="ghost" offline="pause" className="text-rose-700 hover:bg-rose-50" onClick={() => onRemove(m)} aria-label={`Take ${m.fullName} off the group`}>
            <UserX className="h-4 w-4" aria-hidden="true" /> Take off
          </Button>
        </TD>
      </TR>
    );
  },
  (a, b) => a.member === b.member && a.onRemove === b.onRemove && sameMeasure(a.measure, b.measure),
);

/** What an add did, in one line: added, already in, and who was refused (no longer active, or unknown). */
export function addedWords(r: { added: number; already: string[]; refused: { userId: string }[] }, names: ReadonlyMap<string, string>, group: string): { tone: 'success' | 'warning'; text: string } {
  const parts = [`${countOf(r.added, 'person', 'people')} added to ${group}.`];
  if (r.already.length) parts.push(`${r.already.length.toLocaleString('en-IN')} ${r.already.length === 1 ? 'was' : 'were'} in it already.`);
  if (r.refused.length) parts.push(`Not added (account disabled, or no such person): ${r.refused.map((x) => names.get(x.userId) ?? x.userId).join(', ')}.`);
  return { tone: r.refused.length ? 'warning' : 'success', text: parts.join(' ') };
}

/** Many people at once: picked on the server's staff search as chips, sent in calls of 100. */
function AddPeopleDialog({ group: g, onClose }: { group: ApiStaffGroup; onClose: () => void }) {
  const actions = useStaffGroupActions();
  const ids = useId();
  const [people, setPeople] = useState<AudiencePerson[]>([]);
  const chosen = useMemo(() => new Set(people.map((p) => p.id)), [people]);
  const add = useCallback((p: AudiencePerson) => setPeople((list) => (list.some((x) => x.id === p.id) ? list : [...list, p])), []);
  const remove = useCallback((id: string) => setPeople((list) => list.filter((p) => p.id !== id)), []);
  const save = useAppMutation(() => actions.addMembers(g.id, people.map((p) => p.id)), {
    quietError: true,
    onSuccess: (r) => {
      const said = addedWords(r, new Map(people.map((p) => [p.id, p.name])), g.name);
      if (said.tone === 'warning') toast.warning(said.text);
      else toast.success(said.text);
      onClose();
    },
  });
  return (
    <Dialog
      open
      size="lg"
      title={`Add people to ${g.name}`}
      subtitle="Search by name or user name; each one you pick is added to the list below. People already in the group are left as they are."
      dirty={people.length > 0}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button disabled={!people.length} busy={save.isPending} busyLabel="Adding…" onClick={() => save.mutate()}>
            Add {people.length ? countOf(people.length, 'person', 'people') : 'people'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label htmlFor={`${ids}-people`} className="label">
          Person
        </label>
        <PeoplePicker id={`${ids}-people`} chosen={chosen} onAdd={add} />
        {people.length > 0 ? <ChipList label="People to add" items={people} render={(p) => <Chip key={p.id} id={p.id} label={p.name} onRemove={remove} />} /> : <p className="text-xs text-slate-500">No one picked yet.</p>}
        {save.error && <ErrorBox error={save.error}>{staffGroupRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}
