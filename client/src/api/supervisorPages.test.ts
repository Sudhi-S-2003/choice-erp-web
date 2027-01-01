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

// 0.2.0 step 2a-2: both lists page by cursor (none on page 1, never a page number) in a served order; the counts come with page 1
// only, and a page read by cursor carries none.
const cursorMeta = (limit = 25) => ({ limit, totalItems: null });

describe('World Market links, one page by cursor', () => {
  const base = { limit: 25, sortBy: 'deskOrder' as const, sortOrder: 'asc' as const };
  it('sends the service its own filters for each choice, and no order for the desk order', () => {
    expect(worldMarketQuery({ ...base, search: '  mayo ', show: 'ALL' })).toEqual({ cursor: undefined, limit: 25, search: 'mayo', link: undefined, check: undefined, sortBy: undefined, sortOrder: undefined });
    expect(worldMarketQuery({ ...base, show: 'CHECK' })).toMatchObject({ check: true, link: undefined });
    expect(worldMarketQuery({ ...base, show: 'WM_ONLY' })).toMatchObject({ link: 'WM_ONLY', check: undefined });
    expect(worldMarketQuery({ ...base, show: 'NONE' })).toMatchObject({ link: 'NONE' });
    expect(worldMarketQuery({ ...base, show: 'ALL', sortBy: 'sku', sortOrder: 'desc', cursor: 'abc_1' })).toMatchObject({ cursor: 'abc_1', sortBy: 'sku', sortOrder: 'desc' });
  });

  it('keeps the page size within what the service takes', () => {
    expect(worldMarketQuery({ ...base, limit: 500, show: 'ALL' }).limit).toBe(100);
    expect(worldMarketQuery({ ...base, limit: 0, show: 'ALL' }).limit).toBe(1);
    expect(worldMarketQuery({ ...base, search: '   ', show: 'ALL' }).search).toBeUndefined();
  });

  const row = { itemId: 'i1', sku: 'S1', name: 'Mayo', primaryUom: 'Kg', link: 'NORMALISED', mainTallyName: 'MAYO', wmTallyName: 'WM-MAYO', check: true, note: null, stockMain: 2, stockWm: 1, gstRate: 5, uomPrecision: 3 };
  it('page 1: no cursor and no page; the count of every matching link, the counts and the next cursor', async () => {
    answer({ applies: true, counts: { EXACT: 4, NORMALISED: 2, MANUAL: 0, WM_ONLY: 1, NONE: 3, check: 2 }, items: [row], pagination: meta(1, 3, 51), nextCursor: 'c2' });
    const w = await listWorldMarketPage({ ...base, search: 'mayo', show: 'CHECK' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/inventory/items/world-market');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '25', search: 'mayo', check: 'true' });
    expect(w.pagination.totalItems).toBe(51);
    expect(w.counts?.NONE).toBe(3);
    expect(w.nextCursor).toBe('c2');
    expect(w.rows.map((r) => r.itemId)).toEqual(['i1']);
  });

  it('a later page: the cursor alone, and no counts back', async () => {
    answer({ applies: true, counts: null, items: [row], pagination: cursorMeta(), nextCursor: null });
    const w = await listWorldMarketPage({ ...base, cursor: 'c2', sortBy: 'name', show: 'ALL' });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ cursor: 'c2', limit: '25', sortBy: 'name', sortOrder: 'asc' });
    expect(w.counts).toBeNull();
    expect(w.pagination.totalItems).toBeNull();
  });
});

