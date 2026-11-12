// D (post-MVP change list): supervisor overrides on trips on the road, yards and vehicle location,
// and the history-free seed's numbers staying where the demo script expects them.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { activityRows } from './activity';
import { buildDashboard } from './dashboard';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import * as inventory from './inventory';
import * as orders from './orders';
import * as overrides from './overrides';
import * as security from './security';
import { SECURITY, loadAndRelease, tickAll } from './testkit';
import { createTransfer, receiveTransfer } from './transfers';
import { tripCash } from './views';
import * as yards from './yards';
import type { Database } from '../types';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';
const SURESH = 'usr-suresh';
const RAJESH = 'usr-rajesh';
const ADMIN = 'usr-arun';
const MD = 'usr-mohan';
const POD = 'data:image/jpeg;base64,AAAA';
// Seeded yards: Bolero at Yard 1, Tata Ace (KL-01-BR-7567) at Yard 2, Dost at Yard 3; Yard 4 is empty.
const YARD_OF: Record<string, string> = { 'veh-bolero': 'yard-1', 'veh-tata-ace': 'yard-2', 'veh-dost': 'yard-3' };

const db = () => getDb() as Database;
const order = (id: string) => orders.getOrder(id);
const trip = (id: string) => dispatch.getTrip(id);
const vehicle = (id: string) => db().vehicles.find((v) => v.id === id)!;

