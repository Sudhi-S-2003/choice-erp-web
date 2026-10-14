// Dispatch (B.3) and Driver (D) modules. Mirrors api-specification.md §5.
import { round2 } from '../lib/calc';
import type { Database, SalesOrder } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { dispatchGodownFor, issueEwayBill, needsEwayBill } from './compliance';
import { applyTotals, assertStatus, audit, auditEInvoice, chargeToAccount, finalizeBilling, findCustomer, findOrder, issueReceipt } from './orders';
import { completeTripSchema, deliverSchema, manifestSchema, parse, startTripSchema } from './schemas';
import { toOrderView, toTripView } from './views';

const ACTIVE_TRIP = ['STAGED', 'OUT_FOR_DELIVERY'];

function findTrip(db: Database, id: string) {
  const t = db.trips.find((x) => x.id === id);
  if (!t) throw notFound(`Trip ${id}`);
  return t;
}

/** Urgent first, then the soonest wanted-by date, then oldest. */
export const byUrgency = (a: SalesOrder, b: SalesOrder) =>
  Number(b.priority === 'URGENT') - Number(a.priority === 'URGENT') || a.wantedBy.localeCompare(b.wantedBy) || a.updatedAt.localeCompare(b.updatedAt);

export function dispatchStaging() {
  const db = getDb();
  return db.orders
    .filter((o) => o.status === 'VERIFIED' && o.deliveryRequired)
    .sort(byUrgency)
    .map((o) => toOrderView(db, o));
}

export function counterPickups() {
  const db = getDb();
  return db.orders.filter((o) => o.status === 'VERIFIED' && !o.deliveryRequired).map((o) => toOrderView(db, o));
}

export function fleet() {
  const db = getDb();
  const active = db.trips.filter((t) => ACTIVE_TRIP.includes(t.status));
  return {
    vehicles: db.vehicles.map((v) => ({ ...v, activeTrip: active.find((t) => t.vehicleId === v.id) ?? null })),
    drivers: db.users
      .filter((u) => u.role === 'DRIVER')
      .map((u) => ({ ...u, activeTrip: active.find((t) => t.driverId === u.id) ?? null })),
  };
}

