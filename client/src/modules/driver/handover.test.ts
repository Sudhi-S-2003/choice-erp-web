import { describe, expect, it } from 'vitest';
import { handoverState, otherTripsOwing } from './handover';
import type { DriverTripCash } from '../../domain/counter';

// `h` o'clock in India on that day (the business zone decides the day, whatever zone runs the tests)
const at = (y: number, m: number, d: number, h = 18) => new Date(Date.UTC(y, m - 1, d, h) - 330 * 60_000).toISOString();
const today = '2026-11-19';

describe('handoverState', () => {
  const trip = { closedAt: at(2026, 11, 17) };
  const cash = (extra: Partial<DriverTripCash>): DriverTripCash => ({
    tripId: 't1', tripNumber: 'TRIP-1', status: 'CLOSED', closedAt: at(2026, 11, 17), cashCollected: 4200, cashHeld: 4200, chequeCount: 0, chequeTotal: 0, handedOver: false, handover: null, ...extra,
  });
  const handover = (receivedAt: string) => ({ id: 'h1', receivedAt, receivedBy: { id: 'u5', fullName: 'Anjali' }, amount: 4200, toCollector: false, billingAt: null });

  it('asks while that trip’s cash or cheques are held, whatever day it closed', () => {
    expect(handoverState(trip, today, cash({}))).toBe('owe');
    expect(handoverState(trip, today, cash({ cashHeld: 0, chequeCount: 1, chequeTotal: 500 }))).toBe('owe');
  });
  it('says handed over on the day it was received, then clears', () => {
    expect(handoverState(trip, today, cash({ cashHeld: 0, handedOver: true, handover: handover(at(2026, 11, 19, 10)) }))).toBe('settled');
    expect(handoverState(trip, today, cash({ cashHeld: 0, handedOver: true, handover: handover(at(2026, 11, 18, 10)) }))).toBeNull();
  });
  it('says it on the day the trip closed too', () => {
    expect(handoverState({ closedAt: at(2026, 11, 19) }, today, cash({ cashHeld: 0, handedOver: true, handover: handover(at(2026, 11, 18, 10)) }))).toBe('settled');
  });
  it('says nothing when the service lists nothing for the trip (no cash or cheque on it)', () => {
    expect(handoverState(trip, today, null)).toBeNull();
  });
  it('finds the earlier trips still owing', () => {
    const list = [cash({ tripId: 't2' }), cash({ tripId: 't1', cashHeld: 0, handedOver: true }), cash({ tripId: 't0', cashHeld: 300 })];
    expect(otherTripsOwing(list, 't2').map((t) => t.tripId)).toEqual(['t0']);
  });
});
