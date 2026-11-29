// How much of the window's top the app's own sticky bars cover: the main screens' header, the desks' 48 px top bar, and
// the desk menu strip under it below 1024 px. Each bar registers itself (`ref={useAppBar()}`), and the covered height is
// kept on <html> as `--app-top` (px), so the page can work around it:
// - `scroll-padding-top: var(--app-top)` on <html> (index.css): scrollIntoView, a #anchor and a focused field stop just
//   below the bars instead of under them;
// - a table's floating header (components/TableScroll.tsx) sits at `var(--app-top)` and listens for changes here.
// Only real top bars register: a bar that is not pinned to the top of the window must not, or the page would leave a gap.
import { useCallback, useRef, type RefCallback } from 'react';

const bars = new Set<HTMLElement>();
const listeners = new Set<(top: number) => void>();
let current = 0;
let observer: ResizeObserver | null = null;
let frame = 0;

/** The covered height now: the lowest bottom edge of a registered bar that is drawn (a `lg:hidden` strip is not). */
export function measureAppTop(elements: Iterable<Pick<HTMLElement, 'getClientRects' | 'getBoundingClientRect'>>): number {
  let bottom = 0;
  for (const el of elements) {
    if (!el.getClientRects().length) continue;
    bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
  }
  return Math.max(0, Math.round(bottom));
}

/** The height the app's top bars cover, in px (0 before any bar is drawn). */
export const appTop = () => current;

/** Of these bars, the drawn one whose bottom edge is lowest (the edge the page's content starts under), or null. */
export function lowestBar<T extends Pick<HTMLElement, 'getClientRects' | 'getBoundingClientRect'>>(elements: Iterable<T>): T | null {
  let found: T | null = null;
  let bottom = -Infinity;
  for (const el of elements) {
    if (!el.getClientRects().length) continue;
    const b = el.getBoundingClientRect().bottom;
    if (b >= bottom) {
      bottom = b;
      found = el;
    }
  }
  return found;
}

/**
 * The registered top bar the page's content starts under, or null when none is drawn. Something that must sit exactly on
 * the bar's lower edge (the guide's reading progress) is drawn inside it, not at a measured height: the bar is sticky, so
 * it is the containing block, and the line follows the bar's own width (the content column beside a side menu).
 */
export const appBarElement = (): HTMLElement | null => lowestBar(bars);

/** Called with the new height whenever it changes; returns the function that stops listening. */
export function onAppTopChange(listener: (top: number) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update() {
  frame = 0;
  const next = measureAppTop(bars);
  if (next === current) return;
  current = next;
  document.documentElement.style.setProperty('--app-top', `${next}px`);
  listeners.forEach((l) => l(next));
}

/** Once per frame at most: several bars resizing together are measured once. */
function schedule() {
  if (!frame && typeof requestAnimationFrame !== 'undefined') frame = requestAnimationFrame(update);
}

function watch(el: HTMLElement) {
  if (!observer && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(schedule);
    window.addEventListener('resize', schedule);
  }
  bars.add(el);
  observer?.observe(el);
  schedule();
}

function unwatch(el: HTMLElement) {
  bars.delete(el);
  observer?.unobserve(el);
  schedule();
}

/** Put on a sticky top bar: `<header ref={useAppBar()}>`. It registers while mounted, so screens stay clear of it. */
export function useAppBar(): RefCallback<HTMLElement> {
  const mounted = useRef<HTMLElement | null>(null);
  return useCallback((el: HTMLElement | null) => {
    if (mounted.current && mounted.current !== el) unwatch(mounted.current);
    mounted.current = el;
    if (el) watch(el);
  }, []);
}
