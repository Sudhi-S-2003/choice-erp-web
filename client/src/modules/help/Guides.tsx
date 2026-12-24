// Blog (/blogs, web 0.1.0): the published posts, newest first (a search: best matches first, below), as one list that loads part by part. Signed in it reads
// GET /blogs (every post the person may read, each with its visibility); without a session it opens in the public layout and
// reads GET /blogs/public (public posts only), with a line saying more are there after signing in. Filters go to the service
// and live in the address (?kind=&q=&tag=&from=&to=): the category chips in the filter bar (contract sections 17 to 19; the bar's chips since 29 Nov 2026), words (sent
// from 3 letters, 300 ms after the last key; titles match first, then posts that only mention the words, under "Mentioned in
// the text" with the words bolded in a short extract), the tags (the subjects) and the publish date (the shared
// DateRangeField in SearchFilterBar). Each card shows its category; a post short enough shows its whole text with "Open";
// daily and monthly updates show their date first; a post published since the previous visit is marked "New"
// (lib/lastVisit.ts). The next part loads as the end comes near, or
// with "Load more" (components/LoadMore.tsx); the rows are virtualised once the list is long (components/VirtualList.tsx,
// heights measured); Back to this list shows the parts loaded before and puts the scroll back (lib/scrollRestore.ts).
// A search (0.2.0 part 5-20b, after 5-17's relevance): the service answers titles and tags first, then posts that only mention
// the words, each part best match first (newest first only for a word common to many posts): the order is the service's, never
// re-sorted here. The first page of a signed-in reader's search carries a `searchId`, kept with the list's state (its first
// page, in the query cache); opening a post from that answer tells the service, fire and forget (hooks/useGuides.ts
// useSearchClick): nothing waits for it and a failure is never shown. The extract bolds the exact words only.
// Renders: a keystroke re-renders the bar only; 300 ms later the list reads anew (the read before is cancelled) while the old
// rows stay on screen; a card is memoized on its row, the words searched and its measure, so loading the next part draws only
// the new cards.
import { BookOpen, LogIn } from 'lucide-react';
import { memo, useCallback, useMemo, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { GUIDE_KINDS, isDatedKind, KIND_LABEL, SEARCH_MIN, guidesUnavailable, type ApiGuideRow, type ApiTag } from '../../api/blogs';
import { withReturnTo } from '../../auth/returnTo';
import type { DateRange } from '../../components/DateRangeField';
import { ArticleBody } from '../../components/ArticleBody';
import { LoadMore } from '../../components/LoadMore';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { EmptyState, PageHeader, PageLoadingIndicator, ResultsRegion } from '../../components/ui';
import { blockSpacer, VirtualList, type RowMeasure } from '../../components/VirtualList';
import { highlightParts, withTextHeading, type GuideListItem } from '../../domain/guides';
import { oneOf, rangeParam, withParam, withRange } from '../../domain/listParams';
import { useGuideList, useSearchClick, useSignedIn } from '../../hooks/useGuides';
import { sameMeasure, useRows } from '../../hooks/useInfiniteKeyset';
import { isNewSince, usePreviousVisit } from '../../lib/lastVisit';
import { useScrollRestore } from '../../lib/scrollRestore';
import { useSettledText } from '../../lib/settle';
import { businessToday, formatInstant } from '../../lib/time';
import { guidePath, GuidesUnavailable, KindBadge, NewBadge, VisibilityBadge } from './guideParts';
import { slugWords, TagChips, TagFilterPicker, TagSuggestions, tagsParam, withTags } from './tagParts';

/** The category chips after All (`kind=` in the address; '' is All): the bar shows six, the rest under More. */
export const KIND_CHIPS = GUIDE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));
/** One part of the list (the service's most is 50). */
export const GUIDES_PART = 24;
/** The search waits this long after the last key (contract section 11 B). */
export const SEARCH_SETTLE_MS = 300;
const slugOf = (g: ApiGuideRow) => g.slug;
const itemKey = (i: GuideListItem<ApiGuideRow>) => i.key;
const NOUN = ['post', 'posts'] as const;

