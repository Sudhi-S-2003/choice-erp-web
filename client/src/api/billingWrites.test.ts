// The billing screens' later live calls, without a server: who owes what (GET /receivables, every page), the
// customer's channel and owner, the supervisor's trip overrides and their options. Answers are shaped as the staging traces
// (choice-doc/api-integration: customer-receivables-service/receivables.md, customers.md; logistics-dispatch-service/dispatch.md).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { toReceivableRow } from './billingViews';
import { configureClient } from './client';
import { addStop, getOverrideOptions, moveStop, removeStop, stopRemovedMessage } from './logistics';
import { toOverrideOptions } from './logisticsViews';
import { toCustomerView } from './masterViews';
import { assignCustomerOwner, listReceivables, setCustomerChannel } from './receivables';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const methodOf = (call = 0) => (fetchMock.mock.calls[call][1] as RequestInit).method;
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const page = (n: number, hasNextPage: boolean) => ({ totalItems: 2, totalPages: 2, currentPage: n, limit: 100, hasNextPage, hasPrevPage: n > 1 });
const customer = {
  id: 'cust-002', companyId: 'CTL', code: 'CUST-002', name: 'ABC Food Services', customerType: 'HORECA', channel: 'INSTITUTIONAL', channelSource: 'DEFAULT',
  seriesPrefix: 'CW', sisterCompany: null, ownerId: 'own-lekha', owner: { id: 'own-lekha', name: 'Lekha', title: null, tallyGroup: 'LEKHA', staffUserId: null },
  tallyName: null, tallyGroup: 'LEKHA', tallyGroupPending: null, gstin: '32AAJFO9812K1ZZ', address: 'Kazhakkoottam', area: 'Kazhakkoottam', pincode: '695582',
  distanceKm: 18, phone: '+91 98470 11223', stateCode: '32', creditLimit: 500000, currentOutstanding: 493023, availableCredit: 6977, isOverdue: true, creditDays: 30,
  defaultPriceLevel: 'CASH_AND_CARRY', email: null,
  standing: { stage: 'WARN', reasons: ['overdue'], applies: true, limit: 500000, outstanding: 493023, overdueAmount: 138950, oldestOverdueDays: 9, available: 6977, orderAmount: 0, projected: 493023, availableAfter: 6977, utilisationPct: 98.6, bills: [] },
  updatedAt: '2026-11-11T04:07:56.452Z',
};
const buckets = [
  { key: 'CURRENT', label: 'Not yet due', amount: 354073, bills: 3 },
  { key: 'D0_7', label: '0–7 days', amount: 0, bills: 0 },
  { key: 'D8_15', label: '8–15 days', amount: 138950, bills: 1 },
  { key: 'D16_30', label: '16–30 days', amount: 0, bills: 0 },
  { key: 'D30_PLUS', label: '30+ days', amount: 0, bills: 0 },
];
const row = { customer, customerId: 'cust-002', code: 'CUST-002', name: 'ABC Food Services', onAccount: 0, buckets, overdueAmount: 138950, oldestOverdueDays: 9, riskScore: 1250550, openBills: 4, lastReceiptAt: null, stage: 'WARN' };

describe('GET /receivables', () => {
  it('reads every page, 100 at a time, and gives each row its customer in the directory shape', async () => {
    answer({ summary: {}, items: [row], pagination: page(1, true) });
    answer({ summary: {}, items: [{ ...row, customer: { ...customer, id: 'cust-003' }, lastReceiptAt: '2026-11-10T10:00:00.000Z' }], pagination: page(2, false) });
    const rows = await listReceivables();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(urlOf(0).pathname).toBe('/api/receivables');
    expect(urlOf(1).searchParams.get('page')).toBe('2');
    expect(urlOf(1).searchParams.get('limit')).toBe('100');
    const view = toReceivableRow(rows[0], toCustomerView(rows[0].customer));
    expect(view).toMatchObject({ overdueAmount: 138950, openBills: 4, lastReceiptAt: null });
    expect(view.customer).toMatchObject({ id: 'cust-002', channel: 'INSTITUTIONAL', owner: { name: 'Lekha' } });
    expect(view.buckets.map((b) => b.key)).toEqual(['CURRENT', 'D0_7', 'D8_15', 'D16_30', 'D30_PLUS']);
    expect(rows[1].lastReceiptAt).toBe('2026-11-10T10:00:00.000Z');
  });
});

