// Help > Guides > a guide (/blogs/:slug, web 0.1.0; contract sections 8, 10, 11, 12, 14 and 15). A guide is stored as sections:
// the page opens with the outline and the first part of the sections, then loads the next parts IN ORDER in the background until
// the whole guide is in the page (so Ctrl+F, heading links, printing and screen readers have all of it). Nothing is ever put
// above the place being read: a jump to a chapter not loaded yet loads the parts up to it, then scrolls. On a data-saving or
// slow connection nothing loads in the background: the next part loads near the end, with "Load more". Each section is drawn
// whole (never virtualised); a guide over 100,000 characters lets the browser skip laying out off-screen sections
// (content-visibility, sized from their length; all visible on paper). The end (the helpful question, the series, related
// guides) shows once the last part is in. Back to the guide puts the reader at the section and offset they left (this tab).
// Top: breadcrumbs (Blog > its category), category, tags, "Updated", reading time, the one h1, the summary, Print, and "Search in
// this guide" ("/"). Signed out it reads the public routes and a guide that is not public asks the person to sign in.
import { ArrowLeft, ChevronRight, Clock, FilePen, FileQuestion, Printer, RotateCcw } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, Navigate, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { GUIDE_KINDS, guideChanged, guideNotFound, guidesUnavailable, kindLabel, type ApiOutlineSection, type ApiSection } from '../../api/blogs';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { ArticleBody } from '../../components/ArticleBody';
import { guideFromOf } from '../../components/GuideLink';
import { LoadMore } from '../../components/LoadMore';
import { ErrorRef, LoadFailed } from '../../components/messages';
import { Button, EmptyState, SkeletonForm } from '../../components/ui';
import { keepLoading, loadedSections, pagesOfRevision, revisionMixed, sectionAnchors, sectionHeight } from '../../domain/guideSections';
import { useActor } from '../../hooks/useActor';
import { useGuide, useGuideSectionPages, useReloadGuide, useSignedIn } from '../../hooks/useGuides';
import { isDataSaving, readGuidePosition, saveGuidePosition } from '../../lib/scrollRestore';
import { editorPath, guidePath, GuidesUnavailable, KindBadge, SECONDARY_LINK, SignInToRead, VisibilityBadge } from './guideParts';
import { FindInGuide, OnThisPage, OutlineProgress, sectionDomId, type OutlineRow } from './guideOutline';
import { guideDay } from './Guides';
import { HelpfulQuestion, RelatedGuides, SeriesLinks, useDocumentTitle } from './readerParts';
import { TagChips } from './tagParts';

const BACK = 'inline-flex min-h-[36px] items-center gap-1.5 rounded text-sm font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]';
/** Over this many characters the browser may skip drawing off-screen sections (contract section 15). */
export const SKIP_DRAWING_FROM = 100_000;
/** One part of the sections, as the service cuts it (for the "3 of 12 parts" line). */
const PART_CHARS = 150_000;

/** "This guide is not available": a guide missing, taken down, or for other readers. */
export function GuideNotAvailable() {
  return (
    <EmptyState
      icon={FileQuestion}
      title="This post is not available"
      description="It may have been taken down, it is for other readers, or the address is not right."
      action={
        <Link to="/blogs" className={SECONDARY_LINK}>
          See all posts
        </Link>
      }
    />
  );
}

/** How many parts the guide comes in, about (at least the ones loaded, and one more while more remain). */
export const partsOf = (totalLength: number, loaded: number, more: boolean) => Math.max(loaded + (more ? 1 : 0), Math.ceil(Math.max(1, totalLength) / PART_CHARS));

