// Blog > Manage posts (/admin/blogs; web 0.1.0, blog:post_manage): every guide in any status, newest change first, from
// GET /blogs/manage, as one list that loads part by part ("Load more" and near the end; rows virtualised when long; Back puts
// the scroll back). Filters go to the service and live in the address (?q=&status=&kind=&review=1&from=&to=): words (from 3
// letters, 300 ms after the last key), the status, the category, "Due for review" (published and not republished for 180 days:
// staleDays) and the day last changed (the shared DateRangeField). Each row shows the readers' helpful and not-helpful counts
// and the review mark. A row opens the editor; "New guide" (Alt+C) starts one. Guides are never deleted: Unpublish takes one down.
// Renders: rows are memoized on their row object and measure, so loading the next part draws only the new rows.
import { BookOpen, FilePlus2, Tags, ThumbsDown, ThumbsUp, UsersRound } from 'lucide-react';
import { memo, useCallback, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { GUIDE_KINDS, GUIDE_STATUSES, guidesUnavailable, KIND_LABEL, SEARCH_MIN, type ApiManagedRow } from '../../../api/blogs';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import type { DateRange } from '../../../components/DateRangeField';
import { LoadMore } from '../../../components/LoadMore';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar, type ChipFacet, type FilterFacet, type ToggleFacet } from '../../../components/SearchFilterBar';
import { Badge, Button, ButtonKey, Notice, EmptyState, MappedBadge, PageHeader, PageLoadingIndicator, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, type StatusLook } from '../../../components/ui';
import { tableSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { needsReview, REVIEW_DAYS } from '../../../domain/guides';
import { oneOf, rangeParam, withParam, withRange } from '../../../domain/listParams';
import { useActor } from '../../../hooks/useActor';
import { useManagedGuideList } from '../../../hooks/useGuides';
import { sameMeasure, totalOfPages, useRows } from '../../../hooks/useInfiniteKeyset';
import { keyHint } from '../../../keyboard/keys';
import { useKeys } from '../../../keyboard/useKeys';
import { countText } from '../../../lib/format';
import { useScrollRestore } from '../../../lib/scrollRestore';
import { useSettledText } from '../../../lib/settle';
import { businessToday, formatInstant } from '../../../lib/time';
import { editorPath, GuidesUnavailable, KindBadge, SECONDARY_LINK, VisibilityBadge } from '../../help/guideParts';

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
const COLUMNS = 6;
const NOUN = ['post', 'posts'] as const;
const idOf = (g: ApiManagedRow) => g.id;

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
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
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
  const dates = useMemo(() => [{ id: 'updated', label: 'Changed', value: { from, to }, onChange: setRange, max: businessToday() }], [from, to, setRange]);
  const chips = useMemo<ChipFacet>(() => ({ id: 'status', label: 'Status', value: status, options: STATUS_OPTIONS, onChange: (v) => set('status', v) }), [status, set]);
  const toggles = useMemo<ToggleFacet[]>(() => [{ id: 'review', label: REVIEW_LABEL, value: review === '1', onChange: (on) => set('review', on ? '1' : '') }], [review, set]);
  const open = useCallback((id: string) => navigate(editorPath(id)), [navigate]);
  const startNew = useCallback(() => navigate('/admin/blogs/new'), [navigate]);
  useKeys('Manage posts', [{ id: 'create', run: () => startNew() }], may);
  const filtered = !!(typed || status || kind || review || from || to);
  const short = typed.trim().length > 0 && typed.trim().length < SEARCH_MIN;

  if (!may) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Blog" title="Manage posts" />
        <Notice tone="neutral">Your role cannot write posts. Ask the supervisor if you need it.</Notice>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Blog"
        title="Manage posts"
        subtitle="Write the posts staff read in the blog, publish them, and choose who reads each one. Nothing is ever deleted: Unpublish takes a post down."
        actions={
          <>
            <Link to="/admin/blogs/tags" className={SECONDARY_LINK}>
              <Tags className="h-4 w-4" aria-hidden="true" /> Tags
            </Link>
            <Link to="/admin/blogs/groups" className={SECONDARY_LINK}>
              <UsersRound className="h-4 w-4" aria-hidden="true" /> Reader groups
            </Link>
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
          <SkeletonTable columns={COLUMNS} rows={8} widths={[2.6, 1, 1.2, 1, 1, 1]} label="Loading the posts…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={filtered ? 'No post matches these filters' : 'No posts yet'}
            description={filtered ? 'Try other words, another status, category or dates, or clear the filters.' : 'Start the first one with New post.'}
            {...(filtered ? { actionLabel: 'Clear the filters', onAction: clear } : { actionLabel: 'New post', onAction: startNew })}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <TableScroll label="Posts" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className="min-w-[1040px]">
                <THead>
                  <TH>Post</TH>
                  <TH width="10rem">Category</TH>
                  <TH width="12rem">Status</TH>
                  <TH width="11rem">Who reads it</TH>
                  <TH width="8rem">Helpful</TH>
                  <TH width="10rem">Changed</TH>
                </THead>
                <TBody ref={body}>
                  <VirtualList rows={rows} scrollRef={box} estimate={80} getKey={idOf} spacer={tableSpacer(COLUMNS)}>
                    {(g, measure) => <GuideRow key={g.id} guide={g} onOpen={open} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} total={total} listRef={body} />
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

const GuideRow = memo(
  function GuideRow({ guide: g, onOpen, measure = {} }: RowProps) {
    const stale = needsReview(g.status, g.lastPublishedAt);
    return (
      <TR {...measure} onOpen={() => onOpen(g.id)} muted={g.status === 'UNPUBLISHED'} className="align-top" aria-label={`${g.title}, ${GUIDE_STATUS_LOOK[g.status]?.label ?? g.status}`}>
        <TD className="min-w-[14rem]">
          <span className="break-words font-medium text-slate-900">{g.title}</span>
          <span className="block font-mono text-xs text-slate-600 [overflow-wrap:anywhere]">/blogs/{g.slug}</span>
          {g.summary && <span className="mt-0.5 block break-words text-xs text-slate-600">{g.summary}</span>}
        </TD>
        <TD>
          <KindBadge kind={g.kind} />
        </TD>
        <TD className="space-y-1 text-xs text-slate-600">
          <GuideStatusBadge status={g.status} />
          {stale && <Badge tone="amber">Review: not updated for 6 months</Badge>}
          {g.lastPublishedAt && <span className="block">Published {formatInstant(g.lastPublishedAt, undefined, 'date')}</span>}
        </TD>
        <TD>{g.visibility ? <VisibilityBadge visibility={g.visibility} /> : <Badge>Signed-in staff</Badge>}</TD>
        <TD nowrap className="text-xs text-slate-700">
          <span className="inline-flex items-center gap-1" title="Readers who found it helpful">
            <ThumbsUp className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> {countText(g.helpfulCount ?? 0)}
            <span className="sr-only"> helpful,</span>
          </span>
          <span className="ml-3 inline-flex items-center gap-1">
            <ThumbsDown className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" /> {countText(g.notHelpfulCount ?? 0)}
            <span className="sr-only"> not helpful</span>
          </span>
        </TD>
        <TD nowrap className="text-xs text-slate-600">
          {g.updatedAt ? formatInstant(g.updatedAt) : '—'}
          {g.updatedByName && <span className="block whitespace-normal break-words">{g.updatedByName}</span>}
        </TD>
      </TR>
    );
  },
  (a, b) => a.guide === b.guide && a.onOpen === b.onOpen && sameMeasure(a.measure, b.measure),
);
