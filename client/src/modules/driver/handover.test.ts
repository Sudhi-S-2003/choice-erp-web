import { describe, expect, it } from 'vitest';
import { driverTripCash, handoverState, otherTripsOwing } from './handover';
import type { DriverTripCash } from '../../domain/counter';

// `h` o'clock in India on that day (the business zone decides the day, whatever zone runs the tests)
const at = (y: number, m: number, d: number, h = 18) => new Date(Date.UTC(y, m - 1, d, h) - 330 * 60_000).toISOString();
const today = '2026-11-19';
const cheque = { receiptId: '', receiptNo: '', orderId: 'o1', invoiceNo: null, customer: 'Hotel', number: '123456', bankName: 'Federal Bank', chequeDate: '2026-11-19', amount: 500, photoUrl: '' };

describe('handoverState', () => {
  it('asks for the cash while the driver still holds some', () => {
    expect(handoverState({ cashCollected: 4200, cheques: [], closedAt: at(2026, 11, 17) }, 4200, today)).toBe('owe');
  });
  it('says it is handed over once nothing is held, on the day the trip closed', () => {
    expect(handoverState({ cashCollected: 4200, cheques: [], closedAt: at(2026, 11, 19) }, 0, today)).toBe('settled');
  });
  it('says nothing about an older trip whose cash is handed over', () => {
    expect(handoverState({ cashCollected: 4200, cheques: [], closedAt: at(2026, 11, 17) }, 0, today)).toBeNull();
  });
  it('keeps the reminder only on the closing day when the held cash is not known', () => {
    expect(handoverState({ cashCollected: 4200, cheques: [], closedAt: at(2026, 11, 19) }, null, today)).toBe('owe');
    expect(handoverState({ cashCollected: 4200, cheques: [], closedAt: at(2026, 11, 18) }, undefined, today)).toBeNull();
  });
  it('reminds of cheques on the closing day only, and says nothing for a trip with no collection', () => {
    expect(handoverState({ cashCollected: 0, cheques: [cheque], closedAt: at(2026, 11, 19) }, 0, today)).toBe('owe');
    expect(handoverState({ cashCollected: 0, cheques: [cheque], closedAt: at(2026, 11, 18) }, 0, today)).toBeNull();
    expect(handoverState({ cashCollected: 0, cheques: [], closedAt: at(2026, 11, 19) }, 0, today)).toBeNull();
  });
});

describe('handoverState with the trip’s own handover', () => {
  const trip = { cashCollected: 4200, cheques: [], closedAt: at(2026, 11, 17) };
  const cash = (extra: Partial<DriverTripCash>): DriverTripCash => ({
    tripId: 't1', tripNumber: 'TRIP-1', status: 'CLOSED', closedAt: at(2026, 11, 17), cashCollected: 4200, cashHeld: 4200, chequeCount: 0, chequeTotal: 0, handedOver: false, handover: null, ...extra,
  });
  const handover = (receivedAt: string) => ({ id: 'h1', receivedAt, receivedBy: { id: 'u5', fullName: 'Anjali' }, amount: 4200, toCollector: false, billingAt: null });

  it('asks while that trip’s cash or cheques are held, whatever day it closed', () => {
    expect(handoverState(trip, 0, today, cash({}))).toBe('owe');
    expect(handoverState(trip, 0, today, cash({ cashHeld: 0, chequeCount: 1, chequeTotal: 500 }))).toBe('owe');
  });
  it('says handed over on the day it was received, then clears', () => {
    expect(handoverState(trip, 0, today, cash({ cashHeld: 0, handedOver: true, handover: handover(at(2026, 11, 19, 10)) }))).toBe('settled');
    expect(handoverState(trip, 0, today, cash({ cashHeld: 0, handedOver: true, handover: handover(at(2026, 11, 18, 10)) }))).toBeNull();
  });
  it('says nothing when the service lists nothing for the trip (no cash or cheque on it)', () => {
    expect(handoverState(trip, 4200, today, null)).toBeNull();
  });
  it('finds the trip’s own entry, and the earlier trips still owing', () => {
    const list = [cash({ tripId: 't2' }), cash({ tripId: 't1', cashHeld: 0, handedOver: true }), cash({ tripId: 't0', cashHeld: 300 })];
    expect(driverTripCash(list, 't1')?.handedOver).toBe(true);
    expect(driverTripCash(list, 't9')).toBeNull();
    expect(driverTripCash(null, 't1')).toBeUndefined();
    expect(otherTripsOwing(list, 't2').map((t) => t.tripId)).toEqual(['t0']);
    expect(otherTripsOwing(null, 't2')).toEqual([]);
  });
});
