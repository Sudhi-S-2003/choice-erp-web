// Dispatch (B.3) and Driver (D) modules. Mirrors api-specification.md §5.
// C1 splits the old one-click manifest in two: billing ASSIGNS verified orders to a vehicle (the trip
// is LOADING, no documents yet), security checks the load (services/security.ts), and billing RELEASES
// the load-checked trip — that is where invoices, IRNs, e-Way Bills and credit charges are created.
import { round2 } from '../lib/calc';
import type { Database, DeliveryTrip, PaymentComponent, SalesOrder, Vehicle } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { emailDelivered, emailInvoiced, emailReceipt } from './email';
import { badRequest, conflict, notFound } from './errors';
import { dispatchGodownFor, issueEwayBill, needsEwayBill, vehicleNoFor } from './compliance';
import { applyTotals, assertStatus, audit, auditEInvoice, chargeToAccount, finalizeBilling, findCustomer, findOrder, findTrip, issueReceipt } from './orders';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { everyRoleCan, heldByName } from './roles';
import { completeTripSchema, deliverSchema, manifestSchema, parse, startTripSchema } from './schemas';
import { toOrderView, toTripView } from './views';
import { parkVehicle, takeVehicleFrom, yardName } from './yards';

/** A vehicle and its driver are busy from assignment until the trip closes. */
export const ACTIVE_TRIP: DeliveryTrip['status'][] = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY'];

/** Urgent first, then the soonest wanted-by date, then oldest. */
export const byUrgency = (a: SalesOrder, b: SalesOrder) =>
  Number(b.priority === 'URGENT') - Number(a.priority === 'URGENT') || a.wantedBy.localeCompare(b.wantedBy) || a.updatedAt.localeCompare(b.updatedAt);

/** Verified delivery orders not yet on a truck, and (D) invoiced orders returned to the depot. */
export function dispatchStaging() {
  const db = getDb();
  return db.orders
    .filter((o) => (o.status === 'VERIFIED' || o.status === 'RETURNED_TO_DEPOT') && o.deliveryRequired && !o.deliveryTripId)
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
  const inTransit = db.transfers.filter((t) => t.status === 'IN_TRANSIT');
  return {
    // D: each vehicle's current yard, and a G2G transfer on the road also makes it busy.
    vehicles: db.vehicles.map((v) => ({
      ...v,
      activeTrip: active.find((t) => t.vehicleId === v.id) ?? null,
      activeTransfer: inTransit.find((t) => t.vehicleId === v.id) ?? null,
      yardName: v.currentYardId ? yardName(db, v.currentYardId) : null,
    })),
    drivers: db.users
      .filter((u) => heldByName(u, DEMO_BY_NAME.driverWork))
      .map((u) => ({ ...u, activeTrip: active.find((t) => t.driverId === u.id) ?? null })),
    /**
     * C2: who can collect a trip's cash besides the billing counter: everyone whose every role may collect it (billing, who
     * is the counter, and the MD may not, so Divya's Billing role keeps her off the list though her Purchase role may).
     */
    collectors: db.users.filter((u) => everyRoleCan(u, DEMO_ACCESS.collectDriverCash)),
  };
}

/**
 * POST /api/dispatch/assign — billing loads verified delivery orders onto a vehicle and driver, with
 * the stop order and freight. The trip and its orders are LOADING; no invoice, IRN or e-Way Bill yet.
 */