describe("the customer's channel and collection owner", () => {
  it('PUT /customers/:id/channel sends the channel and the trimmed reason only', async () => {
    answer({ ...customer, channel: 'RETAIL', seriesPrefix: 'CR' });
    const r = await setCustomerChannel('cust-002', 'RETAIL', '  moved to retail  ');
    expect(methodOf()).toBe('PUT');
    expect(urlOf().pathname).toBe('/api/customers/cust-002/channel');
    expect(sent()).toEqual({ channel: 'RETAIL', reason: 'moved to retail' });
    expect(r).toMatchObject({ name: 'ABC Food Services', seriesPrefix: 'CR' });
  });

  it('PUT /customers/owner takes many customers, or null for Unassigned', async () => {
    answer({ changed: 1, unchanged: 0, owner: { id: 'own-fs-asha', name: 'Asha', title: 'Accountant', tallyGroup: 'Accountant ASHA', staffUserId: null } });
    const r = await assignCustomerOwner(['c1', 'c2'], 'own-fs-asha', 'territory split');
    expect(methodOf()).toBe('PUT');
    expect(urlOf().pathname).toBe('/api/customers/owner');
    expect(sent()).toEqual({ customerIds: ['c1', 'c2'], ownerId: 'own-fs-asha', reason: 'territory split' });
    expect(r).toEqual({ changed: 1, unchanged: 0, owner: { id: 'own-fs-asha', name: 'Asha', title: 'Accountant' } });

    answer({ changed: 2, unchanged: 0, owner: null });
    await assignCustomerOwner(['c1', 'c2'], null, 'no owner yet');
    expect(sent(1)).toEqual({ customerIds: ['c1', 'c2'], ownerId: null, reason: 'no owner yet' });
  });
});

