// The long-guide reader's side pieces (contract sections 14 and 15): "On this page" from the outline (every section and its
// sub-headings; virtualised past 60 rows; the section being read highlighted), "Search in this guide" (the guide's own search
// on the service, which also covers parts not loaded yet; the "/" key, never the browser's Ctrl+F), and the reading progress
// bar worked out from the outline's lengths.
import { ListTree, Search } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { appBarElement, appTop, onAppTopChange } from '../../lib/appTop';
import type { ApiFindHit, ApiOutlineSection } from '../../api/blogs';
import { Disclosure } from '../../components/Disclosure';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { Button, cx } from '../../components/ui';
import { blockSpacer, VirtualList, type RowMeasure } from '../../components/VirtualList';
import { firstBelow, progressFromOutline } from '../../domain/guideSections';
import { highlightParts } from '../../domain/guides';
import { useFindInGuide } from '../../hooks/useGuides';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useKeys } from '../../keyboard/useKeys';

export const sectionDomId = (id: string) => `sec-${id}`;

/** The outline as rows: each section, then its sub-headings. */
export interface OutlineRow {
  key: string;
  sectionId: string;
  text: string;
  level: 2 | 3;
  anchor: string;
}
export function outlineRows(outline: readonly ApiOutlineSection[]): OutlineRow[] {
  return outline.flatMap((s) => [
    { key: s.id, sectionId: s.id, text: s.title, level: 2 as const, anchor: sectionDomId(s.id) },
    ...(s.subheadings ?? []).slice(0, 30).map((h) => ({ key: `${s.id}:${h.anchor}`, sectionId: s.id, text: h.text, level: 3 as const, anchor: h.anchor })),
  ]);
}

/** The section being read: watched with an IntersectionObserver on the sections in the page (no scroll listener). */
function useCurrentSection(ids: readonly string[], loadedCount: number): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(top.target.getAttribute('data-section-id'));
      },
      { rootMargin: '-80px 0px -60% 0px' },
    );
    for (const id of ids) {
      const el = document.getElementById(sectionDomId(id));
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [ids, loadedCount]);
  return current;
}

const outlineKey = (r: OutlineRow) => r.key;

/** "On this page": beside the text from 1024 px (sticky, scrolls on its own), a menu above it on smaller screens. */
export function OnThisPage({ outline, loadedCount, onJump }: { outline: readonly ApiOutlineSection[]; loadedCount: number; onJump: (row: OutlineRow) => void }) {
  const rows = useMemo(() => outlineRows(outline), [outline]);
  const ids = useMemo(() => outline.map((s) => s.id), [outline]);
  const current = useCurrentSection(ids, loadedCount);
  if (rows.length < 2) return null;
  return (
    <>
      <div className="no-print mb-6 lg:hidden">
        <Disclosure
          summary={
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800">
              <ListTree className="h-4 w-4" aria-hidden="true" /> On this page
            </span>
          }
          className="rounded-2xl bg-white ring-1 ring-slate-200"
          panelClassName="px-4 pb-3"
        >
          <OutlineList rows={rows} current={current} onJump={onJump} className="max-h-[60vh]" />
        </Disclosure>
      </div>
      <nav aria-label="On this page" className="no-print hidden lg:sticky lg:top-[calc(var(--app-top,56px)+1.5rem)] lg:block">
        <p className="text-label-md font-semibold uppercase text-slate-500">On this page</p>
        <OutlineList rows={rows} current={current} onJump={onJump} className="mt-2 max-h-[calc(100dvh-10rem)]" />
      </nav>
    </>
  );
}

/** The outline rows in a box that scrolls on its own (virtualised past 60 rows: a book can have thousands of headings). */
function OutlineList({ rows, current, onJump, className }: { rows: readonly OutlineRow[]; current: string | null; onJump: (row: OutlineRow) => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} className={cx('scroll-thin overflow-y-auto overscroll-contain border-l border-slate-200 text-sm', className)}>
      <VirtualList rows={rows} scrollRef={box} estimate={32} getKey={outlineKey} spacer={blockSpacer}>
        {(r, measure) => <OutlineLink key={r.key} row={r} current={r.level === 2 && r.sectionId === current} onJump={onJump} measure={measure} />}
      </VirtualList>
    </div>
  );
}

const OutlineLink = memo(function OutlineLink({ row: r, current, onJump, measure = {} }: { row: OutlineRow; current: boolean; onJump: (row: OutlineRow) => void; measure?: RowMeasure }) {
  return (
    <div {...measure}>
      <a
        href={`#${r.anchor}`}
        onClick={(e) => {
          e.preventDefault();
          onJump(r);
        }}
        aria-current={current ? 'location' : undefined}
        className={cx(
          '-ml-px block border-l py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:py-2.5',
          r.level === 3 ? 'pl-6' : 'pl-3',
          current ? 'border-brand-500 font-semibold text-slate-900' : 'border-transparent text-slate-600 hover:border-brand-400 hover:text-slate-900',
        )}
      >
        {r.text}
      </a>
    </div>
  );
});

const hitKey = (h: ApiFindHit) => `${h.sectionId}:${h.position}`;
const HITS_PAGE = 20;

