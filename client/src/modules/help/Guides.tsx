// Blog (/blogs, web 0.1.0): the published posts, newest first (a search: best matches first, below), a page at a time. Signed in it reads
// GET /blogs (every post the person may read, each with its visibility); without a session it opens in the public layout and
// reads GET /blogs/public (public posts only), with a line saying more are there after signing in. Filters go to the service
// and live in the address (?kind=&q=&tag=&from=&to=): the category chips in the filter bar (contract sections 17 to 19; the bar's chips since 29 Nov 2026), words (sent
// from 3 letters, 300 ms after the last key; titles match first, then posts that only mention the words, under "Mentioned in
// the text" with the words bolded in a short extract), the tags (the subjects) and the publish date (the shared
// DateRangeField in SearchFilterBar). Each card shows its category; a post short enough shows its whole text with "Open";
// daily and monthly updates show their date first; a post published since the previous visit is marked "New"
// (lib/lastVisit.ts). Previous and Next turn the page; Back to this list shows the same page where it was left
// (lib/scrollRestore.ts).
// A search (0.2.0 part 5-20b, after 5-17's relevance): the service answers titles and tags first, then posts that only mention
// the words, each part best match first (newest first only for a word common to many posts): the order is the service's, never
// re-sorted here. The extract bolds the exact words only.
// Renders: a keystroke re-renders the bar only; 300 ms later the list reads anew (the read before is cancelled) while the old
// rows stay on screen; a card is memoized on its row and the words searched.
import { BookOpen, LogIn } from 'lucide-react';
import { memo, useCallback, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { GUIDE_KINDS, isDatedKind, KIND_LABEL, SEARCH_MIN, guidesUnavailable, type ApiGuideRow, type ApiTag } from '../../api/blogs';
import { withReturnTo } from '../../auth/returnTo';
import type { DateRange } from '../../components/DateRangeField';
import { ArticleBody } from '../../components/ArticleBody';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { EmptyState, PageHeader, PageLoadingIndicator, ResultsRegion } from '../../components/ui';
import { highlightParts, withTextHeading } from '../../domain/guides';
import { useGuideList, useSignedIn } from '../../hooks/useGuides';
import { oneOf, range, text } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import { isNewSince, usePreviousVisit } from '../../lib/lastVisit';
import { useScrollRestore } from '../../lib/scrollRestore';
import { businessToday, formatInstant } from '../../lib/time';
import { guidePath, GuidesUnavailable, KindBadge, NewBadge, VisibilityBadge } from './guideParts';
import { slugWords, TagChips, TagFilterPicker, TagSuggestions, tagsOf, tagsValue } from './tagParts';

/** The category chips after All (`kind=` in the address; '' is All): the bar shows six, the rest under More. */
export const KIND_CHIPS = GUIDE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));
/** The address's filters (the tags as `a,b`), and the service's own order: the newest first, a search's best matches first. */
const FILTERS = { q: text(), kind: oneOf(GUIDE_KINDS), tag: text('tag', 320), published: range() };
const SERVICE_ORDER = { by: 'publishedAt', order: 'desc' } as const;
const NO_ROWS: ApiGuideRow[] = [];

