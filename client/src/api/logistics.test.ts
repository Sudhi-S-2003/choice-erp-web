// The dispatch, gate and driver live layer without a server: the outbox's calls (bodies, the delivery's idempotency key,
// replays the service already applied), the trip body, and a trip read as the screens' TripView.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { tripBody } from '../hooks/useLogisticsActions';
import { configureClient } from './client';
import { deliverBody, liveOutboxOps } from './inventoryLive';
import type { Godown } from '../types';
import type { ApiDispatchFleet, ApiTripDetail } from './logistics';
import { toDispatchFleet, toTripView } from './logisticsViews';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const refuse = (code: string, status = 409) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message: code, details: null }, timestamp: '', path: '', requestId: 'r1' }), { status, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const trip: ApiTripDetail = {
  tripId: 'trip-1',
  tripNumber: 'TRIP-2026-0054',
  companyId: 'CTL',
  status: 'OUT_FOR_DELIVERY',
  vehicle: { id: 'veh-tata-ace', regNumber: 'KL-01-BR-7567', model: 'Tata Ace Gold', payloadCapacity: 750, currentOdometer: 48292, currentYardId: 'yard-01-chackai' },
  driverId: 'usr-rajesh',
  routeName: 'Route A',
  collectorId: null,
  startOdometer: 48292,
  endOdometer: null,
  totalDistance: null,
  takenFromYard: { id: 'yard-01-chackai', name: 'Chackai Yard' },
  recordedYard: { id: 'yard-01-chackai', name: 'Chackai Yard' },
  parkedAtYard: null,
  yardMismatch: false,
  cashCollected: 126,
  chequeTotal: 0,
  cheques: [],
  removedStops: [{ orderId: 'o3', orderNo: 'ORD-3', invoiceNo: 'CW-3', customer: 'C3', movedTo: null, detail: 'Returned', at: '2026-11-16T08:00:00Z' }],
  stops: [
    {
      stopId: 's2', orderId: 'o2', orderNo: 'ORD-2', priority: 2, status: 'PENDING', statusNote: null,
      customer: { id: 'c2', name: 'Sea Pearl', phone: '9000000000', address: 'Beach Rd', gstin: null },
      paymentMode: 'UPI', grandTotal: 142, extraCharges: 0, collectable: 142, invoiceNo: 'CW-2', irn: null, ewbNo: '3210',
      lines: [{ lineId: 'l2', sku: 'S2', itemName: 'Mayo', uom: 'Kg', qty: 1.5, loaded: true, loadedBy: 'usr-security', flagged: false, flagIssue: null, flagReason: null }],
      pod: null,
    },
    {
      stopId: 's1', orderId: 'o1', orderNo: 'ORD-1', priority: 1, status: 'DELIVERED', statusNote: null,
      customer: { id: 'c1', name: 'ABC Foods', phone: null, address: null, gstin: '32ZZ' },
      paymentMode: 'CASH', grandTotal: 126, extraCharges: 0, collectable: 126, invoiceNo: 'CW-1', irn: 'abc', ewbNo: '3209',
      lines: [{ lineId: 'l1', sku: 'S1', itemName: 'Oil', uom: 'Tin', qty: 1, loaded: true, loadedBy: 'usr-security', flagged: false, flagIssue: null, flagReason: null }],
      pod: { receiverName: 'Ravi', podPhotoUrl: '/media/pod.png', geo: '8.5241° N, 76.9366° E (±12 m)', notes: null, deliveredAt: '2026-11-16T09:00:00Z', collections: [{ mode: 'CASH', amount: 126, reference: null, bankName: null, chequeDate: null, photoUrl: null }] },
    },
    {
      stopId: 's3', orderId: 'o3', orderNo: 'ORD-3', priority: 3, status: 'RETURNED_TO_DEPOT', statusNote: 'Returned',
      customer: { id: 'c3', name: 'C3' }, paymentMode: 'CREDIT', grandTotal: 50, extraCharges: 0, collectable: 0, lines: [], pod: null,
    },
  ],
  startedAt: '2026-11-16T07:00:00Z',
  closedAt: null,
  createdAt: '2026-11-16T06:00:00Z',
  driverName: 'Rajesh Nair',
  minStartOdometer: 48292,
};

describe('a trip read as the screens TripView', () => {
  it('orders are the live stops in drop order; returned ones stay in removedStops', () => {
    const v = toTripView(trip);
    expect(v.orders.map((o) => o.orderNo)).toEqual(['ORD-1', 'ORD-2']);
    expect(v.removedStops.map((r) => r.orderNo)).toEqual(['ORD-3']);
    expect(v.driver.fullName).toBe('Rajesh Nair');
    expect(v.takenFromYard).toBe('Chackai Yard');
  });

  it('a delivered stop carries what was collected, by mode, and its proof; a pending one what is due', () => {
    const [done, due] = toTripView(trip).orders;
    expect(done).toMatchObject({ status: 'DELIVERED', amountReceived: 126, podReceiverName: 'Ravi', podGeo: '8.5241° N, 76.9366° E (±12 m)', tripStopPriority: 1 });
    expect(done.receipts[0].components).toEqual([{ mode: 'CASH', amount: 126, reference: null }]);
    expect(due).toMatchObject({ status: 'OUT_FOR_DELIVERY', collectable: 142, paymentMode: 'UPI', amountReceived: 0, deliveryTripId: 'trip-1' });
    expect(due.items[0]).toMatchObject({ id: 'l2', requestedQty: 1.5, loaded: true, item: { name: 'Mayo', primaryUom: 'Kg', uomPrecision: 3 } });
    expect(due.customer).toMatchObject({ name: 'Sea Pearl', phone: '9000000000', address: 'Beach Rd' });
  });

  it('a line names the godown it was picked in, where the answer and the godown list know it', () => {
    const line = trip.stops[0].lines[0];
    const main = { id: 'g1', companyId: 'CTL', name: 'Main Godown (MAIN)', code: 'MAIN', address: '', pincode: '' } as Godown;
    const lines = [{ ...line, godownId: 'g1' }, { ...line, lineId: 'l3', godownId: 'g2' }, { ...line, lineId: 'l4' }];
    const [order] = toTripView({ ...trip, status: 'LOADING', stops: [{ ...trip.stops[0], lines }] }, { godowns: new Map([['g1', main]]) }).orders;
    expect(order.items.map((i) => [i.id, i.godownId, i.godown.name])).toEqual([['l2', 'g1', 'Main Godown (MAIN)'], ['l3', 'g2', ''], ['l4', '', '']]);
  });

  it('a stop on a loading truck reads as loading; one sent back to the godown as a recheck', () => {
    const loading = toTripView({ ...trip, status: 'LOADING', stops: [{ ...trip.stops[0], status: 'RECHECK', statusNote: 'Security: 1 short' }, { ...trip.stops[0], orderId: 'o9', stopId: 's9' }] });
    expect(loading.orders.map((o) => o.status)).toEqual(['RECHECK', 'LOADING']);
    expect(loading.orders[0].recheckReason).toBe('Security: 1 short');
  });
});

describe('the dispatch fleet', () => {
  it('offers this book collectors only, and shows a vehicle under maintenance as busy', () => {
    const f: ApiDispatchFleet = {
      vehicles: [{ id: 'veh-bolero', regNumber: 'KL-01-AZ-4410', model: 'Bolero', payloadCapacity: 1300, currentOdometer: 1, status: 'MAINTENANCE', currentYardId: null, yardName: 'Pettah Depot', activeTrip: null, activeTransfer: null }],
      drivers: [{ id: 'usr-suresh', name: 'Suresh Kumar (Driver)', activeTrip: { tripId: 't9', tripNumber: 'TRIP-9', status: 'LOADING' } }],
      collectors: [
        { id: 'usr-arun', name: 'Arun', companies: ['CTL', 'FS'] },
        { id: 'usr-fs', name: 'FS only', companies: ['FS'] },
      ],
    };
    const v = toDispatchFleet(f, 'CTL');
    expect(v.collectors.map((c) => c.id)).toEqual(['usr-arun']);
    expect(v.vehicles[0].activeTrip).not.toBeNull();
    expect(v.drivers[0].activeTrip).toEqual({ id: 't9', tripNumber: 'TRIP-9' });
    // An older answer without papers reads as none run out
    expect(v.vehicles[0].expiredPapers).toEqual([]);
  });

  it('carries the papers that have run out, for dispatch to warn', () => {
    const f: ApiDispatchFleet = {
      vehicles: [
        { id: 'veh-dost', regNumber: 'KL-07-CD-5521', model: 'Dost', payloadCapacity: 1250, currentOdometer: 9, status: 'AVAILABLE', currentYardId: 'y1', yardName: 'Pettah Depot', activeTrip: null, activeTransfer: null, expiredPapers: [{ kind: 'PUC', validUntil: '2026-11-08' }] },
      ],
      drivers: [],
      collectors: [],
    };
    expect(toDispatchFleet(f, 'CTL').vehicles[0].expiredPapers).toEqual([{ kind: 'PUC', validUntil: '2026-11-08' }]);
  });

  it('a trip body keeps the service fields; the counter (no collector) and a zero charge are left out', () => {
    expect(tripBody({ vehicleId: 'v', driverId: 'd', routeName: ' Route A ', collectorId: null, stops: [{ orderId: 'o1', priority: 1, extraCharges: 0 }, { orderId: 'o2', priority: 2, extraCharges: 25 }] })).toEqual({
      vehicleId: 'v',
      driverId: 'd',
      routeName: 'Route A',
      stops: [{ orderId: 'o1', priority: 1 }, { orderId: 'o2', priority: 2, extraCharges: 25 }],
    });
  });
});

describe('the outbox calls of the gate and the driver', () => {
  it('a delivery carries the outbox item id as its idempotency key, and cheque details only for a cheque', async () => {
    answer({ orderId: 'o2', status: 'DELIVERED', deliveredAt: '2026-11-16T10:00:00Z', collected: 142 });
    await liveOutboxOps.deliverOrder({ requestKey: 'obx-77' }, 'o2', { podPhotoUrl: 'data:image/png;base64,AAA', receiverName: ' Ravi ', notes: '', collection: [{ mode: 'UPI', amount: 142, reference: 'UPI-1', bankName: 'x' }] }, 'usr-rajesh');
    expect(urlOf().pathname).toBe('/api/driver/orders/o2/deliver');
    expect(sent()).toEqual({ podPhotoUrl: 'data:image/png;base64,AAA', receiverName: 'Ravi', collection: [{ mode: 'UPI', amount: 142, reference: 'UPI-1' }], sourceRequestId: 'obx-77' });
    expect(deliverBody({ podPhotoUrl: 'p', receiverName: 'R', collection: [{ mode: 'CHEQUE', amount: 5, reference: '123456', bankName: 'SIB', chequeDate: '2026-11-16', photoUrl: 'c' }] }, 'k').collection[0]).toEqual({
      mode: 'CHEQUE',
      amount: 5,
      reference: '123456',
      bankName: 'SIB',
      chequeDate: '2026-11-16',
      photoUrl: 'c',
    });
  });

  it('a replayed start the service already applied counts as done; a first try that is refused is reported', async () => {
    refuse('TRIP_INVALID_STATE');
    answer({ ...trip, status: 'OUT_FOR_DELIVERY' });
    await expect(liveOutboxOps.startTrip({ requestKey: 'obx-1' }, 'trip-1', 48292, 'yard-01-chackai', 'usr-rajesh')).resolves.toBeNull();
    expect(urlOf(1).pathname).toBe('/api/driver/trips/trip-1');
    refuse('TRIP_INVALID_STATE');
    await expect(liveOutboxOps.startTrip({ requestKey: 'now-1' }, 'trip-1', 48292, 'yard-01-chackai', 'usr-rajesh')).rejects.toMatchObject({ code: 'TRIP_INVALID_STATE' });
  });

  it('a replayed close only counts as done when the trip really is closed', async () => {
    refuse('TRIP_INVALID_STATE');
    answer({ ...trip, status: 'OUT_FOR_DELIVERY' });
    await expect(liveOutboxOps.completeTrip({ requestKey: 'obx-2' }, 'trip-1', 48310, 'yard-01-chackai', 'usr-rajesh')).rejects.toMatchObject({ code: 'TRIP_INVALID_STATE' });
  });

  it('the gate ticks lines, and a SHORT flag carries the quantity found (MISSING does not)', async () => {
    answer({ orderId: 'o2', linesLoaded: 1, linesTotal: 1 });
    await liveOutboxOps.markLoaded({ requestKey: 'obx-3' }, 'o2', ['l2'], true, 'usr-vinod');
    expect(urlOf().pathname).toBe('/api/security/orders/o2/load');
    expect(sent()).toEqual({ lineIds: ['l2'], loaded: true });
    answer({ orderId: 'o2', status: 'RECHECK', tripStatus: 'LOADING', message: 'sent back' });
    await liveOutboxOps.flagLoadLine({ requestKey: 'obx-4' }, 'o2', { lineId: 'l2', issue: 'MISSING', foundQty: 0, reason: ' not on truck ' }, 'usr-vinod');
    expect(sent(1)).toEqual({ lineId: 'l2', issue: 'MISSING', reason: 'not on truck' });
  });
});
