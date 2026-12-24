// D2-50: the reviews before the office cash, counter and trip posts show the figures that matter, and say whether the post
// goes to Tally (cashReviews.ts).
import { describe, expect, it } from 'vitest';
import type { OrderView } from '../../domain/views';
import { addStopReview, cashToMdReview, contraReview, counterCloseReview, counterOpenReview, handoverReview, pettyReview, reverseVoucherReview, tripReleaseReview } from './cashReviews';

const fig = (r: { figures?: readonly { label: string; value: unknown }[] }) => Object.fromEntries((r.figures ?? []).map((f) => [f.label, f.value]));

describe('office cash reviews', () => {
  it('cash to the MD: the amount and what office cash holds after, to Tally', () => {
    const r = cashToMdReview({ amount: 5000, balance: 12000, note: ' weekly ' });
    expect(fig(r)).toEqual({ Amount: '₹5,000.00', 'Office cash after': '₹7,000.00', Note: 'weekly' });
    expect(r.tally).toBeUndefined();
    expect(r.confirmLabel).toBe('Record cash to the MD');
  });
  it('contra: the kind, the banks either side and the amount', () => {
    expect(fig(contraReview({ kind: 'Cash to bank', amount: 2500, from: null, to: 'SBI Kannur' }))).toEqual({ Kind: 'Cash to bank', From: 'Office cash', To: 'SBI Kannur', Amount: '₹2,500.00' });
  });
  it('petty cash above the limit only waits for the supervisor: nothing goes to Tally yet', () => {
    const paid = pettyReview({ head: 'Tea', paidTo: 'Ravi', amount: 300, aboveLimit: false });
    expect(paid.tally).toBe(true);
    expect(paid.party).toBe('Ravi');
    const waits = pettyReview({ head: 'Repairs', paidTo: 'Ravi', amount: 9000, aboveLimit: true });
    expect(waits.tally).toBe(false);
    expect(waits.confirmLabel).toBe('Send to the supervisor');
  });
  it('the reversal names the voucher and its amount for the reason prompt', () => {
    expect(reverseVoucherReview({ voucherNo: 'CMD-0007', amount: 1500, what: 'Cash to the MD' })).toEqual({ document: 'Voucher CMD-0007', party: 'Cash to the MD', figures: [{ label: 'Amount', value: '₹1,500.00' }] });
  });
});

describe('counter reviews stay in the ERP', () => {
  it('opening shows the float; closing the expected, the counted and the shortage', () => {
    expect(counterOpenReview({ counterId: 'C1', float: 4000 }).tally).toBe(false);
    const c = counterCloseReview({ counterId: 'C1', float: 4000, expected: 10000, counted: 9900, variance: -100 });
    expect(fig(c)).toMatchObject({ Expected: '₹10,000.00', 'Counted, to office cash': '₹9,900.00', Shortage: '₹100.00' });
    expect(c.tally).toBe(false);
    expect(c.title).toBe('Close the counter for today?');
    expect(counterCloseReview({ counterId: 'C1', float: 4000, expected: 765, counted: 765, variance: 0, day: '23 Dec 2026' }).title).toBe('Close the counter for 23 Dec 2026?');
    expect(counterOpenReview({ counterId: 'C1', float: 4000, day: '23 Dec 2026' }).title).toBe('Open the counter for 23 Dec 2026?');
  });
  it('a handover short of what was collected says by how much, with the cheques', () => {
    const h = handoverReview({ tripNumber: 'TRP-1', from: 'Manu', expected: 3000, amount: 2900, cheques: 1, chequeTotal: 5000, note: 'Change given' });
    expect(fig(h)).toEqual({ 'Cash received': '₹2,900.00', Short: '₹100.00', '1 cheque': '₹5,000.00', Note: 'Change given' });
  });
});

const order = (o: Partial<OrderView>) =>
  ({ id: o.orderNo, orderNo: 'SO-1', invoiceNo: null, grandTotal: 1000, paymentMode: 'CASH', status: 'LOAD_CHECKED', tripStopPriority: 1, customer: { name: 'ABC', gstin: null }, ...o }) as unknown as OrderView;

describe('trip reviews', () => {
  it('a release counts the new invoices and e-Invoices and totals what it mints; a returned order keeps its invoice', () => {
    const r = tripReleaseReview({
      tripNumber: 'TRP-9',
      routeName: 'Route',
      vehicle: { regNumber: 'KL-13-A-1' },
      driver: { fullName: 'Manu K (Driver)' },
      orders: [
        order({ orderNo: 'SO-1', grandTotal: 1000, customer: { name: 'ABC', gstin: '32ABC' } as OrderView['customer'] }),
        order({ orderNo: 'SO-2', grandTotal: 500, tripStopPriority: 2 }),
        order({ orderNo: 'SO-3', invoiceNo: 'CW/1', grandTotal: 700, tripStopPriority: 3 }),
      ],
    });
    expect(fig(r)).toEqual({ Stops: '3', 'New tax invoices': '2', 'e-Invoices': '1', 'Invoice total': '₹1,500.00' });
    expect(r.party).toBe('KL-13-A-1 · Manu K');
    expect(r.lines?.[2]).toMatchObject({ label: '3. CW/1 · ABC', detail: expect.stringContaining('Keeps its invoice') });
  });
  it('an added stop is invoiced now, with its freight and reason', () => {
    const r = addStopReview({ tripNumber: 'TRP-9', order: order({ orderNo: 'SO-4', grandTotal: 800 }), freight: 50, reason: ' Customer called ' });
    expect(fig(r)).toMatchObject({ Invoice: 'Minted now', Value: '₹800.00', Freight: '₹50.00', 'GST on freight (18%)': '₹9.00', Reason: 'Customer called' });
  });
});