/** POST /api/dispatch/create-manifest */
export function createManifest(input: unknown, actorId: string) {
  const body = parse(manifestSchema, input);
  return transact((db) => {
    const vehicle = db.vehicles.find((v) => v.id === body.vehicleId);
    if (!vehicle) throw notFound('Vehicle');
    const driver = db.users.find((u) => u.id === body.driverId && u.role === 'DRIVER');
    if (!driver) throw notFound('Driver');
    if (db.trips.some((t) => t.vehicleId === vehicle.id && ACTIVE_TRIP.includes(t.status))) {
      throw conflict('VEHICLE_BUSY', `${vehicle.regNumber} is already on an open trip.`);
    }
    if (db.trips.some((t) => t.driverId === driver.id && ACTIVE_TRIP.includes(t.status))) {
      throw conflict('DRIVER_BUSY', `${driver.fullName} is already on an open trip.`);
    }
    const priorities = body.stops.map((s) => s.priority);
    if (new Set(priorities).size !== priorities.length) throw badRequest('DUPLICATE_PRIORITY', 'Each stop needs a unique priority.');

    const now = nowIso();
    const trip = {
      id: uid('trip'),
      tripNumber: `TRIP-${new Date().getFullYear()}-${String(db.series.tripNo++).padStart(4, '0')}`,
      vehicleId: vehicle.id,
      driverId: driver.id,
      routeName: body.routeName.trim(),
      startOdometer: null,
      endOdometer: null,
      totalDistance: null,
      status: 'STAGED' as const,
      startedAt: null,
      closedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.trips.push(trip);

    // Invoices are minted in stop order so FW/FR numbers follow the route sequence.
    const generatedInvoices = [...body.stops]
      .sort((a, b) => a.priority - b.priority)
      .map((stop) => {
        const order = findOrder(db, stop.orderId);
        assertStatus(order, ['VERIFIED'], 'dispatch');
        if (!order.deliveryRequired) throw conflict('COUNTER_ORDER', `${order.orderNo} is a counter pickup.`);
        order.extraCharges = round2(stop.extraCharges ?? 0);
        applyTotals(order);
        const invoiceNo = finalizeBilling(db, order);
        if (order.paymentMode === 'CREDIT') chargeToAccount(db, order, order.grandTotal);
        order.status = 'ASSIGNED_TO_VEHICLE';
        order.deliveryTripId = trip.id;
        order.tripStopPriority = stop.priority;
        audit(db, actorId, order.id, 'ASSIGNED_TO_VEHICLE', `Invoice ${invoiceNo}; ${trip.tripNumber} stop ${stop.priority} on ${vehicle.regNumber}`, { tripId: trip.id });
        auditEInvoice(db, actorId, order, { tripId: trip.id });
        // e-Way Bill Part A from the invoice, Part B from the vehicle chosen for this trip.
        if (needsEwayBill(db, order)) {
          order.ewayBill = issueEwayBill(db, {
            docType: 'INV',
            docNo: invoiceNo,
            fromGodownId: dispatchGodownFor(order),
            distanceKm: findCustomer(db, order.customerId).distanceKm,
            vehicleRegNumber: vehicle.regNumber,
          }, new Date(order.invoicedAt!));
          audit(db, actorId, order.id, 'EWAY_BILL_GENERATED', `EWB ${order.ewayBill.ewbNo} for ${invoiceNo}; Part B ${order.ewayBill.vehicleNo} (DEMO)`, { tripId: trip.id });
        }
        return { orderId: order.id, invoiceNo, irn: order.einvoice?.irn ?? null, ewbNo: order.ewayBill?.ewbNo ?? null };
      });
    audit(
      db,
      actorId,
      null,
      'MANIFEST_CREATED',
      `${trip.tripNumber} (${trip.routeName}) on ${vehicle.regNumber} with ${driver.fullName.split(' (')[0]}; ${generatedInvoices.length} stop(s): ${generatedInvoices.map((g) => g.invoiceNo).join(', ')}`,
      { tripId: trip.id },
    );

    return { tripId: trip.id, tripNumber: trip.tripNumber, vehicleReg: vehicle.regNumber, generatedInvoices, status: trip.status };
  });
}

export function listTrips() {
  const db = getDb();
  return [...db.trips].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => toTripView(db, t));
}

export function getTrip(id: string) {
  const db = getDb();
  return toTripView(db, findTrip(db, id));
}

/** The driver's current trip (staged or running), or their most recent closed one. */
export function driverTrips(driverId: string) {
  const db = getDb();
  return db.trips
    .filter((t) => t.driverId === driverId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => toTripView(db, t));
}

/** POST /api/driver/trips/:tripId/start */
export function startTrip(tripId: string, input: unknown, driverId: string) {
  const { startOdometer } = parse(startTripSchema, input);
  return transact((db) => {
    const trip = findTrip(db, tripId);
    if (trip.driverId !== driverId) throw conflict('NOT_YOUR_TRIP', 'This trip is assigned to another driver.');
    if (trip.status !== 'STAGED') throw conflict('INVALID_STATE', `${trip.tripNumber} has already started.`);
    const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId)!;
    if (startOdometer < vehicle.currentOdometer) {
      throw badRequest('ODOMETER_BACKWARDS', `Start reading cannot be below the last recorded ${vehicle.currentOdometer} km.`);
    }
    trip.startOdometer = startOdometer;
    trip.status = 'OUT_FOR_DELIVERY';
    trip.startedAt = nowIso();
    trip.updatedAt = trip.startedAt;
    const stops = db.orders.filter((x) => x.deliveryTripId === trip.id);
    for (const o of stops) {
      o.status = 'OUT_FOR_DELIVERY';
      o.updatedAt = trip.startedAt;
      audit(db, driverId, o.id, 'OUT_FOR_DELIVERY', `${trip.tripNumber} departed at ${startOdometer} km`, { tripId: trip.id });
    }
    // Trip-level entry after the per-order ones, as for the manifest, so the newest-first log leads with it.
    audit(db, driverId, null, 'TRIP_STARTED', `${trip.tripNumber} left on ${vehicle.regNumber} at ${startOdometer} km with ${stops.length} stop(s)`, { tripId: trip.id });
    return { tripId: trip.id, status: trip.status, startedAt: trip.startedAt };
  });
}

