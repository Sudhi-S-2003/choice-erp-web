// Where each page is scrolled to, for every page after sign-in (real/Workspace.tsx).
//
// A new screen starts at the top (or at its #anchor); Back and Forward return to where that history entry was left. 29 Nov
// 2026 (navigation review): the desks scrolled to the top on every change of page, Back included, so returning from a
// record to a long list lost the place; the main screens never reset, so a detail opened scrolled down.
//
// Only a change of page moves the scroll: filters written to the address (useListFilters, replace) change the search, not
// the page, and leave it alone. The position is read continuously (once a frame while scrolling), because by the time the
// next page has rendered the browser may already have cut the old position to the new page's height.
import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { scrollIntoViewSmart } from './scroll';

const saved = new Map<string, number>();
/** History entries remembered (the oldest dropped first). */
const KEPT = 80;
/** How long Back keeps trying while a list is still loading (its rows give the page its height). */
const RESTORE_MS = 2000;

/** Records the position for an entry, keeping the map small. Exported for tests. */
export function rememberScroll(key: string, y: number, store: Map<string, number> = saved) {
  store.delete(key);
  store.set(key, y);
  while (store.size > KEPT) store.delete(store.keys().next().value as string);
}

export function useScrollMemory() {
  const { pathname, hash, key } = useLocation();
  const type = useNavigationType();
  const at = useRef({ key, y: typeof window === 'undefined' ? 0 : window.scrollY });

  // The newest position of the entry on screen
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          at.current.y = window.scrollY;
        });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // A filter written with replace gives the same page a new entry: carry the position over to it
  useEffect(() => {
    at.current.key = key;
  }, [key]);

  useEffect(() => {
    const leaving = at.current;
    return () => rememberScroll(leaving.key, leaving.y);
  }, [pathname]);

  useEffect(() => {
    if (hash) {
      const t = setTimeout(() => scrollIntoViewSmart(document.getElementById(hash.slice(1))), 100); // after the data renders
      return () => clearTimeout(t);
    }
    const back = type === 'POP' ? saved.get(key) : undefined;
    if (back === undefined) {
      window.scrollTo(0, 0);
      at.current.y = 0;
      return;
    }
    // The list may still be loading: try again until the page is tall enough, then stop
    const until = Date.now() + RESTORE_MS;
    let t = 0;
    const go = () => {
      window.scrollTo(0, back);
      if (Math.abs(window.scrollY - back) > 2 && Date.now() < until) t = window.setTimeout(go, 100);
      else at.current.y = window.scrollY;
    };
    go();
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a change of page only; `key` and `type` are read as they are then
  }, [pathname, hash]);
}
