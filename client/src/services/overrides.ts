// D: supervisor overrides on trips that are on the road (OUT_FOR_DELIVERY). Only the supervisor (ADMIN)
// can make them, each needs a reason, and every one is in the activity log ("Trip overrides").
//  - Add a stop: a verified delivery order (or one returned to the depot) goes onto a truck on the road.
//    The supervisor's confirmation replaces the gate's load check, recorded as "loaded outside the gate
//    check"; then the order is released as billing's release would: invoice (FW/FR), IRN for B2B, an
//    e-Way Bill with this trip's vehicle as Part B, credit charged. A returned order keeps its documents
//    and only its e-Way Bill's Part B changes. It gets the next stop number and goes out for delivery.
//  - Remove an undelivered stop: the order comes back to the depot (RETURNED_TO_DEPOT). It keeps its
//    invoice, IRN and e-Way Bill, and its stock stays billed; it can go out on another trip later.
//  - Move an undelivered stop to another trip that is loading, load-checked, released or on the road. The
//    e-Way Bill's Part B follows the goods; a trip still loading or load-checked checks it at the gate.
// Cash on delivery follows the order: whoever delivers it collects, and their trip's collector receives it.
import { round2 } from '../lib/calc';
import type { Database, DeliveryTrip, SalesOrder } from '../types';
import { dispatchGodownFor, issueEwayBill, needsEwayBill } from './compliance';
import { getDb, nowIso, transact } from './db';
import { emailInvoiced } from './email';
import { conflict } from './errors';
import { updatePartB } from './dispatch';
import { applyTotals, audit, auditEInvoice, chargeToAccount, finalizeBilling, findCustomer, findOrder, findTrip, syncTripStatus } from './orders';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requirePermission } from './roles';
import { addStopSchema, moveStopSchema, parse, removeStopSchema } from './schemas';
import { toOrderView, toTripView } from './views';

/** Trips a stop can move to: anything open that has not closed. */
const MOVE_TARGETS: DeliveryTrip['status'][] = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY'];

const requireSupervisor = (db: Database, actorId: string) => requirePermission(db, actorId, DEMO_ACCESS.tripOverride, 'Only the supervisor can change a trip that is on the road.');

const nextStop = (db: Database, tripId: string) => Math.max(0, ...db.orders.filter((o) => o.deliveryTripId === tripId).map((o) => o.tripStopPriority ?? 0)) + 1;

const supervisorName = (db: Database, id: string) => db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id;

function onTheRoad(db: Database, tripId: string) {
  const trip = findTrip(db, tripId);
  if (trip.status !== 'OUT_FOR_DELIVERY') throw conflict('NOT_ON_ROAD', `${trip.tripNumber} is not on the road; overrides are for trips that have started.`);
  return trip;
}

/** An undelivered stop on a trip that is on the road. */
function undeliveredStop(db: Database, orderId: string) {
  const order = findOrder(db, orderId);
  if (order.status === 'DELIVERED') throw conflict('ALREADY_DELIVERED', `${order.orderNo} was already delivered.`);
  if (order.status !== 'OUT_FOR_DELIVERY' || !order.deliveryTripId) throw conflict('NOT_ON_ROAD', `${order.orderNo} is not on a trip that is on the road.`);
  return { order, trip: onTheRoad(db, order.deliveryTripId) };
}

/** The supervisor's word stands in for the gate's load check: the lines are recorded as on the truck. */
function loadOutsideGate(db: Database, order: SalesOrder, trip: DeliveryTrip, reg: string, actorId: string, reason: string) {
  for (const l of order.items) l.loaded = true;
  order.updatedAt = nowIso();
  audit(db, actorId, order.id, 'LOADED_OUTSIDE_GATE', `Loaded on ${reg} (${trip.tripNumber} stop ${order.tripStopPriority}) outside the gate check; confirmed by ${supervisorName(db, actorId)}: ${reason}`, { tripId: trip.id });
}

