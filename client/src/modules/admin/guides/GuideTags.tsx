// Help > Tags (/admin/blogs/tags; web 0.1.0, contract section 12, blog:post_manage): every tag by name, part by part (search
// and the active filter in the address), each with the published and draft guides that carry it (counted by the service for the
// rows on screen). New tag, rename (the version it was opened at: TAG_CHANGED in words), deactivate or bring back with a reason
// (a tag stays on its guides, hidden from pickers and filters), and merge into another tag, confirmed with how many guides move.
// Blog redesign (13 Dec 2026, a UI refactor: the same reads and writes): a table that fits from 768 px (the status beside the
// name) with each tag's actions in one row menu, and a card per tag under 768 px; nothing scrolls sideways. "Back to the posts"
// as on the other blog pages.
// Renders: rows are memoized on their row and measure; typing in the search re-renders the bar until it settles.
import { GitMerge, MoreHorizontal, Pencil, Power, PowerOff, Tag, Tags } from 'lucide-react';
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { guideRefusal, guidesUnavailable, TAG_NAME, tagName, type ApiTag } from '../../../api/blogs';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadMore } from '../../../components/LoadMore';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { clearShowAndSearch, showChips } from './showChips';
import { SearchSelect, type SelectOption } from '../../../components/SearchSelect';
import { Badge, Button, Notice, Dialog, EmptyState, ErrorBox, Menu, OFFLINE_PAUSED_TITLE, PageHeader, PageLoadingIndicator, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, confirm, type MenuItem } from '../../../components/ui';
import { blockSpacer, tableSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { oneOf, withParam } from '../../../domain/listParams';
import { useActor } from '../../../hooks/useActor';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useManagedTagList, useManagedTagSearch, useTagActions } from '../../../hooks/useGuides';
import { sameMeasure, useRows } from '../../../hooks/useInfiniteKeyset';
import { useKeys } from '../../../keyboard/useKeys';
import { countOf, listCount } from '../../../lib/format';
import { useScrollRestore } from '../../../lib/scrollRestore';
import { useSettledText } from '../../../lib/settle';
import { askNote, askReason } from '../../../store/noteDialog';
import { useWritesPaused } from '../../../store/network';
import { toast } from '../../../store/toast';
import { BackToPosts, GuidesUnavailable } from '../../help/guideParts';

const NOUN = ['tag', 'tags'] as const;
const tagId = (t: ApiTag) => t.id;

/** How many guides a merge moves (the counts the service gave for the row). */
export const guidesOnTag = (t: Pick<ApiTag, 'published' | 'other'>) => (t.published ?? 0) + (t.other ?? 0);

/** What is wrong with a tag name, in words; null when it may go. */
export function tagNameProblem(typed: string): string | null {
  const n = tagName(typed);
  if (n.length < TAG_NAME.min) return `A tag has at least ${TAG_NAME.min} characters.`;
  if (n.length > TAG_NAME.max) return `A tag has at most ${TAG_NAME.max} characters.`;
  return null;
}

