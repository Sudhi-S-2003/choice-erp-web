// "Refresh this screen": the one Refresh of the app (15 Dec 2026, owner: a common button on every screen, safely). The button is
// in the top bar every screen shares (components/RefreshButton.tsx, drawn by real/shell.tsx), and it has a key (`refresh` in
// keyboard/keys.ts) and a command in Go To, so no screen adds its own. Reloading the page instead reads the sign-in, the whole menu
// and the app again, and loses what was typed.
//   - It reads again only what the page itself shows: its lists, figures and tiles (./readScope.tsx). The menu's counts and the bell
//     keep their own timers, and names and dropdown searches are left (isLookup): no one presses Refresh for those.
//   - It never takes typing away unasked: a form may fill itself again from the new answer, so with something typed and not saved
//     it asks first (hooks/useUnsavedGuard.ts for the screens that know, typedHere for all the others).
//   - A read that fails leaves the figures and their time as they were, and the person is told.
import { notifyManager, useQueryClient, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useSession } from '../auth/session';
import { confirm } from '../store/confirm';
import { isOnline } from '../store/network';
import { toast } from '../store/toast';
import { LIVE, OPEN_BOOK_PROFILE } from './useApi';
import { shownByPage } from './readScope';
import { hasUnsavedChanges } from './useUnsavedGuard';

/** A name read by id (./useNames.ts) or what a dropdown offers: beside the page's figures, never the figures themselves. */
const LOOKUP = /(^|-)(name|picker|search)$/;
export function isLookup(key: QueryKey): boolean {
  if (key[0] === OPEN_BOOK_PROFILE) return true;
  // Only the parts that name the read: those after them can be a person's own words, or a column to sort by
  return key[0] === LIVE ? LOOKUP.test(String(key[2])) : key.slice(1, 4).some((k) => typeof k === 'string' && /^(staff-)?(picker|search)$/.test(k));
}

/** What the page shows, read from the server: its lists, its figures and its own tiles. */
const pageReads = (qc: QueryClient) => qc.getQueryCache().findAll({ type: 'active', predicate: (q) => shownByPage(q) && !isLookup(q.queryKey) });

/**
 * Reads the page again. False when figures still shown could not be: a part that never loaded says so itself. A read already on its
 * way is waited for, not asked twice.
 */
export async function refreshScreen(qc: QueryClient): Promise<boolean> {
  const asked = pageReads(qc);
  const wanted = new Set<Query>(asked);
  await qc.refetchQueries({ type: 'active', predicate: (q) => wanted.has(q) }, { cancelRefetch: false });
  return !asked.some((q) => q.state.status === 'error' && q.state.data !== undefined);
}

/**
 * When the page was read: the oldest of its reads, so the time is never better than the figures. 0 with none.
 * A short list kept from an earlier screen does not count for longer than this one has been open (`openedAt`).
 */
export function screenReadAt(qc: QueryClient, openedAt: number): number {
  const times = pageReads(qc).filter((q) => q.state.dataUpdatedAt > 0).map((q) => q.state.dataUpdatedAt);
  return times.length ? Math.max(openedAt, Math.min(...times)) : 0;
}

/**
 * Calls `changed` after the reads change, never at once: a screen adds its reads while React is drawing it, and the top bar may not
 * be drawn again in the middle of that (React warns: "Cannot update a component while rendering a different component").
 */
export const onReads = (qc: QueryClient, changed: () => void) => qc.getQueryCache().subscribe(notifyManager.batchCalls(changed));

// ---------------------------------------------------------------- typing that a new answer could replace

/** Something was typed or ticked on this screen since it opened or last saved. */
let typedHere = false;

/** A search box, a list's filters (data-filters) and a dialog (it covers the button, and goes with its typing) lose nothing. */
const losesTyping = (el: Element) => !!el.closest('main') && !el.closest('dialog, [data-filters], [role="search"], input[type="search"]');

/** A page that makes a new record (`.../new`, every one of them) has nothing to read again, only typing to lose: no Refresh there. */
export const refreshesHere = (pathname: string) => !/\/new\/?$/.test(pathname);

export interface ScreenRefresh {
  /** False on a page that makes a new record: neither the button nor the command is offered. */
  offered: boolean;
  /** When what is on screen was read (ms), 0 while nothing has been. */
  readAt: number;
  busy: boolean;
  /** Said to a screen reader after a press. */
  said: string;
  refresh: () => Promise<void>;
}

/** Used once in each frame (real/shell.tsx useShellCommands). */
export function useScreenRefresh(): ScreenRefresh {
  const qc = useQueryClient();
  const { pathname } = useLocation();
  const book = useSession((s) => s.activeCompany);
  const openedAt = useRef(Date.now());
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [said, setSaid] = useState('');

  // Another screen or book: nothing typed on it yet
  useEffect(() => {
    openedAt.current = Date.now();
    typedHere = false;
    setSaid('');
  }, [pathname, book]);

  useEffect(() => {
    const onInput = (e: Event) => {
      if (e.target instanceof Element && losesTyping(e.target)) typedHere = true;
    };
    document.addEventListener('input', onInput, true);
    // A write that went through saved what was typed
    const stop = qc.getMutationCache().subscribe((e) => {
      if (e.type === 'updated' && e.action.type === 'success') typedHere = false;
    });
    return () => {
      document.removeEventListener('input', onInput, true);
      stop();
    };
  }, [qc]);

  // To the minute, as it is shown: the top bar is drawn again only when the words change
  const readAt = useSyncExternalStore(
    useCallback((changed) => onReads(qc, changed), [qc]),
    () => Math.floor(screenReadAt(qc, openedAt.current) / 60_000) * 60_000,
  );

  const refresh = useCallback(async () => {
    if (running.current) return;
    // The button is off then; its key and the command in Go To come here too
    if (!isOnline()) {
      toast.info('You are offline. This screen is read again when the connection is back.', { key: 'refresh' });
      return;
    }
    running.current = true;
    try {
      if (
        (typedHere || hasUnsavedChanges()) &&
        !(await confirm({
          title: 'Refresh this screen?',
          message: 'You have typed something here that is not saved. Reading the screen again may replace it.',
          confirmLabel: 'Refresh',
          cancelLabel: 'Keep typing',
          tone: 'danger',
        }))
      )
        return;
      setSaid('');
      setBusy(true);
      if (await refreshScreen(qc)) setSaid('This screen was read again.');
      else toast.warning('Some of this screen could not be read again. What you see may be out of date.', { key: 'refresh' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [qc]);

  return { offered: refreshesHere(pathname), readAt, busy, said, refresh };
}