/** POST /api/driver/orders/:orderId/deliver — POD photo is mandatory (claude.md §6.3). */
export function deliverOrder(orderId: string, input: unknown, driverId: string) {
  const body = parse(deliverSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['OUT_FOR_DELIVERY'], 'mark delivered');
    const trip = findTrip(db, order.deliveryTripId!);
    if (trip.driverId !== driverId) throw conflict('NOT_YOUR_TRIP', 'This stop is on another driver’s trip.');
    const due = toOrderView(db, order).collectable;
    const collection = body.collection.map((c) => ({ mode: c.mode, amount: round2(c.amount), reference: c.reference?.trim() || null }));
    const collected = round2(collection.reduce((s, c) => s + c.amount, 0));
    if (due > 0 && Math.abs(collected - due) > 0.005) {
      throw badRequest(
        collected < due ? 'UNDERPAID' : 'OVERPAID',
        collected < due ? `Collect ₹${due} before completing this stop (₹${collected} entered).` : `Collected ₹${collected} is more than the ₹${due} due.`,
      );
    }
    if (due === 0 && collected > 0) throw badRequest('NOTHING_DUE', 'This stop is on credit; nothing to collect.');
    const receipt = issueReceipt(db, order, collection, 'DELIVERY', driverId);
    order.podPhotoUrl = body.podPhotoUrl;
    order.podReceiverName = body.receiverName.trim();
    order.podNotes = body.notes?.trim() || null;
    order.podGeo = body.geo ?? null;
    if (collection.length > 1) order.paymentMode = 'SPLIT';
    else if (collection.length === 1) order.paymentMode = collection[0].mode;
    order.deliveredByDriverId = driverId;
    order.deliveredAt = nowIso();
    order.status = 'DELIVERED';
    order.updatedAt = order.deliveredAt;
    audit(
      db,
      driverId,
      order.id,
      'DELIVERED',
      `Received by ${order.podReceiverName}; POD photo captured${receipt ? `; ${receipt.receiptNo} for ₹${receipt.total}` : ''}`,
      { tripId: order.deliveryTripId ?? undefined, receiptId: receipt?.id },
    );
    return { orderId: order.id, status: order.status, deliveredAt: order.deliveredAt, receiptNo: receipt?.receiptNo ?? null };
  });
}

/** POST /api/driver/trips/:tripId/complete */
export function completeTrip(tripId: string, input: unknown, driverId: string) {
  const { endOdometer } = parse(completeTripSchema, input);
  return transact((db) => {
    const trip = findTrip(db, tripId);
    if (trip.driverId !== driverId) throw conflict('NOT_YOUR_TRIP', 'This trip is assigned to another driver.');
    if (trip.status !== 'OUT_FOR_DELIVERY') throw conflict('INVALID_STATE', `${trip.tripNumber} is not on the road.`);
    const pending = db.orders.filter((o) => o.deliveryTripId === trip.id && o.status !== 'DELIVERED');
    if (pending.length) throw conflict('STOPS_PENDING', `${pending.length} stop(s) are still pending delivery.`);
    if (endOdometer <= (trip.startOdometer ?? 0)) {
      throw badRequest('ODOMETER_BACKWARDS', `End reading must be greater than the start reading of ${trip.startOdometer} km.`);
    }
    trip.endOdometer = endOdometer;
    trip.totalDistance = round2(endOdometer - trip.startOdometer!);
    trip.status = 'TRIP_CLOSED';
    trip.closedAt = nowIso();
    trip.updatedAt = trip.closedAt;
    db.vehicles.find((v) => v.id === trip.vehicleId)!.currentOdometer = endOdometer;
    audit(db, driverId, null, 'TRIP_CLOSED', `${trip.tripNumber} closed; ${trip.totalDistance} km`, { tripId: trip.id });
    return {
      tripId: trip.id,
      status: trip.status,
      startOdometer: trip.startOdometer,
      endOdometer,
      totalDistance: trip.totalDistance,
    };
  });
}
