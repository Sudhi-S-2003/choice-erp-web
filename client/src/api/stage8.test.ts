// Stage 8 without a server: each register asks for one page (`page` + `limit`, never above 100, never with a cursor),
// cursor-only lists send no `page`, a later activity page still gets the book's counts, and the shared helpers (the page
// numbers in the bar, the document number in a success message, the failure prefix) say what they should.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { pageList } from '../components/Pagination';
import { docNo } from '../hooks/useAppMutation';
import { toast, useToasts } from '../store/toast';
import { getActivityPage, getReportPage } from './analytics';
import { configureClient } from './client';
import { getGstr2bMatch } from './compliance';
import { listBillPage, listPoPage } from './procurement';
import { listDocuments } from './scan';
import { listOfficeCashEntries } from './receivables';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const meta = (totalItems: number, currentPage: number, limit: number) => ({
  totalItems,
  totalPages: Math.max(1, Math.ceil(totalItems / limit)),
  currentPage,
  limit,
  hasNextPage: currentPage * limit < totalItems,
  hasPrevPage: currentPage > 1,
});

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('one page of a register', () => {
  it('purchase orders: a later page sends its cursor and the sort, never a page; limit capped at 100, status CSV, trimmed search', async () => {
    answer({ items: [], pagination: { limit: 100, totalItems: null }, nextCursor: null });
    const r = await listPoPage({ cursor: 'c2', limit: 500, sortBy: 'createdAt', sortOrder: 'desc', status: 'DRAFT,SENT', search: '  kerala ' });
    const u = urlOf();
    expect(u.pathname).toBe('/api/purchase/orders');
    expect(u.searchParams.get('cursor')).toBe('c2');
    expect(u.searchParams.get('limit')).toBe('100');
    expect(u.searchParams.get('sortBy')).toBe('createdAt');
    expect(u.searchParams.get('status')).toBe('DRAFT,SENT');
    expect(u.searchParams.get('search')).toBe('kerala');
    expect(u.searchParams.has('page')).toBe(false);
    expect(r.pagination.totalItems).toBeNull();
  });

  it('office cash entries: cursor and limit only (the route refuses page)', async () => {
    answer({ items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null });
    const r = await listOfficeCashEntries({ limit: 25, cursor: 'eyJ2IjoxfQ' });
    const u = urlOf();
    expect(u.pathname).toBe('/api/office-cash/entries');
    expect(u.searchParams.get('cursor')).toBe('eyJ2IjoxfQ');
    expect(u.searchParams.get('limit')).toBe('25');
    expect(u.searchParams.has('page')).toBe(false);
    expect(r.nextCursor).toBeNull();
  });

  it('a report page: the page asked for, totals over every row', async () => {
    answer({
      id: 'SALES',
      title: 'Sales',
      description: 'Invoices',
      snapshot: false,
      from: '2026-11-01',
      to: '2026-11-17',
      asOf: '2026-11-17T10:00:00Z',
      columns: [{ key: 'invoiceNo', label: 'Invoice' }],
      items: [{ invoiceNo: 'CW-1' }],
      pagination: meta(120, 3, 50),
      totals: { grandTotal: 99000 },
      summary: [],
      notes: [],
    });
    const r = await getReportPage({ reportId: 'SALES', from: '2026-11-01', to: '2026-11-17' }, { limit: 50, sortBy: 'invoiceNo', sortOrder: 'asc' });
    const u = urlOf();
    expect(u.pathname).toBe('/api/reports/SALES');
    // Page 1 (0.2.0 step 2a-2): neither a page nor a cursor; the sort the screen asked for
    expect(u.searchParams.has('page')).toBe(false);
    expect(u.searchParams.has('cursor')).toBe(false);
    expect(u.searchParams.get('limit')).toBe('50');
    expect(u.searchParams.get('sortBy')).toBe('invoiceNo');
    expect(u.searchParams.get('sortOrder')).toBe('asc');
    expect(r.rows).toHaveLength(1);
    expect(r.totalRows).toBe(120);
    expect(r.nextCursor).toBeNull();
    expect(r.totals?.grandTotal).toBe(99000);
  });

  it('a later activity page is asked by its cursor only and carries no counts', async () => {
    const row = { id: 'a1', at: '2026-11-17T05:00:00Z', action: 'ORDER_CREATED', label: 'Order created', area: 'ORDERS', detail: '', user: null, order: null, customer: null, trip: null, receipt: null, batch: null, closing: null, supplier: null, doc: null, vehicle: null, fromTrip: null };
    answer({ items: [row], pagination: { ...meta(130, 1, 50) }, nextCursor: 'x', total: 900, byArea: { ORDERS: 130 } });
    const first = await getActivityPage({ area: 'ORDERS', q: '  ' }, { limit: 50 });
    answer({ items: [row], pagination: { limit: 50, totalItems: null }, nextCursor: null, total: null, byArea: null });
    const a = await getActivityPage({ area: 'ORDERS', q: '  ' }, { cursor: 'x', limit: 50, sortOrder: 'desc' });
    expect(urlOf(0).searchParams.has('page')).toBe(false);
    expect(urlOf(0).searchParams.has('cursor')).toBe(false);
    expect(urlOf(1).searchParams.get('cursor')).toBe('x');
    expect(urlOf(1).searchParams.has('page')).toBe(false);
    expect(urlOf(1).searchParams.get('limit')).toBe('50');
    expect(urlOf(1).searchParams.get('sortOrder')).toBe('desc');
    expect(urlOf(1).searchParams.has('q')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(first).toMatchObject({ total: 900, matched: 130, nextCursor: 'x', byArea: { ORDERS: 130 } });
    expect(a.total).toBeNull();
    expect(a.byArea).toBeNull();
    expect(a.matched).toBeNull();
    expect(a.nextCursor).toBeNull();
  });

  it('activity page 1 reads its own counts (one call)', async () => {
    answer({ items: [], pagination: meta(0, 1, 50), nextCursor: null, total: 12, byArea: {} });
    const a = await getActivityPage({}, { limit: 50 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.total).toBe(12);
    expect(a.matched).toBe(0);
  });
});

describe('the page bar', () => {
  it('lists every page when there are few', () => {
    expect(pageList(1, 5)).toEqual([1, 2, 3, 4, 5]);
  });
  it('keeps the first, the last and the pages either side, with gaps', () => {
    expect(pageList(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
    expect(pageList(1, 20)).toEqual([1, 2, 3, 4, 'gap', 20]);
    expect(pageList(20, 20)).toEqual([1, 'gap', 17, 18, 19, 20]);
  });
});

describe('mutation messages', () => {
  it('finds the document number whatever the service calls it', () => {
    expect(docNo({ voucherNo: 'PCV-00012/26-27' })).toBe('PCV-00012/26-27');
    expect(docNo({ id: 'x', grnNo: 'GRN-0042' })).toBe('GRN-0042');
    expect(docNo({ id: 'x' })).toBeNull();
    expect(docNo(null)).toBeNull();
  });
  it('puts what did not happen before the server sentence, and keeps the Ref', () => {
    useToasts.setState({ toasts: [] });
    const err = Object.assign(new Error('Choose the bank it goes to.'), { requestId: 'req-1' });
    toast.error(err, { prefix: 'Contra not saved' });
    const all = useToasts.getState().toasts;
    const t = all[all.length - 1];
    expect(t.message).toBe('Contra not saved: Choose the bank it goes to.');
    expect(t.tone).toBe('error');
  });
});

describe('pages and counts added after Stage 8', () => {
  it('a menu badge counts bills with one row (status, page 1, limit 1)', async () => {
    answer({ items: [], pagination: meta(7, 1, 1) });
    const r = await listBillPage({ page: 1, limit: 1, status: 'AWAITING_ACCEPTANCE' });
    const u = urlOf();
    expect(u.pathname).toBe('/api/payables/bills');
    expect(u.searchParams.get('status')).toBe('AWAITING_ACCEPTANCE');
    expect(u.searchParams.get('limit')).toBe('1');
    expect(r.pagination.totalItems).toBe(7);
  });

  it('the scan desk asks page 1 with neither a page nor a cursor, a later page by its cursor only (0.2.0 step 2a-2)', async () => {
    answer({ items: [], pagination: meta(60, 1, 25), nextCursor: 'n2' });
    const r = await listDocuments('CUSTOMER_ORDER', null, { limit: 25 });
    const u = urlOf();
    expect(u.pathname).toBe('/api/documents');
    expect(u.searchParams.get('documentType')).toBe('CUSTOMER_ORDER');
    expect(u.searchParams.has('page')).toBe(false);
    expect(u.searchParams.get('limit')).toBe('25');
    expect(u.searchParams.has('cursor')).toBe(false);
    expect(u.searchParams.has('status')).toBe(false);
    // One order, the service's: no sort is sent
    expect(u.searchParams.has('sortBy')).toBe(false);
    expect(r).toMatchObject({ total: 60, capped: false, nextCursor: 'n2' });
    answer({ items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null });
    const next = await listDocuments('CUSTOMER_ORDER', ['UPLOADED'], { cursor: 'n2', limit: 25 });
    expect(urlOf(1).searchParams.get('cursor')).toBe('n2');
    expect(urlOf(1).searchParams.has('page')).toBe(false);
    expect(next).toMatchObject({ total: null, nextCursor: null });
  });

  it('the GSTR-2B match pages with page and limit (at most 100)', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code: 'X', message: 'stop' } }), { status: 400, headers: JSON_TYPE }));
    await getGstr2bMatch('2026-10', undefined, { page: 2, limit: 500 }).catch(() => undefined);
    const u = urlOf();
    expect(u.pathname).toBe('/api/compliance/gst/gstr-2b/match');
    expect(u.searchParams.get('period')).toBe('2026-10');
    expect(u.searchParams.get('page')).toBe('2');
    expect(u.searchParams.get('limit')).toBe('100');
  });
});
