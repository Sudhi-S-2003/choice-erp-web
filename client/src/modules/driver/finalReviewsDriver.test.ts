// D2-50: the reviews before the driver's and the gate's posts (driverReviews.ts): the modes and amounts collected, the
// readings recorded, and whether it goes to Tally.
import { describe, expect, it } from 'vitest';
import { closeTripReview, deliveryReview, loadSignOffReview, startTripReview } from './driverReviews';

const fig = (r: { figures?: readonly { label: string; value: unknown }[] }) => Object.fromEntries((r.figures ?? []).map((f) => [f.label, f.value]));

describe('driver and gate reviews', () => {
  it('a delivery lists each mode and amount and the total against what was due; a collection goes to Tally', () => {
    const r = deliveryReview({
      invoiceNo: 'CW/12',
      orderNo: 'SO-1',
      customer: 'ABC',
      due: 3000,
      items: 4,
      receiver: 'Chef Rajesh',
      collection: [
        { mode: 'CASH', amount: 1000 },
        { mode: 'CHEQUE', amount: 2000, reference: '123456' },
      ],
    });
    expect(fig(r)).toEqual({ Items: '4', 'Received by': 'Chef Rajesh', Cash: '₹1,000.00', 'Cheque 123456': '₹2,000.00', 'Total collected': '₹3,000.00', Due: '₹3,000.00' });
    expect(r.document).toBe('Invoice CW/12');
    expect(r.tally).toBe(true);
  });
  it('a credit delivery collects nothing and stays in the ERP', () => {
    const r = deliveryReview({ invoiceNo: 'CW/13', orderNo: 'SO-2', customer: 'ABC', due: 0, items: 1, receiver: 'Store', collection: [] });
    expect(r.tally).toBe(false);
    expect(r.confirmLabel).toBe('Mark delivered');
  });
  it('start, close and sign-off record readings in the ERP only', () => {
    expect(fig(startTripReview({ tripNumber: 'TRP-1', regNumber: 'KL-1', odometer: 12000, yard: 'Main', stops: 5 }))).toEqual({ 'Starting odometer': '12,000 km', 'Taken from': 'Main', Stops: '5' });
    const c = closeTripReview({ tripNumber: 'TRP-1', endOdometer: 12080, distance: 80, yard: 'Main', delivered: 5, stops: 5, cash: 2500, upi: 0, cheque: 0, collector: null });
    expect(fig(c)).toMatchObject({ 'This trip': '80 km', 'Cash to hand over': '₹2,500.00', 'Hand to': 'The billing counter' });
    expect(c.tally).toBe(false);
    expect(loadSignOffReview({ tripNumber: 'TRP-1', regNumber: 'KL-1', orders: 3, lines: 12 }).tally).toBe(false);
  });
});
