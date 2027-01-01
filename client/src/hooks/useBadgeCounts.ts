// The four menu and bottom-nav badges read from the services' count routes (0.2.0 step 2a-2; plan
// plans/0.2.0/LISTS-AND-QUERIES.md section 2 "Badges"): ONE hook for the desktop menu and the phone tabs, never a fetch per
// component and never a list fetched to count its rows in the browser (AGENTS.md section 2).
//   - Only the badges the person's permissions allow are asked for (each route's own permission, auth/routes.generated.ts).
//   - One cache entry per badge, keyed [LIVE, book, 'badge-<name>']: the menu and the nav share it, so they never ask twice.
//   - Refreshed on window focus, after the person's own writes that change a badge (the write facades mark every live query
//     stale, and the targeted scopes in ./liveCache.ts name the badge keys), and on ONE 60 s timer for the whole app while the
//     tab is visible (none while it is hidden). A screen opening later reads the cached figure: no request on mount.
//   - Each badge is its own query: one failing (a service down) leaves the others shown; a failed refresh keeps the last figure.
import { focusManager, useQueries, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { getCreditNoteFlagCount, getLoadingTripCount, getPettyWaitingCount, getStockAlertCount, type BadgeCount } from '../api/badges';
import { allows } from '../auth/can';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { retryRead, WAITING_WORK } from './readPolicy';
import { useReadMeta } from './readScope';
import { LIVE } from './useApi';

export type { BadgeCount };
export type BadgeKey = 'stockAlerts' | 'loadingTrips' | 'pettyWaiting' | 'creditNoteFlags';

interface BadgeDef {
  /** The third part of the cache key: liveCache's scopes name it. */
  name: string;
  route: RouteKey;
  read: (signal?: AbortSignal) => Promise<BadgeCount>;
}

export const BADGES: Record<BadgeKey, BadgeDef> = {
  stockAlerts: { name: 'badge-stock-alerts', route: 'GET /inventory/alerts/count', read: getStockAlertCount },
  loadingTrips: { name: 'badge-loading-trips', route: 'GET /security/loading-trips/count', read: getLoadingTripCount },
  pettyWaiting: { name: 'badge-petty-waiting', route: 'GET /office-cash/petty/waiting-count', read: getPettyWaitingCount },
  creditNoteFlags: { name: 'badge-credit-note-flags', route: 'GET /receivables/credit-notes', read: getCreditNoteFlagCount },
};
export const BADGE_KEYS = Object.keys(BADGES) as BadgeKey[];
const BADGE_NAMES = new Set(Object.values(BADGES).map((b) => b.name));

/** The one slow timer: every badge on screen is read again this often while the tab is visible. */
export const BADGE_REFRESH_MS = 60_000;
/** A figure younger than this is not read again on focus (switching windows back and forth asks nothing). */
const BADGE_STALE_MS = 15_000;

// ---------------------------------------------------------------- the one timer, shared by every component using the hook

let users = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** Every badge and the waiting work on screen read again, one request each (a query is fetched once, however many components show it). */
export const refreshBadges = (qc: QueryClient) =>
  qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && (BADGE_NAMES.has(String(q.queryKey[2])) || WAITING_WORK.has(String(q.queryKey[2]))) }, { cancelRefetch: false });

/**
 * Holds the one timer while a component shows badges; the returned function lets go (the last one stops it). However many
 * components hold it, there is one timer, so a tick is one request per badge.
 */
export function holdBadgeTimer(qc: QueryClient): () => void {
  users += 1;
  if (!timer) {
    timer = setInterval(() => {
      // Hidden tab (focusManager follows the page's visibility): nothing is asked until it is shown again, when focus refreshes
      if (focusManager.isFocused()) void refreshBadges(qc);
    }, BADGE_REFRESH_MS);
  }
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    users = Math.max(0, users - 1);
    if (users === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** The badges of `which` this person may read in this book (none without a book). */
export const badgesAsked = (which: readonly BadgeKey[], book: string | null, held: ReadonlySet<string>): BadgeKey[] =>
  book ? which.filter((k) => allows(held, ROUTES[BADGES[k].route].anyOf)) : [];

/** One badge's query: the same for every component, so they share one cache entry and one request. */
export const badgeQuery = (key: BadgeKey, book: string | null) => ({
  queryKey: [LIVE, book, BADGES[key].name] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) => BADGES[key].read(signal),
  staleTime: BADGE_STALE_MS,
  refetchOnWindowFocus: true,
  // A component mounting later (the nav after the menu, a desk switch) shows the cached figure; the timer, focus and
  // writes keep it fresh
  refetchOnMount: false,
  retry: retryRead,
  networkMode: 'online' as const,
});

/**
 * The badges asked for (all four by default) as `{ key: { count, capped } }`: a badge the person may not read, not read yet
 * or whose service failed is left out. The menu and the nav call this; the figures come from one shared cache entry each.
 */
export function useBadgeCounts(which: readonly BadgeKey[] = BADGE_KEYS): Partial<Record<BadgeKey, BadgeCount>> {
  const qc = useQueryClient();
  const book = useSession((s) => s.activeCompany);
  const held = useSession((s) => s.permissions);
  const wanted = which.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asked = useMemo(() => badgesAsked(which, book, held), [book, held, wanted]);
  const meta = useReadMeta();
  const results = useQueries({ queries: asked.map((k) => ({ ...badgeQuery(k, book), meta })) });
  const anyAsked = asked.length > 0;
  useEffect(() => (anyAsked ? holdBadgeTimer(qc) : undefined), [qc, anyAsked]);
  const stamp = results.map((r) => r.dataUpdatedAt).join(',');
  return useMemo(() => {
    const out: Partial<Record<BadgeKey, BadgeCount>> = {};
    asked.forEach((k, n) => {
      const r = results[n];
      // A failed refresh keeps the last figure read; a badge never read (its service down) shows nothing
      if (r?.data) out[k] = r.data;
    });
    return out;
    // Rebuilt when an answer arrives, not on every render (useQueries gives a new array each time)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, asked]);
}
