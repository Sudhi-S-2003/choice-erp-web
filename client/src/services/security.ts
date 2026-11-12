// C1 security load check: the gate ticks every line on a loading truck, flags anything short or
// missing (the order goes back to the godown as a RECHECK), and signs the load off. Only then can
// billing release the trip. Ticks are saved as they are made (two phones can share a truck) but are
// not audited one by one; the flags and the sign-off are.
// C2: anyone holding the SECURITY role can check (Biju Thomas holds godown and security). The first
// tick claims the trip's load check; after that only that person (or whoever it is handed over to) works it.
import type { Database, DeliveryTrip } from '../types';
import { getDb, nowIso, transact } from './db';
import { badRequest, conflict } from './errors';
import { assertClaim } from './duties';
import { LOADING_TRIP, assertBeforeRelease, audit, findOrder, findTrip, isReloading, startRecheck } from './orders';
import { DEMO_BY_NAME } from '../data/demoAccess';
import { requireByName } from './roles';
import { loadFlagSchema, markLoadedSchema, parse } from './schemas';
import { toTripView } from './views';

/** Separation of duties: the load is checked by security, not by the desk that billed it. */
function assertSecurity(db: Database, actorId: string, trip?: DeliveryTrip | null) {
  requireByName(db, actorId, DEMO_BY_NAME.gateCheck, 'Only security can check and sign off a load.');
  if (trip) assertClaim(db, trip.securityId, actorId, `the load check of ${trip.tripNumber}`);
}

/** GET /api/security/trips — trips on the bay: loading first, then load-checked, oldest first. */
export function loadingTrips() {
  const db = getDb();
  return db.trips
    .filter((t) => LOADING_TRIP.includes(t.status))
    .sort((a, b) => Number(a.status === 'LOAD_CHECKED') - Number(b.status === 'LOAD_CHECKED') || a.createdAt.localeCompare(b.createdAt))
    .map((t) => toTripView(db, t));
}

/** POST /api/security/orders/:id/loaded — tick (or untick) lines as loaded on the truck. */
export function markLoaded(orderId: string, input: unknown, actorId: string) {
  const { lineIds, loaded } = parse(markLoadedSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    const trip = order.deliveryTripId ? findTrip(db, order.deliveryTripId) : null;
    assertSecurity(db, actorId, trip);
    // D: an invoiced order returned to the depot goes through the new trip's normal load check too.
    if (!isReloading(order)) assertBeforeRelease(db, order, 'load-checked');
    if (!trip || trip.status !== 'LOADING') throw conflict('NOT_LOADING', `${order.orderNo} is not on a truck that is loading.`);
    trip.securityId ??= actorId; // the first tick claims the load check
    if (order.status !== 'LOADING') throw conflict('INVALID_STATE', `${order.orderNo} is ${order.status === 'RECHECK' ? 'with the godown for a recheck' : order.status}; it cannot be ticked now.`);
    for (const id of lineIds) {
      const line = order.items.find((l) => l.id === id);
      if (!line) throw badRequest('UNKNOWN_LINE', `Line ${id} is not on ${order.orderNo}.`);
      line.loaded = loaded;
    }
    order.updatedAt = nowIso();
    return { orderId: order.id, loaded: order.items.filter((l) => l.loaded).length, lines: order.items.length };
  });
}

/** POST /api/security/orders/:id/flag — one line short or missing: the order goes to the godown as a RECHECK. */
export function flagLoadLine(orderId: string, input: unknown, actorId: string) {
  const body = parse(loadFlagSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    const trip = order.deliveryTripId ? findTrip(db, order.deliveryTripId) : null;
    assertSecurity(db, actorId, trip);
    assertBeforeRelease(db, order, 'flagged');
    if (!trip || !LOADING_TRIP.includes(trip.status) || (order.status !== 'LOADING' && order.status !== 'LOAD_CHECKED')) {
      throw conflict('NOT_LOADING', `${order.orderNo} is not on a truck being checked.`);
    }
    const line = order.items.find((l) => l.id === body.lineId);
    if (!line) throw badRequest('UNKNOWN_LINE', `Line ${body.lineId} is not on ${order.orderNo}.`);
    const item = db.items.find((i) => i.id === line.itemId)!;
    const batch = db.batches.find((b) => b.id === line.batchId);
    if (body.issue === 'SHORT' && body.foundQty! >= line.requestedQty) throw badRequest('NOT_SHORT', `${body.foundQty} is not short of the ${line.requestedQty} ${item.primaryUom} on the pick list.`);
    const what =
      body.issue === 'MISSING'
        ? `${item.name}${batch ? ` (${batch.batchNumber})` : ''} missing — ${line.requestedQty} ${item.primaryUom} not on the truck`
        : `${item.name}${batch ? ` (${batch.batchNumber})` : ''} short — ${body.foundQty} of ${line.requestedQty} ${item.primaryUom} on the truck`;
    startRecheck(db, order, `Security: ${what}. ${body.reason.trim()}`, actorId, 'LOAD_LINE_FLAGGED', `${trip.tripNumber}: ${what}. ${body.reason.trim()}`);
    return { orderId: order.id, status: order.status, tripStatus: trip.status };
  });
}

/**
 * POST /api/security/trips/:id/sign-off — allowed only when every order on the truck has every line
 * ticked and none is with the godown (recheck or re-pick). Orders and trip become LOAD_CHECKED.
 */
export function signOffLoad(tripId: string, actorId: string) {
  return transact((db) => {
    const trip = findTrip(db, tripId);
    assertSecurity(db, actorId, trip);
    if (trip.status !== 'LOADING') throw conflict('INVALID_STATE', `${trip.tripNumber} is ${trip.status === 'LOAD_CHECKED' ? 'already load-checked' : 'not loading'}.`);
    const stops = db.orders.filter((o) => o.deliveryTripId === trip.id).sort((a, b) => (a.tripStopPriority ?? 0) - (b.tripStopPriority ?? 0));
    if (stops.length === 0) throw conflict('EMPTY_TRIP', `${trip.tripNumber} has no orders.`);
    const away = stops.filter((o) => o.status !== 'LOADING' && o.status !== 'LOAD_CHECKED');
    if (away.length) throw conflict('NOT_READY', `${away.map((o) => `${o.orderNo} (${o.status === 'RECHECK' ? 'recheck' : o.status.toLowerCase().replace(/_/g, ' ')})`).join(', ')} must be back on the truck first.`);
    const unticked = stops.filter((o) => o.items.some((l) => !l.loaded));
    if (unticked.length) throw conflict('NOT_TICKED', `Tick every line first: ${unticked.map((o) => o.orderNo).join(', ')}.`);
    const now = nowIso();
    const reg = db.vehicles.find((v) => v.id === trip.vehicleId)!.regNumber;
    for (const o of stops) {
      if (o.status === 'LOAD_CHECKED') continue;
      o.status = 'LOAD_CHECKED';
      o.updatedAt = now;
      audit(db, actorId, o.id, 'LOAD_CHECKED', `${o.items.length} line(s) checked on ${reg} (${trip.tripNumber} stop ${o.tripStopPriority})`, { tripId: trip.id });
    }
    trip.status = 'LOAD_CHECKED';
    trip.loadCheckedBy = actorId;
    trip.loadCheckedAt = now;
    trip.updatedAt = now;
    audit(db, actorId, null, 'TRIP_LOAD_CHECKED', `${trip.tripNumber} on ${reg}: load check signed off, ${stops.length} order(s); ready for billing to release`, { tripId: trip.id });
    return { tripId: trip.id, tripNumber: trip.tripNumber, status: trip.status };
  });
}
