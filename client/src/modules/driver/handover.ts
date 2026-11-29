// What the run sheet says about the driver's trip cash (review 19 Nov 2026, P8). The 19 Nov 2026 update's GET /counter/my-cash
// carries the driver's own trips (`driverTrips`), each with the cash still held and its handover: the card follows that
// trip, and clears once its cash is handed over. A service older than that does not say per trip, so the driver's cash
// still held (`unhandedAmount`, 0 once the counter or the trip's collector received it) stands in, and cheques, which have no
// such record there, keep the reminder only on the day the trip closed, never for days after.
import { businessDateOf } from '../../lib/time';
import type { DriverTripCash } from '../../domain/counter';
import type { TripView } from '../../domain/views';

/** `owe`: the yellow "hand over" card; `settled`: the green "handed over" card; null: nothing to say. */
export type HandoverState = 'owe' | 'settled' | null;

/** The trip still owes: cash held or cheques taken, and nobody has received them yet. */
const owes = (c: DriverTripCash) => !c.handedOver && (c.cashHeld > 0 || c.chequeCount > 0);

/**
 * The card for the last closed trip. `cash` is that trip's own entry of `driverTrips`: undefined when the service did not
 * say per trip (from before 19 Nov 2026: `held` decides then), null when it said and listed nothing for the trip (no cash and no
 * cheque to hand over on it).
 */
export function handoverState(
  trip: Pick<TripView, 'cashCollected' | 'cheques' | 'closedAt'>,
  held: number | null | undefined,
  today: string,
  cash?: DriverTripCash | null,
): HandoverState {
  const closedToday = !!trip.closedAt && businessDateOf(trip.closedAt) === today;
  if (cash !== undefined) {
    if (cash === null) return null;
    if (owes(cash)) return 'owe';
    // Handed over: said on the day it happened (or the trip closed), then the card clears
    const handedToday = !!cash.handover && businessDateOf(cash.handover.receivedAt) === today;
    return cash.handedOver && (closedToday || handedToday) ? 'settled' : null;
  }
  if (trip.cashCollected > 0 && typeof held === 'number') return held > 0 ? 'owe' : closedToday ? 'settled' : null;
  if (trip.cashCollected > 0 || trip.cheques.length > 0) return closedToday ? 'owe' : null;
  return null;
}

/** The driver's own entry for a trip in `driverTrips`: undefined when the service does not list them (from before 19 Nov 2026). */
export function driverTripCash(driverTrips: readonly DriverTripCash[] | null | undefined, tripId: string): DriverTripCash | null | undefined {
  if (!driverTrips) return undefined;
  return driverTrips.find((t) => t.tripId === tripId) ?? null;
}

/** Earlier trips whose cash or cheques the driver still holds (newest first), besides the trip the card is about. */
export function otherTripsOwing(driverTrips: readonly DriverTripCash[] | null | undefined, exceptTripId: string | null): DriverTripCash[] {
  return (driverTrips ?? []).filter((t) => t.tripId !== exceptTripId && owes(t));
}