export function assignTrip(input: unknown, actorId: string) {
  const body = parse(manifestSchema, input);
  return transact((db) => {
    const vehicle = db.vehicles.find((v) => v.id === body.vehicleId);
    if (!vehicle) throw notFound('Vehicle');
    // A driver's role names the driver's permission itself: the supervisor's wildcard does not make a driver
    const driver = db.users.find((u) => u.id === body.driverId && heldByName(u, DEMO_BY_NAME.driverWork));
    if (!driver) throw notFound('Driver');
    // C2: the collector receives the driver's cash and must hand it to billing; billing itself is the counter (null).
    const collectorId = body.collectorId || null;
    if (collectorId) {
      const collector = db.users.find((u) => u.id === collectorId);
      if (!collector) throw notFound('Collector');
      if (collector.id === driver.id) throw badRequest('COLLECTOR_IS_DRIVER', 'The driver cannot collect their own cash; choose someone else or the billing counter.');
      // The MD first, then billing: someone with a role that may not collect is told which of the two keeps them out
      if (!everyRoleCan(collector, DEMO_ACCESS.notTheMd)) throw badRequest('COLLECTOR_MD', 'The MD does not collect driver cash; choose a staff member or the billing counter.');
      if (!everyRoleCan(collector, DEMO_ACCESS.collectDriverCash)) throw badRequest('COLLECTOR_IS_BILLING', `${collector.fullName.split(' (')[0]} is billing: choose "Billing counter" for cash that comes straight to the counter.`);
    }
    if (db.trips.some((t) => t.vehicleId === vehicle.id && ACTIVE_TRIP.includes(t.status))) {
      throw conflict('VEHICLE_BUSY', `${vehicle.regNumber} is already on an open trip.`);
    }
    const transfer = db.transfers.find((t) => t.vehicleId === vehicle.id && t.status === 'IN_TRANSIT');
    if (transfer) throw conflict('VEHICLE_BUSY', `${vehicle.regNumber} is on transfer ${transfer.challanNo} until the other godown receives it.`);
    if (db.trips.some((t) => t.driverId === driver.id && ACTIVE_TRIP.includes(t.status))) {
      throw conflict('DRIVER_BUSY', `${driver.fullName} is already on an open trip.`);
    }
    const priorities = body.stops.map((s) => s.priority);
    if (new Set(priorities).size !== priorities.length) throw badRequest('DUPLICATE_PRIORITY', 'Each stop needs a unique priority.');

    const now = nowIso();
    const trip: DeliveryTrip = {
      id: uid('trip'),
      tripNumber: `TRIP-${new Date().getFullYear()}-${String(db.series.tripNo++).padStart(4, '0')}`,
      vehicleId: vehicle.id,
      driverId: driver.id,
      routeName: body.routeName.trim(),
      startOdometer: null,
      endOdometer: null,
      totalDistance: null,
      status: 'LOADING',
      loadCheckedBy: null,
      loadCheckedAt: null,
      releasedBy: null,
      releasedAt: null,
      securityId: null,
      collectorId,
      startedAt: null,
      closedAt: null,
      createdAt: now,
      updatedAt: now,
      takenFromYardId: null,
      recordedYardId: null,
      parkedAtYardId: null,
    };
    db.trips.push(trip);

    const stops = [...body.stops]
      .sort((a, b) => a.priority - b.priority)
      .map((stop) => {
        const order = findOrder(db, stop.orderId);
        assertStatus(order, ['VERIFIED', 'RETURNED_TO_DEPOT'], 'assign to a vehicle');
        if (!order.deliveryRequired) throw conflict('COUNTER_ORDER', `${order.orderNo} is a counter pickup.`);
        if (order.deliveryTripId) throw conflict('ALREADY_ON_TRUCK', `${order.orderNo} is already on a truck.`);
        // D: a returned order is already invoiced; its totals (freight included) stay as invoiced.
        const returned = order.status === 'RETURNED_TO_DEPOT';
        if (!returned) {
          order.extraCharges = round2(stop.extraCharges ?? 0);
          applyTotals(order);
        }
        order.status = 'LOADING';
        order.deliveryTripId = trip.id;
        order.tripStopPriority = stop.priority;
        for (const l of order.items) l.loaded = false;
        audit(
          db,
          actorId,
          order.id,
          'ASSIGNED_FOR_LOADING',
          `${trip.tripNumber} stop ${stop.priority} on ${vehicle.regNumber}; waiting for the security load check${returned ? ` (already invoiced as ${order.invoiceNo}; the e-Way Bill Part B is updated at release)` : ''}`,
          { tripId: trip.id },
        );
        return { orderId: order.id, orderNo: order.orderNo, priority: stop.priority };
      });
    // Trip-level entry after the per-order ones, so the newest-first log leads with it.
    audit(
      db,
      actorId,
      null,
      'TRIP_ASSIGNED',
      `${trip.tripNumber} (${trip.routeName}) on ${vehicle.regNumber} with ${driver.fullName.split(' (')[0]}; ${stops.length} stop(s) loading: ${stops.map((s) => s.orderNo).join(', ')}; cash to ${
        collectorId ? `${db.users.find((u) => u.id === collectorId)!.fullName.split(' (')[0]} (collector)` : 'the billing counter'
      }`,
      { tripId: trip.id },
    );
    return { tripId: trip.id, tripNumber: trip.tripNumber, vehicleReg: vehicle.regNumber, stops, status: trip.status };
  });
}