/** POST /api/dispatch/trips/:id/stops — ADMIN: put a verified (or returned) delivery order onto a trip on the road. */
export function addStop(tripId: string, input: unknown, actorId: string) {
  const body = parse(addStopSchema, input);
  return transact((db) => {
    requireSupervisor(db, actorId);
    const trip = onTheRoad(db, tripId);
    const order = findOrder(db, body.orderId);
    if (!order.deliveryRequired) throw conflict('COUNTER_ORDER', `${order.orderNo} is a counter pickup.`);
    if (order.deliveryTripId) throw conflict('ALREADY_ON_TRUCK', `${order.orderNo} is already on a truck.`);
    if (order.status !== 'VERIFIED' && order.status !== 'RETURNED_TO_DEPOT') throw conflict('INVALID_STATE', `${order.orderNo} is ${order.status}; only a verified delivery order or one returned to the depot can be added.`);
    const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId)!;
    const returned = order.status === 'RETURNED_TO_DEPOT';
    const reason = body.reason;
    order.tripStopPriority = nextStop(db, trip.id);
    order.deliveryTripId = trip.id;
    if (!returned) {
      order.extraCharges = round2(body.extraCharges ?? 0);
      applyTotals(order);
    }
    loadOutsideGate(db, order, trip, vehicle.regNumber, actorId, reason);

    if (returned) {
      order.status = 'ASSIGNED_TO_VEHICLE';
      audit(db, actorId, order.id, 'RERELEASED', `Already invoiced as ${order.invoiceNo}; added to ${trip.tripNumber} stop ${order.tripStopPriority} on ${vehicle.regNumber}, no new invoice`, { tripId: trip.id });
      updatePartB(db, order, vehicle, actorId, trip.id);
    } else {
      // What billing's release does for one order, with this trip's vehicle on the e-Way Bill.
      const invoiceNo = finalizeBilling(db, order);
      if (order.paymentMode === 'CREDIT') chargeToAccount(db, order, order.grandTotal);
      order.status = 'ASSIGNED_TO_VEHICLE';
      audit(db, actorId, order.id, 'ASSIGNED_TO_VEHICLE', `Invoice ${invoiceNo}; added to ${trip.tripNumber} stop ${order.tripStopPriority} on ${vehicle.regNumber} by the supervisor`, { tripId: trip.id });
      auditEInvoice(db, actorId, order, { tripId: trip.id });
      if (needsEwayBill(db, order)) {
        order.ewayBill = issueEwayBill(
          db,
          { docType: 'INV', docNo: invoiceNo, fromGodownId: dispatchGodownFor(order), distanceKm: findCustomer(db, order.customerId).distanceKm, vehicleRegNumber: vehicle.regNumber },
          new Date(order.invoicedAt!),
        );
        audit(db, actorId, order.id, 'EWAY_BILL_GENERATED', `EWB ${order.ewayBill.ewbNo} for ${invoiceNo}; Part B ${order.ewayBill.vehicleNo} (DEMO)`, { tripId: trip.id });
      }
      emailInvoiced(db, order, actorId);
    }
    order.status = 'OUT_FOR_DELIVERY';
    order.updatedAt = nowIso();
    audit(db, actorId, order.id, 'OUT_FOR_DELIVERY', `${trip.tripNumber} is on the road; stop ${order.tripStopPriority} added by the supervisor`, { tripId: trip.id });
    const customer = findCustomer(db, order.customerId);
    audit(
      db,
      actorId,
      null,
      'STOP_ADDED',
      `${trip.tripNumber} stop ${order.tripStopPriority}: ${order.orderNo} (${customer.name}) added on the road, loaded on ${vehicle.regNumber} outside the gate check; ${returned ? `same invoice ${order.invoiceNo}` : `invoice ${order.invoiceNo}`}. Reason: ${reason}`,
      { tripId: trip.id },
    );
    return { tripId: trip.id, tripNumber: trip.tripNumber, orderId: order.id, orderNo: order.orderNo, stop: order.tripStopPriority!, invoiceNo: order.invoiceNo!, ewbNo: order.ewayBill?.ewbNo ?? null, irn: order.einvoice?.irn ?? null, reused: returned };
  });
}

