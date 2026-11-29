// The reads that page on the server since 29 Nov 2026 (before, each read every page into the browser), without a server: the
// picking queue's page and its count (one row asked for, the total read), the credit holds' page with its filters, and one
// item's batches in one godown or in every godown. Answers are shaped as the services' paged envelopes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { pageBackTo } from '../hooks/usePager';
import { listCreditOverridePage } from './approvals';
import { configureClient } from './client';
import { countPickingQueue, listItemBatches, listPickingQueue } from './inventory';
import { forgetPages } from './paging';

let fetchMock: ReturnType<typeof vi.fn>;
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const params = (call = 0) => Object.fromEntries(urlOf(call).searchParams);
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
const meta = (total: number, limit: number, capped = false) => ({ totalItems: total, totalPages: Math.ceil(total / limit), currentPage: 1, limit, hasNextPage: total > limit, hasPrevPage: false, totalCapped: capped });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
  forgetPages();
});
afterEach(() => vi.unstubAllGlobals());

describe('the picking queue', () => {
  it('counts with one row asked for and the total the service gives, never the queue itself', async () => {
    answer({ items: [], pagination: meta(1000, 1, true) });
    expect(await countPickingQueue({ deliveryRequired: true, priority: ['URGENT'] })).toEqual({ total: 1000, capped: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/inventory/queue');
    expect(params()).toEqual({ page: '1', limit: '1', deliveryRequired: 'true', priority: 'URGENT' });
  });

  it("reads one page with the service's own filters, empty ones left out, at most 100 a page", async () => {
    answer({ items: [], pagination: meta(0, 100) });
    await listPickingQueue({ page: 2, limit: 500, search: '  ORD-12 ', status: ['RECHECK'], godownId: '' });
    expect(params()).toEqual({ page: '2', limit: '100', search: 'ORD-12', status: 'RECHECK' });
  });
});

describe('the credit holds', () => {
  it('reads one page of the waiting requests with the customer and request days', async () => {
    answer({ items: [], pagination: meta(26, 10) });
    const r = await listCreditOverridePage({ page: 1, limit: 10, customerId: 'cust-1', from: '2026-11-01', to: '' });
    expect(urlOf().pathname).toBe('/api/orders/credit-overrides');
    expect(params()).toEqual({ status: 'PENDING', page: '1', limit: '10', customerId: 'cust-1', from: '2026-11-01' });
    expect(r).toEqual({ items: [], total: 26, capped: false });
  });
});

describe("one item's batches", () => {
  it('reads one godown, or every godown when none is given', async () => {
    answer({ items: [], pagination: meta(0, 100) });
    answer({ items: [], pagination: meta(0, 100) });
    await listItemBatches({ itemId: 'itm-1', godownId: 'gd-1' });
    await listItemBatches({ itemId: 'itm-1' });
    expect(params(0)).toMatchObject({ itemId: 'itm-1', godownId: 'gd-1' });
    expect(params(1).godownId).toBeUndefined();
    expect(params(1)).toMatchObject({ itemId: 'itm-1', page: '1', limit: '100' });
  });
});

describe('pageBackTo', () => {
  it('goes to the last page the total leaves, and always at least one page back', () => {
    expect(pageBackTo(5, 41, 10)).toBe(4);
    expect(pageBackTo(5, 20, 10)).toBe(2);
    // A stale total that still covers this page: one back, never stuck on the empty page
    expect(pageBackTo(3, 100, 10)).toBe(2);
    expect(pageBackTo(2, 0, 10)).toBe(1);
  });
});