/** One stop's documents at release. D: `reused` = already invoiced (returned to the depot); only Part B changed. */
export interface GeneratedInvoice {
  orderId: string;
  invoiceNo: string;
  irn: string | null;
  ewbNo: string | null;
  reused?: true;
}

/**
 * POST /api/dispatch/trips/:id/release — billing, only for a load-checked trip. Invoices are minted in
 * stop order (FW/FR), with an IRN for B2B buyers and an e-Way Bill per order (Part B = the vehicle);
 * credit orders are charged to account. The orders become ASSIGNED_TO_VEHICLE and the driver may start.
 */
export function releaseTrip(tripId: string, actorId: string) {
  return transact((db) => {
    const trip = findTrip(db, tripId);
    if (trip.status === 'LOADING') throw conflict('NOT_LOAD_CHECKED', `${trip.tripNumber} has not been load-checked by security yet.`);
    if (trip.status !== 'LOAD_CHECKED') throw conflict('INVALID_STATE', `${trip.tripNumber} is already released.`);
    const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId)!;
    const driver = db.users.find((u) => u.id === trip.driverId)!;
    const stops = db.orders.filter((o) => o.deliveryTripId === trip.id).sort((a, b) => (a.tripStopPriority ?? 0) - (b.tripStopPriority ?? 0));
    const unchecked = stops.filter((o) => o.status !== 'LOAD_CHECKED');
    if (stops.length === 0 || unchecked.length) {
      throw conflict('NOT_LOAD_CHECKED', `${unchecked.map((o) => o.orderNo).join(', ') || 'The trip'} still need${unchecked.length === 1 ? 's' : ''} the security load check.`);
    }

    // Invoices are minted in stop order so FW/FR numbers follow the route sequence.
    const generatedInvoices = stops.map((order) => {
      // D: an order returned to the depot keeps its invoice, IRN and e-Way Bill: only Part B changes.
      if (order.invoiceNo) {
        order.status = 'ASSIGNED_TO_VEHICLE';
        order.updatedAt = nowIso();
        audit(db, actorId, order.id, 'RERELEASED', `Already invoiced as ${order.invoiceNo}; out again on ${trip.tripNumber} stop ${order.tripStopPriority} on ${vehicle.regNumber}, no new invoice`, { tripId: trip.id });
        updatePartB(db, order, vehicle, actorId, trip.id);
        const reused: GeneratedInvoice = { orderId: order.id, invoiceNo: order.invoiceNo, irn: order.einvoice?.irn ?? null, ewbNo: order.ewayBill?.ewbNo ?? null, reused: true };
        return reused;
      }
      const invoiceNo = finalizeBilling(db, order);
      if (order.paymentMode === 'CREDIT') chargeToAccount(db, order, order.grandTotal);
      order.status = 'ASSIGNED_TO_VEHICLE';
      order.updatedAt = nowIso();
      audit(db, actorId, order.id, 'ASSIGNED_TO_VEHICLE', `Invoice ${invoiceNo}; released on ${trip.tripNumber} stop ${order.tripStopPriority} on ${vehicle.regNumber}`, { tripId: trip.id });
      auditEInvoice(db, actorId, order, { tripId: trip.id });
      // e-Way Bill Part A from the invoice, Part B from the vehicle chosen for this trip.
      if (needsEwayBill(db, order)) {
        order.ewayBill = issueEwayBill(
          db,
          {
            docType: 'INV',
            docNo: invoiceNo,
            fromGodownId: dispatchGodownFor(order),
            distanceKm: findCustomer(db, order.customerId).distanceKm,
            vehicleRegNumber: vehicle.regNumber,
          },
          new Date(order.invoicedAt!),
        );
        audit(db, actorId, order.id, 'EWAY_BILL_GENERATED', `EWB ${order.ewayBill.ewbNo} for ${invoiceNo}; Part B ${order.ewayBill.vehicleNo} (DEMO)`, { tripId: trip.id });
      }
      emailInvoiced(db, order, actorId); // F: invoice copy (and a credit warning, if the limit is near)
      const minted: GeneratedInvoice = { orderId: order.id, invoiceNo, irn: order.einvoice?.irn ?? null, ewbNo: order.ewayBill?.ewbNo ?? null };
      return minted;
    });
    trip.status = 'STAGED';
    trip.releasedBy = actorId;
    trip.releasedAt = nowIso();
    trip.updatedAt = trip.releasedAt;
    audit(
      db,
      actorId,
      null,
      'TRIP_RELEASED',
      `${trip.tripNumber} (${trip.routeName}) on ${vehicle.regNumber} with ${driver.fullName.split(' (')[0]}; ${generatedInvoices.length} stop(s): ${generatedInvoices.map((g) => g.invoiceNo).join(', ')}`,
      { tripId: trip.id },
    );
    return { tripId: trip.id, tripNumber: trip.tripNumber, vehicleReg: vehicle.regNumber, generatedInvoices, status: trip.status };
  });
}

