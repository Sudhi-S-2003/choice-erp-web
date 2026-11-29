// Help > Tags (/admin/blogs/tags; web 0.1.0, contract section 12, blog:post_manage): every tag by name, part by part (search
// and the active filter in the address), each with the published and draft guides that carry it (counted by the service for the
// rows on screen). New tag, rename (the version it was opened at: TAG_CHANGED in words), deactivate or bring back with a reason
// (a tag stays on its guides, hidden from pickers and filters), and merge into another tag, confirmed with how many guides move.
// Renders: rows are memoized on their row and measure; typing in the search re-renders the bar until it settles.
import { GitMerge, Power, PowerOff, Tag, Tags } from 'lucide-react';
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { guideRefusal, guidesUnavailable, TAG_NAME, tagName, type ApiTag } from '../../../api/blogs';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadMore } from '../../../components/LoadMore';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { clearShowAndSearch, showChips } from './showChips';
import { SearchSelect, type SelectOption } from '../../../components/SearchSelect';
import { Badge, Button, Notice, Dialog, EmptyState, ErrorBox, PageHeader, PageLoadingIndicator, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, confirm } from '../../../components/ui';
import { tableSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { oneOf, withParam } from '../../../domain/listParams';
import { useActor } from '../../../hooks/useActor';
import { useManagedTagList, useManagedTagSearch, useTagActions } from '../../../hooks/useGuides';
import { sameMeasure, useRows } from '../../../hooks/useInfiniteKeyset';
import { useKeys } from '../../../keyboard/useKeys';
import { countOf, countText } from '../../../lib/format';
import { useScrollRestore } from '../../../lib/scrollRestore';
import { useSettledText } from '../../../lib/settle';
import { askNote, askReason } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { GuidesUnavailable } from '../../help/guideParts';

const BACK = 'inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]';
const NOUN = ['tag', 'tags'] as const;
const tagId = (t: ApiTag) => t.id;

/** How many guides a merge moves (the counts the service gave for the row). */
export const guidesOnTag = (t: Pick<ApiTag, 'publishedCount' | 'draftCount'>) => (t.publishedCount ?? 0) + (t.draftCount ?? 0);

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
      <Link to="/admin/blogs" className={BACK}>
        Back to the blog
      </Link>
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
          <SkeletonTable columns={4} rows={6} widths={[2, 1, 1, 2]} label="Loading the tags…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={Tags} title={typed || shown !== 'active' ? 'No tag matches' : 'No tags yet'} description="Make one with New tag, or from the post editor." />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={list.isFetching && !list.isFetchingNextPage && !list.isLoading} />
            <TableScroll label="Tags" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[820px]">
                <THead>
                  <TH>Tag</TH>
                  <TH width="10rem">Posts</TH>
                  <TH width="8rem">Status</TH>
                  <TH width="20rem">
                    <span className="sr-only">Actions</span>
                  </TH>
                </THead>
                <TBody ref={body}>
                  <VirtualList rows={rows} scrollRef={box} estimate={56} getKey={tagId} spacer={tableSpacer(4)}>
                    {(t, measure) => <TagRow key={t.id} tag={t} onRename={rename} onToggle={toggle} onMerge={setMerging} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} listRef={body} />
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

const TagRow = memo(
  function TagRow({ tag: t, onRename, onToggle, onMerge, measure = {} }: TagRowProps) {
    const active = t.active !== false;
    return (
      <TR {...measure} hover={false} muted={!active} className="align-top">
        <TD className="min-w-[12rem]">
          <span className="break-words font-medium text-slate-900">{t.name}</span>
          <span className="block font-mono text-xs text-slate-500">?tag={t.slug}</span>
        </TD>
        <TD className="text-xs text-slate-700">
          {countText(t.publishedCount ?? 0)} published · {countText(t.draftCount ?? 0)} draft
        </TD>
        <TD>{t.mergedInto ? <Badge>Merged</Badge> : active ? <Badge tone="emerald" dot>Active</Badge> : <Badge>Inactive</Badge>}</TD>
        <TD>
          {!t.mergedInto && (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" offline="pause" onClick={() => onRename(t)}>
                Rename
              </Button>
              <Button size="sm" variant="ghost" offline="pause" onClick={() => onToggle(t)}>
                {active ? <PowerOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Power className="h-3.5 w-3.5" aria-hidden="true" />} {active ? 'Deactivate' : 'Bring back'}
              </Button>
              <Button size="sm" variant="ghost" offline="pause" onClick={() => onMerge(t)}>
                <GitMerge className="h-3.5 w-3.5" aria-hidden="true" /> Merge into…
              </Button>
            </div>
          )}
        </TD>
      </TR>
    );
  },
  (a, b) => a.tag === b.tag && a.onRename === b.onRename && a.onToggle === b.onToggle && a.onMerge === b.onMerge && sameMeasure(a.measure, b.measure),
);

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
