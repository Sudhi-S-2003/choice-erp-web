// The phone desks (godown, security, driver) have a bottom tab bar at every width and, on some screens, an action bar
// docked just above it (Submit count, Complete pick, Sign off load check). Messages (components/Toaster.tsx) must not
// cover either: while a phone desk is open its layout sets `--toast-bottom` on <html> to clear them, measured from the
// bars themselves, and removes it when the desk closes, so every other screen keeps the toaster's own place.
import { useLayoutEffect, type RefObject } from 'react';

/** Marks a screen's action bar that docks above the phone desks' bottom tabs (fixed, or sticky at the bottom). */
export const ACTION_BAR = 'data-action-bar';
export const TOAST_BOTTOM_VAR = '--toast-bottom';

/** Space between the top of the bars and the lowest message. */
const GAP = 8;
/**
 * A sticky bar counts only while it is docked: its bottom within this distance of the tab bar's top. Scrolled back to its
 * place in the page (higher up), it is not over the bottom of the screen, and messages need not climb over it.
 */
const DOCKED = 24;

/**
 * How far above the bottom of the screen messages start (px): over the tab bar, and over any docked action bar.
 * `viewport` is the window's height, `navTop` the tab bar's top, `bars` each action bar's top and bottom.
 */
export function toastBottom(viewport: number, navTop: number, bars: readonly { top: number; bottom: number }[]): number {
  let top = navTop;
  for (const b of bars) {
    // Not drawn (no height), or scrolled away from the bottom: not in the way
    if (b.bottom <= b.top || b.bottom < navTop - DOCKED || b.top >= navTop) continue;
    top = Math.min(top, b.top);
  }
  return Math.max(0, Math.round(viewport - top + GAP));
}

/**
 * Keeps `--toast-bottom` in step with the tab bar (`nav`) and the action bars on screen: when one appears, goes, grows a
 * line of help text, or the window resizes. Removed when the layout closes.
 */
export function useToastLift(nav: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const bar = nav.current;
    const root = document.documentElement;
    if (!bar) return;
    const host = bar.parentElement ?? document.body;
    let frame = 0;
    let watched: Element[] = [];

    const measure = () => {
      frame = 0;
      const bars = [...host.querySelectorAll(`[${ACTION_BAR}]`)];
      // Watch the bars' size too (a hint line under the button, a busy label)
      if (bars.length !== watched.length || bars.some((b, i) => b !== watched[i])) {
        resize.disconnect();
        resize.observe(bar);
        bars.forEach((b) => resize.observe(b));
        watched = bars;
      }
      const lift = toastBottom(
        window.innerHeight,
        bar.getBoundingClientRect().top,
        bars.map((b) => b.getBoundingClientRect()),
      );
      root.style.setProperty(TOAST_BOTTOM_VAR, `${lift}px`);
    };
    // One measure per frame however many changes arrive together
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(bar);
    // A bar shows or goes with the screen's state (a pick claimed, a count filled): watch the desk's content for it
    const added = new MutationObserver(schedule);
    added.observe(host, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    // A sticky bar docks and undocks as the page scrolls
    window.addEventListener('scroll', schedule, { passive: true });
    measure();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      added.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      root.style.removeProperty(TOAST_BOTTOM_VAR);
    };
  }, [nav]);
}