/**
 * D: the goods of an invoiced order go out on another vehicle: only the e-Way Bill's Part B (vehicle
 * number and its update time) changes, and the change is logged. No new invoice or e-Way Bill number.
 */
export function updatePartB(db: Database, order: SalesOrder, vehicle: Vehicle, actorId: string, tripId: string) {
  if (!order.ewayBill) return;
  const from = order.ewayBill.vehicleNo;
  order.ewayBill = { ...order.ewayBill, vehicleNo: vehicleNoFor(vehicle.regNumber), partBUpdatedAt: nowIso() };
  audit(db, actorId, order.id, 'EWB_PART_B_UPDATED', `EWB ${order.ewayBill.ewbNo} for ${order.invoiceNo}: Part B ${from} → ${order.ewayBill.vehicleNo} (DEMO); same invoice and e-Way Bill`, { tripId });
}

export function listTrips() {
  const db = getDb();
  return [...db.trips].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => toTripView(db, t));
}

export function getTrip(id: string) {
  const db = getDb();
  return toTripView(db, findTrip(db as Database, id));
}

/** The driver's trips, newest first: loading, released, on the road, or closed (cancelled trips are left out). */
export function driverTrips(driverId: string) {
  const db = getDb();
  return db.trips
    .filter((t) => t.driverId === driverId && t.status !== 'CANCELLED')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => toTripView(db, t));
}

/** POST /api/driver/trips/:tripId/start — only once billing has released the trip. Starting locks its orders. */
export function startTrip(tripId: string, input: unknown, driverId: string) {
  const { startOdometer, takenFromYardId } = parse(startTripSchema, input);
  return transact((db) => {
    const trip = findTrip(db, tripId);
    if (trip.driverId !== driverId) throw conflict('NOT_YOUR_TRIP', 'This trip is assigned to another driver.');
    if (trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED') {
      throw conflict('NOT_RELEASED', `${trip.tripNumber} is not released yet: security checks the load, then billing releases it with the invoices.`);
    }
    if (trip.status !== 'STAGED') throw conflict('INVALID_STATE', `${trip.tripNumber} has already started.`);
    const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId)!;
    if (startOdometer < vehicle.currentOdometer) {
      throw badRequest('ODOMETER_BACKWARDS', `Start reading cannot be below the last recorded ${vehicle.currentOdometer} km.`);
    }
    // D: the driver says which yard the vehicle was taken from; one different from the record is flagged.
    trip.recordedYardId = takeVehicleFrom(db, vehicle, takenFromYardId, driverId, { label: trip.tripNumber, refs: { tripId: trip.id } });
    trip.takenFromYardId = takenFromYardId;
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
    // Trip-level entry after the per-order ones, as for the release, so the newest-first log leads with it.
    audit(db, driverId, null, 'TRIP_STARTED', `${trip.tripNumber} left on ${vehicle.regNumber} at ${startOdometer} km with ${stops.length} stop(s); taken from ${yardName(db, takenFromYardId)}`, { tripId: trip.id });
    return { tripId: trip.id, status: trip.status, startedAt: trip.startedAt };
  });
}