export default function GuideTags() {
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const actions = useTagActions();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const q = useSettledText(typed.trim(), 300);
  const shown = oneOf(params, 'show', ['inactive', 'all'] as const) || 'active';
  const filters = useMemo(() => ({ q, ...(shown === 'all' ? {} : { active: shown === 'active' }) }), [q, shown]);
  const list = useManagedTagList(filters, 50);
  const rows = useRows(list.data, tagId);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const cards = useRef<HTMLUListElement>(null);
  const asTable = useMediaQuery('(min-width: 768px)');
  useScrollRestore(!!list.data);
  const [merging, setMerging] = useState<ApiTag | null>(null);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Tag name…', label: 'Search the tags' }), [typed, set]);
  const chips = useMemo(() => showChips(shown, (v) => set('show', v)), [shown, set]);
  const clear = useCallback(() => setParams(clearShowAndSearch, { replace: true }), [setParams]);

  const askName = async (title: string, initial = ''): Promise<string | null> => {
    for (;;) {
      const name = await askNote({ title, label: 'Name', initial, placeholder: 'Tally connector', confirmLabel: 'Save' });
      if (name === null) return null;
      const why = tagNameProblem(name);
      if (!why) return tagName(name);
      toast.warning(why);
      initial = name;
    }
  };
  const create = async () => {
    const name = await askName('New tag');
    if (!name) return;
    try {
      const t = await actions.create(name);
      toast.success(`Tag ${t.name} made.`);
    } catch (e) {
      toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not made' });
    }
  };
  const rename = useCallback(
    async (t: ApiTag) => {
      const name = await askName(`Rename ${t.name}`, t.name);
      if (!name || name === t.name) return;
      try {
        await actions.rename(t.id, t.version ?? 0, name);
        toast.success(`Renamed to ${name}. Its address follows the new name.`);
      } catch (e) {
        toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not renamed' });
      }
    },
    [actions],
  );
  const toggle = useCallback(
    async (t: ApiTag) => {
      const active = t.active !== false;
      const reason = await askReason({
        title: active ? `Deactivate ${t.name}?` : `Bring back ${t.name}?`,
        message: active ? 'It stays on its posts, but readers can no longer filter by it and writers cannot add it.' : 'Readers can filter by it again and writers can add it.',
        confirmLabel: active ? 'Deactivate' : 'Bring back',
        tone: active ? 'warning' : 'primary',
      });
      if (!reason) return;
      try {
        await (active ? actions.deactivate(t.id, reason) : actions.reactivate(t.id, reason));
        toast.success(active ? `${t.name} is inactive.` : `${t.name} is active again.`);
      } catch (e) {
        toast.error(guideRefusal(e) ?? (e as Error));
      }
    },
    [actions],
  );
  useKeys('Tags', [{ id: 'create', run: () => void create() }], may);

  if (!may) return <div className="space-y-4"><PageHeader eyebrow="Blog" title="Tags" /><Notice tone="neutral">Your role cannot keep the tags. Ask the supervisor if you need it.</Notice></div>;
  return (
    <div className="space-y-4">
      <BackToPosts />
      <PageHeader
        eyebrow="Blog"
        title="Tags"
        subtitle="The words readers filter posts by. One tag per idea: rename it, or merge a duplicate into the tag to keep, and every post follows. Tags are never deleted."
        actions={
          <Button offline="pause" onClick={() => void create()}>
            <Tag className="h-4 w-4" aria-hidden="true" /> New tag
          </Button>
        }
      />
      <SearchFilterBar search={searchBox} chips={chips} onClear={clear} keysName="Tags" />
      <ResultsRegion>
        {list.error && !list.data ? (
          guidesUnavailable(list.error) ? <GuidesUnavailable /> : <LoadFailed error={list.error} onRetry={list.refetch} what="the tags" />
        ) : !list.data ? (
          <SkeletonTable columns={asTable ? 3 : 1} rows={6} widths={asTable ? [3, 1.4, 0.3] : [1]} label="Loading the tags…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={Tags} title={typed || shown !== 'active' ? 'No tag matches' : 'No tags yet'} description="Make one with New tag, or from the post editor." />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            {asTable ? (
              <TableScroll label="Tags" stickyFirst floatingHeader className="card" scrollRef={box}>
                <Table className="min-w-[36rem]">
                  <THead>
                    <TH>Tag</TH>
                    <TH width="13rem">Posts</TH>
                    <TH width="3.5rem">
                      <span className="sr-only">Actions</span>
                    </TH>
                  </THead>
                  <TBody ref={body}>
                    <VirtualList rows={rows} scrollRef={box} estimate={56} getKey={tagId} spacer={tableSpacer(3)}>
                      {(t, measure) => <TagRow key={t.id} tag={t} onRename={rename} onToggle={toggle} onMerge={setMerging} measure={measure} />}
                    </VirtualList>
                  </TBody>
                </Table>
              </TableScroll>
            ) : (
              <div ref={box}>
                <ul ref={cards} aria-label="Tags">
                  <VirtualList rows={rows} scrollRef={box} estimate={96} getKey={tagId} spacer={blockSpacer}>
                    {(t, measure) => <TagCard key={t.id} tag={t} onRename={rename} onToggle={toggle} onMerge={setMerging} measure={measure} />}
                  </VirtualList>
                </ul>
              </div>
            )}
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} listRef={asTable ? body : cards} />
          </div>
        )}
      </ResultsRegion>
      {merging && <MergeDialog tag={merging} onClose={() => setMerging(null)} />}
    </div>
  );
}

interface TagRowProps {
  tag: ApiTag;
  onRename: (t: ApiTag) => void;
  onToggle: (t: ApiTag) => void;
  onMerge: (t: ApiTag) => void;
  measure?: RowMeasure;
}

/** The tag's state: merged, active or inactive. */
function TagState({ tag: t }: { tag: ApiTag }) {
  return t.mergedInto ? <Badge>Merged</Badge> : t.active !== false ? <Badge tone="emerald" dot>Active</Badge> : <Badge>Inactive</Badge>;
}

export const postsWords = (t: Pick<ApiTag, 'published' | 'other' | 'capped'>) => `${listCount(t.published ?? 0)} published · ${listCount(t.other ?? 0)} not published`;

