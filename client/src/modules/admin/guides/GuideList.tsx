// Blog > Manage posts (/admin/blogs; web 0.1.0, blog:post_manage): every guide in any status, newest change first, from
// GET /blogs/manage, as one list that loads part by part ("Load more" and near the end; rows virtualised when long; Back puts
// the scroll back). Filters go to the service and live in the address (?q=&status=&kind=&review=1&from=&to=): words (from 3
// letters, 300 ms after the last key), the status, the category, "Due for review" (published and not republished for 180 days:
// staleDays) and the day last changed (the shared DateRangeField). A row opens the editor; "New post" (Alt+C) starts one.
// Guides are never deleted once published: Unpublish (in the editor) takes one down.
// Blog redesign (13 Dec 2026, a UI refactor: the same reads, filters, paging and routes):
// - The status says what a manager acts on: Draft, Published, Unpublished, and "Changes not published" (the service's
//   hasUnpublishedChanges, sent before and never shown) and the review mark (the service's `stale`, else counted here).
// - Four columns that fit from 768 px (the category and the readers sit under the title), so the table no longer scrolls
//   sideways below 1,040 px; under 768 px each post is a card. Only one of the two is drawn (useMediaQuery).
// - A row menu: Edit, and for a published post Open as a reader (new tab) and Copy the reader link.
// - The header keeps New post as the one main button; Tags, No-result searches and Staff groups are links from 768 px
//   and one "Tags and more" menu on a phone.
// The service sorts by the last change only (keyset on updatedAt): no sort control is offered that it cannot honour.
// Renders: rows are memoized on their row object and measure, so loading the next part draws only the new rows.
import { BookOpen, Copy, ExternalLink, FilePlus2, MoreHorizontal, Pencil, SearchX, Tags, ThumbsDown, ThumbsUp, UsersRound } from 'lucide-react';
import { memo, useCallback, useMemo, useRef, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { GUIDE_KINDS, GUIDE_STATUSES, guidesUnavailable, KIND_LABEL, SEARCH_MIN, type ApiManagedRow } from '../../../api/blogs';
import { ACCESS } from '../../../auth/access';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import type { DateRange } from '../../../components/DateRangeField';
import { LoadMore } from '../../../components/LoadMore';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar, type ChipFacet, type FilterFacet, type ToggleFacet } from '../../../components/SearchFilterBar';
import { Badge, Button, ButtonKey, Menu, Notice, EmptyState, MappedBadge, PageHeader, PageLoadingIndicator, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, type MenuItem, type StatusLook } from '../../../components/ui';
import { MENU_BUTTON } from '../../../components/Menu';
import { blockSpacer, tableSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { needsReview, REVIEW_DAYS } from '../../../domain/guides';
import { oneOf, rangeParam, withParam, withRange } from '../../../domain/listParams';
import { useActor } from '../../../hooks/useActor';
import { useManagedGuideList } from '../../../hooks/useGuides';
import { sameMeasure, totalOfPages, useRows } from '../../../hooks/useInfiniteKeyset';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { keyHint } from '../../../keyboard/keys';
import { useKeys } from '../../../keyboard/useKeys';
import { countText } from '../../../lib/format';
import { useScrollRestore } from '../../../lib/scrollRestore';
import { useSettledText } from '../../../lib/settle';
import { businessToday, formatInstant } from '../../../lib/time';
import { toast } from '../../../store/toast';
import { editorPath, guidePath, GuidesUnavailable, KindBadge, SECONDARY_LINK, VisibilityBadge } from '../../help/guideParts';

export const GUIDE_STATUS_LOOK: Readonly<Record<string, StatusLook>> = {
  DRAFT: { label: 'Draft', tone: 'slate' },
  PUBLISHED: { label: 'Published', tone: 'emerald' },
  UNPUBLISHED: { label: 'Unpublished', tone: 'amber' },
};
export const GuideStatusBadge = ({ status }: { status: string | null | undefined }) => <MappedBadge map={GUIDE_STATUS_LOOK} value={status} dot />;

const STATUS_OPTIONS = GUIDE_STATUSES.map((s) => ({ value: s, label: GUIDE_STATUS_LOOK[s].label }));
const KIND_OPTIONS = GUIDE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));
const REVIEW_LABEL = 'Due for review (6 months)';
const PART = 50;
const COLUMNS = 5;
const NOUN = ['post', 'posts'] as const;
const idOf = (g: ApiManagedRow) => g.id;
/** From this width the posts are a table; under it, cards. */
const TABLE_WIDTH = '(min-width: 768px)';

