// The box every wide table sits in. A table wider than its card scrolls sideways inside it, and says so: a soft shadow on
// the side that has more, and two small arrows on the header row (the native scrollbar is at the bottom of a long table,
// where nobody sees it, and a thin strip where it is seen: the arrow is the easier target for a mouse with no sideways
// wheel). The header's words fade out under each arrow. The box is one Tab stop, so the arrow keys scroll it too.
//
// One scrollbar (20 Nov 2026): the page scrolls down, the box only sideways. A long list no longer scrolls inside a box of
// its own next to the page's scrollbar (two scrollbars, the wheel moving one or the other). Instead its header row floats:
// when the real header slides under the app's top bar while rows are still on screen, a copy of it shows there (at
// `--app-top`, lib/appTop.ts), with its cells as wide as the real ones (measured, and again whenever they change), kept in
// step with the sideways scroll, with the same arrows and shadows. A click on a control in the copy (a sort button, the
// select-all tick) presses the real one. The copy is for the eye and the mouse only (aria-hidden, no Tab stops): screen
// readers and the keyboard use the real header. A table inside a dialog scrolls with the dialog's body and never floats.
//
// Options:
// - `stickyFirst`: the first column stays in view while the rest scrolls (the customer, the document number);
// - `fill`: a long list (the header floats). Kept for the screens that pass it; `floatingHeader` says the same directly;
// - `boxClassName` and `scrollRef`: classes for the box itself, and the box handed back for a list that renders only the
//   rows in view (VirtualList measures where the rows start from it; with no height of its own the box does not scroll
//   down, so VirtualList follows the window). A table with `scrollRef` is a long register, so its header floats too.
// Scrolling is the browser's own: a sideways scroll stays in the box (overscroll-x-contain, so a swipe at the table's edge
// never turns into the browser's back gesture), the arrows glide unless the person asked for reduced motion
// (lib/scroll.ts), and the soft edge shadows fade in and out with what is left to see. Neither the shadows, the arrows nor
// the floating header print. Build the table inside from components/Table.tsx; its header band is opaque.
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type MutableRefObject, type ReactNode, type RefObject } from 'react';
import { appTop, onAppTopChange } from '../lib/appTop';
import { scrollBySmart } from '../lib/scroll';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface TableScrollProps {
  /** What the table is, for screen readers ("Customers and dues"). */
  label: string;
  children: ReactNode;
  /** The outer box's classes: usually `card`, or a border and rounding inside a card. */
  className?: string;
  stickyFirst?: boolean;
  /** A long list: its header row floats under the app's top bar (the same as `floatingHeader`). */
  fill?: boolean;
  /** The header row floats under the app's top bar while the rows are on screen. Default: `fill`, or a `scrollRef`. */
  floatingHeader?: boolean;
  /** False when the table inside takes focus itself (KeyTable): one Tab stop, not two. */
  focusable?: boolean;
  /** Extra classes on the scrolling box itself. */
  boxClassName?: string;
  /** Set to the scrolling box, for a list that renders only the rows in view (VirtualList). */
  scrollRef?: RefObject<HTMLDivElement>;
}

interface Edges {
  left: boolean;
  right: boolean;
}

// A mouse helper: under a finger the table is swiped sideways (and the edge shadow still says there is more), so the arrow,
// which would cover the header's words and is smaller than a touch target, is not drawn on a touch screen
const ARROW = 'flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-sm hover:text-slate-900 no-print [@media(pointer:coarse)]:hidden';
/** The fade of the header's colour under an arrow (a mouse helper too). */
const EDGE_FADE = 'pointer-events-none absolute top-0 z-[3] w-16 no-print [@media(pointer:coarse)]:hidden';
const SHADOW = 'pointer-events-none absolute inset-y-0 w-6 from-slate-900/10 to-transparent transition-opacity duration-base ease-standard no-print';
const SHADOW_LEFT = cx(SHADOW, 'left-0 bg-gradient-to-r');
const SHADOW_RIGHT = cx(SHADOW, 'right-0 bg-gradient-to-l');

