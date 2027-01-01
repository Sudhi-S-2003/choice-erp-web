// The billing review fixes of 19 Nov 2026 in the live layer: an order names its trip and vehicle (B9), the order register
// filters on the invoice days on the server (B2), and Customers & dues reads one page with the book's summary (B6).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { summaryToOrderView, tripOfOrder, vehicleOfOrder } from './billingViews';
import { configureClient } from './client';
import { listOrders, type ApiOrderSummary } from './orders';
import { listReceivablesPage } from './receivables';

let fetchMock: ReturnType<typeof vi.fn>;
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const row: ApiOrderSummary = {
  id: 'ord-1', companyId: 'CTL', orderNo: 'ORD-2026-0075', invoiceNo: 'CW-00412/26-27', invoicedAt: '2026-11-18T05:00:00Z', invoiceDate: '2026-11-18', channel: 'INSTITUTIONAL', channelReason: null, seriesPrefix: 'CW',
  customerId: 'cust-002', customerName: 'ABC Food Services', status: 'OUT_FOR_DELIVERY', priority: 'STANDARD', paymentMode: 'CREDIT', deliveryRequired: true, wantedBy: '2026-11-18',
  discountAmount: 0, grandTotal: 1200, amountReceived: 0, creditAmount: 1200, priceHoldReasons: [], creditStatus: 'APPROVED', creditReasons: [],
  creditRequestNote: null, discrepancyNote: null, discrepancyReasons: [], recheckReason: null, deliveryTripId: 'trip-9', tripNumber: 'TRP-2026-0031', vehicleReg: 'KL-01-AB-1234', itemCount: 3,
  billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', editable: false, onLoadingTruck: false, collectable: 0, createdAt: '2026-11-18T04:00:00Z', updatedAt: '2026-11-18T06:00:00Z',
};

describe('an order names its trip and vehicle (B9)', () => {
  it('maps the trip number and the vehicle registration the register sends', () => {
    const v = summaryToOrderView(row);
    expect(v.trip?.id).toBe('trip-9');
    expect(v.trip?.tripNumber).toBe('TRP-2026-0031');
    expect(v.vehicle?.regNumber).toBe('KL-01-AB-1234');
  });

  it('has no trip or vehicle when the order is on none', () => {
    expect(tripOfOrder({ ...row, deliveryTripId: null, tripNumber: null })).toBeNull();
    expect(vehicleOfOrder({ vehicleReg: null })).toBeNull();
    const v = summaryToOrderView({ ...row, deliveryTripId: null, tripNumber: null, vehicleReg: null });
    expect(v.trip).toBeNull();
    expect(v.vehicle).toBeNull();
  });

  it('gives the trip the status the order pins down while it is on the truck, and nothing it cannot know', () => {
    expect(tripOfOrder({ ...row, status: 'LOADING' })?.status).toBe('LOADING');
    expect(tripOfOrder({ ...row, status: 'LOAD_CHECKED' })?.status).toBe('LOAD_CHECKED');
    expect(tripOfOrder({ ...row, status: 'ASSIGNED_TO_VEHICLE' })?.status).toBe('STAGED');
    const t = tripOfOrder(row)!;
    expect(t.routeName).toBe('');
    expect(t.totalDistance).toBeNull();
  });
});

describe('GET /orders on the invoice days (B2)', () => {
  it('sends invoiceFrom and invoiceTo as the service names them', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await listOrders({ limit: 25, invoiceFrom: '2026-11-01', invoiceTo: '2026-11-18', sortBy: 'createdAt', sortOrder: 'desc' }).catch(() => undefined);
    const url = urlOf();
    expect(url.pathname).toBe('/api/orders');
    expect(url.searchParams.get('invoiceFrom')).toBe('2026-11-01');
    expect(url.searchParams.get('invoiceTo')).toBe('2026-11-18');
    expect(url.searchParams.has('from')).toBe(false);
  });
});

describe('GET /receivables, one page with the book’s summary (B6)', () => {
  it('sends the cursor, the search and the owner, and leaves out what is empty', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await listReceivablesPage({ cursor: 'c2', limit: 500, search: '  abc ', ownerId: 'UNASSIGNED' }).catch(() => undefined);
    const url = urlOf();
    expect(url.pathname).toBe('/api/receivables');
    expect(url.searchParams.get('cursor')).toBe('c2');
    expect(url.searchParams.get('limit')).toBe('100');
    expect(url.searchParams.get('search')).toBe('abc');
    expect(url.searchParams.get('ownerId')).toBe('UNASSIGNED');
    expect(url.searchParams.has('customerType')).toBe(false);
  });

  it('reads the summary: the book’s outstanding and its five age buckets', async () => {
    const buckets = [
      { key: 'CURRENT', label: 'Not yet due', amount: 1000, bills: 2 },
      { key: 'D0_7', label: '0-7 days', amount: 200, bills: 1 },
      { key: 'D8_15', label: '8-15 days', amount: 0, bills: 0 },
      { key: 'D16_30', label: '16-30 days', amount: 0, bills: 0 },
      { key: 'D30_PLUS', label: '30+ days', amount: 50, bills: 1 },
    ];
    fetchMock.mockResolvedValueOnce(
      answer({
        summary: { totalOutstanding: 1250, customersWithOutstanding: 3, overdueTotal: 250, buckets },
        items: [],
        pagination: { totalItems: 0, totalPages: 0, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false },
        nextCursor: null,
      }),
    );
    const r = await listReceivablesPage({ limit: 25 });
    expect(r.summary?.totalOutstanding).toBe(1250);
    expect(r.summary?.buckets.map((b) => b.key)).toEqual(['CURRENT', 'D0_7', 'D8_15', 'D16_30', 'D30_PLUS']);
    expect(r.pagination.totalItems).toBe(0);
  });
});