const pick = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: order(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

function verifiedOrder(customerId: string, itemId: string, quantity: number, unitPrice: number, paymentMode: 'CASH' | 'CREDIT' = 'CASH') {
  const o = orders.createOrder({ customerId, priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode, submitToInventory: true, items: [{ itemId, godownId: 'gdn-chk', quantity, unitPrice }] }, BILLING);
  pick(o.id);
  return o.id;
}

/** Assign → load check → release → start, from the vehicle's recorded yard. */
function tripOnRoad(orderIds: string[], vehicleId: string, driverId: string) {
  const t = loadAndRelease({ vehicleId, driverId, routeName: 'Route', stops: orderIds.map((orderId, i) => ({ orderId, priority: i + 1 })) }, BILLING);
  dispatch.startTrip(t.tripId, { startOdometer: vehicle(vehicleId).currentOdometer, takenFromYardId: YARD_OF[vehicleId] }, driverId);
  return t.tripId;
}

beforeEach(() => resetDb(buildSeed()));

describe('D: supervisor overrides on a trip on the road', () => {
  it('are for the supervisor only, and each needs a reason', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 2, 180);
    const tripId = tripOnRoad([a], 'veh-bolero', SURESH);
    const extra = verifiedOrder('cust-005', 'item-fort-sun', 3, 180);
    for (const who of [BILLING, MD, SURESH, SECURITY]) {
      expect(() => overrides.addStop(tripId, { orderId: extra, reason: 'Customer called' }, who)).toThrow(/Only the supervisor/);
      expect(() => overrides.removeStop(a, { reason: 'Shop closed' }, who)).toThrow(/Only the supervisor/);
    }
    expect(() => overrides.addStop(tripId, { orderId: extra, reason: '  ' }, ADMIN)).toThrow(/reason/);
    expect(() => overrides.addStop(tripId, { orderId: extra }, ADMIN)).toThrow(/reason/);
    expect(() => overrides.removeStop(a, { reason: '' }, ADMIN)).toThrow(/reason/);
    expect(() => overrides.moveStop(a, { toTripId: tripId }, ADMIN)).toThrow(/reason/);
    // A trip that has not started is not an override.
    const b = verifiedOrder('cust-004', 'item-fort-sun', 1, 180);
    const loading = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'R2', stops: [{ orderId: b, priority: 1 }] }, BILLING);
    expect(() => overrides.addStop(loading.tripId, { orderId: extra, reason: 'x' }, ADMIN)).toThrow(/not on the road/);
  });

  it('adding a stop releases it like billing would: invoice, IRN, an e-Way Bill on the trip vehicle, credit charged', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 2, 180);
    const tripId = tripOnRoad([a], 'veh-bolero', SURESH);
    const extra = verifiedOrder('cust-005', 'item-fort-sun', 3, 180, 'CREDIT');
    const before = db().customers.find((c) => c.id === 'cust-005')!.currentOutstanding;
    const r = overrides.addStop(tripId, { orderId: extra, reason: 'Customer called; loaded at the Chackai gate' }, ADMIN);
    expect(r).toMatchObject({ stop: 2, invoiceNo: 'CW-05696/26-27', ewbNo: expect.any(String), irn: expect.stringMatching(/^[0-9a-f]{64}$/), reused: false });
    const o = order(extra);
    expect(o).toMatchObject({ status: 'OUT_FOR_DELIVERY', deliveryTripId: tripId, tripStopPriority: 2, ewayBill: { vehicleNo: 'KL01CD4512', docNo: 'CW-05696/26-27' } });
    expect(o.items.every((l) => l.loaded)).toBe(true);
    expect(db().customers.find((c) => c.id === 'cust-005')!.currentOutstanding).toBe(before + o.grandTotal);
    // On the driver's run sheet, and audited as loaded outside the gate check.
    expect(dispatch.driverTrips(SURESH)[0].orders.map((x) => x.id)).toEqual([a, extra]);
    const actions = db().audit.filter((e) => e.orderId === extra || e.refs?.tripId === tripId).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['LOADED_OUTSIDE_GATE', 'ASSIGNED_TO_VEHICLE', 'EINVOICE_GENERATED', 'EWAY_BILL_GENERATED', 'STOP_ADDED']));
    const added = activityRows(db()).find((x) => x.action === 'STOP_ADDED')!;
    expect(added).toMatchObject({ area: 'DISPATCH', label: 'Trip override: stop added', user: { id: ADMIN, role: 'ADMIN' } });
    expect(activityRows(db()).find((x) => x.action === 'LOADED_OUTSIDE_GATE')!.detail).toMatch(/outside the gate check; confirmed by Arun/);
    // The driver delivers and closes as usual.
    dispatch.deliverOrder(a, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: order(a).collectable }] }, SURESH);
    dispatch.deliverOrder(extra, { podPhotoUrl: POD, receiverName: 'Chef' }, SURESH);
    expect(dispatch.completeTrip(tripId, { endOdometer: 31440, parkedAtYardId: 'yard-1' }, SURESH).status).toBe('TRIP_CLOSED');
  });

  it('a removed stop keeps its invoice; on a later trip only the e-Way Bill Part B changes', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 2, 180);
    const b = verifiedOrder('cust-005', 'item-fort-sun', 4, 180);
    const tripId = tripOnRoad([a, b], 'veh-bolero', SURESH);
    const before = order(b);
    const stock = db().batches.find((x) => x.id === before.items[0].batchId)!;
    const physical = stock.qtyPhysical;
    const salesToday = buildDashboard(db(), 'TODAY').kpis.salesToday;
    const fw = db().series.INST;

    expect(() => overrides.removeStop(b, { reason: 'Shop shut' }, SURESH)).toThrow(/Only the supervisor/);
    overrides.removeStop(b, { reason: 'Shop shut; bring it back' }, ADMIN);
    const back = order(b);
    expect(back).toMatchObject({ status: 'RETURNED_TO_DEPOT', deliveryTripId: null, tripStopPriority: null, invoiceNo: before.invoiceNo, einvoice: before.einvoice, ewayBill: before.ewayBill, grandTotal: before.grandTotal });
    expect(back.editable).toBe(false);
    expect(db().batches.find((x) => x.id === stock.id)!.qtyPhysical).toBe(physical); // stock stays billed
    expect(buildDashboard(db(), 'TODAY').kpis.salesToday).toBe(salesToday); // sales stay as invoiced
    expect(trip(tripId).orders.map((o) => o.id)).toEqual([a]);
    expect(trip(tripId).removedStops).toMatchObject([{ orderId: b, movedTo: null }]);
    expect(activityRows(db()).find((x) => x.action === 'STOP_REMOVED')).toMatchObject({ statusFrom: 'OUT_FOR_DELIVERY', statusTo: 'RETURNED_TO_DEPOT' });
    // It cannot be edited or sent for a recheck, but it is back at the bay for another truck.
    expect(() => orders.requestRecheck(b, { reason: 'x' }, BILLING)).toThrow(/already invoiced/);
    expect(dispatch.dispatchStaging().map((o) => o.id)).toContain(b);
    // The first trip finishes without it.
    dispatch.deliverOrder(a, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: order(a).collectable }] }, SURESH);
    dispatch.completeTrip(tripId, { endOdometer: 31440, parkedAtYardId: 'yard-1' }, SURESH);

    // A later trip on another vehicle: the gate checks it as usual, release keeps the invoice.
    const t2 = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'Second run', stops: [{ orderId: b, priority: 1, extraCharges: 500 }] }, BILLING);
    expect(order(b)).toMatchObject({ status: 'LOADING', grandTotal: before.grandTotal, extraCharges: before.extraCharges });
    expect(() => security.signOffLoad(t2.tripId, SECURITY)).toThrow(/Tick every line/);
    tickAll(t2.tripId);
    security.signOffLoad(t2.tripId, SECURITY);
    const rel = dispatch.releaseTrip(t2.tripId, BILLING);
    expect(rel.generatedInvoices).toEqual([{ orderId: b, invoiceNo: before.invoiceNo, irn: before.einvoice!.irn, ewbNo: before.ewayBill!.ewbNo, reused: true }]);
    expect(db().series.INST).toBe(fw); // no new invoice number
    const out = order(b);
    expect(out.ewayBill).toMatchObject({ ewbNo: before.ewayBill!.ewbNo, docNo: before.invoiceNo, vehicleNo: 'KL01BW8821' });
    expect(out.ewayBill!.partBUpdatedAt >= before.ewayBill!.partBUpdatedAt).toBe(true);
    expect(db().audit.filter((e) => e.orderId === b).map((e) => e.action)).toEqual(expect.arrayContaining(['STOP_REMOVED', 'RERELEASED', 'EWB_PART_B_UPDATED']));
    expect(db().audit.filter((e) => e.orderId === b && e.action === 'EINVOICE_GENERATED')).toHaveLength(1);
    expect(buildDashboard(db(), 'TODAY').kpis.salesToday).toBe(salesToday);
    // Out again and delivered by the new driver, who collects the cash.
    dispatch.startTrip(t2.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, RAJESH);
    dispatch.deliverOrder(b, { podPhotoUrl: POD, receiverName: 'Chef', collection: [{ mode: 'CASH', amount: out.collectable }] }, RAJESH);
    expect(tripCash(db(), t2.tripId)).toBe(out.grandTotal);
  });

  it('a returned order taken off a loading truck goes back to the depot, still invoiced', () => {
    const a = verifiedOrder('cust-005', 'item-fort-sun', 2, 180);
    const tripId = tripOnRoad([a], 'veh-bolero', SURESH);
    overrides.removeStop(a, { reason: 'Wrong day' }, ADMIN);
    const t2 = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'R2', stops: [{ orderId: a, priority: 1 }] }, BILLING);
    expect(() => security.flagLoadLine(a, { lineId: order(a).items[0].id, issue: 'MISSING', reason: 'x' }, SECURITY)).toThrow(/already invoiced/);
    orders.revokeFromTrip(a, { reason: 'Not today' }, BILLING);
    expect(order(a)).toMatchObject({ status: 'RETURNED_TO_DEPOT', deliveryTripId: null });
    expect(trip(t2.tripId).status).toBe('CANCELLED');
    expect(trip(tripId).orders).toHaveLength(0);
  });

  it('moves an undelivered stop to a trip on the road or to one still loading', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 2, 180);
    const b = verifiedOrder('cust-005', 'item-fort-sun', 3, 180);
    const c = verifiedOrder('cust-004', 'item-fort-sun', 1, 180);
    const t1 = tripOnRoad([a, b], 'veh-bolero', SURESH);
    const t2 = tripOnRoad([c], 'veh-dost', RAJESH);
    const invoice = order(b).invoiceNo;

    expect(() => overrides.moveStop(b, { toTripId: t1, reason: 'x' }, ADMIN)).toThrow(/already on/);
    overrides.moveStop(b, { toTripId: t2, reason: 'Dost passes the customer first' }, ADMIN);
    expect(order(b)).toMatchObject({ status: 'OUT_FOR_DELIVERY', deliveryTripId: t2, tripStopPriority: 2, invoiceNo: invoice, ewayBill: { vehicleNo: 'KL01BW8821' } });
    // Both run sheets update.
    expect(trip(t1).orders.map((o) => o.id)).toEqual([a]);
    expect(trip(t1).removedStops).toMatchObject([{ orderId: b, movedTo: trip(t2).tripNumber }]);
    expect(trip(t2).orders.map((o) => o.id)).toEqual([c, b]);
    expect(activityRows(db()).find((x) => x.action === 'STOP_MOVED')).toMatchObject({ trip: { id: t2 }, fromTrip: { id: t1 } });
    // Cash on delivery: the driver who delivers collects it, on their trip.
    expect(() => dispatch.deliverOrder(b, { podPhotoUrl: POD, receiverName: 'x', collection: [{ mode: 'CASH', amount: order(b).collectable }] }, SURESH)).toThrow(/another driver/);
    dispatch.deliverOrder(b, { podPhotoUrl: POD, receiverName: 'Chef', collection: [{ mode: 'CASH', amount: order(b).collectable }] }, RAJESH);
    expect(tripCash(db(), t2)).toBe(order(b).grandTotal);
    expect(tripCash(db(), t1)).toBe(0);

    // To a trip still loading: it joins that trip's load check, and Part B follows at its release.
    dispatch.deliverOrder(c, { podPhotoUrl: POD, receiverName: 'Store', collection: [{ mode: 'CASH', amount: order(c).collectable }] }, RAJESH);
    dispatch.completeTrip(t2, { endOdometer: 62910, parkedAtYardId: 'yard-3' }, RAJESH);
    const d = verifiedOrder('cust-001', 'item-fort-sun', 1, 180);
    const loading = dispatch.assignTrip({ vehicleId: 'veh-tata-ace', driverId: RAJESH, routeName: 'R3', stops: [{ orderId: d, priority: 1 }] }, BILLING);
    tickAll(loading.tripId);
    security.signOffLoad(loading.tripId, SECURITY);
    expect(trip(loading.tripId).status).toBe('LOAD_CHECKED');
    overrides.moveStop(a, { toTripId: loading.tripId, reason: 'Driver 1 is out of time' }, ADMIN);
    expect(order(a)).toMatchObject({ status: 'LOADING', ewayBill: { vehicleNo: 'KL01CD4512' } });
    expect(trip(loading.tripId).status).toBe('LOADING'); // security signs the new load off again
    tickAll(loading.tripId);
    security.signOffLoad(loading.tripId, SECURITY);
    dispatch.releaseTrip(loading.tripId, BILLING);
    expect(order(a)).toMatchObject({ status: 'ASSIGNED_TO_VEHICLE', ewayBill: { vehicleNo: 'KL01BR7567' } });
  });
});

