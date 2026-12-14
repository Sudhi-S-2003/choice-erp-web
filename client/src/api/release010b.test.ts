// The 19 Nov 2026 update's new filters and fields (19 Nov 2026), continued: orders, receivables, the counter, staff, sessions,
// notifications and numbering. Without a server; each read also checked against an older service (staging on 0.0.3).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { summaryToOrderView, toMyCash } from './billingViews';
import { configureClient } from './client';
import { ApiError, LIST_WORDS } from './errors';
import { listOrdersFor, type ApiOrderSummary } from './orders';
import { findReceipt, listCreditNotePage, listReceivablesPageFor, readLedgerPeriod, receivablesPageQuery, type ApiMyCash } from './receivables';
import { accountApi, revokedOthersMessage, searchStaff, stillSignedIn, type SessionRow, type StaffRow } from './staff';
import { recipientsOutsideBook } from './notifications';
import { docNoTooLong } from './settings';
import { screenSeriesKey } from '../hooks/useAdminActions';
import { lateNeedsDates, orderListParams, orderPageParams } from '../hooks/usePagedLists';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const queryOf = (call = 0) => Object.fromEntries(urlOf(call).searchParams);
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const unknownParam = (...names: string[]) =>
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ success: false, error: { code: 'Bad Request', message: names.map((n) => `property ${n} should not exist`).join(', ') } }), { status: 400, headers: JSON_TYPE }),
  );
