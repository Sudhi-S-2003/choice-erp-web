// The menu and bottom-nav badges (0.2.0 step 2a-2, brief item 4; plan plans/0.2.0/LISTS-AND-QUERIES.md section 2 "Badges"):
// one shared hook for the menu and the nav. Proven here on the real React Query client and the real API module against a fake
// fetch: the desktop menu and a phone nav are two observers of the same badge queries (what useQueries makes of each
// component's useBadgeCounts call), each holding the one timer, as the hook does.
//   - one request per badge when both show it, one per badge per 60 s tick, none while the tab is hidden, one per badge on focus;
//   - only the badges the person's permissions allow; one badge failing leaves the others; a write's targeted refresh asks
//     only the badge it changes;
//   - past 99 the badge shows "99+" with the figure on hover ("1,000+" from the cap on).
import { focusManager, QueriesObserver, QueryClient } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from '../api/client';
import { CountBadge } from '../layouts/CountBadge';
import { BADGE_KEYS, BADGE_REFRESH_MS, badgeQuery, badgesAsked, holdBadgeTimer, type BadgeKey } from './useBadgeCounts';
import { invalidateLive } from './liveCache';

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, timestamp: '2026-12-05T05:00:00.000Z' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const down = () => new Response(JSON.stringify({ success: false, error: 'INTERNAL', message: 'down' }), { status: 500, headers: { 'Content-Type': 'application/json' } });

/** What each count route answers (the credit notes' page 1 carries its capped count). */
const ROUTES: Record<string, () => Response> = {
  '/api/inventory/alerts/count': () => ok({ count: 3, capped: false }),
  '/api/security/loading-trips/count': () => ok({ count: 1, capped: false }),
  '/api/office-cash/petty/waiting-count': () => ok({ count: 1000, capped: true }),
  '/api/receivables/credit-notes': () => ok({ items: [], pagination: { limit: 1, totalItems: 2, totalCapped: false }, nextCursor: null }),
};
const PATHS = Object.keys(ROUTES);

let fetchMock: ReturnType<typeof vi.fn>;
let qc: QueryClient;
const urls = () => fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://web'));
/** How many requests went to each count route. */
const perRoute = () => Object.fromEntries(PATHS.map((p) => [p, urls().filter((u) => u.pathname === p).length]));
const each = (n: number) => Object.fromEntries(PATHS.map((p) => [p, n]));

/** A component showing badges, as useBadgeCounts sets it up: its queries observed, and the one timer held. */
function mount(which: readonly BadgeKey[] = BADGE_KEYS, held: ReadonlySet<string> = new Set(['*'])) {
  // Defaulted as useQueries defaults them (each with its hash)
  const observer = new QueriesObserver(qc, badgesAsked(which, 'FS', held).map((k) => qc.defaultQueryOptions(badgeQuery(k, 'FS'))));
  const unsubscribe = observer.subscribe(() => undefined);
  const release = holdBadgeTimer(qc);
  return {
    observer,
    unmount: () => {
      unsubscribe();
      release();
    },
  };
}

