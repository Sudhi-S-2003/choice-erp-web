// The post's settings in the editor (blog redesign, 13 Dec 2026; were one "Post details" fold): grouped cards in the side panel
// from 1280 px, under the writing on a smaller screen. Each group opens and closes on its own and says what it holds when
// closed:
// - Who can read it: Signed-in staff, Public (asked first) or Chosen readers (staff groups and people), and its books;
// - Category and tags: the category, up to 10 tags (made here when new), a series;
// - Search and list preview: the post as the blog's list and search show it (category, title, summary, tags), with the title
//   and summary counted against their limits. The service sends no search-engine title or description of its own (support
//   keeps none), so this shows the app's own list, which is where readers find a post;
// - About this post: who wrote it and when, first and last published, its size. Read only: the service keeps the author and
//   the dates itself (no author field, no scheduled publish).
// Everything here is saved with Save draft, except the readers and books of a saved post, which change as you pick them.
import { CalendarClock, Globe, Tag, UsersRound } from 'lucide-react';
import { type Dispatch, type ReactNode } from 'react';
import { GUIDE_BOOKS, GUIDE_KINDS, KIND_LABEL, VISIBILITY_LABEL, type ApiAudience, type ApiManagedGuide, type GuideKind, type GuideVisibility } from '../../../api/blogs';
import { Disclosure } from '../../../components/Disclosure';
import { Badge, Segmented, Select, cx } from '../../../components/ui';
import { GUIDE_LIMITS } from '../../../domain/guides';
import { formatInstant } from '../../../lib/time';
import { companyName } from '../../../real/companies';
import { guidePath, KindBadge, VisibilityBadge } from '../../help/guideParts';
import { AudiencePicker, reachWords } from './AudiencePicker';
import { TagPicker } from './TagPicker';
import { audienceFrom, type EditorAction, type EditorState } from './editorModel';

const KIND_OPTIONS = GUIDE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));
const VISIBILITY_OPTIONS = (['STAFF', 'PUBLIC', 'RESTRICTED'] as const).map((v) => ({ value: v, label: VISIBILITY_LABEL[v] }));

export const VISIBILITY_WORDS: Readonly<Record<GuideVisibility, string>> = {
  STAFF: 'Everyone signed in to the app can read it.',
  PUBLIC: 'Anyone with the link can read it, without signing in.',
  RESTRICTED: 'Only the staff groups and people on its reader list can read it.',
};

/** A search engine's result line shows about this many characters of a public post's title (the page's own title); the blog list shows it whole. */
export const TITLE_GOOD = 60;

export interface PostSettingsProps {
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
  ids: string;
  guide: ApiManagedGuide | null;
  status: string;
  publishedAt: string | null;
  chooseVisibility: (v: GuideVisibility) => void;
  audienceDispatch: Dispatch<EditorAction>;
  morePeople?: { has: boolean; loading: boolean; load: () => Promise<ApiAudience['people']> };
  /** Shown in the side panel (20rem): the readers' pickers in one column. */
  inPanel?: boolean;
}