const noRoute = (path: string) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code: 'Not Found', message: `Cannot GET /api${path}` } }), { status: 404, headers: JSON_TYPE }));
const refuse = (code: string, message: string, status: number) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message } }), { status, headers: JSON_TYPE }));
const meta = (totalItems: number) => ({ totalItems, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('order-sales: who checked or delivered an order, and late delivery (B2)', () => {
  const row: ApiOrderSummary = {
    id: 'ord-1', companyId: 'CTL', orderNo: 'ORD-2026-0075', invoiceNo: 'CW-00412/26-27', invoicedAt: '2026-11-18T05:00:00Z', invoiceDate: '2026-11-18', channel: 'INSTITUTIONAL', channelReason: null, seriesPrefix: 'CW',
    customerId: 'cust-002', customerName: 'ABC Food Services', status: 'DELIVERED', priority: 'STANDARD', paymentMode: 'CREDIT', deliveryRequired: true, wantedBy: '2026-11-17',
    discountAmount: 0, grandTotal: 1200, amountReceived: 0, creditAmount: 1200, priceHoldReasons: [], creditStatus: 'APPROVED', creditReasons: [],
    creditRequestNote: null, discrepancyNote: null, discrepancyReasons: [], recheckReason: null, deliveryTripId: 'trip-9', tripNumber: 'TRP-2026-0031', vehicleReg: 'KL-01-AB-1234', itemCount: 3,
    billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', editable: false, onLoadingTruck: false, collectable: 0, createdAt: '2026-11-16T04:00:00Z', updatedAt: '2026-11-18T06:00:00Z',
  };

  it('the drill-down filters go to the service, the delivered days sorted by delivery', () => {
    expect(orderPageParams({ page: 1, limit: 25, checkedBy: 'usr-manoj' })).toMatchObject({ checkedBy: 'usr-manoj', driverId: undefined, late: undefined, sortBy: 'createdAt' });
    expect(orderPageParams({ page: 2, limit: 500, driverId: 'usr-rajesh', deliveredFrom: '2026-11-01', deliveredTo: '2026-11-19', late: true })).toMatchObject({
      page: 2, limit: 100, driverId: 'usr-rajesh', deliveredFrom: '2026-11-01', deliveredTo: '2026-11-19', late: true, sortBy: 'deliveredAt', sortOrder: 'desc',
    });
  });

  it('the order register (0.2.0 step 2a-2): page 1 sends neither a page nor a cursor, a later page its cursor only, with the sort', () => {
    const first = orderListParams({ limit: 25, sortBy: 'createdAt', sortOrder: 'desc', status: 'DELIVERED' });
    expect(first).toMatchObject({ limit: 25, status: 'DELIVERED', sortBy: 'createdAt', sortOrder: 'desc' });
    expect(first).not.toHaveProperty('page');
    expect(first).not.toHaveProperty('cursor');
    const later = orderListParams({ cursor: 'c2', limit: 500, sortBy: 'orderNo', sortOrder: 'asc', search: 'ORD-2026' });
    expect(later).toMatchObject({ cursor: 'c2', limit: 100, sortBy: 'orderNo', sortOrder: 'asc' });
    expect(later).not.toHaveProperty('page');
    // The delivered days order by delivery whatever time sort was asked
    expect(orderListParams({ limit: 25, sortBy: 'createdAt', sortOrder: 'asc', deliveredFrom: '2026-11-01', deliveredTo: '2026-11-19' })).toMatchObject({ sortBy: 'deliveredAt', sortOrder: 'asc' });
  });

  it('GET /orders sends checkedBy, late and the delivered days; an older service says unsupported', async () => {
    answer({ items: [], pagination: meta(0), nextCursor: null });
    await listOrdersFor({ limit: 25, late: true, deliveredFrom: '2026-11-01', deliveredTo: '2026-11-19' });
    expect(queryOf()).toEqual({ limit: '25', late: 'true', deliveredFrom: '2026-11-01', deliveredTo: '2026-11-19' });
    unknownParam('checkedBy');
    expect(await listOrdersFor({ limit: 25, checkedBy: 'usr-manoj' })).toEqual({ items: [], pagination: null, nextCursor: null, unsupported: true });
    // Late alone needs no delivered dates (0.2.0 step 5-15); a real refusal (late with a filter only the order of creation serves, no
    // days: 400 SORT_NOT_SUPPORTED) is thrown in plain words, not "unsupported"
    answer({ items: [], pagination: meta(0), nextCursor: null });
    await listOrdersFor({ limit: 25, late: true });
    expect(queryOf(2)).toEqual({ limit: '25', late: 'true' });
    refuse('SORT_NOT_SUPPORTED', 'Orders cannot be sorted by deliveredAt with customerType', 400);
    await expect(listOrdersFor({ limit: 25, late: true, customerType: 'HORECA' })).rejects.toThrow(LIST_WORDS.SORT_NOT_SUPPORTED);
  });

  it('the register never sends late with a filter only the order of creation serves and no days (lateNeedsDates)', () => {
    expect(lateNeedsDates({ late: true })).toBe(false);
    expect(lateNeedsDates({ late: false, status: 'DELIVERED', driverId: 'usr-1', search: 'ORD' })).toBe(false);
    expect(lateNeedsDates({ late: true, customerType: 'HORECA' })).toBe(true);
    expect(lateNeedsDates({ late: true, billingAgentId: 'usr-2' })).toBe(true);
    expect(lateNeedsDates({ late: true, invoiceFrom: '2026-11-01' })).toBe(true);
    // Inside placed or delivery days any filter goes
    expect(lateNeedsDates({ late: true, customerType: 'HORECA', deliveredFrom: '2026-11-01' })).toBe(false);
    expect(lateNeedsDates({ late: true, issue: 'DAMAGED', placedTo: '2026-11-19' })).toBe(false);
    expect(lateNeedsDates({ customerType: 'HORECA' })).toBe(false);
  });

  it('a row names its checker and driver from the answer, and says when it was delivered late', () => {
    const v = summaryToOrderView({
      ...row,
      inventoryCheckerId: 'usr-manoj',
      inventoryChecker: { id: 'usr-manoj', fullName: 'Manoj K' },
      deliveredByDriverId: 'usr-rajesh',
      deliveredByDriver: { id: 'usr-rajesh', fullName: 'Rajesh P' },
      deliveredAt: '2026-11-18T09:00:00Z',
      deliveredLate: true,
    });
    expect(v.inventoryChecker?.fullName).toBe('Manoj K');
    expect(v.deliveredBy?.fullName).toBe('Rajesh P');
    expect(v.deliveredAt).toBe('2026-11-18T09:00:00Z');
    expect(v.deliveredLate).toBe(true);
    // An older service's row: nobody named, nothing said about lateness
    const old = summaryToOrderView(row);
    expect(old.inventoryChecker).toBeNull();
    expect(old.deliveredBy).toBeNull();
    expect('deliveredLate' in old).toBe(false);
  });
});

describe('customer-receivables', () => {
  it('credit notes: flag=OPEN and the summary of every note matching; an older service refuses flag', async () => {
    answer({ items: [], pagination: meta(7), nextCursor: null, summary: { count: 7, total: 15400.5 } });
    const r = await listCreditNotePage({ page: 1, limit: 10, flag: 'OPEN' });
    expect(queryOf()).toEqual({ limit: '10', page: '1', flag: 'OPEN' });
    expect(r).toMatchObject({ items: [], total: 7, capped: false, nextCursor: null, summary: { count: 7, total: 15400.5 }, unsupported: false });
    // An older service: no summary in the answer, and no flag filter
    answer({ items: [], pagination: meta(3), nextCursor: null });
    expect((await listCreditNotePage({ page: 1, limit: 1, status: 'ISSUED' })).summary).toBeNull();
    unknownParam('flag');
    expect((await listCreditNotePage({ page: 1, limit: 10, flag: 'OPEN' })).unsupported).toBe(true);
  });

  it('customers and dues: bucket and overdue go to the server, with the filtered figures', async () => {
    expect(receivablesPageQuery({ page: 1, limit: 200, bucket: ['D16_30', 'D30_PLUS'], overdue: true, search: ' ' })).toMatchObject({ limit: 100, bucket: 'D16_30,D30_PLUS', overdue: true, search: undefined });
    const summary = { totalOutstanding: 900, customersWithOutstanding: 3, overdueTotal: 400, buckets: [{ key: 'CURRENT', label: 'Not yet due', amount: 500, bills: 2 }] };
    const filtered = { customers: 1, totalOutstanding: 400, customersWithOutstanding: 1, overdueCustomers: 1, overdueTotal: 400, buckets: [{ key: 'D30_PLUS', label: 'Over 30 days', amount: 400, bills: 1, customers: 1 }] };
    answer({ items: [], pagination: meta(1), summary, filtered });
    const r = await listReceivablesPageFor({ page: 1, limit: 25, bucket: ['D30_PLUS'] });
    expect(queryOf()).toEqual({ page: '1', limit: '25', bucket: 'D30_PLUS' });
    expect(r.unsupported).toBe(false);
    if (!r.unsupported) expect(r.filtered).toEqual(filtered);
    unknownParam('bucket');
    expect(await listReceivablesPageFor({ page: 1, limit: 25, bucket: ['D30_PLUS'] })).toEqual({ unsupported: true });
  });

  const customer = {
    id: 'cust-002', companyId: 'CTL', code: 'CUST-002', name: 'ABC Food Services', customerType: 'HORECA', channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', seriesPrefix: 'CW',
    sisterCompany: null, ownerId: null, owner: null, tallyName: null, tallyGroup: null, tallyGroupPending: null, gstin: null, address: null, area: null, pincode: null, distanceKm: null,
    phone: null, stateCode: '32', creditLimit: 0, currentOutstanding: 300, availableCredit: 0, isOverdue: false, creditDays: 30, creditCycle: null, active: true, priceLevelId: null, priceLevelCode: null, email: null,
    standing: { stage: 'GOOD', reasons: [], applies: false, limit: 0, outstanding: 300, overdueAmount: 0, oldestOverdueDays: 0, available: 0, orderAmount: 0, projected: 300, availableAfter: 0, utilisationPct: 0, bills: [] },
    updatedAt: null,
  };
  const entry = (id: string, debit: number, credit: number, balance: number) => ({ id, date: '2026-11-1' + id.slice(-1) + 'T06:00:00Z', kind: debit ? 'INVOICE' : 'RECEIPT', ref: id, detail: '', debit, credit, orderId: null, receiptId: null, creditNoteId: null, balance });
  const ledger = (entries: unknown[], openingBalance: number, nextCursor: string | null) => ({
    customerId: 'cust-002', customerName: 'ABC Food Services', creditLimit: 0, totalOutstanding: 300, customer, openingBalance, entries, closingBalance: 300, nextCursor,
    credits: [], creditOnAccount: 0, openBills: [], buckets: [], awaitingCollection: [],
  });

  it('the ledger reads newest first by cursor; the opening balance is the one before the oldest entry read', async () => {
    answer(ledger([entry('e3', 100, 0, 300), entry('e2', 0, 50, 200)], 250, 'cur-1'));
    answer(ledger([entry('e1', 150, 0, 250)], 100, null));
    const r = await readLedgerPeriod('cust-002', { from: '2026-11-01', to: '2026-11-19' }, 20);
    expect(queryOf(0)).toEqual({ limit: '100', from: '2026-11-01', to: '2026-11-19', entriesOrder: 'desc' });
    expect(queryOf(1)).toEqual({ limit: '100', cursor: 'cur-1', from: '2026-11-01', entriesOrder: 'desc' });
    expect(r.ledger.entries.map((e) => e.id)).toEqual(['e3', 'e2', 'e1']);
    expect(r.ledger.openingBalance).toBe(100);
    expect(r).toMatchObject({ complete: true, newestRead: true });
  });

  it('an older service refuses entriesOrder: the period is read oldest first and turned round', async () => {
    unknownParam('entriesOrder');
    answer(ledger([entry('e1', 150, 0, 250), entry('e2', 0, 50, 200)], 100, null));
    const r = await readLedgerPeriod('cust-002', { from: '2026-11-01', to: '2026-11-19' }, 20);
    expect(queryOf(1)).toEqual({ limit: '100', from: '2026-11-01', to: '2026-11-19' });
    expect(r.ledger.entries.map((e) => e.id)).toEqual(['e2', 'e1']);
    expect(r).toMatchObject({ complete: true, newestRead: false });
    expect(r.ledger.openingBalance).toBe(100);
  });

  const receipt = {
    id: 'r1', receiptNo: 'RCT-00009/26-27', customerId: 'cust-002', orderId: null, tripId: null, total: 500, change: 0, context: 'COLLECTION', components: [], allocations: [],
    createdBy: 'u1', createdAt: '2026-11-18T06:00:00Z', customer: { id: 'cust-002', code: 'CUST-002', name: 'ABC Food Services', gstin: null, phone: '9' }, order: null, user: null,
  };

  it('one receipt by id; one the book does not have is null; a failed read is an error, never a list search', async () => {
    answer(receipt);
    expect((await findReceipt('r1'))?.receiptNo).toBe('RCT-00009/26-27');
    expect(urlOf().pathname).toBe('/api/receivables/receipts/r1');
    refuse('RECEIPT_NOT_FOUND', 'Receipt r9 does not exist', 404);
    expect(await findReceipt('r9')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    noRoute('/receivables/receipts/r1');
    await expect(findReceipt('r1')).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('my cash: each trip with its close, and the driver’s own trips with their handover state', () => {
    const trip = { id: 't1', tripNumber: 'TRIP-1', status: 'CLOSED', routeName: null, vehicle: { regNumber: null }, driverId: 'u1', driver: { id: 'u1', fullName: 'Rajesh' }, collectorId: null, collector: null, cashCollected: 900, cheques: [], chequeTotal: 0, closedAt: '2026-11-19T10:00:00Z' };
    const c: ApiMyCash = {
      toReceive: [trip, null],
      onRoad: [],
      holding: [],
      unhandedAmount: 900,
      driverTrips: [
        { tripId: 't1', tripNumber: 'TRIP-1', status: 'CLOSED', closedAt: '2026-11-19T10:00:00Z', cashCollected: 900, cashHeld: 900, chequeCount: 0, chequeTotal: 0, handedOver: false, handover: null },
        {
          tripId: 't0', tripNumber: 'TRIP-0', status: 'CLOSED', closedAt: '2026-11-18T10:00:00Z', cashCollected: 400, cashHeld: 0, chequeCount: 1, chequeTotal: 250, handedOver: true,
          handover: { id: 'h1', receivedAt: '2026-11-18T11:00:00Z', receivedBy: { id: 'u5', fullName: 'Anjali' }, amount: 400, toCollector: false, billingAt: null, billingReceivedBy: null },
        },
      ],
    };
    const v = toMyCash(c);
    expect(v.toReceive).toHaveLength(1);
    expect(v.toReceive[0].closedAt).toBe('2026-11-19T10:00:00Z');
    expect(v.unhandedAmount).toBe(900);
    expect(v.driverTrips?.map((t) => [t.tripId, t.cashHeld, t.handedOver])).toEqual([
      ['t1', 900, false],
      ['t0', 0, true],
    ]);
    expect(v.driverTrips?.[1].handover).toMatchObject({ receivedBy: { fullName: 'Anjali' }, amount: 400, billingAt: null });
    // An older service: no driver trips, no closing time
    const old = toMyCash({ toReceive: [{ ...trip, closedAt: undefined }], onRoad: [], holding: [] });
    expect(old.driverTrips).toBeNull();
    expect(old.unhandedAmount).toBeNull();
    expect(old.toReceive[0].closedAt).toBeNull();
  });
});

describe('auth-staff', () => {
  const staff = (id: string, fullName: string): StaffRow => ({ id, username: id, fullName, isActive: true, role: { id: 'r1', code: 'GODOWN', name: 'Godown' }, roles: ['GODOWN'], companies: ['CTL'], phone: null });
  const staffPage = (items: StaffRow[]) => ({ items, pagination: { page: 1, limit: 100, totalItems: items.length, totalPages: 1, hasNextPage: false, hasPrevPage: false } });

  it('a picker searches the active people of this book holding a permission by name, one page of 50 by name (0.2.0 B3)', async () => {
    answer(staffPage([staff('u1', 'Arun'), staff('u2', 'Bindu')]));
    const r = await searchStaff({ search: ' ar ', holds: 'inventory:stocktake' });
    expect(queryOf()).toMatchObject({ search: 'ar', inBook: 'true', isActive: 'true', holds: 'inventory:stocktake', limit: '50', sortBy: 'name', sortOrder: 'asc' });
    expect(queryOf()).not.toHaveProperty('page');
    expect(r.rows.map((p) => p.id)).toEqual(['u1', 'u2']);
    expect(r).toMatchObject({ total: 2, capped: false });
  });

  const session = (id: string, extra: Partial<SessionRow> = {}): SessionRow => ({ id, isCurrentSession: false, loginAt: '2026-11-19T04:00:00Z', status: 'ACTIVE', refreshTokenExpiresAt: '2026-11-26T04:00:00Z', ...extra });

  it('the account page reads the active sessions from the server, with its count', async () => {
    answer({ items: [session('s1', { isCurrentSession: true }), session('s2')], pagination: { page: 1, limit: 100, totalItems: 2, totalPages: 1, hasNextPage: false, hasPrevPage: false } });
    const r = await accountApi.activeSessions();
    expect(queryOf()).toEqual({ status: 'ACTIVE', limit: '100' });
    expect(r.total).toBe(2);
  });

  it('an older service refuses status: every session is read and the ones still signed in kept', async () => {
    unknownParam('status');
    answer({ items: [session('s1', { isCurrentSession: true, refreshTokenExpiresAt: '2026-01-01T00:00:00Z' }), session('s2', { refreshTokenExpiresAt: '2026-01-01T00:00:00Z' }), session('s3', { status: 'REVOKED' })] });
    const r = await accountApi.activeSessions();
    expect(r.items.map((s) => s.id)).toEqual(['s1']);
    expect(r.total).toBe(1);
    expect(stillSignedIn([session('s4')], Date.parse('2026-11-20T00:00:00Z')).map((s) => s.id)).toEqual(['s4']);
  });

  it('signing out the other devices shows the server’s own sentence', async () => {
    answer({ success: true, currentSessionId: 's1', revokedCount: 2, message: 'Signed out 2 other devices.' });
    expect(revokedOthersMessage(await accountApi.revokeOthers())).toBe('Signed out 2 other devices.');
    expect(revokedOthersMessage({ message: 'No other device was signed in.', revokedCount: 0 })).toBe('No other device was signed in.');
    expect(revokedOthersMessage({})).toBe('Every other device is signed out.');
  });
});

describe('refusals shown against what they are about', () => {
  it('a broadcast refused for people outside the book lists them', () => {
    const e = new ApiError({ status: 400, code: 'RECIPIENT_NOT_IN_BOOK', message: '2 recipients do not have access to this book', details: { userIds: ['u7', 'u9'] } });
    expect(recipientsOutsideBook(e)).toEqual(['u7', 'u9']);
    expect(recipientsOutsideBook(new ApiError({ status: 400, code: 'RECIPIENT_NOT_IN_BOOK', message: 'x' }))).toEqual([]);
    expect(recipientsOutsideBook(new ApiError({ status: 400, code: 'UNKNOWN_RECIPIENTS', message: 'x' }))).toBeNull();
  });

  it('a numbering save refused for too long a document number names its series and the highest next number', () => {
    const e = new ApiError({
      status: 422,
      code: 'DOC_NO_TOO_LONG',
      message: 'Credit note (FS/CN): next number 10000 would make FS/CN-10000/26-27, which is 17 characters; a GST document number may have at most 16, so the highest next number this series can take is 9999',
      details: { key: 'FW', fy: '26-27', requested: 100000, docNo: 'FW-100000/26-27', length: 17, maxLength: 16, highestAllowed: 99999 },
    });
    expect(docNoTooLong(e)).toMatchObject({ key: 'FW', requested: 100000, maxLength: 16, highestAllowed: 99999 });
    expect(docNoTooLong(new ApiError({ status: 409, code: 'NUMBERING_BELOW_ISSUED', message: 'x' }))).toBeNull();
    // The screen's series for the service's key, per book; a key the screen names alike stays as it is
    expect(screenSeriesKey('FW', 'FS')).toBe('INST');
    expect(screenSeriesKey('CLU', 'CTL')).toBe('LULU');
    expect(screenSeriesKey('CN', 'CTL')).toBe('CN');
  });
});