export function TableScroll({ label, children, className, stickyFirst = false, fill = false, floatingHeader, focusable = true, boxClassName, scrollRef }: TableScrollProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const setBox = useCallback(
    (el: HTMLDivElement | null) => {
      box.current = el;
      // React 18 types a ref made by useRef(null) as read-only; the box is handed back the way React would set it
      if (scrollRef) (scrollRef as MutableRefObject<HTMLDivElement | null>).current = el;
    },
    [scrollRef],
  );
  const [edges, setEdges] = useState<Edges>({ left: false, right: false });
  const floats = floatingHeader ?? (fill || !!scrollRef);
  const [headHeight, setHeadHeight] = useState(0);

  // The header band the arrows sit on: its own colour (tinted headers included) and height, and the pinned first column's width,
  // so each arrow sits on a fade of the header's colour and the left one just after the pinned column (27 Nov 2026, owner's
  // review: an arrow covered the last header word, "CHA ›", and the left one sat at an arbitrary third of the width)
  const [band, setBand] = useState<{ bg: string; h: number; first: number } | null>(null);

  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
    const head = el.querySelector<HTMLElement>('thead');
    if (head) {
      const bg = getComputedStyle(head).backgroundColor;
      const h = head.offsetHeight;
      const first = stickyFirst ? (head.querySelector<HTMLElement>('th')?.offsetWidth ?? 0) : 0;
      setBand((b) => (b && b.bg === bg && b.h === h && b.first === first ? b : { bg, h, first }));
    }
  }, [stickyFirst]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, [measure]);

  const by = useCallback((dir: 1 | -1) => {
    const el = box.current;
    if (el) scrollBySmart(el, { left: dir * Math.max(el.clientWidth * 0.75, 160) });
  }, []);
  const scrollable = edges.left || edges.right;

  return (
    <div
      className={cx('relative min-w-0', floats && 'table-floating', className)}
      // How far a row brought into view by the keys must stay below the window's top: the floating header's height
      style={floats && headHeight ? ({ '--table-head-h': `${headHeight}px` } as CSSProperties) : undefined}
    >
      <div
        ref={setBox}
        role="region"
        aria-label={scrollable ? `${label} (scrolls sideways)` : label}
        tabIndex={focusable ? 0 : undefined}
        data-scrolled={edges.left || undefined}
        className={cx(
          // `relative`: an absolutely placed element in a cell (a screen-reader-only label) is then held and clipped by the
          // scroll box; otherwise it is placed against the outer box, escapes the clipping and widens the whole page on a phone
          'relative overflow-x-auto overscroll-x-contain rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500',
          stickyFirst && 'table-sticky-first',
          boxClassName,
        )}
      >
        {children}
      </div>
      {/* Where there is more: a shadow on that side, and an arrow on the header row (mouse and touch; keys scroll the box).
          The pinned first column draws its own line instead of the left shadow (index.css .table-sticky-first). */}
      <div aria-hidden="true" className={cx(SHADOW_LEFT, 'z-[3] rounded-l-[inherit]', edges.left && !stickyFirst ? 'opacity-100' : 'opacity-0')} />
      <div aria-hidden="true" className={cx(SHADOW_RIGHT, 'z-[3] rounded-r-[inherit]', edges.right ? 'opacity-100' : 'opacity-0')} />
      {/* The header words fade into the header's own colour under each arrow instead of being cut by it */}
      {band && edges.right && <div aria-hidden="true" className={cx(EDGE_FADE, 'right-0 rounded-tr-[inherit]')} style={{ height: band.h, background: `linear-gradient(to left, ${band.bg} 60%, transparent)` }} />}
      {band && edges.left && <div aria-hidden="true" className={cx(EDGE_FADE, !band.first && 'rounded-tl-[inherit]')} style={{ left: band.first, height: band.h, background: `linear-gradient(to right, ${band.bg} 60%, transparent)` }} />}
      {edges.left && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => by(-1)}
          className={cx(ARROW, 'absolute z-[4]')}
          style={{ left: (band?.first ?? 0) + 6, top: band ? Math.max(4, (band.h - 32) / 2) : 6 }}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
      {edges.right && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => by(1)} className={cx(ARROW, 'absolute right-1.5 z-[4]')} style={{ top: band ? Math.max(4, (band.h - 32) / 2) : 6 }}>
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
      {floats && <FloatingHeader box={box} stickyFirst={stickyFirst} firstWidth={band?.first ?? 0} edges={edges} scrollBy={by} onHeight={setHeadHeight} />}
    </div>
  );
}

/** Where a click in the copy lands in the real header: the same child, step by step from the header down. */
function counterpart(target: Element, from: Element, to: Element): HTMLElement | null {
  const path: number[] = [];
  for (let node: Element | null = target; node && node !== from; node = node.parentElement) {
    if (!node.parentElement) return null;
    path.unshift(Array.prototype.indexOf.call(node.parentElement.children, node));
  }
  let real: Element | undefined = to;
  for (const i of path) real = real?.children[i];
  return real instanceof HTMLElement ? real : null;
}

