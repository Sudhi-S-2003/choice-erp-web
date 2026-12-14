// The 19 Nov 2026 update's new routes, filters and fields (19 Nov 2026), without a server: what each call sends, how the new fields
// adapt, and how each read falls back against an older service (staging on 0.0.3), which refuses a query parameter it does
// not know (400 "property x should not exist") and has no new route (404 "Cannot GET"). Inventory, purchase, dispatch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { countApprovedMessage, CountApprovalSchema, approveCount } from './approvals';
import { configureClient } from './client';
import { ApiError, isMissingRoute, refusesParam } from './errors';
import { alertsQuery, getAlertsPageCompat, listPicked, type ApiPickedTask } from './inventory';
import { lowStockItemView, toPickedRow } from './inventoryViews';
import { toWmLinks } from './adminViews';
import { BillSchema, billFilterQuery, findBillsFor, findPayment, listSupplierPageFor, supplierFilterQuery } from './procurement';
import { toBillView } from './procurementViews';
import { toTripView, tripDocumentCounts } from './logisticsViews';
import type { ApiTripDetail } from './logistics';
import type { ItemView } from '../domain/views';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const queryOf = (call = 0) => Object.fromEntries(urlOf(call).searchParams);
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
/** An older service's validation refusal of a parameter it does not know. */
const unknownParam = (...names: string[]) =>
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ success: false, error: { code: 'Bad Request', message: names.map((n) => `property ${n} should not exist`).join(', '), details: names.map((n) => `property ${n} should not exist`) } }), {
      status: 400,
      headers: JSON_TYPE,
    }),
  );
/** An older service's 404 for a route it does not have. */
const noRoute = (path: string) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code: 'Not Found', message: `Cannot GET /api${path}` } }), { status: 404, headers: JSON_TYPE }));
const refuse = (code: string, message: string, status: number, details: unknown = null) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message, details } }), { status, headers: JSON_TYPE }));
const meta = (totalItems: number, currentPage = 1, limit = 25) => ({ totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)), currentPage, limit, hasNextPage: currentPage * limit < totalItems, hasPrevPage: currentPage > 1 });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('an older service, told apart from a real refusal', () => {
  it('refusesParam reads the validation sentence for the parameter named, and nothing else', () => {
    const e = new ApiError({ status: 400, code: 'Bad Request', message: 'property toPay should not exist', details: ['property toPay should not exist'] });
    expect(refusesParam(e, 'toPay')).toBe(true);
    expect(refusesParam(e, 'dueBefore', 'toPay')).toBe(true);
    expect(refusesParam(e, 'flag')).toBe(false);
    expect(refusesParam(new ApiError({ status: 400, code: 'SORT_NOT_SUPPORTED', message: 'Orders cannot be sorted by deliveredAt with late' }), 'late')).toBe(false);
    expect(refusesParam(new Error('property toPay should not exist'), 'toPay')).toBe(false);
  });

  it('isMissingRoute is Nest’s own 404 for a route, never a record not found', () => {
    expect(isMissingRoute(new ApiError({ status: 404, code: 'Not Found', message: 'Cannot GET /api/inventory/picked' }))).toBe(true);
    expect(isMissingRoute(new ApiError({ status: 404, code: 'PAYMENT_NOT_FOUND', message: 'Supplier payment p1 does not exist' }))).toBe(false);
    expect(isMissingRoute(new ApiError({ status: 400, code: 'Bad Request', message: 'Cannot GET it' }))).toBe(false);
  });
});