describe('price lists, one page by cursor', () => {
  const cell = { price: 245, effectiveFrom: '2026-11-01', source: 'SEED', sampledAt: null, scheduled: null };
  const row = {
    item: { id: 'i1', sku: 'SKU-1', name: 'Item one', brand: 'Brand', category: null, primaryUom: 'Kg', gstRate: 18, mrp: 290, dormant: false, shortCode: 'IO1', tallyName: null },
    levels: { INSTITUTIONAL: cell, CASH_AND_CARRY: cell, RETAIL: cell, LULU: { ...cell, price: null } },
    customerPrices: 0,
  };
  const sort = { sortBy: 'name' as const, sortOrder: 'asc' as const };

  it('page 1: the search, the filters and the order, no cursor and no page; the matching count and the tiles', async () => {
    answer({ date: '2026-11-19', total: 1240, levels: [], blank: { INSTITUTIONAL: 0, CASH_AND_CARRY: 3, RETAIL: 0, LULU: 9 }, items: [row], pagination: meta(1, 7, 151, 25), nextCursor: 'p2' });
    const p = await listPriceListPage({ search: ' white ', brandId: 'brd-1', blankOn: 'LULU', limit: 25, ...sort });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/inventory/price-lists');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ search: 'white', brandId: 'brd-1', blankOn: 'LULU', limit: '25', sortBy: 'name', sortOrder: 'asc' });
    expect(p.pagination.totalItems).toBe(151);
    expect(p.total).toBe(1240);
    expect(p.nextCursor).toBe('p2');
    expect(p.rows).toHaveLength(1);
  });

  it('the next page: its cursor and the same order, and no counts back', async () => {
    answer({ date: '2026-11-19', total: null, levels: [], blank: null, items: [row], pagination: cursorMeta(), nextCursor: null });
    const p = await listPriceListPage({ limit: 25, cursor: 'p2', sortBy: 'sku', sortOrder: 'desc' });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ cursor: 'p2', limit: '25', sortBy: 'sku', sortOrder: 'desc' });
    expect(urlOf().searchParams.has('page')).toBe(false);
    expect([p.total, p.blank, p.pagination.totalItems, p.nextCursor]).toEqual([null, null, null, null]);
  });

  it('never asks for more than 100 rows a page', async () => {
    answer({ date: '2026-11-19', total: 0, levels: [], blank: { INSTITUTIONAL: 0, CASH_AND_CARRY: 0, RETAIL: 0, LULU: 0 }, items: [], pagination: meta(1, 1, 0, 100), nextCursor: null });
    await listPriceListPage({ limit: 250, ...sort });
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

  it('asks for one page of the waiting status; a waiting count gets its lines from the overview, else on its own', async () => {
    answer({ items: [count('c1', 'AWAITING_APPROVAL'), count('c2', 'AWAITING_APPROVAL')], pagination: meta(1, 3, 23, 10), nextCursor: 'c-2' });
    answer({ health: { approving: 0, heldCounts: 0 }, awaitingApproval: [count('c1', 'AWAITING_APPROVAL', { lines: [line] })], approving: [], held: [] });
    answer(count('c2', 'AWAITING_APPROVAL', { lines: [{ ...line, id: 'l2' }], pagination: meta(1, 1, 1, 20), nextCursor: null }));
    const r = await listCountPage({ status: COUNTS_WAITING, limit: 10 });
    expect(urlOf(0).pathname).toBe('/api/inventory/stocktake/counts');
    expect(Object.fromEntries(urlOf(0).searchParams)).toEqual({ status: 'AWAITING_APPROVAL', limit: '10' });
    expect(urlOf(1).pathname).toBe('/api/inventory/stocktake/overview');
    expect(urlOf(2).pathname).toBe('/api/inventory/stocktake/counts/c2');
    expect(urlOf(2).searchParams.get('only')).toBe('VARIANCE');
    expect(r.pagination.totalItems).toBe(23);
    expect(r.items.map((c) => c.lines?.[0]?.id)).toEqual(['l1', 'l2']);
    expect(r.items[0].assigneeName).toBe('Manoj K');
  });

  it('the counts done are one call: open, going into stock, matched, approved and rejected', async () => {
    answer({ items: [count('c3', 'APPROVED'), count('c4', 'OPEN')], pagination: { limit: 10, totalItems: null }, nextCursor: null });
    const r = await listCountPage({ status: COUNTS_DONE, cursor: 'c-2', limit: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().searchParams.get('status')).toBe('OPEN,APPROVING,MATCHED,APPROVED,REJECTED');
    expect(urlOf().searchParams.get('cursor')).toBe('c-2');
    expect(urlOf().searchParams.has('page')).toBe(false);
    expect(r.items).toHaveLength(2);
  });
});