export default function GuideReader() {
  const { slug } = useParams();
  const { pathname, search, hash, state } = useLocation();
  // Opened from a screen's guide link (components/GuideLink.tsx): offer the way back to it, top and foot
  const from = guideFromOf(state);
  const backToScreen = from && (
    <Link to={from.to} className={`${BACK} no-print`}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to {from.label}
    </Link>
  );
  const signedIn = useSignedIn();
  const actor = useActor();
  const guide = useGuide(slug);
  const g = guide.data;
  useDocumentTitle(g?.title ?? null);

  if (guide.error && !g) {
    return (
      <div className="space-y-4">
        <Crumbs kind={null} />
        {guidesUnavailable(guide.error) ? <GuidesUnavailable /> : guideNotFound(guide.error) ? signedIn ? <GuideNotAvailable /> : <SignInToRead path={pathname} /> : <LoadFailed error={guide.error} onRetry={guide.refetch} what="this post" />}
      </div>
    );
  }
  if (!g || !slug) {
    return (
      <div className="space-y-4">
        <Crumbs kind={null} />
        <SkeletonForm fields={6} />
      </div>
    );
  }
  // An old address of the post (its slug was changed since: 0.2.0 part 5-8e): the service answers the post with its current slug,
  // and the page moves there in place (the heading link after # and the way back to the screen kept)
  if (g.slug && g.slug !== slug) return <Navigate to={`${guidePath(g.slug)}${search}${hash}`} replace state={state} />;
  const mayEdit = signedIn && !!g.id && actor.can(DESK_ACCESS.guidesManage);
  const totalLength = g.totalLength ?? g.outline.reduce((n, s) => n + s.textLength, 0);
  return (
    <article className="print-page space-y-6" aria-labelledby="guide-title">
      {backToScreen}
      <Crumbs kind={g.kind ?? null} />
      <header className="max-w-[70ch] space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <KindBadge kind={g.kind} />
          {signedIn && g.visibility && g.visibility !== 'STAFF' && <VisibilityBadge visibility={g.visibility} />}
          {guideDay(g) && <span>Updated {guideDay(g)}</span>}
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {readingTime(totalLength)}
          </span>
        </div>
        <h1 id="guide-title" className="break-words font-display text-headline-sm font-bold text-slate-900 sm:text-headline-md">
          {g.title}
        </h1>
        {g.summary && <p className="break-words text-body-lg leading-7 text-slate-600">{g.summary}</p>}
        <TagChips tags={g.tags} />
        {mayEdit && (
          <Link to={editorPath(g.id!)} className={`${SECONDARY_LINK} no-print`}>
            <FilePen className="h-4 w-4" aria-hidden="true" /> Edit this post
          </Link>
        )}
      </header>
      <Sections key={`${slug}:${g.revisionId ?? ''}`} slug={slug} revisionId={g.revisionId ?? ''} outline={g.outline} totalLength={totalLength} publicImages={!signedIn}>
        {signedIn && <HelpfulQuestion key={g.slug} guide={g} />}
        <SeriesLinks previous={g.series?.previous} next={g.series?.next} />
        <RelatedGuides kind={g.kind ?? null} tagged={(g.tags?.length ?? 0) > 0} slug={g.slug} />
      </Sections>
      <footer className="no-print flex max-w-[70ch] flex-wrap gap-x-6 gap-y-1 border-t border-slate-200 pt-4">
        {backToScreen}
        <Link to="/blogs" className={BACK}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the blog
        </Link>
      </footer>
    </article>
  );
}

/** "12 min read" at 200 words a minute, from the outline's characters (about 6 characters a word). */
export const readingTime = (chars: number) => `${Math.max(1, Math.round(chars / 6 / 200)).toLocaleString('en-IN')} min read`;

interface SectionsProps {
  slug: string;
  /** The published revision the outline belongs to: its sections pages must carry the same (section 16.8). */
  revisionId: string;
  outline: readonly ApiOutlineSection[];
  totalLength: number;
  publicImages: boolean;
  /** The end of the guide: shown once the last part is in. */
  children: React.ReactNode;
}