describe('D: yards and vehicle location', () => {
  it('trip start and close need the yards; the close sets the vehicle yard', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 2, 180);
    const t = loadAndRelease({ vehicleId: 'veh-bolero', driverId: SURESH, routeName: 'R', stops: [{ orderId: a, priority: 1 }] }, BILLING);
    expect(() => dispatch.startTrip(t.tripId, { startOdometer: 31410 }, SURESH)).toThrow(/Choose the yard the vehicle is taken from/);
    expect(() => dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-x' }, SURESH)).toThrow(/not found/);
    dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, SURESH);
    expect(db().audit.some((e) => e.action === 'YARD_MISMATCH')).toBe(false);
    dispatch.deliverOrder(a, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: order(a).collectable }] }, SURESH);
    expect(() => dispatch.completeTrip(t.tripId, { endOdometer: 31430 }, SURESH)).toThrow(/Choose the yard the vehicle is parked at/);
    dispatch.completeTrip(t.tripId, { endOdometer: 31430, parkedAtYardId: 'yard-4' }, SURESH);
    expect(vehicle('veh-bolero').currentYardId).toBe('yard-4');
    expect(trip(t.tripId)).toMatchObject({ takenFromYard: 'Yard 1', parkedAtYard: 'Yard 4', yardMismatch: false });
    expect(yards.vehicleHistory('veh-bolero').rows[0]).toMatchObject({ kind: 'TRIP', journey: trip(t.tripId).tripNumber, person: 'Suresh Kumar', takenFrom: 'Yard 1', parkedAt: 'Yard 4', mismatch: false });
  });

  it('flags a vehicle taken from a yard other than the one on record', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 2, 180);
    const t = loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: SURESH, routeName: 'R', stops: [{ orderId: a, priority: 1 }] }, BILLING);
    dispatch.startTrip(t.tripId, { startOdometer: 48250, takenFromYardId: 'yard-3' }, SURESH);
    const e = db().audit.find((x) => x.action === 'YARD_MISMATCH')!;
    expect(e.detail).toBe(`KL-01-BR-7567 recorded at Yard 2, taken from Yard 3 (${t.tripNumber})`);
    expect(trip(t.tripId)).toMatchObject({ recordedYard: 'Yard 2', takenFromYard: 'Yard 3', yardMismatch: true });
    expect(buildDashboard(db(), 'TODAY').exceptions.locationMismatches.count).toBe(1);
    expect(yards.fleetBoard().mismatches).toBe(1);
    expect(yards.vehicleHistory('veh-tata-ace').rows[0]).toMatchObject({ mismatch: true, recordedAt: 'Yard 2', takenFrom: 'Yard 3', parkedAt: null });
    expect(activityRows(db()).find((x) => x.action === 'YARD_MISMATCH')).toMatchObject({ label: 'Location mismatch', vehicle: { id: 'veh-tata-ace' } });
  });

  it('only the supervisor manages yards and corrects a vehicle yard', () => {
    for (const who of [BILLING, MD, GODOWN, SURESH]) {
      expect(() => yards.createYard({ name: 'Back yard' }, who)).toThrow(/Only the supervisor/);
      expect(() => yards.renameYard('yard-1', { name: 'Front' }, who)).toThrow(/Only the supervisor/);
      expect(() => yards.removeYard('yard-4', who)).toThrow(/Only the supervisor/);
      expect(() => yards.setVehicleYard('veh-dost', { yardId: 'yard-1', reason: 'Moved' }, who)).toThrow(/Only the supervisor/);
    }
    const y = yards.createYard({ name: 'Chackai back yard' }, ADMIN);
    expect(() => yards.createYard({ name: 'yard 1' }, ADMIN)).toThrow(/already a yard/);
    yards.renameYard('yard-1', { name: 'Chackai front' }, ADMIN);
    expect(yards.listYards().map((x) => x.name)).toEqual(['Chackai front', 'Yard 2', 'Yard 3', 'Yard 4', 'Chackai back yard']);
    expect(() => yards.setVehicleYard('veh-dost', { yardId: y.id, reason: ' ' }, ADMIN)).toThrow(/Say why/);
    yards.setVehicleYard('veh-dost', { yardId: y.id, reason: 'Moved overnight by the watchman' }, ADMIN);
    expect(vehicle('veh-dost').currentYardId).toBe(y.id);
    expect(yards.vehicleHistory('veh-dost').rows[0]).toMatchObject({ kind: 'CORRECTION', takenFrom: 'Yard 3', parkedAt: 'Chackai back yard', note: 'Moved overnight by the watchman' });
    expect(db().audit.map((e) => e.action)).toEqual(expect.arrayContaining(['YARD_ADDED', 'YARD_RENAMED', 'VEHICLE_YARD_SET']));
  });

  it('a yard with a vehicle recorded there cannot be removed', () => {
    expect(() => yards.removeYard('yard-2', ADMIN)).toThrow(/KL-01-BR-7567/);
    yards.removeYard('yard-4', ADMIN);
    expect(yards.listYards().map((y) => y.id)).toEqual(['yard-1', 'yard-2', 'yard-3']);
    expect(db().yards.find((y) => y.id === 'yard-4')).toMatchObject({ active: false }); // kept for old journeys
    expect(() => yards.setVehicleYard('veh-dost', { yardId: 'yard-4', reason: 'x' }, ADMIN)).toThrow(/not found/);
  });

  it('G2G transfers record taken-from and parked-at yards and keep the vehicle busy', () => {
    const t = createTransfer({ fromGodownId: 'gdn-chk', toGodownId: 'gdn-wm', vehicleId: 'veh-dost', takenFromYardId: 'yard-1', distanceKm: 4, lines: [{ batchId: 'batch-ft-901', qty: 5 }] }, GODOWN);
    expect(t).toMatchObject({ takenFromYardId: 'yard-1', recordedYardId: 'yard-3', takenFromYard: 'Yard 1' });
    expect(db().audit.find((e) => e.action === 'YARD_MISMATCH')!.detail).toBe(`KL-01-BW-8821 recorded at Yard 3, taken from Yard 1 (${t.challanNo})`);
    expect(yards.fleetBoard().onRoad.map((v) => v.id)).toEqual(['veh-dost']);
    expect(yards.fleetBoard().onRoad[0]).toMatchObject({ state: 'IN_TRANSIT', transfer: { challanNo: t.challanNo, takenFrom: 'Yard 1' } });
    const a = verifiedOrder('cust-003', 'item-fort-sun', 1, 180);
    expect(() => dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'R', stops: [{ orderId: a, priority: 1 }] }, BILLING)).toThrow(/on transfer/);
    expect(() => receiveTransfer(t.id, {}, 'usr-biju')).toThrow(/parked at/);
    const r = receiveTransfer(t.id, { parkedAtYardId: 'yard-4' }, 'usr-biju');
    expect(r.parkedAtYard).toBe('Yard 4');
    expect(vehicle('veh-dost').currentYardId).toBe('yard-4');
    expect(yards.vehicleHistory('veh-dost').rows[0]).toMatchObject({ kind: 'TRANSFER', journey: t.challanNo, person: 'Manoj K', parkedBy: 'Biju Thomas', takenFrom: 'Yard 1', parkedAt: 'Yard 4', mismatch: true });
  });

  it('the fleet board shows each yard with its vehicles and their state', () => {
    const a = verifiedOrder('cust-003', 'item-fort-sun', 1, 180);
    dispatch.assignTrip({ vehicleId: 'veh-tata-ace', driverId: SURESH, routeName: 'R', stops: [{ orderId: a, priority: 1 }] }, BILLING);
    const board = yards.fleetBoard();
    expect(board.yards.map((y) => [y.name, y.vehicles.map((v) => `${v.regNumber} ${v.state}`)])).toEqual([
      ['Yard 1', ['KL-01-CD-4512 FREE']],
      ['Yard 2', ['KL-01-BR-7567 LOADING']],
      ['Yard 3', ['KL-01-BW-8821 FREE']],
      ['Yard 4', []],
    ]);
    expect(dispatch.fleet().vehicles.find((v) => v.id === 'veh-tata-ace')).toMatchObject({ yardName: 'Yard 2' });
  });

  it('the demo history parks every vehicle at its seeded yard, with no mismatch', () => {
    const demo = buildDemoSeed();
    const seeded = buildSeed();
    for (const v of demo.vehicles) {
      const runs = demo.trips.filter((t) => t.vehicleId === v.id);
      expect(runs.length).toBeGreaterThan(0);
      expect(v.currentYardId).toBe(seeded.vehicles.find((x) => x.id === v.id)!.currentYardId);
      expect(runs[runs.length - 1].parkedAtYardId).toBe(v.currentYardId);
      runs.forEach((t, i) => {
        expect(t.recordedYardId).toBe(t.takenFromYardId);
        if (i > 0) expect(t.takenFromYardId).toBe(runs[i - 1].parkedAtYardId);
      });
    }
    expect(demo.audit.some((e) => e.action === 'YARD_MISMATCH')).toBe(false);
  });
});
