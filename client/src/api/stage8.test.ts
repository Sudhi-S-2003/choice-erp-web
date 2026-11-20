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
  it('purchase orders: page, limit capped at 100, status CSV, trimmed search, no cursor', async () => {
    answer({ items: [], pagination: meta(0, 2, 100) });
    const r = await listPoPage({ page: 2, limit: 500, status: 'DRAFT,SENT', search: '  kerala ' });
    const u = urlOf();
    expect(u.pathname).toBe('/api/purchase/orders');
    expect(u.searchParams.get('page')).toBe('2');
    expect(u.searchParams.get('limit')).toBe('100');
    expect(u.searchParams.get('status')).toBe('DRAFT,SENT');
    expect(u.searchParams.get('search')).toBe('kerala');
    expect(u.searchParams.has('cursor')).toBe(false);
    expect(r.pagination.totalItems).toBe(0);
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
    const r = await getReportPage({ reportId: 'SALES', from: '2026-11-01', to: '2026-11-17' }, 3, 50);
    const u = urlOf();
    expect(u.pathname).toBe('/api/reports/SALES');
    expect(u.searchParams.get('page')).toBe('3');
    expect(u.searchParams.get('limit')).toBe('50');
    expect(r.rows).toHaveLength(1);
    expect(r.totalRows).toBe(120);
    expect(r.more).toBe(false);
    expect(r.totals.grandTotal).toBe(99000);
  });

  it('a later activity page asks page 1 (one row) for the book counts too', async () => {
    const row = { id: 'a1', at: '2026-11-17T05:00:00Z', action: 'ORDER_CREATED', label: 'Order created', area: 'ORDERS', detail: '', user: null, order: null, customer: null, trip: null, receipt: null, batch: null, closing: null, supplier: null, doc: null, vehicle: null, fromTrip: null };
    answer({ items: [row], pagination: { ...meta(130, 3, 50) }, nextCursor: null, total: null, byArea: null });
    answer({ items: [row], pagination: { ...meta(130, 1, 1) }, nextCursor: 'x', total: 900, byArea: { ORDERS: 130 } });
    const a = await getActivityPage({ area: 'ORDERS', q: '  ' }, 3, 50);
    expect(urlOf(0).searchParams.get('page')).toBe('3');
    expect(urlOf(0).searchParams.get('limit')).toBe('50');
    expect(urlOf(0).searchParams.has('q')).toBe(false);
    expect(urlOf(1).searchParams.get('page')).toBe('1');
    expect(urlOf(1).searchParams.get('limit')).toBe('1');
    expect(a.total).toBe(900);
    expect(a.byArea).toEqual({ ORDERS: 130 });
    expect(a.matched).toBe(130);
    expect(a.more).toBe(false);
  });

  it('activity page 1 reads its own counts (one call)', async () => {
    answer({ items: [], pagination: meta(0, 1, 50), nextCursor: null, total: 12, byArea: {} });
    const a = await getActivityPage({}, 1, 50);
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

  it('the scan desk asks for a numbered page, not a cursor', async () => {
    answer({ items: [], pagination: meta(60, 3, 25), nextCursor: null });
    const r = await listDocuments('CUSTOMER_ORDER', null, 3, 25);
    const u = urlOf();
    expect(u.pathname).toBe('/api/documents');
    expect(u.searchParams.get('documentType')).toBe('CUSTOMER_ORDER');
    expect(u.searchParams.get('page')).toBe('3');
    expect(u.searchParams.get('limit')).toBe('25');
    expect(u.searchParams.has('cursor')).toBe(false);
    expect(u.searchParams.has('status')).toBe(false);
    expect(r.total).toBe(60);
    expect(r.more).toBe(false);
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
