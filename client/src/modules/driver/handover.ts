// What the run sheet says about the driver's trip cash: GET /counter/my-cash lists the driver's own trips (`driverTrips`), each with
// the cash still held and its handover. The card follows that trip, and clears once its cash is handed over.
import { businessDateOf } from '../../lib/time';
import type { DriverTripCash } from '../../domain/counter';
import type { TripView } from '../../domain/views';

/** `owe`: the yellow "hand over" card; `settled`: the green "handed over" card; null: nothing to say. */
export type HandoverState = 'owe' | 'settled' | null;

/** The trip still owes: cash held or cheques taken, and nobody has received them yet. */
const owes = (c: DriverTripCash) => !c.handedOver && (c.cashHeld > 0 || c.chequeCount > 0);

/** The card for the last closed trip. `cash` is that trip's own entry of `driverTrips`; none: no cash and no cheque to hand over on it. */
export function handoverState(trip: Pick<TripView, 'closedAt'>, today: string, cash: DriverTripCash | null): HandoverState {
  if (!cash) return null;
  if (owes(cash)) return 'owe';
  // Handed over: said on the day it happened (or the trip closed), then the card clears
  const on = (at: string | null | undefined) => !!at && businessDateOf(at) === today;
  return cash.handedOver && (on(trip.closedAt) || on(cash.handover?.receivedAt)) ? 'settled' : null;
}

/** Earlier trips whose cash or cheques the driver still holds (newest first), besides the trip the card is about. */
export function otherTripsOwing(driverTrips: readonly DriverTripCash[], exceptTripId: string | null): DriverTripCash[] {
  return driverTrips.filter((t) => t.tripId !== exceptTripId && owes(t));
}
