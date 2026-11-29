// Help > Reader groups (web 0.1.0, contract section 9; blog:post_manage): the groups a guide for chosen readers can name.
// /admin/blogs/groups: the list (by name, part by part; search and the active filter in the address), "New group".
// /admin/blogs/groups/:id: one group: rename (with the version it was opened at: GROUP_CHANGED in words), deactivate or bring
// back with a reason (never deleted), and its members: searched by name on the server, the added-date range (the shared
// DateRangeField), part by part with "Load more" and rows virtualised when long; "Add people" picks many staff at once (searched
// on the server, as chips) and sends them in batches of 200; Remove takes one off at once, with Undo in the message.
// Renders: a member row is memoized on its row and measure; typing in the search re-renders the bar until it settles.
import { Power, PowerOff, UserPlus, UserX, UsersRound } from 'lucide-react';
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { guideRefusal, guidesUnavailable, memberName, type ApiMember, type ApiReaderGroup } from '../../../api/blogs';
import { isApiError } from '../../../api/errors';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import type { DateRange } from '../../../components/DateRangeField';
import { LoadMore } from '../../../components/LoadMore';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { clearShowAndSearch, showChips } from './showChips';
import { Badge, Button, Notice, Dialog, EmptyState, ErrorBox, PageHeader, PageLoadingIndicator, ResultsRegion, SkeletonForm, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { TextArea } from '../../../components/TextArea';
import { tableSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { oneOf, rangeParam, withParam, withRange } from '../../../domain/listParams';
import { useActor } from '../../../hooks/useActor';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useGroupMemberList, useReaderGroup, useReaderGroupActions, useReaderGroupList } from '../../../hooks/useGuides';
import { sameMeasure, totalOfPages, useRows } from '../../../hooks/useInfiniteKeyset';
import { useKeys } from '../../../keyboard/useKeys';
import { countOf, countText } from '../../../lib/format';
import { useScrollRestore } from '../../../lib/scrollRestore';
import { useSettledText } from '../../../lib/settle';
import { businessToday, formatInstant } from '../../../lib/time';
import { askReason } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { GuidesUnavailable, groupPath } from '../../help/guideParts';
import { Chip, ChipList, PeoplePicker } from './AudiencePicker';
import type { AudiencePerson } from './editorModel';

const BACK = 'inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]';
const NO_ACCESS = <Notice tone="neutral">Your role cannot keep reader groups. Ask the supervisor if you need it.</Notice>;
const GROUP_NOUN = ['group', 'groups'] as const;
const MEMBER_NOUN = ['member', 'members'] as const;
const groupId = (g: ApiReaderGroup) => g.id;
const memberId = (m: ApiMember) => m.userId;
export const GROUP_NAME = { min: 2, max: 80 } as const;

/** "1,000+ members" when the service stopped counting. */
const membersWords = (g: Pick<ApiReaderGroup, 'memberCount' | 'memberCountCapped'>) => (g.memberCount == null ? '' : countOf(g.memberCount, 'member', 'members', g.memberCountCapped === true));

export default function ReaderGroups() {
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const shown = oneOf(params, 'show', ['inactive', 'all'] as const) || 'active';
  const filters = useMemo(() => ({ q, ...(shown === 'all' ? {} : { active: shown === 'active' }) }), [q, shown]);
  const list = useReaderGroupList(filters, 50);
  const rows = useRows(list.data, groupId);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useScrollRestore(!!list.data);
  const [creating, setCreating] = useState(false);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Group name…', label: 'Search the reader groups' }), [typed, set]);
  const chips = useMemo(() => showChips(shown, (v) => set('show', v)), [shown, set]);
  const clear = useCallback(() => setParams(clearShowAndSearch, { replace: true }), [setParams]);
  useKeys('Reader groups', [{ id: 'create', run: () => setCreating(true) }], may);
  const open = useCallback((id: string) => navigate(groupPath(id)), [navigate]);
  if (!may) return <div className="space-y-4"><PageHeader eyebrow="Blog" title="Reader groups" />{NO_ACCESS}</div>;
  return (
    <div className="space-y-4">
      <Link to="/admin/blogs" className={BACK}>
        Back to the blog
      </Link>
      <PageHeader
        eyebrow="Blog"
        title="Reader groups"
        subtitle="Named sets of staff that a post for chosen readers can name, so a post reaches a team without listing each person. Groups are never deleted: deactivate one to stop it reaching anyone."
        actions={
          <Button offline="pause" onClick={() => setCreating(true)}>
            <UsersRound className="h-4 w-4" aria-hidden="true" /> New group
          </Button>
        }
      />
      <SearchFilterBar search={searchBox} chips={chips} onClear={clear} keysName="Reader groups" />
      <ResultsRegion>
        {list.error && !list.data ? (
          guidesUnavailable(list.error) ? <GuidesUnavailable /> : <LoadFailed error={list.error} onRetry={list.refetch} what="the reader groups" />
        ) : !list.data ? (
          <SkeletonTable columns={3} rows={6} widths={[2, 2.4, 1]} label="Loading the reader groups…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={UsersRound} title={typed || shown !== 'active' ? 'No group matches' : 'No reader groups yet'} description="Make one with New group, then add its people." />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Reader groups" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[720px]">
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
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={GROUP_NOUN} listRef={body} />
          </div>
        )}
      </ResultsRegion>
      {creating && <GroupDialog onClose={() => setCreating(false)} onSaved={(g) => navigate(groupPath(g.id))} />}
    </div>
  );
}

const GroupRow = memo(
  function GroupRow({ group: g, onOpen, measure = {} }: { group: ApiReaderGroup; onOpen: (id: string) => void; measure?: RowMeasure }) {
    return (
      <TR {...measure} onOpen={() => onOpen(g.id)} muted={!g.active} className="align-top" aria-label={g.name}>
        <TD className="min-w-[14rem]">
          <span className="break-words font-medium text-slate-900">{g.name}</span>
          {g.description && <span className="block break-words text-xs text-slate-600">{g.description}</span>}
        </TD>
        <TD nowrap className="text-sm text-slate-700">{membersWords(g) || '—'}</TD>
        <TD>{g.active ? <Badge tone="emerald" dot>Active</Badge> : <Badge>Inactive</Badge>}</TD>
      </TR>
    );
  },
  (a, b) => a.group === b.group && a.onOpen === b.onOpen && sameMeasure(a.measure, b.measure),
);

/** What keeps a group's name and description from saving, in words. */
export function groupProblem(f: { name: string; description: string }): string | null {
  const n = f.name.trim();
  if (n.length < GROUP_NAME.min) return `Give the group a name of at least ${GROUP_NAME.min} characters.`;
  if (n.length > GROUP_NAME.max) return `The name is at most ${GROUP_NAME.max} characters.`;
  if (f.description.length > 300) return 'The description is at most 300 characters.';
  return null;
}

/** New group, or rename one (with the version it was opened at). */
function GroupDialog({ group, onClose, onSaved }: { group?: ApiReaderGroup; onClose: () => void; onSaved: (g: ApiReaderGroup) => void }) {
  const actions = useReaderGroupActions();
  const ids = useId();
  const [f, setF] = useState({ name: group?.name ?? '', description: group?.description ?? '' });
  const [tried, setTried] = useState(false);
  const problem = groupProblem(f);
  const save = useAppMutation(
    () => (group ? actions.patch(group.id, group.version ?? 0, { name: f.name.trim(), description: f.description.trim() }) : actions.create({ name: f.name.trim(), description: f.description.trim() })),
    { success: (g) => (group ? `${g.name} saved.` : `${g.name} made. Add its people next.`), quietError: true, onSuccess: (g) => { onSaved(g); onClose(); } },
  );
  const submit = () => {
    setTried(true);
    if (!problem && !save.isPending) save.mutate();
  };
  return (
    <Dialog
      open
      size="md"
      title={group ? `Rename ${group.name}` : 'New reader group'}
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
          <input id={`${ids}-name`} className="input" value={f.name} maxLength={GROUP_NAME.max} data-autofocus onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Tally PC operators" />
        </div>
        <div>
          <label htmlFor={`${ids}-desc`} className="label">
            Description (optional)
          </label>
          <TextArea id={`${ids}-desc`} minRows={2} maxRows={6} maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </div>
        {tried && problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={save.error}>{guideRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- one group and its members

export function ReaderGroupPage() {
  const { id } = useParams();
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const group = useReaderGroup(may ? id : undefined);
  const back = (
    <Link to="/admin/blogs/groups" className={BACK}>
      Back to the reader groups
    </Link>
  );
  if (!may) return <div className="space-y-4">{back}{NO_ACCESS}</div>;
  if (group.error && !group.data) {
    return (
      <div className="space-y-4">
        {back}
        {guidesUnavailable(group.error) ? <GuidesUnavailable /> : isApiError(group.error) && group.error.status === 404 ? <EmptyState icon={UsersRound} title="No such reader group" description="Pick it from the list." /> : <LoadFailed error={group.error} onRetry={group.refetch} what="this group" />}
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

function GroupHeader({ group: g, reload }: { group: ApiReaderGroup; reload: () => void }) {
  const actions = useReaderGroupActions();
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    const reason = await askReason({
      title: g.active ? `Deactivate ${g.name}?` : `Bring back ${g.name}?`,
      message: g.active ? 'Posts that name it stop reaching its members (people named on a post themselves still read it). It keeps its members and can be brought back.' : 'Posts that name it reach its members again.',
      confirmLabel: g.active ? 'Deactivate' : 'Bring back',
      tone: g.active ? 'warning' : 'primary',
    });
    if (!reason) return;
    setBusy(true);
    try {
      await (g.active ? actions.deactivate(g.id, reason) : actions.reactivate(g.id, reason));
      toast.success(g.active ? `${g.name} is inactive.` : `${g.name} is active again.`);
    } catch (e) {
      toast.error(guideRefusal(e) ?? (e as Error));
      if (isApiError(e) && e.code === 'GROUP_CHANGED') reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        eyebrow="Reader group"
        title={g.name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            {g.active ? <Badge tone="emerald" dot>Active</Badge> : <Badge>Inactive</Badge>}
            {membersWords(g) && <span>{membersWords(g)}</span>}
            {g.description && <span className="break-words">{g.description}</span>}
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

function Members({ group: g }: { group: ApiReaderGroup }) {
  const actions = useReaderGroupActions();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const { from, to } = rangeParam(params);
  const filters = useMemo(() => ({ q, from, to }), [q, from, to]);
  const list = useGroupMemberList(g.id, filters, 100);
  const rows = useRows(list.data, memberId);
  const total = totalOfPages(list.data);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useScrollRestore(!!list.data);
  const [adding, setAdding] = useState(false);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const setRange = useCallback((r: DateRange) => setParams((p) => withRange(p, r), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Name…', label: 'Search the members' }), [typed, set]);
  const dates = useMemo(() => [{ id: 'added', label: 'Added', value: { from, to }, onChange: setRange, max: businessToday() }], [from, to, setRange]);
  const remove = useCallback(
    async (m: ApiMember) => {
      try {
        await actions.removeMembers(g.id, [m.userId]);
        toast.info(`${memberName(m)} taken off ${g.name}.`, {
          key: `member-${m.userId}`,
          action: { label: 'Undo', onSelect: () => void actions.addMembers(g.id, [m.userId]).then(() => toast.success(`${memberName(m)} is back in ${g.name}.`), (e: Error) => toast.error(guideRefusal(e) ?? e)) },
        });
      } catch (e) {
        toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not taken off' });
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
      <SearchFilterBar onClear={() => setParams((p) => { const q = new URLSearchParams(p); for (const k of ["q", "from", "to"]) q.delete(k); return q; }, { replace: true })} search={searchBox} dates={dates} keysName="Members" />
      <ResultsRegion>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the members" />
        ) : !list.data ? (
          <SkeletonTable columns={3} rows={6} widths={[2, 1.4, 1]} label="Loading the members…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={UsersRound} title={typed || from || to ? 'No member matches' : 'No members yet'} description="Add people with Add people: several at once." />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Members" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[640px]">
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
  function MemberRow({ member: m, onRemove, measure = {} }: { member: ApiMember; onRemove: (m: ApiMember) => void; measure?: RowMeasure }) {
    return (
      <TR {...measure} hover={false} className="align-top">
        <TD className="min-w-[12rem]">
          <span className="break-words font-medium text-slate-900">{memberName(m)}</span>
          {m.username && <span className="block font-mono text-xs text-slate-500">{m.username}</span>}
        </TD>
        <TD className="text-xs text-slate-600">
          {formatInstant(m.addedAt)}
          {m.addedByName && <span className="block break-words">by {m.addedByName}</span>}
        </TD>
        <TD>
          <Button size="sm" variant="ghost" offline="pause" className="text-rose-700 hover:bg-rose-50" onClick={() => onRemove(m)} aria-label={`Take ${memberName(m)} off the group`}>
            <UserX className="h-4 w-4" aria-hidden="true" /> Take off
          </Button>
        </TD>
      </TR>
    );
  },
  (a, b) => a.member === b.member && a.onRemove === b.onRemove && sameMeasure(a.measure, b.measure),
);

/** Many people at once: picked on the server's staff search as chips, sent in batches of 200. */
function AddPeopleDialog({ group: g, onClose }: { group: ApiReaderGroup; onClose: () => void }) {
  const actions = useReaderGroupActions();
  const ids = useId();
  const [people, setPeople] = useState<AudiencePerson[]>([]);
  const chosen = useMemo(() => new Set(people.map((p) => p.id)), [people]);
  const add = useCallback((p: AudiencePerson) => setPeople((list) => (list.some((x) => x.id === p.id) ? list : [...list, p])), []);
  const remove = useCallback((id: string) => setPeople((list) => list.filter((p) => p.id !== id)), []);
  const save = useAppMutation(() => actions.addMembers(g.id, people.map((p) => p.id)), {
    quietError: true,
    onSuccess: (r) => {
      const names = new Map(people.map((p) => [p.id, p.name]));
      const added = people.length - r.refused.length;
      if (r.refused.length) toast.warning(`${countOf(added, 'person', 'people')} added. Not added (no longer active, or unknown): ${r.refused.map((id) => names.get(id) ?? id).join(', ')}.`);
      else toast.success(`${countOf(added, 'person', 'people')} added to ${g.name}.`);
      onClose();
    },
  });
  return (
    <Dialog
      open
      size="lg"
      title={`Add people to ${g.name}`}
      subtitle="Search by name; each one you pick is added to the list below. People already in the group are left as they are."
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
        {save.error && <ErrorBox error={save.error}>{guideRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}
