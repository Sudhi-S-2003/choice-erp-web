// "New since your last visit" on the Blog list (choice-doc plans/0.1.0/SUPPORT-SERVICE-CONTRACT.md section 18): a post
// published after the viewer's previous visit to the list carries a "New" badge. The visit time lives in this browser only
// (localStorage; nothing on the server), every read and write in try/catch (a private window or blocked storage just shows
// no badge). No previous visit (the first one) shows no badge. The previous visit is read once per tab and kept for the tab
// (sessionStorage), so opening a post and coming back keeps the same marks; this visit is written when the list is left or
// the tab is hidden.
import { useEffect, useState } from 'react';
import { nowIso } from './time';

export const LAST_VISIT_KEY = 'blog-last-visit';
/** The previous visit as this tab first read it. */
export const TAB_PREVIOUS_KEY = 'blog-previous-visit';
/** Stored when this tab has read it and there was none (a first visit), so the tab keeps showing no badge. */
const NONE = 'none';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Whether a post counts as new: published after the previous visit. Never on a first visit, or without a date. */
export function isNewSince(publishedAt: string | null | undefined, previousVisit: string | null | undefined): boolean {
  if (!publishedAt || !previousVisit) return false;
  const published = Date.parse(publishedAt);
  const visit = Date.parse(previousVisit);
  if (Number.isNaN(published) || Number.isNaN(visit)) return false;
  return published > visit;
}

const validInstant = (v: string | null | undefined): string | null => (v && !Number.isNaN(Date.parse(v)) ? v : null);

function storeOf(which: 'local' | 'session'): Store | null {
  try {
    if (typeof window === 'undefined') return null;
    return which === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function read(store: Store | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(store: Store | null, key: string, value: string) {
  try {
    store?.setItem(key, value);
  } catch {
    // Storage blocked or full: no badge next time, nothing else changes
  }
}

/** The previous visit for this tab: the one it first read (kept for the tab), else the browser's, null on a first visit. */
export function previousVisit(local: Store | null = storeOf('local'), tab: Store | null = storeOf('session')): string | null {
  const kept = read(tab, TAB_PREVIOUS_KEY);
  if (kept) return kept === NONE ? null : validInstant(kept);
  const last = validInstant(read(local, LAST_VISIT_KEY));
  write(tab, TAB_PREVIOUS_KEY, last ?? NONE);
  return last;
}

/** Records a visit (the time the list opened). */
export function recordVisit(at: string, local: Store | null = storeOf('local')) {
  write(local, LAST_VISIT_KEY, at);
}

/** The Blog list's previous visit; this visit is recorded when the list is left or the tab is hidden. */
export function usePreviousVisit(): string | null {
  const [previous] = useState(previousVisit);
  useEffect(() => {
    const openedAt = nowIso();
    const save = () => recordVisit(openedAt);
    const onHide = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, []);
  return previous;
}
