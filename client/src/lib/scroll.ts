// Scrolling from code. The page and every scroll box scroll natively (no scroll library); the look of their scrollbars is
// in index.css. When code moves something into view, it goes through these helpers, so a smooth scroll becomes an instant
// jump for anyone whose system asks for reduced motion (Windows "Show animations" off, macOS and iOS "Reduce motion").
//
//   scrollIntoViewSmart(document.getElementById('differences'))           smooth, or instant under reduced motion
//   scrollIntoViewSmart(list, { block: 'start' })                          the usual ScrollIntoViewOptions
//   scrollBySmart(box, { left: 240 })                                      a scroll box, or `window`
//
// Never write `behavior: 'smooth'` directly: use these. A scroll that should always be instant (keeping the active row in
// view while arrow keys move) keeps the plain `scrollIntoView({ block: 'nearest' })`.

/** The media query a system's "reduce motion" setting answers. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** True when the person's system asks for less motion. False where there is no window (tests, a server render). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** The behaviour to use: a smooth scroll becomes `auto` (instant) under reduced motion; any other is kept. */
export function scrollBehavior(wanted: ScrollBehavior = 'smooth'): ScrollBehavior {
  return wanted === 'smooth' && prefersReducedMotion() ? 'auto' : wanted;
}

/**
 * Brings an element into view, smoothly unless the person asked for reduced motion. Nothing happens for a missing element
 * (an anchor the screen has not drawn yet). `behavior` defaults to smooth; `block` and `inline` keep the browser's defaults.
 */
export function scrollIntoViewSmart(el: Element | null | undefined, options: ScrollIntoViewOptions = {}): void {
  if (!el) return;
  el.scrollIntoView({ ...options, behavior: scrollBehavior(options.behavior ?? 'smooth') });
}

/** Scrolls a box (or the window) by an offset, smoothly unless the person asked for reduced motion. */
export function scrollBySmart(target: Pick<Element, 'scrollBy'> | Pick<Window, 'scrollBy'> | null | undefined, options: ScrollToOptions): void {
  if (!target) return;
  target.scrollBy({ ...options, behavior: scrollBehavior(options.behavior ?? 'smooth') });
}