export default function Guides() {
  const signedIn = useSignedIn();
  const location = useLocation();
  const list = useServerList({ filters: FILTERS, sorts: ['publishedAt'], sort: SERVICE_ORDER });
  const { set } = list;
  const { q, kind, tag, published } = list.values;
  const { from, to } = published;
  const words = q.trim();
  // Under 3 letters the service would refuse the search: it is not sent, and a line says why
  const search = words.length >= SEARCH_MIN ? words : '';
  const tags = useMemo(() => tagsOf(tag), [tag]);
  const filters = useMemo(() => ({ q: search, kind, tags, from, to }), [search, kind, tags, from, to]);
  const previous = usePreviousVisit();
  const page = useGuideList(filters, list.query);
  const { data } = page;
  const rows = data?.rows ?? NO_ROWS;
  const items = useMemo(() => withTextHeading(rows), [rows]);
  useScrollRestore(!!data);
  const refreshing = page.isFetching && !page.isLoading;

  const addTag = useCallback((t: ApiTag) => set('tag', tagsValue([...tags, t.slug])), [set, tags]);
  const removeTag = useCallback((slug: string) => set('tag', tagsValue(tags.filter((x) => x !== slug))), [set, tags]);
  // The chosen tags' names, from the rows on screen (a tag only in the address shows its slug's words)
  const tagNames = useMemo(() => new Map(rows.flatMap((r) => (r.tags ?? []).map((t) => [t.slug, t.name] as const))), [rows]);
  const searchBox = useMemo(() => ({ value: q, onChange: (v: string) => set('q', v), placeholder: 'Words in a post…', label: 'Search the posts' }), [q, set]);
  const dates = useMemo(() => [{ id: 'published', label: 'Published', placeholder: 'Published any day', value: published, onChange: (r: DateRange) => set('published', r), max: businessToday() }], [published, set]);
  const kindChips = useMemo(() => ({ id: 'kind', label: 'Category', value: kind, options: KIND_CHIPS, onChange: (v: string) => set('kind', v as typeof kind) }), [kind, set]);
  const tagPills = useMemo(() => tags.map((s) => ({ id: `tag-${s}`, text: `Tag: ${tagNames.get(s) ?? slugWords(s)}`, onRemove: () => removeTag(s) })), [tags, tagNames, removeTag]);
  const filtered = list.active > 0;
  const short = words.length > 0 && words.length < SEARCH_MIN;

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
      <SearchFilterBar onClear={list.clear} search={searchBox} dates={dates} chips={kindChips} pills={tagPills} keysName="Blog" actions={<TagFilterPicker id="guides-tag" chosen={tags} onAdd={addTag} />} />
      <TagSuggestions words={words} chosen={tags} onAdd={addTag} />
      {short && <p className="text-xs text-slate-600">Type at least {SEARCH_MIN} letters to search.</p>}
      {search && rows.length > 0 && <p className="text-xs text-slate-600">Best matches first: posts with the words in the title or a tag, then posts that mention them.</p>}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {page.error && !data ? (
          guidesUnavailable(page.error) ? <GuidesUnavailable /> : <LoadFailed error={page.error} onRetry={page.refetch} what="the posts" />
        ) : !data ? (
          <GuideCardsLoading />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={filtered ? 'No post matches these filters' : 'No posts yet'}
            description={filtered ? 'Try another category, other words, tags or dates, or clear the filters.' : signedIn ? 'Posts the supervisor publishes show here.' : 'No post is public yet. Sign in to read the staff posts.'}
            {...(filtered ? { actionLabel: 'Clear the filters', onAction: list.clear } : {})}
          />
        ) : (
          <div className="relative mx-auto max-w-4xl">
            <PageLoadingIndicator active={refreshing} />
            <ul aria-label="Posts">
              {items.map((item) =>
                item.kind === 'heading' ? (
                  <TextHeading key={item.key} />
                ) : (
                  <GuideCard key={item.key} guide={item.row} words={search} showVisibility={signedIn} isNew={isNewSince(item.row.publishedAt ?? item.row.lastPublishedAt, previous)} />
                )
              )}
            </ul>
            <Pagination {...list.bar(page.data, page.isFetching)} noun="posts" />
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

function TextHeading() {
  return (
    <li className="pb-3 pt-2" role="presentation">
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
}

export const GuideCard = memo(
  function GuideCard({ guide: g, words, showVisibility, isNew }: CardProps) {
    const day = guideDay(g);
    // Daily and monthly updates lead with their date (the day first published); a post short enough is read whole here
    const dated = isDatedKind(g.kind);
    const datedDay = dated ? (g.publishedAt ? formatInstant(g.publishedAt, undefined, 'date') : day) : '';
    const shortText = g.match !== 'text' ? g.shortText : null;
    // Its one picture, drawn by the post renderer's own image block (fetched with the session or the public route, only near
    // the screen, its space kept from width and height)
    const shortImage = useMemo(() => (shortText && g.shortImage ? [{ type: 'image' as const, ...g.shortImage, caption: g.shortImage.caption ?? undefined }] : null), [shortText, g.shortImage]);
    return (
      <li className="min-w-0 pb-3">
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
            <Link to={guidePath(g.slug)} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">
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
                <Link to={guidePath(g.slug)} className="ml-auto inline-flex min-h-[32px] items-center text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]" aria-label={`Open ${g.title}`}>
                  Open
                </Link>
              )}
            </div>
          )}
        </div>
      </li>
    );
  },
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