function Sections({ slug, revisionId, outline, totalLength, publicImages, children }: SectionsProps) {
  const pages = useGuideSectionPages(slug, revisionId);
  // Only the parts of the revision on screen; a part of a newer one (or 409 GUIDE_CHANGED) means the guide was republished
  const loaded = useMemo(() => loadedSections(pagesOfRevision(pages.data?.pages ?? [], revisionId)), [pages.data, revisionId]);
  const changed = guideChanged(pages.error) || revisionMixed(pages.data?.pages ?? [], revisionId);
  const reload = useReloadGuide(slug);
  const box = useRef<HTMLDivElement>(null);
  const navigation = useNavigationType();
  // Read once: the browser's data-saving hint and connection (a hint, not live)
  const [saving] = useState(() => (typeof navigator === 'undefined' ? false : isDataSaving(navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } })));
  const [target, setTarget] = useState<{ sectionId: string; offset: number } | null>(() => (navigation === 'POP' ? readGuidePosition(slug) : null));
  const [printing, setPrinting] = useState(false);
  const more = !!pages.hasNextPage;
  const failed = pages.isFetchNextPageError || (!!pages.error && !pages.data);
  const busy = pages.isFetching;
  const wanted = target ? !loaded.has(target.sectionId) && outline.some((s) => s.id === target.sectionId) : false;

  // In order, part after part: in the background (not on a data-saving connection), or up to a chapter asked for, or all before printing
  useEffect(() => {
    if (keepLoading({ hasNextPage: more, isFetching: busy, failed, stopped: changed || (saving && !wanted && !printing) })) void pages.fetchNextPage();
  }, [more, busy, failed, changed, saving, wanted, printing, pages]);

  // The chapter asked for (a jump, or the place left on Back) is in: scroll there
  useEffect(() => {
    if (!target || wanted || !loaded.has(target.sectionId)) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(sectionDomId(target.sectionId));
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + target.offset - 72, behavior: 'instant' as ScrollBehavior });
      setTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, wanted, loaded]);

  // Everything is in: print
  useEffect(() => {
    if (!printing || more) return;
    const frame = requestAnimationFrame(() => {
      setPrinting(false);
      window.print();
    });
    return () => cancelAnimationFrame(frame);
  }, [printing, more]);

  // Remember the place for Back (this tab): the section at the top and how far into it, once a frame while scrolling
  useEffect(() => {
    let frame = 0;
    const keep = () => {
      frame = 0;
      const els = box.current?.querySelectorAll<HTMLElement>('[data-section-id]');
      if (!els?.length) return;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.bottom > 80) {
          saveGuidePosition(slug, { sectionId: el.dataset.sectionId!, offset: Math.max(0, 80 - r.top) });
          return;
        }
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(keep);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [slug]);

  const jump = useCallback((row: OutlineRow) => {
    if (row.level === 3) {
      const el = document.getElementById(row.anchor);
      if (el) {
        el.scrollIntoView({ block: 'start' });
        return;
      }
    }
    setTarget({ sectionId: row.sectionId, offset: 0 });
  }, []);
  const open = useCallback((sectionId: string) => setTarget({ sectionId, offset: 0 }), []);

  const shown = useMemo(() => {
    // Only the sections in order up to the first one not loaded: nothing is ever put above what is on screen
    const out: { outline: ApiOutlineSection; body: ApiSection }[] = [];
    for (const s of outline) {
      const body = loaded.get(s.id);
      if (!body) break;
      out.push({ outline: s, body });
    }
    return out;
  }, [outline, loaded]);
  const skipDrawing = totalLength > SKIP_DRAWING_FROM;
  const done = !more && !changed && shown.length > 0 && !pages.isFetchingNextPage;
  const parts = partsOf(totalLength, pages.data?.pages.length ?? 0, more);

  if (pages.error && !pages.data && !changed) return <LoadFailed error={pages.error} onRetry={pages.refetch} what="this post's text" />;
  return (
    <>
      <OutlineProgress outline={outline} container={box} />
      {/* The search and Print end with the text column (70ch), not over the outline beside it */}
      <div className="no-print flex max-w-[70ch] flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <FindInGuide slug={slug} onOpen={open} />
        </div>
        <Button variant="secondary" busy={printing} busyLabel="Getting it all…" onClick={() => setPrinting(true)}>
          <Printer className="h-4 w-4" aria-hidden="true" /> Print
        </Button>
      </div>
      <div className={outline.length >= 2 ? 'lg:grid lg:grid-cols-[minmax(0,70ch)_15rem] lg:items-start lg:gap-10 xl:gap-12' : undefined}>
        {/* Stretched to the text column's height (13 Dec 2026): with the grid's items-start this cell was only as tall as the
            outline, so its sticky "On this page" scrolled away and left the right column empty while reading */}
        <div className="lg:order-2 lg:self-stretch">
          <OnThisPage outline={outline} loadedCount={shown.length} onJump={jump} />
        </div>
        <div ref={box} className="min-w-0 max-w-[70ch] lg:order-1">
          {!pages.data && !changed ? (
            <SkeletonForm fields={6} />
          ) : (
            shown.map(({ outline: o, body }) => <SectionView key={o.id} outline={o} section={body} skipDrawing={skipDrawing} publicImages={publicImages} />)
          )}
          {(pages.data || changed) && !done && (
            <div className="no-print mt-6 space-y-2">
              {changed ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200" role="alert">
                  This post was updated while you were reading. What is here stays until you reload.
                  <Button size="sm" variant="secondary" onClick={reload}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reload
                  </Button>
                </div>
              ) : failed ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-rose-700" role="alert">
                  The next part did not load. What is here stays.
                  <Button size="sm" variant="secondary" onClick={() => void pages.fetchNextPage()}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Retry
                  </Button>
                  <ErrorRef error={pages.error} />
                </div>
              ) : saving && !wanted && !printing ? (
                <LoadMore hasNextPage={more} isFetchingNextPage={pages.isFetchingNextPage} isFetchNextPageError={pages.isFetchNextPageError} error={pages.error} fetchNextPage={pages.fetchNextPage} shown={shown.length} noun={['section', 'sections']} />
              ) : (
                <p className="text-xs text-slate-500">
                  Loading the rest of this post: {Math.min(pages.data?.pages.length ?? 0, parts)} of {parts} parts
                </p>
              )}
            </div>
          )}
          <p className="sr-only" aria-live="polite">
            {done && (pages.data?.pages.length ?? 0) > 1 ? 'Whole post loaded' : ''}
          </p>
          {done && <div className="mt-10 space-y-6">{children}</div>}
        </div>
      </div>
    </>
  );
}

