// Helpers shared by the service tests (not used by the app). C1 dispatch is three steps:
// billing assigns, security ticks every line and signs off, billing releases.
import { getDb } from './db';
import * as counter from './counter';
import * as dispatch from './dispatch';
import * as security from './security';

export const SECURITY = 'usr-security';

/** Security ticks every line of every order on the trip as loaded. */
export function tickAll(tripId: string) {
  for (const o of getDb().orders.filter((x) => x.deliveryTripId === tripId && x.status === 'LOADING')) {
    security.markLoaded(o.id, { lineIds: o.items.map((l) => l.id), loaded: true }, SECURITY);
  }
}

/** Assign → security load check → release, as the demo script's dispatch steps do. */
export function loadAndRelease(input: Parameters<typeof dispatch.assignTrip>[0], billingId = 'usr-anjali') {
  const trip = dispatch.assignTrip(input, billingId);
  tickAll(trip.tripId);
  security.signOffLoad(trip.tripId, SECURITY);
  return dispatch.releaseTrip(trip.tripId, billingId);
}

/** C2: the ₹4,000 change float in its usual make-up (20 × ₹100, 20 × ₹50, 25 × ₹20, 50 × ₹10). */
export const FLOAT = { 100: 20, 50: 20, 20: 25, 10: 50 };

/** C2: billing counts the change float to open today's counter. */
export const openToday = (billingId = 'usr-anjali') => counter.openCounter({ denominations: FLOAT }, billingId);
