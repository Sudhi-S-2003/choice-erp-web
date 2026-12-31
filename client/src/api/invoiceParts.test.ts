// One order, one tax invoice per godown, as the services answer it: order-sales on the order, its register row and the counter sale,
// logistics on a trip's stops. Every field of it is optional, and an order with one invoice becomes the same view as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { summaryToOrderView, toCreditableInvoice, toOrderView } from './billingViews';
import { configureClient } from './client';
import { findOrderEInvoiceRows, findOrderEwayBills } from './compliance';
import { InvoicePartsSchema, toOrderInvoices, type ApiInvoicePart } from './invoiceParts';
import { stopRemovedMessage, type ApiTripDetail } from './logistics';
import { stagingToOrderView, stopPapers, toTripView, tripDocumentCounts } from './logisticsViews';
import type { ApiOrder, ApiOrderSummary } from './orders';
import type { ApiCreditableInvoiceRow } from './receivables';
import { expiredOnStops } from '../domain/tripRelease';
import type { Godown } from '../types';

let fetchMock: ReturnType<typeof vi.fn>;
const answer = (data: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const part = (partNo: number, over: Partial<ApiInvoicePart> = {}): ApiInvoicePart => ({
  docId: partNo === 1 ? 'o1' : 'doc-2',
  partNo,
  partCount: 2,
  godownId: partNo === 1 ? 'gdn-chk' : 'gdn-wm',
  godownName: partNo === 1 ? 'Chackai' : 'World Market',
  invoiceNo: `CW-1${partNo}`,
  grandTotal: partNo === 1 ? 7000 : 3000,
  ...over,
});
const order = { id: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-11', companyId: 'CTL', customerId: 'c1', customerName: 'ABC', items: [], discrepancyReasons: [], creditReasons: [], priceHoldReasons: [], status: 'DELIVERED' } as unknown as ApiOrder;

describe("an order's invoices", () => {
  it('nothing is added for an order with one, whatever the service sends', () => {
    const before = toOrderView(order);
    expect(before).not.toHaveProperty('invoices');
    for (const invoices of [undefined, null, [], [part(1, { partCount: 1 })]]) {
      expect(toOrderInvoices(invoices)).toEqual({});
      expect(toOrderView({ ...order, invoices })).toEqual(before);
    }
  });

  it('reads what order-sales and logistics both send, dropping the rest, and refuses nothing they leave out', () => {
    const sent = [{ ...part(1), einvoice: { id: 'e1', irn: 'IRN-1' }, ewayBill: null, tallyGone: null, papersMissing: [], subtotal: 5932.2 }, { docId: 'doc-2', partNo: 2, partCount: 2, grandTotal: 3000 }];
    const read = InvoicePartsSchema.parse(sent)!;
    expect(read[0]).not.toHaveProperty('einvoice');
    expect(toOrderInvoices(read).invoices![1]).toEqual({ docId: 'doc-2', partNo: 2, partCount: 2, godownId: null, godownName: null, invoiceNo: null, value: 3000, irn: null, ewbNo: null });
    expect(InvoicePartsSchema.parse(null)).toBeNull();
  });

  it('come first invoice first, each godown by the name the order lines have for it', () => {
    const godowns = new Map([['gdn-wm', { id: 'gdn-wm', name: 'Godown 3 (World Market)' } as Godown]]);
    const view = toOrderView({ ...order, invoices: [part(2), part(1)] }, { godowns });
    expect(view.invoices!.map((i) => [i.docId, i.godownName, i.invoiceNo, i.value])).toEqual([
      ['o1', 'Chackai', 'CW-11', 7000],
      ['doc-2', 'Godown 3 (World Market)', 'CW-12', 3000],
    ]);
    // The order itself is still named by its own id and its first invoice's number
    expect([view.id, view.invoiceNo]).toEqual(['o1', 'CW-11']);
  });

  it('are on a register row and a returned order at the bay too', () => {
    expect(summaryToOrderView({ ...order, itemCount: 2, invoices: [part(1), part(2)] } as unknown as ApiOrderSummary).invoices).toHaveLength(2);
    const row = { orderId: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-11', customerId: 'c1', customerName: 'ABC', status: 'RETURNED_TO_DEPOT', priority: 'STANDARD', grandTotal: 10000, collectable: 0, lineCount: 2, createdAt: '2026-12-30T04:00:00Z' };
    expect(stagingToOrderView({ ...row, invoices: [part(1), part(2)] }).invoices).toHaveLength(2);
    expect(stagingToOrderView(row)).not.toHaveProperty('invoices');
  });
});

describe("a trip's stop whose order has two invoices", () => {
  const stop = (extra: Record<string, unknown>) => ({
    stopId: 's1', orderId: 'o1', orderNo: 'SO-1', priority: 1, status: 'PENDING', customer: { id: 'c1', name: 'ABC' }, paymentMode: 'CREDIT', grandTotal: 10000, extraCharges: 0, collectable: 0,
    invoiceNo: 'CW-11', invoicedAt: '2026-12-30T05:00:00Z', irn: 'IRN-1', ewbNo: '331000000001', lines: [], pod: null, ...extra,
  });
  const trip = (stops: unknown[], removedStops: unknown[] = []) =>
    ({ tripId: 't1', tripNumber: 'TRIP-1', companyId: 'CTL', status: 'STAGED', vehicle: { id: 'v1', regNumber: 'KL-01', model: 'Ace', payloadCapacity: 1, currentOdometer: 1 }, driverId: 'u1', routeName: 'A', cheques: [], removedStops, stops, createdAt: '2026-12-30T04:00:00Z' }) as unknown as ApiTripDetail;
  const bill = { ewayBillNeeded: true, ewayStatus: 'ACTIVE', ewayBillId: 'w1', ewayValidUpto: '2026-12-31T18:29:00Z', ewayExtendableUntil: '2027-01-01T02:29:00Z', ewayExpired: false };
  const invoices = [part(1, { irn: 'IRN-1', ewbNo: '331000000001', ...bill }), part(2, { ...bill, ewayStatus: 'EXPIRED', ewayBillId: 'w2', ewbNo: '331000000002', ewayExpired: true })];
  const two = toTripView(trip([stop({ invoices, ewayExpired: true, ewayBillId: 'w2' })]));

  it('counts each invoice, e-Invoice and e-Way Bill, and still one stop', () => {
    expect(tripDocumentCounts(two)).toEqual({ stops: 1, invoiced: 2, einvoices: 1, ewayBills: 2, ewayNeeded: 2, ewayMissing: 0 });
  });

  it("lists each invoice's own papers with its godown", () => {
    expect(stopPapers(two.orders[0], two.stopDocuments.o1).map((p) => [p.docId, p.godown, p.invoiceNo, p.irn, p.ewbNo])).toEqual([
      ['o1', 'Chackai', 'CW-11', 'IRN-1', '331000000001'],
      ['doc-2', 'World Market', 'CW-12', null, '331000000002'],
    ]);
  });

  it('one expired bill holds the release, named by its own number, though the other is good', () => {
    const now = new Date('2026-12-31T20:00:00Z');
    expect(expiredOnStops(two.orders, two.stopDocuments, now).map((x) => [x.orderId, x.ewayBillId, x.ewbNo, x.canExtend])).toEqual([['o1', 'w2', '331000000002', true]]);
  });

  it('a stop taken off the trip keeps every number, in the run sheet and in the message', () => {
    const view = toTripView(trip([], [{ orderId: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-11', invoices, customer: 'ABC', detail: '', at: '' }]));
    expect(view.removedStops[0].invoices).toHaveLength(2);
    expect(stopRemovedMessage({ orderNo: 'SO-1', invoiceNo: 'CW-11', invoices }, { orderNo: 'SO-1', tripNumber: 'TRIP-1' })).toBe(
      'SO-1 taken off TRIP-1: it returns to the depot with invoices CW-11, CW-12.',
    );
  });

  it('a stop with one invoice has its own documents alone, as before', () => {
    const one = toTripView(trip([stop({ invoices: null })]));
    expect(one.stopDocuments.o1).not.toHaveProperty('invoices');
    expect(one.orders[0]).not.toHaveProperty('invoices');
    expect(stopPapers(one.orders[0], one.stopDocuments.o1).map((p) => [p.docId, p.godown, p.invoiceNo])).toEqual([['o1', null, 'CW-11']]);
  });
});

describe("compliance's documents of one order", () => {
  const row = (id: string, partNo: number, docType = 'INV') => ({ id, orderId: 'o1', partNo, docType, docNo: null, status: 'NOT_APPLICABLE', invoiceDate: '2026-12-30', invoicedAt: '2026-12-30T05:00:00Z', invoiceValue: 1, attempts: 0, isSandbox: true });

  it('every invoice is read with its place on the order, and no credit note', async () => {
    answer({ items: [row('cn', 1, 'CRN'), row('doc-2', 2), row('e1', 1)], pagination: { totalItems: 3, limit: 50 }, nextCursor: null });
    expect((await findOrderEInvoiceRows('o1')).map((r) => [r.id, r.partNo])).toEqual([['doc-2', 2], ['e1', 1]]);
  });

  it('every e-Way Bill is read with the invoice it goes with', async () => {
    const bill = { id: 'w2', orderId: 'o1', partNo: 2, einvoiceId: 'doc-2', status: 'ACTIVE', ewbNo: '331000000002', isSandbox: true };
    answer({ items: [bill], pagination: { totalItems: 1, limit: 50 }, nextCursor: null });
    expect(await findOrderEwayBills('o1')).toMatchObject([{ id: 'w2', partNo: 2, einvoiceId: 'doc-2' }]);
  });
});

describe('the invoices a credit note can go against', () => {
  const row = { id: 'doc-2', orderId: 'o1', partNo: 2, partCount: 2, invoiceNo: 'CW-12', orderNo: 'SO-1', invoicedAt: null, grandTotal: 3000, roomLeft: 3000, customer: { id: 'c1', name: 'ABC' }, isCashSale: false, refundable: 0, openOnBill: 0, discountAmount: 0, lineCount: 1 } as ApiCreditableInvoiceRow;

  it("the note names the invoice's id; the order is apart", () => {
    expect(toCreditableInvoice(row)).toMatchObject({ id: 'doc-2', orderId: 'o1', partNo: 2, partCount: 2 });
  });

  it('from an older service the id is the order', () => {
    expect(toCreditableInvoice({ ...row, id: 'o1', orderId: undefined, partNo: undefined, partCount: undefined }).orderId).toBe('o1');
  });
});