/** Rename, deactivate or bring back, and merge, in one menu; a merged tag has none. */
function TagMenu({ tag: t, onRename, onToggle, onMerge }: Omit<TagRowProps, 'measure'>) {
  const paused = useWritesPaused();
  if (t.mergedInto) return null;
  const active = t.active !== false;
  // offline on a desktop screen, as the buttons these replaced (offline="pause")
  const off = paused ? { disabled: true, reason: OFFLINE_PAUSED_TITLE } : {};
  const items: MenuItem[] = [
    { key: 'rename', label: 'Rename', icon: <Pencil className="h-4 w-4" aria-hidden="true" />, onSelect: () => onRename(t), ...off },
    active
      ? { key: 'off', label: 'Deactivate', hint: 'It stays on its posts', icon: <PowerOff className="h-4 w-4" aria-hidden="true" />, onSelect: () => onToggle(t), ...off }
      : { key: 'on', label: 'Bring back', icon: <Power className="h-4 w-4" aria-hidden="true" />, onSelect: () => onToggle(t), ...off },
    { key: 'merge', label: 'Merge into…', hint: 'Move its posts to the tag to keep', icon: <GitMerge className="h-4 w-4" aria-hidden="true" />, onSelect: () => onMerge(t), ...off },
  ];
  return (
    <Menu
      label={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
      ariaLabel={`Actions for the tag ${t.name}`}
      items={items}
      width="w-64"
      buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
    />
  );
}

const sameRow = (a: TagRowProps, b: TagRowProps) => a.tag === b.tag && a.onRename === b.onRename && a.onToggle === b.onToggle && a.onMerge === b.onMerge && sameMeasure(a.measure, b.measure);

const TagRow = memo(function TagRow({ tag: t, onRename, onToggle, onMerge, measure = {} }: TagRowProps) {
  return (
    <TR {...measure} hover={false} muted={t.active === false} className="align-top">
      <TD className="min-w-[12rem]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words font-medium text-slate-900">{t.name}</span>
          <TagState tag={t} />
        </div>
        <span className="block font-mono text-xs text-slate-500">?tag={t.slug}</span>
      </TD>
      <TD className="text-xs text-slate-700">{postsWords(t)}</TD>
      <TD className="!px-2">
        <div className="flex justify-end">
          <TagMenu tag={t} onRename={onRename} onToggle={onToggle} onMerge={onMerge} />
        </div>
      </TD>
    </TR>
  );
}, sameRow);

const TagCard = memo(function TagCard({ tag: t, onRename, onToggle, onMerge, measure = {} }: TagRowProps) {
  return (
    <li {...measure} className="pb-2">
      <div className={`card flex items-start justify-between gap-2 p-4 ${t.active === false ? 'text-slate-500' : ''}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words font-semibold text-slate-900">{t.name}</span>
            <TagState tag={t} />
          </div>
          <div className="mt-1 text-xs text-slate-600">{postsWords(t)}</div>
          <div className="font-mono text-xs text-slate-500 [overflow-wrap:anywhere]">?tag={t.slug}</div>
        </div>
        <div className="-mr-2 -mt-2 shrink-0">
          <TagMenu tag={t} onRename={onRename} onToggle={onToggle} onMerge={onMerge} />
        </div>
      </div>
    </li>
  );
}, sameRow);

/** Merge a duplicate into the tag to keep: its guides move (duplicates ignored), its old address opens the kept tag. */
function MergeDialog({ tag, onClose }: { tag: ApiTag; onClose: () => void }) {
  const actions = useTagActions();
  const ids = useId();
  const [text, setText] = useState('');
  const [into, setInto] = useState<ApiTag | null>(null);
  const search = useManagedTagSearch(text);
  const items = search.data?.items;
  const options = useMemo<SelectOption[]>(() => (items ?? []).filter((t) => t.id !== tag.id).map((t) => ({ value: t.id, label: t.name })), [items, tag.id]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const moved = guidesOnTag(tag);
  const merge = async () => {
    if (!into) return;
    const ok = await confirm({
      title: `Merge ${tag.name} into ${into.name}?`,
      message: `${countOf(moved, 'post')} ${moved === 1 ? 'moves' : 'move'} to ${into.name} (a post that has both keeps one). ${tag.name} becomes inactive, and links to it open ${into.name}. This cannot be undone.`,
      confirmLabel: 'Merge',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setProblem(null);
    try {
      await actions.merge(tag.id, into.id, tag.version ?? 0);
      toast.success(`${tag.name} merged into ${into.name}.`);
      onClose();
    } catch (e) {
      setProblem(guideRefusal(e) ?? (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      size="md"
      title={`Merge ${tag.name}`}
      subtitle={`${countOf(moved, 'post')} carry it now.`}
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!into} busy={busy} busyLabel="Merging…" onClick={() => void merge()}>
            Merge
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label htmlFor={`${ids}-into`} className="label">
          The tag to keep
        </label>
        <SearchSelect
          id={`${ids}-into`}
          value={into?.id ?? ''}
          onChange={(v) => setInto(items?.find((t) => t.id === v) ?? null)}
          options={options}
          onSearch={setText}
          loading={search.isFetching}
          search
          placeholder="Choose the tag"
          searchPlaceholder="Type 2 letters or more"
          selectedLabel={into?.name}
          autoFocus
        />
        {problem && <ErrorBox>{problem}</ErrorBox>}
      </div>
    </Dialog>
  );
}