describe('inventory-godown', () => {
  const picked: ApiPickedTask = {
    id: 'task-1', orderId: 'ord-1', orderNo: 'ORD-2026-0090', customerId: 'cust-002', customerName: 'ABC Food Services', customerArea: 'Kazhakkoottam',
    priority: 'URGENT', deliveryRequired: false, wantedBy: '2026-11-19', dueToday: true, status: 'VERIFIED', billingAgentId: 'usr-anjali', billingAgentName: 'Anjali',
    claimedBy: 'usr-manoj', claimedAt: '2026-11-19T05:00:00Z', recheckReason: null, recheckBy: null, verifiedBy: 'usr-manoj', verifiedAt: '2026-11-19T05:20:00Z', discrepancyNote: null,
    linesToPick: 0, createdAt: '2026-11-19T04:00:00Z', updatedAt: '2026-11-19T05:20:00Z', verifiedByName: 'Manoj K',
    items: [
      { lineId: 'pl-1', orderItemId: 'oi-1', itemId: 'item-1', sku: 'MCC-9MM', barcode: null, itemName: 'MCCAIN 9MM', uom: 'Kg', uomPrecision: 3, batchId: 'bat-1', batchNumber: 'MC-881', expiryDate: '2027-10-31', daysToExpiry: 349, godownId: 'gdn-chk', godownName: 'Main', binCode: null, zone: null, requestedQty: 3, reservedQty: 3, verifiedQty: 3, isDiscrepancy: false, reason: null, notes: null },
    ],
  };

  it('GET /inventory/picked sends its filters, page 1 counted and a later page by its cursor alone; each row is the order with who picked it and when', async () => {
    answer({ items: [picked], pagination: meta(31, 2, 10) });
    const r = await listPicked({ limit: 500, search: ' ABC ', godownId: 'gdn-chk', deliveryRequired: false, from: '2026-11-01', to: '' });
    expect(urlOf().pathname).toBe('/api/inventory/picked');
    expect(queryOf()).toEqual({ limit: '100', search: 'ABC', godownId: 'gdn-chk', deliveryRequired: 'false', from: '2026-11-01' });
    expect(r.pagination.totalItems).toBe(31);
    const row = toPickedRow(r.items[0]);
    expect(row.order).toMatchObject({ id: 'ord-1', orderNo: 'ORD-2026-0090', status: 'VERIFIED', deliveryRequired: false });
    expect(row.verifiedAt).toBe('2026-11-19T05:20:00Z');
    expect(row.verifiedByName).toBe('Manoj K');
    // No name in the answer: the loaded staff record's, else none
    expect(toPickedRow({ ...picked, verifiedByName: null }, { users: new Map([['usr-manoj', { id: 'usr-manoj', username: 'manoj', fullName: 'Manoj Kumar', roles: [], phone: '' }]]) }).verifiedByName).toBe('Manoj Kumar');
    expect(toPickedRow({ ...picked, verifiedByName: null }).verifiedByName).toBeNull();
    // A later page: its cursor alone (never a page number), and no count
    answer({ items: [], pagination: { limit: 10, totalItems: null }, nextCursor: null });
    const next = await listPicked({ cursor: 'c2', limit: 10 });
    expect(queryOf(1)).toEqual({ cursor: 'c2', limit: '10' });
    expect(next.pagination.totalItems).toBeNull();
  });

  it('an older godown service has no picked route: the 404 is told apart', async () => {
    noRoute('/inventory/picked');
    const e = await listPicked({ limit: 10 }).catch((x: unknown) => x);
    expect(isMissingRoute(e)).toBe(true);
  });

  it('a stock-take approval names the ADJ- it posted, says when nothing changed, and keeps the old words for an older service', async () => {
    answer({ id: 'cnt-1', countNo: 'CNT-0007', status: 'APPROVED', adjustmentDocId: 'doc-9', adjustmentDocNo: 'ADJ-00012/26-27' });
    const r = await approveCount('cnt-1', '');
    expect(r.adjustmentDocNo).toBe('ADJ-00012/26-27');
    expect(countApprovedMessage(r)).toBe('CNT-0007 approved: physical stock adjusted by ADJ-00012/26-27.');
    expect(countApprovedMessage({ countNo: 'CNT-0007', status: 'APPROVING' })).toContain('going into stock');
    expect(countApprovedMessage({ countNo: 'CNT-0007', status: 'APPROVED', adjustmentDocNo: 'ADJ-1', heldLines: 3, adjustments: [{ docId: 'a', docNo: 'ADJ-1', run: 1, lines: 500 }, { docId: 'b', docNo: 'ADJ-2', run: 1, lines: 2 }] })).toBe('CNT-0007 approved: physical stock adjusted by 2 documents, ADJ-1 to ADJ-2. 3 batches held back: see why under Held.');
    expect(countApprovedMessage({ countNo: 'CNT-0008', adjustmentDocNo: null })).toBe('CNT-0008 approved: the count matched the books, so no adjustment was posted.');
    const old = CountApprovalSchema.parse({ id: 'cnt-2', countNo: 'CNT-0009', status: 'APPROVED' });
    expect(countApprovedMessage(old)).toBe('CNT-0009 approved: physical stock adjusted.');
  });

  it('World Market rows carry their own unit precision and GST rate; an older service’s rows fall back to the loaded items', () => {
    const row = { itemId: 'i1', sku: 'S1', name: 'Fries', primaryUom: 'Kg', link: 'EXACT' as const, mainTallyName: 'Fries', wmTallyName: 'WM-Fries', check: false, note: null, stockMain: 12.5, stockWm: 3 };
    const known = { id: 'i1', gstRate: 12, uomPrecision: 2 } as ItemView;
    const counts = { EXACT: 1, NORMALISED: 0, MANUAL: 0, WM_ONLY: 0, NONE: 0, check: 0 };
    const fresh = toWmLinks({ applies: true, counts, rows: [{ ...row, uomPrecision: 3, gstRate: 18 }] }, { items: new Map([['i1', known]]) });
    expect(fresh.rows[0]).toMatchObject({ gstRate: 18, precision: 3 });
    expect('uomPrecision' in fresh.rows[0]).toBe(false);
    const old = toWmLinks({ applies: true, counts, rows: [row] }, { items: new Map([['i1', known]]) });
    expect(old.rows[0]).toMatchObject({ gstRate: 12, precision: 2 });
    expect(toWmLinks({ applies: true, counts, rows: [row] }, {}).rows[0]).toMatchObject({ gstRate: null, precision: 3 });
  });

  const lowRow = { itemId: 'i1', sku: 'S1', name: 'Fries', uom: 'Kg', uomPrecision: 3, currentStock: 2, available: 2, reorderLevel: 10, shortfall: 8, onOrder: 0, byGodown: [{ godownId: 'g1', godown: 'Main', available: 2 }] };
  const alerts = (items: unknown[], total: number) => ({ nearExpiryWindowDays: 30, lowStock: { items, pagination: meta(total) }, count: total });

  it('the low-stock drill-down sends one item, the search, brand, category and godown, leaving empty ones out', async () => {
    expect(alertsQuery({ type: 'LOW_STOCK', page: 1, limit: 250, itemId: 'i1', search: '  fri ', brandId: '', categoryId: 'cat-1', godownId: '' })).toEqual({
      type: 'LOW_STOCK', page: 1, limit: 100, godownId: undefined, itemId: 'i1', search: 'fri', brandId: undefined, categoryId: 'cat-1',
    });
    answer(alerts([lowRow], 1));
    const r = await getAlertsPageCompat({ type: 'LOW_STOCK', page: 1, limit: 25, itemId: 'i1' });
    expect(queryOf()).toEqual({ type: 'LOW_STOCK', page: '1', limit: '25', itemId: 'i1' });
    expect(r.itemFiltered).toBe(true);
  });

  it('an older service refuses itemId: the same page is read without it, and says the item was not picked out', async () => {
    unknownParam('itemId');
    answer(alerts([lowRow], 4));
    const r = await getAlertsPageCompat({ type: 'LOW_STOCK', page: 1, limit: 25, itemId: 'i1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(queryOf(1)).toEqual({ type: 'LOW_STOCK', page: '1', limit: '25' });
    expect(r.itemFiltered).toBe(false);
    expect(r.lowStock?.pagination.totalItems).toBe(4);
  });

  it('a low-stock row is the loaded item’s card with the server’s available figure, or the row’s own facts', () => {
    const alert = { itemId: 'i1', sku: 'S1', name: 'Fries', uom: 'Kg', precision: 3, reorderLevel: 10, available: 2, shortfall: 8, onOrder: 0, byGodown: [] };
    const known = { id: 'i1', name: 'Fries 2.5 kg', totalAvailable: 7, reorderLevel: 8, batches: [{ id: 'b1' }] } as unknown as ItemView;
    expect(lowStockItemView(alert, known)).toMatchObject({ name: 'Fries 2.5 kg', totalAvailable: 2, reorderLevel: 10, batches: [{ id: 'b1' }] });
    expect(lowStockItemView(alert)).toMatchObject({ id: 'i1', sku: 'S1', primaryUom: 'Kg', uomPrecision: 3, totalAvailable: 2, reorderLevel: 10, batches: [] });
  });
});

describe('procurement-payables', () => {
  const bill = {
    id: 'b1', billRef: 'PB-00002/26-27', supplierId: 's1', supplier: { id: 's1', code: 'SUP-1', name: 'Kerala Foods', gstin: null }, supplierBillNo: 'KF-77',
    billDate: '2026-11-01', dueDate: '2026-11-15', grnIds: ['g1'], grns: [{ id: 'g1', grnNo: 'GRN-1', poId: 'po1', poNo: 'PO-1', supplierDocNo: 'D1' }],
    isInterState: false, subtotal: 1000, cgstAmount: 25, sgstAmount: 25, igstAmount: 0, roundOff: 0, total: 1050, supplierTotal: null, pending: 1050, status: 'MATCHED',
    flags: [{ kind: 'RATE', itemId: 'i1', itemName: 'Fries' }], flagTexts: ['Fries: rate differs'], differenceNote: null, acceptedBy: null, acceptedByUser: null, acceptedAt: null,
    acceptedNote: null, cancelledBy: null, cancelledAt: null, cancelledNote: null, payable: true,
    // A payer without the rate permissions: no rate or amounts on the line
    lines: [{ poLineId: 'pl1', itemId: 'i1', itemName: 'Fries', uom: 'Kg', uomPrecision: 3, qty: 10, gstRate: 5, expectedQty: 10, expectedGstRate: 5 }],
    createdBy: 'u1', createdByUser: null, createdAt: '2026-11-01T06:00:00Z',
  };

  it('To pay and Overdue are the service’s own toPay and dueBefore', () => {
    expect(billFilterQuery('TO_PAY', '2026-11-19')).toEqual({ toPay: true });
    expect(billFilterQuery('OVERDUE', '2026-11-19')).toEqual({ toPay: true, dueBefore: '2026-11-19' });
    expect(billFilterQuery('AWAITING_SUPERVISOR', '2026-11-19')).toEqual({ status: 'AWAITING_ACCEPTANCE' });
    expect(billFilterQuery('ALL', '2026-11-19')).toEqual({});
  });

  it('a bill a payer reads has no rates: the line and difference values are null, never 0', async () => {
    answer({ items: [bill], pagination: meta(1) });
    const r = await findBillsFor({ page: 1, limit: 25, filter: 'OVERDUE', today: '2026-11-19', search: 'KF' });
    expect(queryOf()).toEqual({ page: '1', limit: '25', search: 'KF', toPay: 'true', dueBefore: '2026-11-19' });
    expect(r).toMatchObject({ pagination: { totalItems: 1 }, unsupported: false });
    const view = toBillView(r.items[0]);
    expect(view.lines[0]).toMatchObject({ qty: 10, rate: null, lineTotal: null, expectedRate: null, taxableAmount: null });
    expect(view.flags[0]).toEqual({ kind: 'RATE', itemId: 'i1', expected: null, billed: null, amount: null });
  });

  it('a bill brought in from Tally has no order: its line has no PO line, and the list still loads (M-10, 18 Dec 2026)', async () => {
    const tally = { ...bill, id: 'b2', billRef: '1316', origin: 'TALLY', grnIds: [], grns: [], status: 'NOTED', payable: false, pending: 0, lines: [{ ...bill.lines[0], poLineId: null }] };
    answer({ items: [tally, bill], pagination: meta(2) });
    const r = await findBillsFor({ page: 1, limit: 25, filter: 'ALL', today: '2026-11-19' });
    expect(r.items.map((b) => b.billRef)).toEqual(['1316', 'PB-00002/26-27']);
    expect(toBillView(r.items[0]).lines[0]).toMatchObject({ poLineId: null, qty: 10 });
    // An app bill without its PO line is still refused: the null is allowed only on a bill from Tally
    expect(BillSchema.safeParse(tally).success).toBe(true);
    expect(BillSchema.safeParse({ ...tally, origin: 'CHOICE_ERP' }).success).toBe(false);
    expect(BillSchema.safeParse({ ...bill, origin: 'CHOICE_ERP' }).success).toBe(true);
  });

  it('an older service refuses toPay: the filter says unsupported instead of an empty list', async () => {
    unknownParam('toPay');
    expect(await findBillsFor({ page: 1, limit: 25, filter: 'TO_PAY', today: '2026-11-19' })).toEqual({ items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null, unsupported: true });
  });

  const payment = {
    id: 'p1', company: null, voucherNo: 'PAY-00004/26-27', supplierId: 's1', supplier: { id: 's1', code: 'SUP-1', name: 'Kerala Foods' }, amount: 500, mode: 'BANK',
    reference: 'UTR1', bankName: null, chequeDate: null, fromCounter: false, allocations: [{ ref: 'PB-1', amount: 500, billId: 'b1', supplierBillNo: 'KF-1', billDate: '2026-11-01' }],
    note: null, paidBy: 'Asha', paidById: 'u2', createdAt: '2026-11-18T06:00:00Z',
  };

  it('a ?pay= link reads the one payment by id, and a payment the book does not have is null', async () => {
    answer(payment);
    expect((await findPayment('p1'))?.voucherNo).toBe('PAY-00004/26-27');
    expect(urlOf().pathname).toBe('/api/payables/payments/p1');
    refuse('PAYMENT_NOT_FOUND', 'Supplier payment p9 does not exist', 404);
    expect(await findPayment('p9')).toBeNull();
  });

  it('a failed read by id is an error, never a search through the register (lists rule)', async () => {
    noRoute('/payables/payments/p1');
    await expect(findPayment('p1')).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('the suppliers’ payables filters run on the server, and an older service says unsupported', async () => {
    expect(supplierFilterQuery('OVERDUE')).toEqual({ overdue: true });
    expect(supplierFilterQuery('PAYABLE')).toEqual({ hasPayables: true });
    expect(supplierFilterQuery('IGST')).toEqual({ interState: true });
    expect(supplierFilterQuery(null)).toEqual({});
    answer({ items: [], pagination: meta(0) });
    await listSupplierPageFor({ page: 1, limit: 25, filter: 'PAYABLE', search: 'kerala' });
    expect(queryOf()).toEqual({ page: '1', limit: '25', search: 'kerala', hasPayables: 'true' });
    unknownParam('hasPayables');
    expect(await listSupplierPageFor({ page: 1, limit: 25, filter: 'PAYABLE' })).toEqual({ items: [], total: 0, unsupported: true });
  });
});

describe('logistics-dispatch: each stop’s documents on the board', () => {
  const stop = (orderId: string, extra: Record<string, unknown>) => ({
    stopId: `s-${orderId}`, orderId, orderNo: `ORD-${orderId}`, priority: 1, status: 'PENDING', statusNote: null,
    customer: { id: 'c1', name: 'ABC Foods', phone: null, address: null, gstin: '32ZZ' }, paymentMode: 'CREDIT', grandTotal: 60000, extraCharges: 0, collectable: 0,
    invoiceNo: null, irn: null, ewbNo: null, lines: [], pod: null, ...extra,
  });
  const trip = (stops: unknown[]) =>
    ({
      tripId: 't1', tripNumber: 'TRIP-1', companyId: 'CTL', status: 'STAGED', vehicle: { id: 'v1', regNumber: 'KL-01-AB-1', model: 'Ace', payloadCapacity: 750, currentOdometer: 1, currentYardId: null },
      driverId: 'u1', routeName: 'Route A', collectorId: null, startOdometer: null, endOdometer: null, totalDistance: null, takenFromYard: null, recordedYard: null, parkedAtYard: null,
      yardMismatch: false, cashCollected: 0, chequeTotal: 0, cheques: [], removedStops: [], stops, createdAt: '2026-11-19T04:00:00Z',
    }) as unknown as ApiTripDetail;

  it('toTripView keeps each stop’s invoice, IRN and e-Way Bill, and counts only what is present', () => {
    const view = toTripView(trip([stop('o1', { invoiceNo: 'CW-1', irn: 'IRN-ABCDEF123456', ewbNo: '3210' }), stop('o2', { invoiceNo: 'CW-2' })]));
    expect(view.stopDocuments.o1).toEqual({ invoiceNo: 'CW-1', invoicedAt: null, irn: 'IRN-ABCDEF123456', ewbNo: '3210', ewayBillNeeded: null, ewayStatus: null, ewayBillId: null, ewayValidUpto: null, ewayExtendableUntil: null, ewayExpired: null, invoicedByEarlierAttempt: false });
    // An older service says nothing about need: no "still needed" is invented
    expect(tripDocumentCounts(view)).toEqual({ stops: 2, invoiced: 2, einvoices: 1, ewayBills: 1, ewayNeeded: null, ewayMissing: 0 });
  });

  it('where the service says an e-Way Bill is needed, the one still missing is counted', () => {
    const view = toTripView(
      trip([stop('o1', { invoiceNo: 'CW-1', ewbNo: '3210', ewayBillNeeded: true, ewayStatus: 'GENERATED' }), stop('o2', { invoiceNo: 'CW-2', ewayBillNeeded: true }), stop('o3', { invoiceNo: 'CW-3', ewayBillNeeded: false })]),
    );
    expect(tripDocumentCounts(view)).toMatchObject({ invoiced: 3, ewayBills: 1, ewayNeeded: 2, ewayMissing: 1 });
  });

  it('a stop invoiced with its number still to come from Tally counts as invoiced (0.2.0 step 4-5: invoicedAt, not the number)', () => {
    const view = toTripView(trip([stop('o1', { invoiceNo: null, invoicedAt: '2026-12-08T05:00:00Z' }), stop('o2', { invoiceNo: 'CW-2' }), stop('o3', {})]));
    expect(view.stopDocuments.o1).toMatchObject({ invoiceNo: null, invoicedAt: '2026-12-08T05:00:00Z' });
    expect(tripDocumentCounts(view)).toMatchObject({ stops: 3, invoiced: 2 });
  });
});