describe("the supervisor's trip overrides", () => {
  const staging = { orderId: 'o9', orderNo: 'ORD-2026-0098', invoiceNo: null, customerId: 'cust-9', customerName: 'API Test Customer', status: 'VERIFIED', priority: 'URGENT', paymentMode: 'CREDIT', grandTotal: 171, collectable: 0, wantedBy: '2026-11-13', lineCount: 2, assignedTrip: null, createdAt: '2026-11-12T12:20:43.529Z' };

  it('GET /dispatch/override-options: open trips to move to, and orders not already on a loading truck', async () => {
    answer({
      items: [{ tripId: 't58', tripNumber: 'TRIP-2026-0058', companyId: 'CTL', status: 'LOADING', vehicleId: 'veh-tata-ace', vehicleReg: 'KL-01-BR-7567', driverId: 'usr-rajesh', routeName: 'Route A', collectorId: 'usr-manoj', stopCount: 5, loadCheckedAt: null, releasedAt: null, startedAt: null, closedAt: null, createdAt: '2026-11-12T12:21:34.233Z', onRoad: false, goesThroughGate: true }],
      pagination: page(1, false),
      addable: [staging, { ...staging, orderId: 'o10', assignedTrip: { id: 't58', tripNumber: 'TRIP-2026-0058' } }],
      addableTotal: 2,
    });
    // An answer without the the 19 Nov 2026 update fields (an older service): no names, no addable paging
    const view = toOverrideOptions(await getOverrideOptions({ page: 1, limit: 25, addablePage: 1, addableLimit: 25 }));
    expect(urlOf().pathname).toBe('/api/dispatch/override-options');
    expect(view.targets).toEqual([{ id: 't58', tripNumber: 'TRIP-2026-0058', status: 'LOADING', vehicleReg: 'KL-01-BR-7567', driverId: 'usr-rajesh', routeName: 'Route A', stopCount: 5, goesThroughGate: true, driverName: null, collectorName: null }]);
    expect(view.targetsTotal).toBe(2);
    expect(view.addablePaged).toBe(false);
    expect(view.addableTotal).toBe(2);
    expect(view.addable.map((o) => o.id)).toEqual(['o9']);
    expect(view.addable[0]).toMatchObject({ orderNo: 'ORD-2026-0098', status: 'VERIFIED', grandTotal: 171 });
  });

  it('the 19 Nov 2026 update: both override lists page on their own, and each trip names its driver and collector', async () => {
    answer({
      items: [{ tripId: 't58', tripNumber: 'TRIP-2026-0058', status: 'OUT_FOR_DELIVERY', vehicleReg: 'KL-01-BR-7567', driverId: 'usr-rajesh', routeName: 'Route A', stopCount: 3, goesThroughGate: false, driverName: 'Rajesh', collectorName: 'Manoj' }],
      pagination: { ...page(2, false), totalItems: 26, limit: 25 },
      addable: [staging],
      addableTotal: 51,
      addablePagination: { totalItems: 51, totalPages: 3, currentPage: 2, limit: 25, hasNextPage: true, hasPrevPage: true },
    });
    const view = toOverrideOptions(await getOverrideOptions({ page: 2, limit: 25, addablePage: 2, addableLimit: 500 }));
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ page: '2', limit: '25', addablePage: '2', addableLimit: '100' });
    expect(view.targets[0]).toMatchObject({ driverName: 'Rajesh', collectorName: 'Manoj', stopCount: 3 });
    expect(view.targetsTotal).toBe(26);
    expect(view.addablePaged).toBe(true);
    expect(view.addableTotal).toBe(51);
  });

  it('an older service that refuses addablePage is asked again without it', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, error: { code: 'Bad Request', message: 'property addablePage should not exist, property addableLimit should not exist' } }), { status: 400, headers: JSON_TYPE }),
    );
    answer({ items: [], pagination: page(1, false), addable: [staging] });
    const view = toOverrideOptions(await getOverrideOptions({ page: 1, limit: 25, addablePage: 1, addableLimit: 25 }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ page: '1', limit: '25' });
    expect(view.addable.map((o) => o.id)).toEqual(['o9']);
  });

  it('add, move and remove a stop send only what the service takes', async () => {
    answer({ tripId: 't58', tripNumber: 'TRIP-2026-0058', orderId: 'o9', orderNo: 'ORD-2026-0098', stopId: 's6', stop: 6, priority: 6, invoiceNo: 'CW-10210/26-27', ewbNo: '321093415692', irn: null, reused: false, status: 'PENDING' });
    const added = await addStop('t58', { orderId: 'o9', reason: ' customer called ', extraCharges: 0 });
    expect(urlOf(0).pathname).toBe('/api/dispatch/trips/t58/add-stop');
    expect(sent(0)).toEqual({ orderId: 'o9', reason: 'customer called' });
    expect(added).toMatchObject({ stop: 6, invoiceNo: 'CW-10210/26-27', reused: false });

    answer({ tripId: 't58', tripNumber: 'TRIP-2026-0058', orderId: 'o9', orderNo: 'ORD-2026-0098', stopId: 's7', stop: 7, priority: 7, invoiceNo: 'CW-1', ewbNo: null, irn: null, reused: false, status: 'PENDING' });
    await addStop('t58', { orderId: 'o9', reason: 'freight', extraCharges: 150 });
    expect(sent(1)).toEqual({ orderId: 'o9', reason: 'freight', extraCharges: 150 });

    answer({ orderId: 'o9', orderNo: 'ORD-2026-0100', fromTripId: 't58', fromTrip: 'TRIP-2026-0058', toTripId: 't59', toTrip: 'TRIP-2026-0059', stop: 2, priority: 2, status: 'LOADING', message: 'moved' });
    const moved = await moveStop('o9', 't59', 'nearer truck');
    expect(urlOf(2).pathname).toBe('/api/dispatch/orders/o9/move-stop');
    expect(sent(2)).toEqual({ toTripId: 't59', reason: 'nearer truck' });
    expect(moved).toEqual({ orderNo: 'ORD-2026-0100', fromTrip: 'TRIP-2026-0058', toTrip: 'TRIP-2026-0059', stop: 2, status: 'LOADING' });

    answer({ orderId: 'o9', tripId: 't58', status: 'RETURNED_TO_DEPOT', message: 'removed' });
    const old = await removeStop('o9', 'shop closed');
    expect(urlOf(3).pathname).toBe('/api/dispatch/orders/o9/remove-stop');
    expect(sent(3)).toEqual({ reason: 'shop closed' });
    // An older service names neither: the order on screen does
    expect(stopRemovedMessage({ orderNo: old.orderNo, invoiceNo: old.invoiceNo !== undefined ? old.invoiceNo : 'CW-9' }, { orderNo: 'ORD-9', tripNumber: 'TRIP-2026-0058' })).toBe(
      'ORD-9 taken off TRIP-2026-0058: it returns to the depot with invoice CW-9.',
    );

    // The 19 Nov 2026 update names the order and its invoice
    answer({ orderId: 'o9', orderNo: 'ORD-2026-0100', invoiceNo: 'CW-10210/26-27', tripId: 't58', status: 'RETURNED_TO_DEPOT', message: 'removed' });
    const removed = await removeStop('o9', 'shop closed');
    expect(removed).toMatchObject({ orderNo: 'ORD-2026-0100', invoiceNo: 'CW-10210/26-27' });
    expect(stopRemovedMessage(removed, { orderNo: 'ORD-9', tripNumber: 'TRIP-2026-0058' })).toBe('ORD-2026-0100 taken off TRIP-2026-0058: it returns to the depot with invoice CW-10210/26-27.');
    expect(stopRemovedMessage({ orderNo: 'ORD-1', invoiceNo: null }, { orderNo: 'ORD-9', tripNumber: 'TRIP-1' })).toBe('ORD-1 taken off TRIP-1: it returns to the depot.');
  });
});