/** What a row's status says beside the badge: changes readers do not have yet, and the review mark. */
function statusNotes(g: ApiManagedRow) {
  return {
    changed: g.status === 'PUBLISHED' && g.hasUnpublishedChanges === true,
    stale: g.stale ?? needsReview(g.status, g.lastPublishedAt),
  };
}

/** The reader address of a post, whole, for pasting into a chat or an e-mail. */
const readerLink = (slug: string) => `${window.location.origin}${guidePath(slug)}`;

function copyReaderLink(slug: string) {
  const link = readerLink(slug);
  if (!navigator.clipboard) {
    toast.info(`The reader link: ${link}`);
    return;
  }
  navigator.clipboard.writeText(link).then(
    () => toast.success('Reader link copied.'),
    () => toast.info(`Not copied: your browser refused. The reader link: ${link}`),
  );
}

function rowMenu(g: ApiManagedRow, onOpen: (id: string) => void): MenuItem[] {
  return [
    { key: 'edit', label: 'Edit', icon: <Pencil className="h-4 w-4" aria-hidden="true" />, onSelect: () => onOpen(g.id) },
    ...(g.status === 'PUBLISHED'
      ? [
          { key: 'reader', label: 'Open as a reader', hint: 'In a new tab', icon: <ExternalLink className="h-4 w-4" aria-hidden="true" />, onSelect: () => void window.open(guidePath(g.slug), '_blank', 'noopener') },
          { key: 'copy', label: 'Copy the reader link', hint: guidePath(g.slug), icon: <Copy className="h-4 w-4" aria-hidden="true" />, onSelect: () => copyReaderLink(g.slug) },
        ]
      : []),
  ];
}

/** The row menu's button: a click on it, or in its menu, is not a click on the row. */
function RowMenu({ guide: g, onOpen }: { guide: ApiManagedRow; onOpen: (id: string) => void }) {
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <div onClick={stop} className="flex justify-end">
      <Menu
        label={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
        ariaLabel={`Actions for ${g.title}`}
        items={rowMenu(g, onOpen)}
        width="w-64"
        buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
      />
    </div>
  );
}