const chequeText = (c: PaymentComponent) => (c.cheque ? `cheque ${c.reference}, ${c.cheque.bankName}, dated ${c.cheque.chequeDate}` : '');

/** POST /api/driver/orders/:orderId/deliver — POD photo is mandatory (claude.md §6.3); a cheque needs its own photo (C1). */
export function deliverOrder(orderId: string, input: unknown, driverId: string) {
  const body = parse(deliverSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    // D: the supervisor may have taken the stop off the trip meanwhile (an offline delivery syncing late).
    if (order.status === 'RETURNED_TO_DEPOT') throw conflict('NOT_ON_TRIP', `${order.orderNo} is no longer on your trip: the supervisor returned it to the depot.`);
    assertStatus(order, ['OUT_FOR_DELIVERY'], 'mark delivered');
    const trip = findTrip(db, order.deliveryTripId!);
    if (trip.driverId !== driverId) throw conflict('NOT_YOUR_TRIP', 'This stop is on another driver’s trip.');
    const due = toOrderView(db, order).collectable;
    const collection: PaymentComponent[] = body.collection.map((c) => ({
      mode: c.mode,
      amount: round2(c.amount),
      reference: c.reference?.trim() || null,
      ...(c.mode === 'CHEQUE' && { cheque: { bankName: c.bankName!.trim(), chequeDate: c.chequeDate!, photoUrl: c.photoUrl! } }),
    }));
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
    order.paymentReference = collection.map((c) => c.reference).filter(Boolean).join(', ') || order.paymentReference;
    order.deliveredByDriverId = driverId;
    order.deliveredAt = nowIso();
    order.status = 'DELIVERED';
    order.updatedAt = order.deliveredAt;
    const cheques = collection.filter((c) => c.cheque).map(chequeText);
    audit(
      db,
      driverId,
      order.id,
      'DELIVERED',
      `Received by ${order.podReceiverName}; POD photo captured${receipt ? `; ${receipt.receiptNo} for ₹${receipt.total}` : ''}${cheques.length ? ` (${cheques.join('; ')}; cheque photo captured)` : ''}`,
      { tripId: order.deliveryTripId ?? undefined, receiptId: receipt?.id },
    );
    emailReceipt(db, receipt, driverId);
    emailDelivered(db, order, driverId);
    return { orderId: order.id, status: order.status, deliveredAt: order.deliveredAt, receiptNo: receipt?.receiptNo ?? null };
  });
}

/** POST /api/driver/trips/:tripId/complete */
export function completeTrip(tripId: string, input: unknown, driverId: string) {
  const { endOdometer, parkedAtYardId } = parse(completeTripSchema, input);
  return transact((db) => {
    const trip = findTrip(db, tripId);
    if (trip.driverId !== driverId) throw conflict('NOT_YOUR_TRIP', 'This trip is assigned to another driver.');
    if (trip.status !== 'OUT_FOR_DELIVERY') throw conflict('INVALID_STATE', `${trip.tripNumber} is not on the road.`);
    const pending = db.orders.filter((o) => o.deliveryTripId === trip.id && o.status !== 'DELIVERED');
    if (pending.length) throw conflict('STOPS_PENDING', `${pending.length} stop(s) are still pending delivery.`);
    if (endOdometer <= (trip.startOdometer ?? 0)) {
      throw badRequest('ODOMETER_BACKWARDS', `End reading must be greater than the start reading of ${trip.startOdometer} km.`);
    }
    const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId)!;
    const yard = parkVehicle(db, vehicle, parkedAtYardId); // D: parked at becomes the vehicle's current yard
    trip.parkedAtYardId = yard.id;
    trip.endOdometer = endOdometer;
    trip.totalDistance = round2(endOdometer - trip.startOdometer!);
    trip.status = 'TRIP_CLOSED';
    trip.closedAt = nowIso();
    trip.updatedAt = trip.closedAt;
    vehicle.currentOdometer = endOdometer;
    audit(db, driverId, null, 'TRIP_CLOSED', `${trip.tripNumber} closed; ${trip.totalDistance} km; parked at ${yard.name}`, { tripId: trip.id });
    return {
      tripId: trip.id,
      status: trip.status,
      startOdometer: trip.startOdometer,
      endOdometer,
      totalDistance: trip.totalDistance,
    };
  });
}