/** "Search in this guide": the service's search over every section (loaded or not); a hit opens its section. */
export function FindInGuide({ slug, onOpen }: { slug: string; onOpen: (sectionId: string) => void }) {
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const pages = useKeysetPages(`${slug}:${asked}`, HITS_PAGE);
  const find = useFindInGuide(slug, asked, { cursor: pages.cursor, limit: pages.pageSize });
  useLearnNext(pages, find.data, !find.isPlaceholderData);
  useKeys('Post', [{ id: 'findInGuide', run: () => input.current?.focus() }]);
  return (
    <section className="no-print space-y-2" aria-label="Search in this post">
      <form
        role="search"
        className="flex max-w-[70ch] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(typed);
        }}
      >
        <label htmlFor="find-in-guide" className="sr-only">
          Search in this post
        </label>
        <span className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          {/* As tall as the shared button beside it (36 px, 48 px under a finger) */}
          <input ref={input} id="find-in-guide" type="search" className="input h-9 pl-9 [@media(pointer:coarse)]:h-12" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} placeholder="Search in this post ( / )" />
        </span>
        <Button type="submit" variant="secondary">
          Find
        </Button>
      </form>
      {asked.trim().length > 0 && asked.trim().length < 3 && <p className="text-xs text-slate-600">Type at least 3 letters.</p>}
      {asked.trim().length >= 3 &&
        (find.error && !find.data ? (
          <LoadFailed error={find.error} onRetry={find.refetch} what="the search" />
        ) : !find.data ? (
          <p className="text-sm text-slate-500">Searching…</p>
        ) : find.data.rows.length === 0 ? (
          <p className="text-sm text-slate-600">Not found in this post.</p>
        ) : (
          <div className="max-w-[70ch] rounded-2xl bg-white p-3 ring-1 ring-slate-200">
            <ul className="divide-y divide-slate-100">
              {find.data.rows.map((h) => (
                <li key={hitKey(h)}>
                  <button type="button" onClick={() => onOpen(h.sectionId)} className="block w-full rounded-lg px-2 py-2 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                    <span className="block font-medium text-slate-900">{h.title}</span>
                    {h.snippet && (
                      <span className="block text-sm text-slate-600">
                        {highlightParts(h.snippet, asked).map((p, i) => (p.match ? <strong key={i} className="font-semibold text-slate-900">{p.text}</strong> : <span key={i}>{p.text}</span>))}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            <Pagination {...pages.bar(find.data, find.isFetching)} onPageSizeChange={undefined} keyboard={false} noun="places" />
          </div>
        ))}
    </section>
  );
}

/**
 * A thin bar under the top bar that fills by length read, from the outline (a section not drawn yet counts at its length). It
 * writes its own width once a frame on scroll, so scrolling re-renders nothing.
 */
/** Where reading is: this far below the top bar's lower edge counts as the line being read. */
export const READ_LINE = 24;

/** The line's own box: along the bar's lower edge when it is drawn inside the bar, else the top of the window. */
export const progressLineClass = (inBar: boolean) =>
  cx('no-print pointer-events-none z-10 h-[3px] overflow-hidden', inBar ? 'absolute inset-x-0 bottom-0' : 'fixed inset-x-0 top-0');

/** How far through the guide, 0 to 1, from the outline's lengths and where the reading line crosses the sections. */
export function readingProgress(
  lengths: readonly number[],
  sections: readonly { top: number; bottom: number }[],
  readLine: number,
  /** The window's bottom edge and how far the page can still scroll, in px. Near the end the page cannot bring the last lines up
   *  to the reading line (the end of the page sits below them), so the line slides down to the window's bottom over the last
   *  stretch of scrolling: the bar fills steadily and is full exactly when the page is at its end (owner's review, 27 Nov 2026). */
  end?: { viewBottom: number; remaining: number },
): number {
  let line = readLine;
  if (end) {
    const span = end.viewBottom - readLine;
    const left = Math.max(0, end.remaining);
    if (span > 0 && left < span) line = end.viewBottom - left;
  }
  const i = firstBelow(sections.length, (n) => sections[n].bottom, line);
  let p: number;
  if (i < sections.length) {
    const s = sections[i];
    const h = s.bottom - s.top;
    p = progressFromOutline(lengths, i, h > 0 ? (line - s.top) / h : 0);
  } else p = sections.length >= lengths.length ? 1 : progressFromOutline(lengths, sections.length, 0);
  return Math.min(1, Math.max(0, p));
}

/**
 * The reading progress line, ON the lower edge of the page's top bar (27 Nov 2026, owner's review: as a fixed line at a
 * measured height it crossed the side menu and sat below the bar, over the text). It is drawn inside the bar
 * (lib/appTop.ts appBarElement, a portal): the bar is sticky, so it is the containing block, and the line has exactly the
 * bar's width at every screen size (the content column beside the side menu on a wide screen, the whole width on a phone).
 * With no bar drawn it falls back to the top of the window.
 */
export function OutlineProgress({ outline, container }: { outline: readonly ApiOutlineSection[]; container: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(() => appBarElement());
  const lengths = useMemo(() => outline.map((s) => s.textLength), [outline]);
  // The bar can change (a layout switch, the phone strip appearing): follow it
  useEffect(() => {
    setHost(appBarElement());
    return onAppTopChange(() => setHost(appBarElement()));
  }, []);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const root = container.current;
      if (!root || !bar.current) return;
      const boxes = Array.from(root.querySelectorAll<HTMLElement>('[data-section-id]'), (el) => el.getBoundingClientRect());
      const doc = document.documentElement;
      const end = { viewBottom: window.innerHeight, remaining: doc.scrollHeight - window.innerHeight - window.scrollY };
      bar.current.style.transform = `scaleX(${readingProgress(lengths, boxes, appTop() + READ_LINE, end)})`;
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    return () => {
      window.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [lengths, container, host]);
  const line = (
    <div className={progressLineClass(!!host)} aria-hidden="true" data-guide-progress="">
      <div ref={bar} className="h-full origin-left scale-x-0 bg-brand-500 transition-transform duration-75 ease-linear motion-reduce:transition-none" />
    </div>
  );
  return host ? createPortal(line, host) : line;
}
