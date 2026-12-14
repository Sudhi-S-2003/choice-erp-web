// The one Refresh of the app: a press reads what the page shows and nothing of the menu around it, and says when a read failed.
import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE } from './useApi';
import { isLookup, onReads, refreshesHere, refreshScreen, screenReadAt } from './useScreenRefresh';

const START = Date.parse('2026-12-15T09:00:00Z');
const LIST: QueryKey = [LIVE, 'FS', 'orders-page', 1, 25];
const MENU_COUNT: QueryKey = [LIVE, 'FS', 'orders-count', 'CREDIT_HOLD'];
let qc: QueryClient;
let asked: string[];
let failing: string | null;

const nameOf = (key: QueryKey) => String(key[2]);
const read = (key: QueryKey) => ({
  queryKey: key,
  staleTime: 30_000,
  retry: false,
  queryFn: async () => {
    asked.push(nameOf(key));
    if (failing === nameOf(key)) throw new Error('down');
    return 1;
  },
});
/** A component on screen showing this read: the page's, or the frame's (FrameReads gives its reads this meta). */
const show = (key: QueryKey, frame = false) => new QueryObserver(qc, { ...read(key), meta: frame ? { frame: true } : undefined }).subscribe(() => undefined);

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  qc = new QueryClient();
  asked = [];
  failing = null;
  show(LIST);
  show(MENU_COUNT, true);
  show([LIVE, 'FS', 'customer-name', 'id']);
  await qc.prefetchQuery(read([LIVE, 'FS', 'trips']));
  await vi.advanceTimersByTimeAsync(0);
  asked = [];
});
afterEach(() => {
  qc.clear();
  vi.useRealTimers();
});

describe('refreshing a screen', () => {
  it('reads the page alone: no menu count however old, no names, nothing off screen', async () => {
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await refreshScreen(qc)).toBe(true);
    expect(asked).toEqual(['orders-page']);
  });

  it("reads a count the page shows as well as the menu, once", async () => {
    show(MENU_COUNT);
    await vi.advanceTimersByTimeAsync(0);
    asked = [];
    await refreshScreen(qc);
    expect(asked.sort()).toEqual(['orders-count', 'orders-page']);
  });

  it('says when a read failed, and keeps the time of the figures still shown', async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    failing = 'orders-page';
    expect(await refreshScreen(qc)).toBe(false);
    expect(screenReadAt(qc, 0)).toBe(START);
    failing = null;
    expect(await refreshScreen(qc)).toBe(true);
    expect(screenReadAt(qc, 0)).toBe(START + 60_000);
  });

  it('tells the top bar of a new read only after the drawing that added it', async () => {
    const changed = vi.fn();
    const stop = onReads(qc, changed);
    qc.getQueryCache().build(qc, { queryKey: [LIVE, 'FS', 'invoices-page'] });
    expect(changed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toHaveBeenCalled();
    stop();
  });

  it('knows a name and a dropdown search from a list', () => {
    const lookups = [[LIVE, 'FS', 'customer-name', 'id'], [LIVE, 'FS', 'item-picker', ''], [LIVE, 'FS', 'supplier-search', 'a'], ['roles', 'search', ''], ['staff', 'lists', 'x', 'picker', '']];
    const lists = [[LIVE, 'FS', 'orders-page', 'picker'], [LIVE, 'FS', 'owners', 'name'], ['staff', 'lists', 'x', 'page', {}], ['roles', 'list', {}]];
    expect(lookups.map(isLookup)).toEqual(lookups.map(() => true));
    expect(lists.map(isLookup)).toEqual(lists.map(() => false));
  });

  it('is not offered on a page that makes a new record', () => {
    expect(['/billing/new', '/purchase/orders/new', '/admin/roles/new'].map(refreshesHere)).toEqual([false, false, false]);
    expect(['/billing/orders', '/purchase/new-products', '/'].map(refreshesHere)).toEqual([true, true, true]);
  });
});