export default function Guides() {
  const signedIn = useSignedIn();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const settled = useSettledText(typed.trim(), SEARCH_SETTLE_MS);
  // Under 3 letters the service would refuse the search: it is not sent, and a line says why
  const search = settled.length >= SEARCH_MIN ? settled : '';
  const kind = oneOf(params, 'kind', GUIDE_KINDS);
  const { from, to } = rangeParam(params);
  const tagKey = tagsParam(params).join(',');
  const tags = useMemo(() => (tagKey ? tagKey.split(',') : []), [tagKey]);
  const filters = useMemo(() => ({ q: search, kind, tags, from, to }), [search, kind, tags, from, to]);
  const previous = usePreviousVisit();
  const list = useGuideList(filters, GUIDES_PART);
  const rows = useRows(list.data, slugOf);
  const items = useMemo(() => withTextHeading(rows), [rows]);
  const box = useRef<HTMLUListElement>(null);
  useScrollRestore(!!list.data);
  const refreshing = (list.isFetching && !list.isLoading && !list.isFetchingNextPage) || list.isPlaceholderData;
  // The search's id from its first page (signed in, a search only): a post opened from this answer is told back, fire and forget
  const searchId = search ? (list.data?.pages[0]?.searchId ?? null) : null;
  const click = useSearchClick();
  const onOpen = useMemo(() => (searchId && !list.isPlaceholderData ? () => click(searchId) : undefined), [searchId, click, list.isPlaceholderData]);

  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const setRange = useCallback((r: DateRange) => setParams((p) => withRange(p, r), { replace: true }), [setParams]);
  const clear = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const addTag = useCallback((t: ApiTag) => setParams((p) => withTags(p, [...tagsParam(p), t.slug]), { replace: true }), [setParams]);
  const removeTag = useCallback((slug: string) => setParams((p) => withTags(p, tagsParam(p).filter((x) => x !== slug)), { replace: true }), [setParams]);
  // The chosen tags' names, from the rows on screen (a tag only in the address shows its slug's words)
  const tagNames = useMemo(() => new Map(rows.flatMap((r) => (r.tags ?? []).map((t) => [t.slug, t.name] as const))), [rows]);
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Words in a post…', label: 'Search the posts' }), [typed, set]);
  const dates = useMemo(() => [{ id: 'published', label: 'Published', placeholder: 'Published any day', value: { from, to }, onChange: setRange, max: businessToday() }], [from, to, setRange]);
  const kindChips = useMemo(() => ({ id: 'kind', label: 'Category', value: kind, options: KIND_CHIPS, onChange: (v: string) => set('kind', v) }), [kind, set]);
  const tagPills = useMemo(() => tags.map((s) => ({ id: `tag-${s}`, text: `Tag: ${tagNames.get(s) ?? slugWords(s)}`, onRemove: () => removeTag(s) })), [tags, tagNames, removeTag]);
  const filtered = !!(typed || kind || tags.length || from || to);
  const short = typed.trim().length > 0 && typed.trim().length < SEARCH_MIN;

  return (
    <div className="space-y-4">
      <PageHeader title="Blog" subtitle="Posts from the office: how-tos, news, updates and celebrations." />
      {!signedIn && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">
          These are the public posts.
          <Link to={withReturnTo('/sign-in', `${location.pathname}${location.search}`)} className="inline-flex min-h-[32px] items-center gap-1 font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
            <LogIn className="h-4 w-4" aria-hidden="true" /> Sign in to see every post
          </Link>
        </p>
      )}
      {/* One bar (29 Nov 2026): the categories are its chips and the chosen tags its pills, cleared by its one Clear filters;
          a sideways-scrolling chip row above it and a row of tag chips under it before */}
      <SearchFilterBar onClear={clear} search={searchBox} dates={dates} chips={kindChips} pills={tagPills} keysName="Blog" actions={<TagFilterPicker id="guides-tag" chosen={tags} onAdd={addTag} />} />
      <TagSuggestions words={settled} chosen={tags} onAdd={addTag} />
      {short && <p className="text-xs text-slate-600">Type at least {SEARCH_MIN} letters to search.</p>}
      {search && rows.length > 0 && <p className="text-xs text-slate-600">Best matches first: posts with the words in the title or a tag, then posts that mention them.</p>}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {list.error && !list.data ? (
          guidesUnavailable(list.error) ? <GuidesUnavailable /> : <LoadFailed error={list.error} onRetry={list.refetch} what="the posts" />
        ) : !list.data ? (
          <GuideCardsLoading />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={filtered ? 'No post matches these filters' : 'No posts yet'}
            description={filtered ? 'Try another category, other words, tags or dates, or clear the filters.' : signedIn ? 'Posts the supervisor publishes show here.' : 'No post is public yet. Sign in to read the staff posts.'}
            {...(filtered ? { actionLabel: 'Clear the filters', onAction: clear } : {})}
          />
        ) : (
          <div className="relative mx-auto max-w-4xl">
            <PageLoadingIndicator active={refreshing} />
            <ul ref={box} aria-label="Posts">
              <VirtualList rows={items} scrollRef={box} estimate={132} getKey={itemKey} spacer={blockSpacer}>
                {(item, measure) =>
                  item.kind === 'heading' ? (
                    <TextHeading key={item.key} measure={measure} />
                  ) : (
                    <GuideCard key={item.key} guide={item.row} words={search} showVisibility={signedIn} isNew={isNewSince(item.row.publishedAt ?? item.row.lastPublishedAt, previous)} onOpen={onOpen} measure={measure} />
                  )
                }
              </VirtualList>
            </ul>
            <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} listRef={box} />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

/** The day a guide was last published, as the reader sees it: "24 Nov 2026". */
export const guideDay = (g: Pick<ApiGuideRow, 'lastPublishedAt' | 'publishedAt' | 'updatedAt'>) => {
  const at = g.lastPublishedAt ?? g.publishedAt ?? g.updatedAt;
  return at ? formatInstant(at, undefined, 'date') : '';
};

function TextHeading({ measure = {} }: { measure?: RowMeasure }) {
  return (
    <li {...measure} className="pb-3 pt-2" role="presentation">
      <h2 className="text-label-md font-semibold uppercase text-slate-500">Mentioned in the text</h2>
    </li>
  );
}

/** A search extract with the words searched in bold, as elements (never HTML). */
export function Snippet({ text, words }: { text: string; words: string }) {
  const parts = useMemo(() => highlightParts(text, words), [text, words]);
  return (
    <p className="break-words text-sm leading-6 text-slate-600">
      <span aria-hidden="true">… </span>
      {parts.map((p, i) => (p.match ? <strong key={i} className="font-semibold text-slate-900">{p.text}</strong> : <span key={i}>{p.text}</span>))}
      <span aria-hidden="true"> …</span>
    </p>
  );
}

interface CardProps {
  guide: ApiGuideRow;
  /** The words searched, for the extract's bold. */
  words: string;
  showVisibility: boolean;
  /** Published since the reader's previous visit to the list. */
  isNew: boolean;
  /** Opened from a search's answer (0.2.0 part 5-20b): tells the service, fire and forget; left out when there is no search id. */
  onOpen?: () => void;
  measure?: RowMeasure;
}

export const GuideCard = memo(
  function GuideCard({ guide: g, words, showVisibility, isNew, onOpen, measure = {} }: CardProps) {
    const day = guideDay(g);
    // Daily and monthly updates lead with their date (the day first published); a post short enough is read whole here
    const dated = isDatedKind(g.kind);
    const datedDay = dated ? (g.publishedAt ? formatInstant(g.publishedAt, undefined, 'date') : day) : '';
    const shortText = g.match !== 'text' ? g.shortText : null;
    // Its one picture, drawn by the post renderer's own image block (fetched with the session or the public route, only near
    // the screen, its space kept from width and height)
    const shortImage = useMemo(() => (shortText && g.shortImage ? [{ type: 'image' as const, ...g.shortImage, caption: g.shortImage.caption ?? undefined }] : null), [shortText, g.shortImage]);
    // The spacing is padding on the row (not a margin), so the measured height holds it and the rows never overlap
    return (
      <li {...measure} className="min-w-0 pb-3">
        {/* The title is the card's link, stretched over the card; the tag chips and "Open" sit above it as links of their
            own (a link inside a link is not allowed) */}
        <div className="card group relative flex flex-col gap-2 p-5 transition-shadow duration-fast focus-within:ring-2 focus-within:ring-brand-500 hover:shadow-md">
          <div className="flex flex-wrap items-center gap-1.5">
            {datedDay && <span className="mr-1 text-sm font-semibold text-slate-900">{datedDay}</span>}
            <KindBadge kind={g.kind} />
            {isNew && <NewBadge />}
            {showVisibility && g.visibility && g.visibility !== 'STAFF' && <VisibilityBadge visibility={g.visibility} />}
            {day && !dated && <span className="ml-auto text-xs text-slate-500">Updated {day}</span>}
          </div>
          <h2 className="break-words font-display text-title-md font-semibold text-slate-900 group-hover:text-brand-800">
            <Link to={guidePath(g.slug)} onClick={onOpen} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">
              {g.title}
            </Link>
          </h2>
          {shortText ? (
            // Plain text as the service sent it (never HTML), its line breaks kept
            <>
              <p className="whitespace-pre-line break-words text-sm leading-6 text-slate-700">{shortText}</p>
              {shortImage && <ArticleBody blocks={shortImage} publicImages={!showVisibility} className="relative z-10 max-w-[70ch]" />}
            </>
          ) : g.match === 'text' && g.snippet ? (
            <Snippet text={g.snippet} words={words} />
          ) : (
            g.summary && <p className="break-words text-sm leading-6 text-slate-600">{g.summary}</p>
          )}
          {(!!g.tags?.length || shortText) && (
            <div className="relative z-10 flex flex-wrap items-center gap-1.5">
              {!!g.tags?.length && <TagChips tags={g.tags.slice(0, 8)} />}
              {(g.tags?.length ?? 0) > 8 && <span className="text-xs text-slate-500">{(g.tags?.length ?? 0) - 8} more</span>}
              {shortText && (
                <Link to={guidePath(g.slug)} onClick={onOpen} className="ml-auto inline-flex min-h-[32px] items-center text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]" aria-label={`Open ${g.title}`}>
                  Open
                </Link>
              )}
            </div>
          )}
        </div>
      </li>
    );
  },
  (a, b) => a.guide === b.guide && a.words === b.words && a.showVisibility === b.showVisibility && a.isNew === b.isNew && a.onOpen === b.onOpen && sameMeasure(a.measure, b.measure),
);

function GuideCardsLoading() {
  return (
    <div className="mx-auto max-w-4xl space-y-3" role="status" aria-label="Loading the posts…">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="card space-y-3 p-5 motion-safe:animate-pulse" aria-hidden="true">
          <div className="h-5 w-20 rounded-full bg-slate-100" />
          <div className="h-5 w-3/5 rounded bg-slate-200" />
          <div className="h-4 w-full rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}