/** A section's own space while the browser skips drawing it (a long guide only): about its height from its length. */
export const sectionStyle = (textLength: number, skip: boolean): CSSProperties | undefined =>
  skip ? { contentVisibility: 'auto', containIntrinsicSize: `auto ${sectionHeight(textLength)}px` } : undefined;

const SectionView = memo(function SectionView({ outline: o, section: s, skipDrawing, publicImages }: { outline: ApiOutlineSection; section: ApiSection; skipDrawing: boolean; publicImages: boolean }) {
  const anchors = useMemo(() => sectionAnchors(s.blocks, o.subheadings, `${o.id}-`), [s.blocks, o.subheadings, o.id]);
  const headingId = `${sectionDomId(o.id)}-h`;
  return (
    <section id={sectionDomId(o.id)} data-section-id={o.id} aria-labelledby={headingId} className="guide-section mt-10 scroll-mt-24 first:mt-0" style={sectionStyle(o.textLength, skipDrawing)}>
      <h2 id={headingId} className="font-display text-title-lg font-semibold text-slate-900">
        {s.title || o.title}
      </h2>
      <ArticleBody blocks={s.blocks} anchors={anchors} publicImages={publicImages} className="mt-4" />
    </section>
  );
});

function Crumbs({ kind }: { kind: string | null }) {
  // A category this app knows links to the list of it; one it does not know (a newer service) shows no link
  const known = !!kind && (GUIDE_KINDS as readonly string[]).includes(kind);
  return (
    <nav aria-label="Breadcrumb" className="no-print">
      <ol className="flex min-w-0 flex-wrap items-center gap-1 text-sm text-slate-600">
        <li>
          <Link to="/blogs" className={BACK}>
            Blog
          </Link>
        </li>
        {kind && known && (
          <>
            <li aria-hidden="true">
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </li>
            <li>
              <Link to={`/blogs?kind=${encodeURIComponent(kind)}`} className={BACK}>
                {kindLabel(kind)}
              </Link>
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}