/** POST /api/orders/:id/remove-from-trip — ADMIN: an undelivered stop comes back to the depot, keeping its documents. */
export function removeStop(orderId: string, input: unknown, actorId: string) {
  const { reason } = parse(removeStopSchema, input);
  return transact((db) => {
    requireSupervisor(db, actorId);
    const { order, trip } = undeliveredStop(db, orderId);
    const reg = db.vehicles.find((v) => v.id === trip.vehicleId)!.regNumber;
    const stop = order.tripStopPriority;
    order.deliveryTripId = null;
    order.tripStopPriority = null;
    for (const l of order.items) l.loaded = false;
    order.status = 'RETURNED_TO_DEPOT';
    order.updatedAt = nowIso();
    audit(
      db,
      actorId,
      order.id,
      'STOP_REMOVED',
      `Taken off ${trip.tripNumber} (stop ${stop} on ${reg}) and returned to the depot by ${supervisorName(db, actorId)}: ${reason}. Keeps invoice ${order.invoiceNo}${order.einvoice ? ', its IRN' : ''}${order.ewayBill ? ` and EWB ${order.ewayBill.ewbNo}` : ''}; stock stays billed`,
      { tripId: trip.id },
    );
    return toOrderView(db, order);
  });
}

/** POST /api/orders/:id/move — ADMIN: an undelivered stop goes to another open trip. */
export function moveStop(orderId: string, input: unknown, actorId: string) {
  const { toTripId, reason } = parse(moveStopSchema, input);
  return transact((db) => {
    requireSupervisor(db, actorId);
    const { order, trip: from } = undeliveredStop(db, orderId);
    const to = findTrip(db, toTripId);
    if (to.id === from.id) throw conflict('SAME_TRIP', `${order.orderNo} is already on ${to.tripNumber}.`);
    if (!MOVE_TARGETS.includes(to.status)) throw conflict('TRIP_CLOSED', `${to.tripNumber} is ${to.status === 'TRIP_CLOSED' ? 'closed' : 'cancelled'}; choose a trip that is loading, released or on the road.`);
    const fromReg = db.vehicles.find((v) => v.id === from.vehicleId)!.regNumber;
    const vehicle = db.vehicles.find((v) => v.id === to.vehicleId)!;
    const fromStop = order.tripStopPriority;
    order.tripStopPriority = nextStop(db, to.id);
    order.deliveryTripId = to.id;
    order.updatedAt = nowIso();
    const where = `${to.tripNumber} stop ${order.tripStopPriority} on ${vehicle.regNumber}`;
    const gate = to.status === 'LOADING' || to.status === 'LOAD_CHECKED';
    if (gate) {
      // The goods come back through the gate: the target trip's normal load check covers them, and the
      // e-Way Bill's Part B is updated when that trip is released.
      for (const l of order.items) l.loaded = false;
      order.status = 'LOADING';
    } else if (to.status === 'STAGED') {
      order.status = 'ASSIGNED_TO_VEHICLE';
    }
    audit(
      db,
      actorId,
      order.id,
      'STOP_MOVED',
      `Moved from ${from.tripNumber} (stop ${fromStop} on ${fromReg}) to ${where} by ${supervisorName(db, actorId)}: ${reason}${gate ? '; waiting for the security load check' : ''}`,
      { tripId: to.id, fromTripId: from.id },
    );
    if (gate) syncTripStatus(db, to.id, actorId, true);
    else {
      if (to.status === 'STAGED') loadOutsideGate(db, order, to, vehicle.regNumber, actorId, reason);
      updatePartB(db, order, vehicle, actorId, to.id);
    }
    return { orderId: order.id, orderNo: order.orderNo, fromTrip: from.tripNumber, toTrip: to.tripNumber, stop: order.tripStopPriority!, status: order.status };
  });
}

/** GET — what the supervisor's override dialogs offer: orders that can be added, trips a stop can move to. */
export function overrideOptions() {
  const db = getDb() as Database;
  return {
    addable: db.orders
      .filter((o) => (o.status === 'VERIFIED' || o.status === 'RETURNED_TO_DEPOT') && o.deliveryRequired && !o.deliveryTripId)
      .map((o) => toOrderView(db, o)),
    targets: db.trips.filter((t) => MOVE_TARGETS.includes(t.status)).map((t) => toTripView(db, t)),
  };
}