/** Lets the answers come (the fetches are promises; React Query notifies on a 0 ms timer). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'FS' });
  fetchMock = vi.fn(async (url: string) => {
    const route = ROUTES[new URL(String(url), 'http://web').pathname];
    if (!route) throw new Error(`no answer for ${url}`);
    return route();
  });
  vi.stubGlobal('fetch', fetchMock);
  // Mounted as QueryClientProvider mounts it: focus and connection changes reach the queries
  qc = new QueryClient();
  qc.mount();
  focusManager.setFocused(true);
});

afterEach(() => {
  qc.clear();
  qc.unmount();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('one shared hook for the menu and the nav', () => {
  it('the menu and the nav together: one request per badge on mount, one per badge per 60 s tick, none while the tab is hidden', async () => {
    const menu = mount();
    const nav = mount();
    await settle();
    expect(perRoute()).toEqual(each(1));
    // Both read the same answers
    expect(menu.observer.getCurrentResult().map((r) => r.data)).toEqual(nav.observer.getCurrentResult().map((r) => r.data));

    // One timer, however many components hold it
    await vi.advanceTimersByTimeAsync(BADGE_REFRESH_MS);
    await settle();
    expect(perRoute()).toEqual(each(2));

    // Hidden: two ticks pass, nothing is asked
    focusManager.setFocused(false);
    await vi.advanceTimersByTimeAsync(2 * BADGE_REFRESH_MS);
    await settle();
    expect(perRoute()).toEqual(each(2));

    // Shown again (focus): each badge once, for both components
    focusManager.setFocused(true);
    await settle();
    expect(perRoute()).toEqual(each(3));

    // Once neither shows badges the timer stops
    menu.unmount();
    nav.unmount();
    await vi.advanceTimersByTimeAsync(2 * BADGE_REFRESH_MS);
    await settle();
    expect(perRoute()).toEqual(each(3));
  });

  it('a component opening later shows the cached figures and asks nothing', async () => {
    const menu = mount();
    await settle();
    await vi.advanceTimersByTimeAsync(20_000);
    const nav = mount();
    await settle();
    expect(perRoute()).toEqual(each(1));
    expect(nav.observer.getCurrentResult().every((r) => r.data !== undefined)).toBe(true);
    menu.unmount();
    nav.unmount();
  });

  it('asks the count routes: no list, no page number; the credit notes for flag=OPEN with one row', async () => {
    const menu = mount();
    await settle();
    const notes = urls().find((u) => u.pathname === '/api/receivables/credit-notes')!;
    expect(Object.fromEntries(notes.searchParams)).toEqual({ flag: 'OPEN', limit: '1' });
    for (const u of urls()) expect(u.searchParams.has('page')).toBe(false);
    expect(menu.observer.getCurrentResult().map((r) => r.data)).toEqual([
      { count: 3, capped: false },
      { count: 1, capped: false },
      { count: 1000, capped: true },
      { count: 2, capped: false },
    ]);
    menu.unmount();
  });

  it('asks only for the badges the person may read, and none without a book', () => {
    expect(badgesAsked(BADGE_KEYS, 'FS', new Set(['*']))).toEqual(['stockAlerts', 'loadingTrips', 'pettyWaiting', 'creditNoteFlags']);
    expect(badgesAsked(BADGE_KEYS, 'FS', new Set(['inventory:stock_read']))).toEqual(['stockAlerts']);
    expect(badgesAsked(BADGE_KEYS, 'FS', new Set(['dispatch:gate_check', 'office_cash:view']))).toEqual(['loadingTrips', 'pettyWaiting']);
    expect(badgesAsked(BADGE_KEYS, null, new Set(['*']))).toEqual([]);
  });

  it('one badge failing leaves the others shown', async () => {
    ROUTES['/api/office-cash/petty/waiting-count'] = down;
    try {
      const menu = mount();
      // A 5xx may be retried (a moment apart) before the badge counts as failed
      await vi.advanceTimersByTimeAsync(10_000);
      await settle();
      const [alerts, loading, petty, notes] = menu.observer.getCurrentResult();
      expect(petty.isError).toBe(true);
      expect([alerts.data, loading.data, notes.data]).toEqual([
        { count: 3, capped: false },
        { count: 1, capped: false },
        { count: 2, capped: false },
      ]);
      menu.unmount();
    } finally {
      ROUTES['/api/office-cash/petty/waiting-count'] = () => ok({ count: 1000, capped: true });
    }
  });

  it("a write's targeted refresh asks again only the badge it changes", async () => {
    const menu = mount();
    await settle();
    await invalidateLive(qc, 'officeCash');
    await settle();
    expect(perRoute()).toEqual({ ...each(1), '/api/office-cash/petty/waiting-count': 2 });
    await invalidateLive(qc, 'creditNotes');
    await settle();
    expect(perRoute()).toEqual({ ...each(1), '/api/office-cash/petty/waiting-count': 2, '/api/receivables/credit-notes': 2 });
    menu.unmount();
  });
});

describe('the figure on a badge', () => {
  const html = (count: number) => renderToStaticMarkup(<CountBadge count={count} className="b" />);
  it('up to 99 the number itself; past 99 "99+" with the figure on hover and for a screen reader; "1,000+" from the cap on', () => {
    expect(html(7)).toBe('<span class="b">7</span>');
    expect(html(99)).toBe('<span class="b">99</span>');
    expect(html(240)).toBe('<span class="b" title="240"><span aria-hidden="true">99+</span><span class="sr-only">240</span></span>');
    expect(html(1000)).toContain('title="1,000+"');
  });
});