export default function GuideList() {
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const settled = useSettledText(typed.trim(), 300);
  const search = settled.length >= SEARCH_MIN ? settled : '';
  const status = oneOf(params, 'status', GUIDE_STATUSES);
  const kind = oneOf(params, 'kind', GUIDE_KINDS);
  const review = oneOf(params, 'review', ['1'] as const);
  const { from, to } = rangeParam(params);
  const filters = useMemo(() => ({ q: search, status, kind, from, to, ...(review ? { staleDays: REVIEW_DAYS } : {}) }), [search, status, kind, from, to, review]);
  const list = useManagedGuideList(filters, PART);
  const rows = useRows(list.data, idOf);
  const total = totalOfPages(list.data);
  const asTable = useMediaQuery(TABLE_WIDTH);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const cards = useRef<HTMLUListElement>(null);
  useScrollRestore(!!list.data);
  const refreshing = list.isFetching && !list.isLoading && !list.isFetchingNextPage;

  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const setRange = useCallback((r: DateRange) => setParams((p) => withRange(p, r), { replace: true }), [setParams]);
  const clear = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Words in a post…', label: 'Search the posts' }), [typed, set]);
  const facets = useMemo<FilterFacet[]>(
    () => [
      { id: 'kind', label: 'Category', value: kind, options: KIND_OPTIONS, onChange: (v) => set('kind', v), allLabel: 'Every category' },
    ],
    [kind, set],
  );
  const dates = useMemo(() => [{ id: 'updated', label: 'Changed', placeholder: 'Changed any day', value: { from, to }, onChange: setRange, max: businessToday() }], [from, to, setRange]);
  const chips = useMemo<ChipFacet>(() => ({ id: 'status', label: 'Status', value: status, options: STATUS_OPTIONS, onChange: (v) => set('status', v) }), [status, set]);
  const toggles = useMemo<ToggleFacet[]>(() => [{ id: 'review', label: REVIEW_LABEL, value: review === '1', onChange: (on) => set('review', on ? '1' : '') }], [review, set]);
  const open = useCallback((id: string) => navigate(editorPath(id)), [navigate]);
  const startNew = useCallback(() => navigate('/admin/blogs/new'), [navigate]);
  useKeys('Manage posts', [{ id: 'create', run: () => startNew() }], may);
  const filtered = !!(typed || status || kind || review || from || to);
  const short = typed.trim().length > 0 && typed.trim().length < SEARCH_MIN;
  const groups = actor.can(ACCESS.staffGroupsScreen);

  if (!may) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Blog" title="Manage posts" />
        <Notice tone="neutral">Your role cannot write posts. Ask the supervisor if you need it.</Notice>
      </div>
    );
  }
  const more: MenuItem[] = [
    { key: 'tags', label: 'Tags', icon: <Tags className="h-4 w-4" aria-hidden="true" />, onSelect: () => navigate('/admin/blogs/tags') },
    { key: 'misses', label: 'No-result searches', icon: <SearchX className="h-4 w-4" aria-hidden="true" />, onSelect: () => navigate('/admin/blogs/search-misses') },
    ...(groups ? [{ key: 'groups', label: 'Staff groups', hint: 'The groups that choose readers', icon: <UsersRound className="h-4 w-4" aria-hidden="true" />, onSelect: () => navigate('/admin/staff-groups') }] : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Blog"
        title="Manage posts"
        subtitle="Write the posts staff read in the blog, publish them, and choose who reads each one. Nothing published is ever deleted: Unpublish takes a post down."
        actions={
          <>
            {asTable ? (
              <>
                <Link to="/admin/blogs/tags" className={SECONDARY_LINK}>
                  <Tags className="h-4 w-4" aria-hidden="true" /> Tags
                </Link>
                {/* 0.2.0 part 5-20b: what readers searched for and did not find */}
                <Link to="/admin/blogs/search-misses" className={SECONDARY_LINK}>
                  <SearchX className="h-4 w-4" aria-hidden="true" /> No-result searches
                </Link>
                {/* 0.2.0: the groups that choose readers are auth's staff groups, managed in Staff groups */}
                {groups && (
                  <Link to="/admin/staff-groups" className={SECONDARY_LINK}>
                    <UsersRound className="h-4 w-4" aria-hidden="true" /> Staff groups
                  </Link>
                )}
              </>
            ) : (
              <Menu label="Tags and more" items={more} align="start" buttonClassName={MENU_BUTTON} />
            )}
            <Button offline="pause" onClick={startNew}>
              <FilePlus2 className="h-4 w-4" aria-hidden="true" /> New post <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          </>
        }
      />
      {/* 29 Nov 2026: the status is the list's main view, as chips (it was one of three dropdowns); "Due for review" an on/off
          switch (it was a dropdown of one choice) */}
      <SearchFilterBar onClear={clear} search={searchBox} chips={chips} filters={facets} dates={dates} toggles={toggles} keysName="Manage posts" />
      {short && <p className="text-xs text-slate-600">Type at least {SEARCH_MIN} letters to search.</p>}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {list.error && !list.data ? (
          guidesUnavailable(list.error) ? <GuidesUnavailable /> : <LoadFailed error={list.error} onRetry={list.refetch} what="the posts" />
        ) : !list.data ? (
          <SkeletonTable columns={asTable ? COLUMNS : 1} rows={8} widths={asTable ? [3, 1.4, 0.9, 1.1, 0.3] : [1]} label="Loading the posts…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={filtered ? 'No post matches these filters' : 'No posts yet'}
            description={filtered ? 'Try other words, another status, category or dates, or clear the filters.' : 'Write the first one: it stays a draft, seen only by managers, until you publish it.'}
            {...(filtered ? { actionLabel: 'Clear the filters', onAction: clear } : { actionLabel: 'New post', onAction: startNew })}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {asTable ? (
              <TableScroll label="Posts" stickyFirst floatingHeader className="card" scrollRef={box}>
                <Table className="min-w-[40rem]">
                  <THead>
                    <TH>Post</TH>
                    <TH width="11rem">Status</TH>
                    <TH width="7rem">Helpful</TH>
                    <TH width="9.5rem">Changed</TH>
                    <TH width="3.5rem">
                      <span className="sr-only">Actions</span>
                    </TH>
                  </THead>
                  <TBody ref={body}>
                    <VirtualList rows={rows} scrollRef={box} estimate={84} getKey={idOf} spacer={tableSpacer(COLUMNS)}>
                      {(g, measure) => <GuideRow key={g.id} guide={g} onOpen={open} measure={measure} />}
                    </VirtualList>
                  </TBody>
                </Table>
              </TableScroll>
            ) : (
              <div ref={box}>
                <ul ref={cards} aria-label="Posts">
                  <VirtualList rows={rows} scrollRef={box} estimate={150} getKey={idOf} spacer={blockSpacer}>
                    {(g, measure) => <GuideCard key={g.id} guide={g} onOpen={open} measure={measure} />}
                  </VirtualList>
                </ul>
              </div>
            )}
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} total={total} listRef={asTable ? body : cards} />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

interface RowProps {
  guide: ApiManagedRow;
  onOpen: (id: string) => void;
  measure?: RowMeasure;
}

/** The status badge with what it needs to say beside it. */
function StatusCell({ guide: g }: { guide: ApiManagedRow }) {
  const { changed, stale } = statusNotes(g);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <GuideStatusBadge status={g.status} />
      {changed && <Badge tone="blue">Changes not published</Badge>}
      {stale && <Badge tone="amber">Review: not updated for 6 months</Badge>}
    </div>
  );
}

/** The category, who reads it and the address: under the title in a row and on a card. */
function PostMeta({ guide: g }: { guide: ApiManagedRow }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
      <KindBadge kind={g.kind} />
      {g.visibility ? <VisibilityBadge visibility={g.visibility} /> : <Badge>Signed-in staff</Badge>}
      <span className="font-mono [overflow-wrap:anywhere]">/blogs/{g.slug}</span>
    </div>
  );
}

function Helpful({ guide: g }: { guide: ApiManagedRow }) {
  return (
    <span className="inline-flex items-center gap-3 whitespace-nowrap text-xs text-slate-700">
      <span className="inline-flex items-center gap-1" title="Readers who found it helpful">
        <ThumbsUp className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> {countText(g.helpfulCount ?? 0)}
        <span className="sr-only"> helpful,</span>
      </span>
      <span className="inline-flex items-center gap-1" title="Readers who did not">
        <ThumbsDown className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" /> {countText(g.notHelpfulCount ?? 0)}
        <span className="sr-only"> not helpful</span>
      </span>
    </span>
  );
}

const rowLabel = (g: ApiManagedRow) => {
  const { changed } = statusNotes(g);
  return `${g.title}, ${GUIDE_STATUS_LOOK[g.status]?.label ?? g.status}${changed ? ', changes not published' : ''}`;
};

const GuideRow = memo(
  function GuideRow({ guide: g, onOpen, measure = {} }: RowProps) {
    return (
      <TR {...measure} onOpen={() => onOpen(g.id)} muted={g.status === 'UNPUBLISHED'} className="align-top" aria-label={rowLabel(g)}>
        <TD className="min-w-[14rem]">
          <span className="break-words font-medium text-slate-900">{g.title}</span>
          {g.summary && <span className="mt-0.5 line-clamp-2 break-words text-xs text-slate-600">{g.summary}</span>}
          <PostMeta guide={g} />
        </TD>
        <TD className="text-xs text-slate-600">
          <StatusCell guide={g} />
          {g.lastPublishedAt && <span className="mt-1 block">Published {formatInstant(g.lastPublishedAt, undefined, 'date')}</span>}
        </TD>
        <TD>
          <Helpful guide={g} />
        </TD>
        <TD className="text-xs text-slate-600">
          <span className="whitespace-nowrap">{g.updatedAt ? formatInstant(g.updatedAt) : '—'}</span>
          {g.updatedByName && <span className="block break-words">{g.updatedByName}</span>}
        </TD>
        <TD className="!px-2">
          <RowMenu guide={g} onOpen={onOpen} />
        </TD>
      </TR>
    );
  },
  (a, b) => a.guide === b.guide && a.onOpen === b.onOpen && sameMeasure(a.measure, b.measure),
);

/** A post on a phone: the title opens it; the menu beside it holds the same actions as a row. */
const GuideCard = memo(
  function GuideCard({ guide: g, onOpen, measure = {} }: RowProps) {
    return (
      <li {...measure} className="pb-2">
        <article className={`card relative p-4 ${g.status === 'UNPUBLISHED' ? 'text-slate-500' : ''}`} aria-label={rowLabel(g)}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <StatusCell guide={g} />
              <Link to={editorPath(g.id)} className="mt-2 block break-words font-semibold text-slate-900 after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:text-brand-700 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-500">
                {g.title}
              </Link>
            </div>
            {/* above the link's cover, so it takes its own taps */}
            <div className="relative z-10 -mr-2 -mt-2 shrink-0">
              <RowMenu guide={g} onOpen={onOpen} />
            </div>
          </div>
          {g.summary && <p className="mt-1 line-clamp-2 break-words text-sm text-slate-600">{g.summary}</p>}
          <PostMeta guide={g} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600">
            <span className="break-words">
              Changed {g.updatedAt ? formatInstant(g.updatedAt) : '—'}
              {g.updatedByName && ` by ${g.updatedByName}`}
            </span>
            <Helpful guide={g} />
          </div>
        </article>
      </li>
    );
  },
  (a, b) => a.guide === b.guide && a.onOpen === b.onOpen && sameMeasure(a.measure, b.measure),
);
