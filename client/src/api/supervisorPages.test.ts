// The supervisor's lists paged on the server (review of 19 Nov 2026): what each page asks for (the service's own filters,
// `page` and `limit` at most 100) and how its answer reads, with the server's count of every matching row.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { COUNTS_DONE, COUNTS_WAITING, listCountPage } from './approvals';
import { configureClient } from './client';
import { listPriceListPage, listWorldMarketPage, worldMarketQuery } from './settings';

let fetchMock: ReturnType<typeof vi.fn>;
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
const meta = (n: number, pages: number, total: number, limit = 25) => ({ totalItems: total, totalPages: pages, currentPage: n, limit, hasNextPage: n < pages, hasPrevPage: n > 1 });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('World Market links, one page', () => {
  it('sends the service its own filters for each choice', () => {
    expect(worldMarketQuery({ page: 2, limit: 25, search: '  mayo ', show: 'ALL' })).toEqual({ page: 2, limit: 25, search: 'mayo', link: undefined, check: undefined });
    expect(worldMarketQuery({ page: 1, limit: 25, show: 'CHECK' })).toMatchObject({ check: true, link: undefined });
    expect(worldMarketQuery({ page: 1, limit: 25, show: 'WM_ONLY' })).toMatchObject({ link: 'WM_ONLY', check: undefined });
    expect(worldMarketQuery({ page: 1, limit: 25, show: 'NONE' })).toMatchObject({ link: 'NONE' });
  });

  it('keeps the page size within what the service takes', () => {
    expect(worldMarketQuery({ page: 1, limit: 500, show: 'ALL' }).limit).toBe(100);
    expect(worldMarketQuery({ page: 1, limit: 0, show: 'ALL' }).limit).toBe(1);
    expect(worldMarketQuery({ page: 1, limit: 25, search: '   ', show: 'ALL' }).search).toBeUndefined();
  });

  it('reads one page and the count of every matching link', async () => {
    const row = { itemId: 'i1', sku: 'S1', name: 'Mayo', primaryUom: 'Kg', link: 'NORMALISED', mainTallyName: 'MAYO', wmTallyName: 'WM-MAYO', check: true, note: null, stockMain: 2, stockWm: 1 };
    answer({ applies: true, counts: { EXACT: 4, NORMALISED: 2, MANUAL: 0, WM_ONLY: 1, NONE: 3, check: 2 }, items: [row], pagination: meta(2, 3, 51) });
    const w = await listWorldMarketPage({ page: 2, limit: 25, search: 'mayo', show: 'CHECK' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/inventory/items/world-market');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ page: '2', limit: '25', search: 'mayo', check: 'true' });
    expect(w.totalItems).toBe(51);
    expect(w.counts.NONE).toBe(3);
    expect(w.rows.map((r) => r.itemId)).toEqual(['i1']);
  });
});

describe('price lists, one page', () => {
  it('sends the search, the filters and the page, and reads the matching count', async () => {
    const cell = { price: 245, effectiveFrom: '2026-11-01', source: 'SEED', sampledAt: null, scheduled: null };
    const row = {
      item: { id: 'i1', sku: '2M-WHITE', name: '2M White', brand: '2 M', category: null, primaryUom: 'Kg', gstRate: 18, mrp: 290, dormant: false, shortCode: 'WCC', tallyName: null },
      levels: { INSTITUTIONAL: cell, CASH_AND_CARRY: cell, RETAIL: cell, LULU: { ...cell, price: null } },
      customerPrices: 0,
    };
    answer({ date: '2026-11-19', total: 1240, levels: [], blank: { INSTITUTIONAL: 0, CASH_AND_CARRY: 3, RETAIL: 0, LULU: 9 }, items: [row], pagination: meta(3, 7, 151, 25) });
    const p = await listPriceListPage({ search: ' white ', brandId: 'brd-1', blankOn: 'LULU', page: 3, limit: 25 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/inventory/price-lists');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ search: 'white', brandId: 'brd-1', blankOn: 'LULU', page: '3', limit: '25' });
    expect(p.totalItems).toBe(151);
    expect(p.total).toBe(1240);
    expect(p.rows).toHaveLength(1);
  });

  it('never asks for more than 100 rows a page', async () => {
    answer({ date: '2026-11-19', total: 0, levels: [], blank: { INSTITUTIONAL: 0, CASH_AND_CARRY: 0, RETAIL: 0, LULU: 0 }, items: [], pagination: meta(1, 1, 0, 100) });
    await listPriceListPage({ page: 1, limit: 250 });
    expect(urlOf().searchParams.get('limit')).toBe('100');
  });
});

describe('stock-take counts, one page', () => {
  const count = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
    id,
    countNo: `SC-${id}`,
    scheduleId: 's1',
    name: 'Oils',
    scopeText: 'Oils at Main',
    godown: { id: 'g1', code: 'MAIN', name: 'Main' },
    blind: false,
    lineCount: 3,
    countedLines: 3,
    varianceLines: 1,
    postedLines: 0,
    heldLines: 0,
    dueDate: '2026-11-12',
    status,
    assignedTo: 'usr-manoj',
    startedAt: '2026-11-12T06:00:00Z',
    assigneeName: 'Manoj K',
    ...extra,
  });
  const line = { id: 'l1', lineNo: 1, sku: 'S1', batchId: 'b1', batchNumber: 'MC-881', expiryDate: '2027-10-31', itemId: 'i1', itemName: 'Fries', uom: 'Kg', uomPrecision: 3, countedQty: 102, systemQty: 101, variance: 1 };

  it('asks for the waiting status by page; a waiting count gets its lines from the overview, else on its own', async () => {
    answer({ items: [count('c1', 'AWAITING_APPROVAL'), count('c2', 'AWAITING_APPROVAL')], pagination: meta(1, 3, 23, 10) });
    answer({ health: { approving: 0, heldCounts: 0 }, awaitingApproval: [count('c1', 'AWAITING_APPROVAL', { lines: [line] })], approving: [], held: [] });
    answer(count('c2', 'AWAITING_APPROVAL', { lines: [{ ...line, id: 'l2' }], pagination: meta(1, 1, 1, 20), nextCursor: null }));
    const r = await listCountPage({ status: COUNTS_WAITING, page: 1, limit: 10 });
    expect(urlOf(0).pathname).toBe('/api/inventory/stocktake/counts');
    expect(Object.fromEntries(urlOf(0).searchParams)).toEqual({ status: 'AWAITING_APPROVAL', page: '1', limit: '10' });
    expect(urlOf(1).pathname).toBe('/api/inventory/stocktake/overview');
    expect(urlOf(2).pathname).toBe('/api/inventory/stocktake/counts/c2');
    expect(urlOf(2).searchParams.get('only')).toBe('VARIANCE');
    expect(r.total).toBe(23);
    expect(r.items.map((c) => c.lines?.[0]?.id)).toEqual(['l1', 'l2']);
    expect(r.items[0].assigneeName).toBe('Manoj K');
  });

  it('the counts done are one call: open, going into stock, matched, approved and rejected', async () => {
    answer({ items: [count('c3', 'APPROVED'), count('c4', 'OPEN')], pagination: meta(2, 2, 12, 10) });
    const r = await listCountPage({ status: COUNTS_DONE, page: 2, limit: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().searchParams.get('status')).toBe('OPEN,APPROVING,MATCHED,APPROVED,REJECTED');
    expect(r.total).toBe(12);
    expect(r.items).toHaveLength(2);
  });
});
