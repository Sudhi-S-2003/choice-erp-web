// Blog > Searches that found nothing (/admin/blogs/search-misses; 0.2.0 part 5-20b, D2-59 B12, blog:post_manage): what readers
// searched for and did not find, so the next post answers it. Two lists: searches that found nothing (`none`, the default) and
// searches that found posts no one opened (`no-click`). Newest first, part by part with "Load more" (no total: the service counts
// none), filtered by IST days From and To. Each row: the words searched, when, how many posts it found, the searcher's staff
// groups (a group the service could not name reads "A staff group"), and "Write a post" opening a new post with the words as
// its title. The filters live in the address, so Back and a shared link show the same list.
import { FilePlus2, SearchX } from 'lucide-react';
import { memo, useCallback, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { guidesUnavailable, type ApiSearchMiss, type SearchMissKind, type SearchMissQuery } from '../../../api/blogs';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { DateRangeField, type DateRange } from '../../../components/DateRangeField';
import { DateTimeText } from '../../../components/DateTimeText';
import { LoadMore } from '../../../components/LoadMore';
import { LoadFailed } from '../../../components/messages';
import { EmptyState, Notice, PageHeader, ResultsRegion, Segmented, SkeletonTable } from '../../../components/ui';
import { blockSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { oneOf, withParam } from '../../../domain/listParams';
import { useActor } from '../../../hooks/useActor';
import { useSearchMisses } from '../../../hooks/useGuides';
import { sameMeasure, useRows } from '../../../hooks/useInfiniteKeyset';
import { countOf } from '../../../lib/format';
import { businessToday } from '../../../lib/time';
import { BackToPosts, GuidesUnavailable } from '../../help/guideParts';

const NOUN = ['search', 'searches'] as const;
const keyOf = (r: ApiSearchMiss) => r.id;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (v: string | null) => (v && DAY.test(v) ? v : '');

const KIND_OPTIONS: { value: SearchMissKind; label: string }[] = [
  { value: 'none', label: 'Found nothing' },
  { value: 'no-click', label: 'Found posts, none opened' },
];

/** Where "Write a post" goes: a new post with the words searched as its title (cut to the longest title by the editor). */
export const newPostFor = (query: string) => `/admin/blogs/new?title=${encodeURIComponent(query.trim())}`;

/** What a search found, in words. */
export function foundWords(r: Pick<ApiSearchMiss, 'found' | 'more'>, kind: SearchMissKind): string {
  const n = r.found ?? 0;
  if (kind === 'none' || n === 0) return 'Found nothing';
  return `Found ${countOf(n, 'post')}${r.more ? ' or more' : ''}, none opened`;
}

/** The searcher's staff groups in words; a group with no name is "A staff group". Empty when the searcher is in none. */
export function groupWords(groups: ApiSearchMiss['groups']): string {
  return (groups ?? []).map((g) => g.name?.trim() || 'A staff group').join(', ');
}

export default function SearchMisses() {
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const [params, setParams] = useSearchParams();
  const kind: SearchMissKind = oneOf(params, 'kind', ['no-click'] as const) || 'none';
  const from = dayOf(params.get('from'));
  const to = dayOf(params.get('to'));
  const q: SearchMissQuery = useMemo(() => ({ kind, ...(from ? { from } : {}), ...(to ? { to } : {}) }), [kind, from, to]);
  const list = useSearchMisses(q);
  const rows = useRows(list.data, keyOf);
  const box = useRef<HTMLOListElement>(null);
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const setRange = useCallback(
    (r: DateRange) =>
      setParams(
        (p) => withParam(withParam(p, 'from', r.from), 'to', r.to),
        { replace: true },
      ),
    [setParams],
  );

  if (!may) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Blog" title="Searches that found nothing" />
        <Notice tone="neutral">Your role cannot see the blog's searches. Ask the supervisor if you need it.</Notice>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <BackToPosts />
      <PageHeader
        eyebrow="Blog"
        title="Searches that found nothing"
        subtitle="What readers searched the blog for and did not find, newest first. Write the post they were looking for: it opens with their words as the title."
      />
      <div className="flex flex-wrap items-end gap-3">
        <Segmented ariaLabel="Show" value={kind} onChange={(v) => set('kind', v === 'none' ? '' : v)} options={KIND_OPTIONS} />
        <DateRangeField label="Searched" placeholder="Any day" value={{ from, to }} onChange={setRange} max={businessToday()} className="w-full sm:w-[15.5rem]" />
      </div>
      <ResultsRegion>
        {list.error && !list.data ? (
          guidesUnavailable(list.error) ? <GuidesUnavailable /> : <LoadFailed error={list.error} onRetry={list.refetch} what="the searches" />
        ) : !list.data ? (
          <SkeletonTable columns={2} rows={6} widths={[3, 1]} label="Loading the searches…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={SearchX} title={kind === 'none' ? 'Every search found something' : 'Every search led to a post'} description={from || to ? 'Nothing in these days. Try other days.' : 'Nothing to answer yet.'} />
        ) : (
          <>
            <ol ref={box} className="card divide-y divide-slate-100" aria-label={kind === 'none' ? 'Searches that found nothing' : 'Searches that found posts no one opened'}>
              <VirtualList rows={rows} scrollRef={box} estimate={64} getKey={keyOf} spacer={blockSpacer}>
                {(r, measure) => <MissRow key={r.id} row={r} kind={kind} measure={measure} />}
              </VirtualList>
            </ol>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} listRef={box} />
          </>
        )}
      </ResultsRegion>
    </div>
  );
}

const MissRow = memo(
  function MissRow({ row: r, kind, measure = {} }: { row: ApiSearchMiss; kind: SearchMissKind; measure?: RowMeasure }) {
    const groups = groupWords(r.groups);
    return (
      <li {...measure} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="break-words font-medium text-slate-900">{r.query}</div>
          <div className="text-xs text-slate-600">
            <DateTimeText value={r.at} /> · {foundWords(r, kind)}
            {groups ? ` · ${groups}` : ''}
          </div>
        </div>
        <Link to={newPostFor(r.query)} className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]" aria-label={`Write a post for "${r.query}"`}>
          <FilePlus2 className="h-4 w-4" aria-hidden="true" /> Write a post
        </Link>
      </li>
    );
  },
  (a, b) => a.row === b.row && a.kind === b.kind && sameMeasure(a.measure, b.measure),
);