const CONTROLS = 'a, button, input, select, textarea, label, summary, [role="button"], [tabindex]';

/** Whether the copy shows: the real header has started to slide under the top bar (`top`) and rows are still below the
 *  copy. Read from where the header and the table are on screen (getBoundingClientRect). */
export function headerFloats(head: { top: number; height: number }, table: { bottom: number }, top: number): boolean {
  return head.height > 0 && head.top < top - 0.5 && table.bottom > top + head.height;
}

/**
 * The header's floating copy. Hidden until the real header slides under the app's top bar while the table's rows are
 * still below it; then fixed under the bar, as wide as the box, its cells as wide as the real ones, scrolled sideways
 * with the box.
 *
 * Where the header is comes straight from the page on each scroll (once a frame, and only while the table is on screen),
 * not from IntersectionObserver ratios (20 Nov 2026, office cash on a 593 px screen): a table wider than its box is
 * clipped sideways, so its header never reached a ratio of 1, the copy never heard that the header was back in view and
 * stayed over the page after scrolling up; and a jump past the header (End, a fast fling) crossed no threshold, so the
 * copy never showed. An observer still says when the table comes on screen and leaves it. The table inside the box is
 * looked up again when it changes (a loading state, an empty one, then the rows).
 */
function FloatingHeader({ box, stickyFirst, firstWidth, edges, scrollBy, onHeight }: { box: RefObject<HTMLDivElement | null>; stickyFirst: boolean; firstWidth: number; edges: Edges; scrollBy: (dir: 1 | -1) => void; onHeight: (px: number) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const sync = useRef<() => void>(() => undefined);
  // Once it is drawn: a box that was hidden could not take its sideways scroll position
  useLayoutEffect(() => {
    if (shown) sync.current();
  }, [shown]);

  useEffect(() => {
    const el = box.current;
    // A table in a dialog scrolls with the dialog's body, not the window: nothing to float there
    if (!el || el.closest('dialog')) return;

    let table: HTMLTableElement | null = null;
    let head: HTMLTableSectionElement | null = null;
    let visible = false;
    let stale = true;
    let headHeight = -1;
    // The table is on screen (or no observer to say otherwise): only then is the page read on scroll
    let near = typeof IntersectionObserver === 'undefined';
    let frame = 0;

    /** The copy: the real header's rows in a table of their own, with no ids and no Tab stops. */
    const build = () => {
      const s = strip.current;
      if (!s || !table || !head) return;
      const copy = document.createElement('table');
      copy.className = table.className;
      copy.dataset.layout = 'fixed';
      const cloned = head.cloneNode(true) as HTMLTableSectionElement;
      cloned.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      cloned.querySelectorAll<HTMLElement>(CONTROLS).forEach((n) => n.setAttribute('tabindex', '-1'));
      copy.appendChild(cloned);
      s.replaceChildren(copy);
      stale = false;
    };

    /** Widths from the real cells (border-box), the box's place on screen, and its sideways scroll. Every measure is
     *  read before anything is written, so one call costs one layout. */
    const fit = () => {
      const s = strip.current;
      const h = holder.current;
      const copy = s?.firstElementChild as HTMLTableElement | null;
      if (!s || !h || !copy || !table || !head) return;
      const widths = Array.from(head.querySelectorAll('th, td'), (cell) => cell.getBoundingClientRect().width);
      const tableWidth = table.getBoundingClientRect().width;
      const r = el.getBoundingClientRect();
      const left = r.left + el.clientLeft;
      const width = el.clientWidth;
      const scrollLeft = el.scrollLeft;
      copy.querySelectorAll<HTMLElement>('th, td').forEach((c, i) => {
        if (widths[i] === undefined) return;
        const w = `${widths[i]}px`;
        c.style.boxSizing = 'border-box';
        c.style.width = w;
        c.style.minWidth = w;
        c.style.maxWidth = w;
      });
      copy.style.width = `${tableWidth}px`;
      copy.style.minWidth = '0';
      h.style.left = `${left}px`;
      h.style.width = `${width}px`;
      s.scrollLeft = scrollLeft;
    };
    sync.current = () => {
      if (visible) fit();
    };

    const show = (next: boolean) => {
      if (next === visible) return;
      visible = next;
      setShown(next);
    };

    /** Reads where the header and the table are (two rects, one layout) and shows or hides the copy. */
    const update = () => {
      frame = 0;
      // A phone's cards (Table `data-stack`) have no columns to name, so nothing floats over them
      if (!table || !head || !near || el.getClientRects().length === 0 || getComputedStyle(table).display === 'block') return show(false);
      const h = head.getBoundingClientRect();
      const height = Math.round(h.height);
      if (height !== headHeight) {
        headHeight = height;
        onHeight(height);
      }
      const next = headerFloats(h, table.getBoundingClientRect(), appTop());
      if (next && stale) build();
      // Measured as it appears; while it shows, the observers below keep it fitted
      if (next && !visible) fit();
      show(next);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    // The window scrolled: read again while the table is on screen (or the copy still shows, to take it away)
    const onScroll = () => {
      if (near || visible) schedule();
    };

    // The table coming on screen and leaving it (the whole table, so a jump past it is seen too)
    const onScreen =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([e]) => {
            near = e.isIntersecting;
            schedule();
          })
        : null;
    onScreen?.observe(el);

    // The real header changed (a sort arrow, a label, the select-all tick): a fresh copy, now if it shows
    const onChange = () => {
      stale = true;
      if (visible) {
        build();
        fit();
      }
    };
    // Cells that change width (other rows, a resized window) and the box's sideways scroll
    const onLayout = () => {
      if (visible) fit();
    };
    // A wider or narrower cell refits the copy; a taller or shorter table (rows drawn as a long list scrolls, a page
    // turn) may end above the copy now, so the place is read again
    const lastWidth = new WeakMap<Element, number>();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            let wider = false;
            for (const entry of entries) {
              const w = Math.round(entry.contentRect.width);
              if (lastWidth.get(entry.target) !== w) wider = true;
              lastWidth.set(entry.target, w);
            }
            if (wider) onLayout();
            schedule();
          })
        : null;
    const mo = new MutationObserver(onChange);

    /** Watches the table now in the box: on first sight, and whenever another takes its place. */
    const connect = () => {
      const next = el.querySelector('table');
      if (next === table && next?.tHead === head) return;
      mo.disconnect();
      ro?.disconnect();
      table = next;
      head = next?.tHead ?? null;
      stale = true;
      if (table && head) {
        mo.observe(head, { subtree: true, childList: true, characterData: true, attributes: true });
        ro?.observe(table);
        head.querySelectorAll('th, td').forEach((c) => ro?.observe(c));
      }
      schedule();
    };
    connect();
    // Rows come and go all the time (cheap to look); a table only rarely replaces another
    const boxWatch = new MutationObserver(connect);
    boxWatch.observe(el, { childList: true, subtree: true });

    const stopTop = onAppTopChange(schedule);
    const onResize = () => {
      onLayout();
      schedule();
    };
    el.addEventListener('change', onChange);
    el.addEventListener('scroll', onLayout, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      onScreen?.disconnect();
      boxWatch.disconnect();
      mo.disconnect();
      ro?.disconnect();
      stopTop();
      el.removeEventListener('change', onChange);
      el.removeEventListener('scroll', onLayout);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, [box, onHeight]);

  // A click on a control in the copy presses the real one (it stays the one source of truth)
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const copyHead = strip.current?.querySelector('thead');
    const realHead = box.current?.querySelector('table')?.tHead;
    const hit = e.target instanceof Element ? e.target.closest(CONTROLS) : null;
    if (!copyHead || !realHead || !hit || !copyHead.contains(hit)) return;
    const real = counterpart(hit, copyHead, realHead);
    if (!real) return;
    e.preventDefault();
    real.click();
  };

  return (
    <div
      ref={holder}
      aria-hidden="true"
      onClick={onClick}
      className={cx('fixed top-[var(--app-top,0px)] z-20 overflow-hidden no-print', !shown && 'hidden')}
    >
      <div ref={strip} data-scrolled={edges.left || undefined} className={cx('overflow-hidden', stickyFirst && 'table-sticky-first')} />
      <div className={cx(SHADOW_LEFT, edges.left && !stickyFirst ? 'opacity-100' : 'opacity-0')} />
      <div className={cx(SHADOW_RIGHT, edges.right ? 'opacity-100' : 'opacity-0')} />
      {edges.left && (
        <button type="button" tabIndex={-1} onClick={() => scrollBy(-1)} className={cx(ARROW, 'absolute top-1/2 z-[4] -translate-y-1/2')} style={{ left: firstWidth + 6 }}>
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
      {edges.right && (
        <button type="button" tabIndex={-1} onClick={() => scrollBy(1)} className={cx(ARROW, 'absolute right-1.5 top-1/2 z-[4] -translate-y-1/2')}>
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
