// Back to a long list puts the scroll back where it was (support-service contract section 10). The list's parts stay in the
// query cache (hooks/useInfiniteKeyset.ts), so the rows are there at once; this keeps the scroll offset of each history entry
// (the router's location key) for the session, in memory only, and on a Back or Forward (POP) to that entry scrolls there
// once the rows are on screen. A new visit (PUSH, REPLACE) starts at the top as before.
import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const MAX_KEPT = 100;
const kept = new Map<string, number>();

/** Keeps `y` for the history entry `key` (the oldest go once 100 are kept). */
export function rememberScroll(key: string, y: number) {
  kept.delete(key);
  kept.set(key, Math.max(0, Math.round(y)));
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
}
export const savedScroll = (key: string): number | undefined => kept.get(key);
/** Forgets every offset (tests; signing out needs nothing: offsets are not data). */
export const forgetScrolls = () => kept.clear();

/**
 * Where to scroll back to: the saved offset, cut to what the page can scroll now; null when there is nothing to restore (no
 * offset, the top, or not a Back or Forward).
 */
export function restoreTarget(navigation: 'POP' | 'PUSH' | 'REPLACE', saved: number | undefined, pageHeight: number, viewport: number): number | null {
  if (navigation !== 'POP' || !saved || saved <= 0) return null;
  return Math.max(0, Math.min(saved, Math.max(0, pageHeight - viewport)));
}

/** Keeps this entry's scroll while the list is on screen, and puts it back on Back once `ready` (its rows are drawn). */
export function useScrollRestore(ready: boolean) {
  const { key } = useLocation();
  const navigation = useNavigationType();
  const done = useRef(false);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        rememberScroll(key, window.scrollY);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [key]);

  useEffect(() => {
    if (done.current || !ready) return;
    if (restoreTarget(navigation, savedScroll(key), Infinity, 0) === null) {
      done.current = true;
      return;
    }
    // After the layouts' own "new screen starts at the top" (their effects run after this one) and the rows' first layout
    const frame = requestAnimationFrame(() => {
      done.current = true;
      const target = restoreTarget(navigation, savedScroll(key), document.documentElement.scrollHeight, window.innerHeight);
      if (target !== null) window.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, navigation, key]);
}

// ---------------------------------------------------------------- a long guide's place (contract section 15)

export interface GuidePosition {
  /** The section at the top of the window, and how far into it (px). */
  sectionId: string;
  offset: number;
}

const POSITION_KEY = (slug: string) => `guide-place:${slug}`;

/** Remembers where the reader is in a guide, for this tab (sessionStorage; a browser that refuses storage just forgets). */
export function saveGuidePosition(slug: string, pos: GuidePosition) {
  try {
    sessionStorage.setItem(POSITION_KEY(slug), JSON.stringify({ sectionId: pos.sectionId, offset: Math.max(0, Math.round(pos.offset)) }));
  } catch {
    // Private mode or storage off: nothing to keep
  }
}

/** Where the reader was in a guide in this tab, if anywhere (anything malformed reads as nothing). */
export function readGuidePosition(slug: string): GuidePosition | null {
  try {
    const raw = sessionStorage.getItem(POSITION_KEY(slug));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<GuidePosition>;
    return typeof v.sectionId === 'string' && v.sectionId && typeof v.offset === 'number' && Number.isFinite(v.offset) ? { sectionId: v.sectionId, offset: Math.max(0, v.offset) } : null;
  } catch {
    return null;
  }
}

/** The browser asks to save data, or the connection is slow (2G or 3G): no loading in the background (section 15). */
export function isDataSaving(nav: { connection?: { saveData?: boolean; effectiveType?: string } } | undefined): boolean {
  const c = nav?.connection;
  return !!c && (c.saveData === true || ['slow-2g', '2g', '3g'].includes(c.effectiveType ?? ''));
}