export function PostSettings({ state, dispatch, ids, guide, status, publishedAt, chooseVisibility, audienceDispatch, morePeople, inPanel = false }: PostSettingsProps) {
  const readers = state.visibility === 'PUBLIC' ? 'Anyone with the link' : state.visibility === 'RESTRICTED' ? reachWords(state.audience) : 'Signed-in staff';
  const books = state.visibility === 'PUBLIC' || state.books.length === 0 ? 'every book' : state.books.join(' and ');
  return (
    <div className="space-y-4">
      <Group title="Who can read it" icon={UsersRound} closed={`${readers} · ${books}`} defaultOpen>
        <div className="space-y-2">
          <span className="label">
            Visibility
          </span>
          <Segmented ariaLabel="Who reads it" value={state.visibility} onChange={(v) => void chooseVisibility(v)} options={VISIBILITY_OPTIONS} />
          <p className="text-xs text-slate-600">{VISIBILITY_WORDS[state.visibility]}</p>
          {state.visibility === 'RESTRICTED' && (
            <AudiencePicker
              audience={state.audience}
              stacked={inPanel}
              dispatch={audienceDispatch}
              morePeople={morePeople && { has: morePeople.has, loading: morePeople.loading, load: () => void morePeople.load().then((people) => dispatch({ type: 'addPeople', people: audienceFrom({ groups: [], people, nextCursor: null }).people })) }}
            />
          )}
        </div>
        <BooksField state={state} dispatch={dispatch} ids={ids} />
      </Group>

      <Group title="Category and tags" icon={Tag} closed={`${KIND_LABEL[state.kind]} · ${state.tags.length ? `${state.tags.length} tag${state.tags.length === 1 ? '' : 's'}` : 'no tags'}`} defaultOpen>
        <div>
          <label htmlFor={`${ids}-kind`} className="label">
            Category
          </label>
          <Select id={`${ids}-kind`} value={state.kind} onChange={(v) => dispatch({ type: 'kind', value: v as GuideKind })} options={KIND_OPTIONS} />
        </div>
        <TagPicker id={`${ids}-tags`} tags={state.tags} dispatch={dispatch} />
        <fieldset className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
          <legend className="label">Series (optional)</legend>
          <input aria-label="Series name" className="input font-mono" value={state.seriesKey} maxLength={60} placeholder="tally-connector" spellCheck={false} onChange={(e) => dispatch({ type: 'series', key: e.target.value, part: state.seriesPart })} />
          <input aria-label="Part" className="input" inputMode="numeric" value={state.seriesPart} placeholder="Part" onChange={(e) => dispatch({ type: 'series', key: state.seriesKey, part: e.target.value })} />
          <p className="col-span-2 text-xs text-slate-500">Posts that follow one another: readers get Previous and Next links.</p>
        </fieldset>
      </Group>

      <Group title="Search and list preview" icon={Globe} closed={`${state.title.trim().length} and ${state.summary.trim().length} characters`} defaultOpen>
        <ListingPreview state={state} />
      </Group>

      <Group title="About this post" icon={CalendarClock} closed={guide?.createdByName ? `Written by ${guide.createdByName}` : 'Not saved yet'}>
        <PostFacts guide={guide} status={status} publishedAt={publishedAt} />
      </Group>
    </div>
  );
}

/** A settings card that opens and closes; closed, it says what it holds in one line. */
function Group({ title, icon: Icon, closed, defaultOpen = false, children }: { title: string; icon: typeof Tag; closed: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <Disclosure
      defaultOpen={defaultOpen}
      className="card"
      summaryClassName="px-4 py-3"
      panelClassName="space-y-4 border-t border-slate-100 px-4 pb-4 pt-3"
      summary={
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-900">{title}</span>
            <span className="block truncate text-xs text-slate-500">{closed}</span>
          </span>
        </span>
      }
    >
      {children}
    </Disclosure>
  );
}

/** A count against a limit, amber past the length a search result line shows. */
function Count({ n, good, max, label }: { n: number; good?: number; max: number; label: string }) {
  const long = good !== undefined && n > good;
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
      <span className="font-medium text-slate-700">{label}</span>
      <span className={cx('tabular-nums', n > max ? 'font-semibold text-rose-700' : long ? 'text-amber-800' : 'text-slate-500')}>
        {n.toLocaleString('en-IN')} of {max.toLocaleString('en-IN')}
        {long && n <= max && ` · search engines may cut it after ${good}`}
      </span>
    </p>
  );
}

