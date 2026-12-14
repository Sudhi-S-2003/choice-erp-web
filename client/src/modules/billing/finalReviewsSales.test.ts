// D2-50 on the sales desk: what each final post shows in confirmFinal before it goes (modules/billing/finalReviews.ts).
import { describe, expect, it } from 'vitest';
import { collectionReview, counterCompleteReview, counterSaleReview, creditNoteReview, orderSubmitReview, paymentFigures, setOffReview } from './finalReviews';

const value = (r: { figures?: readonly { label: string; value: unknown }[] }, label: string) => r.figures?.find((f) => f.label === label)?.value;

describe('the payment figures', () => {
  it('the total, each mode once (two UPI lines added up), on account and the change to return', () => {
    const figures = paymentFigures(12000, {
      components: [
        { mode: 'CASH', amount: 2000 },
        { mode: 'UPI', amount: 3000, reference: 'u1' },
        { mode: 'UPI', amount: 4000, reference: 'u2' },
      ],
      creditAmount: 3000,
      cashTendered: 2500,
    });
    expect(figures.map((f) => [f.label, f.value])).toEqual([
      ['Total', '₹12,000.00'],
      ['Cash', '₹2,000.00'],
      ['UPI', '₹7,000.00'],
      ['On account', '₹3,000.00'],
      ['Change to return', '₹500.00'],
    ]);
  });
});

describe('the sales desk reviews', () => {
  const payment = { components: [{ mode: 'CASH' as const, amount: 1180 }], creditAmount: 0 };

  it('counter sale: the invoice, the customer, the money and each item with its godown; it goes to Tally', () => {
    const r = counterSaleReview({ customer: 'ABC Food Services', total: 1180, payment, lines: [{ name: 'Basmati rice 25 kg', qty: 2, uom: 'bag', godown: 'Kannur Main' }] });
    expect(r).toMatchObject({ document: 'Counter sale invoice', party: 'ABC Food Services', confirmLabel: 'Finalize sale' });
    expect(r.tally).not.toBe(false);
    expect(value(r, 'Total')).toBe('₹1,180.00');
    expect(r.lines?.[0]).toMatchObject({ label: 'Basmati rice 25 kg', detail: 'Kannur Main' });
  });

  it('counter pickup: names the order and the money', () => {
    const r = counterCompleteReview({ orderNo: 'SO-0042', customer: 'ABC Food Services', total: 1180, payment });
    expect(r).toMatchObject({ document: 'Counter pickup SO-0042', confirmLabel: 'Record payment' });
    expect(value(r, 'Cash')).toBe('₹1,180.00');
  });

  it('old-bill collection: each bill settled with its balance after', () => {
    const r = collectionReview({ customer: 'ABC', total: 1500, payment: { components: [{ mode: 'CASH', amount: 1500 }], creditAmount: 0 }, bills: [{ ref: 'CW/0012', amount: 1000, pending: 1000 }, { ref: 'CW/0013', amount: 500, pending: 2000 }] });
    expect(r.document).toBe('Customer receipt');
    expect(r.lines).toEqual([
      { label: 'CW/0012', value: '₹1,000.00', detail: 'Balance after ₹0.00' },
      { label: 'CW/0013', value: '₹500.00', detail: 'Balance after ₹1,500.00' },
    ]);
  });

  it('set-off: the note and the amount on account', () => {
    const r = setOffReview({ cnNo: 'CN-0007', customer: 'ABC', onAccount: 650 });
    expect(r).toMatchObject({ document: 'Credit note CN-0007', confirmLabel: 'Set against bills' });
    expect(value(r, 'On account, to set off')).toBe('₹650.00');
  });

  it('credit note: issued goes to Tally; one waiting for the supervisor does not yet', () => {
    const issued = creditNoteReview({ kind: 'Credit note, goods returned', customer: 'ABC', invoiceNo: 'CW/0012', total: 590, lineCount: 1, waits: false, refund: false });
    expect(issued).toMatchObject({ confirmLabel: 'Issue credit note' });
    expect(issued.tally).toBe(true);
    expect(value(issued, 'Against invoice')).toBe('CW/0012');
    expect(value(issued, 'Credit note total')).toBe('₹590.00');
    const waits = creditNoteReview({ kind: 'Credit note, on account', total: 9000, lineCount: 2, waits: true, refund: true });
    expect(waits).toMatchObject({ tally: false, confirmLabel: 'Send to the supervisor' });
    expect(value(waits, 'Paid back')).toBeDefined();
    // Without reference (0.2.0 D2-52): no lines, and the review says it carries no GST
    const plain = creditNoteReview({ kind: 'Credit note, without reference', customer: 'ABC', invoiceNo: null, total: 750, lineCount: 0, waits: false, refund: false, withoutReference: true });
    expect(value(plain, 'GST')).toBe('None: it reduces the balance only');
    expect(value(plain, 'Lines')).toBeUndefined();
    expect(value(plain, 'Against invoice')).toBeUndefined();
  });

  it('order submit: to inventory, not Tally; the same review saves a submitted order’s changes', () => {
    const lines = [{ name: 'Sugar 50 kg', qty: 1, uom: 'bag', godown: 'Kannur Main' }];
    const r = orderSubmitReview({ customer: 'ABC', total: 2950, lines, editing: false });
    expect(r).toMatchObject({ document: 'New order', tally: false, confirmLabel: 'Submit to inventory' });
    expect(value(r, 'Total')).toBe('₹2,950.00');
    expect(orderSubmitReview({ orderNo: 'SO-0042', customer: 'ABC', total: 2950, lines, editing: true })).toMatchObject({ document: 'Order SO-0042', confirmLabel: 'Save changes' });
  });
});