/** The post as the blog's list and search show it, from the editor's words (saved or not). */
export function ListingPreview({ state }: { state: EditorState }) {
  const title = state.title.trim();
  const summary = state.summary.trim();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="How the post shows in the blog list">
        <div className="flex flex-wrap items-center gap-1.5">
          <KindBadge kind={state.kind} />
          {state.visibility !== 'STAFF' && <VisibilityBadge visibility={state.visibility} />}
        </div>
        <p className={cx('mt-2 break-words font-display text-title-sm font-semibold', title ? 'text-slate-900' : 'text-slate-400')}>{title || 'The post title'}</p>
        <p className="mt-0.5 break-words font-mono text-[11px] text-emerald-800 [overflow-wrap:anywhere]">
          {state.visibility === 'PUBLIC' ? origin : ''}
          {guidePath(state.slug || 'address')}
        </p>
        <p className={cx('mt-1.5 line-clamp-3 break-words text-sm leading-6', summary ? 'text-slate-600' : 'italic text-slate-400')}>{summary || 'No summary: readers see the title only. Add one or two sentences on what the post answers.'}</p>
        {state.tags.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-1">
            {state.tags.slice(0, 5).map((t) => (
              <Badge key={t.id}>{t.name}</Badge>
            ))}
            {state.tags.length > 5 && <span className="text-xs text-slate-500">{state.tags.length - 5} more</span>}
          </p>
        )}
      </div>
      <Count label="Title" n={title.length} good={state.visibility === 'PUBLIC' ? TITLE_GOOD : undefined} max={GUIDE_LIMITS.title.max} />
      <Count label="Summary" n={summary.length} max={GUIDE_LIMITS.summary} />
      <p className="text-xs text-slate-500">This is how the post shows in the blog&apos;s list and search, where readers find it. {state.visibility === 'PUBLIC' ? 'Search engines show its title; the app sends them no summary of its own yet.' : 'Only signed-in readers find it: search engines never see it.'}</p>
    </div>
  );
}

/** Who wrote the post and when, and its dates and size, as the service keeps them. */
function PostFacts({ guide, status, publishedAt }: { guide: ApiManagedGuide | null; status: string; publishedAt: string | null }) {
  if (!guide) return <p className="text-sm text-slate-600">Create the draft first: the author and dates are kept from then on.</p>;
  const rows: [string, ReactNode][] = [
    ['Written by', guide.createdByName ?? 'A former staff member'],
    ['Started', formatInstant(guide.createdAt, undefined, 'date') || '—'],
    ['First published', publishedAt ? formatInstant(publishedAt, undefined, 'date') : 'Not yet'],
    ['Last published', guide.lastPublishedAt ? formatInstant(guide.lastPublishedAt, undefined, 'date') : status === 'PUBLISHED' ? '—' : 'Not yet'],
    ['Size', `${(guide.sectionCount ?? 0).toLocaleString('en-IN')} sections · ${(guide.totalLength ?? 0).toLocaleString('en-IN')} characters`],
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-slate-500">{k}</dt>
          <dd className="break-words text-right text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The books a post is for (0.2.0, GROUPS.md section 3): none ticked, every book's staff read it; ticked, only staff of those books
 * (with the visibility's own rule). Live at once like the visibility. A public post is for every book: the boxes are off for it.
 */
function BooksField({ state, dispatch, ids }: { state: EditorState; dispatch: Dispatch<EditorAction>; ids: string }) {
  const open = state.visibility === 'PUBLIC';
  return (
    <fieldset className="space-y-2" aria-describedby={`${ids}-books-help`}>
      <legend className="label">Books</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {GUIDE_BOOKS.map((code) => (
          <label key={code} className={cx('flex min-h-[28px] items-center gap-2 text-sm [@media(pointer:coarse)]:min-h-[40px]', open && 'text-slate-400')}>
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={state.books.includes(code)} disabled={open} onChange={(e) => dispatch({ type: 'book', code, on: e.target.checked })} />
            {companyName(code)} <span className="font-mono text-xs text-slate-500">{code}</span>
          </label>
        ))}
      </div>
      <p id={`${ids}-books-help`} className="text-xs text-slate-600">
        {open ? 'A public post is for every book.' : state.books.length === 0 ? 'None ticked: staff of every book can read it.' : `Only staff of ${state.books.map(companyName).join(' and ')} can read it; others are told there is no such post.`}
      </p>
    </fieldset>
  );
}
