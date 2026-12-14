// The two kinds of credit note (0.2.0 D2-52): with reference (an invoice's lines, with GST) and without reference (a value and a
// reason only, no GST). The form's body for a note without reference never carries a line, an item, a quantity or a rate.
import { describe, expect, it } from 'vitest';
import { CREDIT_NOTE_KIND_LABEL, isWithReference, WITHOUT_REFERENCE_TEXT, withoutReferenceBody } from './creditNotes';

describe('credit notes with and without reference', () => {
  it('names the kind without reference as such, and says it carries no GST', () => {
    expect(CREDIT_NOTE_KIND_LABEL.ON_ACCOUNT).toBe('Without reference');
    expect(WITHOUT_REFERENCE_TEXT).toBe('Credit note (without reference): reduces the balance; no GST');
    expect([isWithReference('GOODS_RETURN'), isWithReference('PRICE_CORRECTION'), isWithReference('ON_ACCOUNT')]).toEqual([true, true, false]);
  });

  it('builds a note without reference from the customer, the amount and the reason, and nothing else', () => {
    const body = withoutReferenceBody({ customerId: 'c1', amount: 750.5, reason: 'SCHEME', note: '' });
    expect(body).toEqual({ kind: 'ON_ACCOUNT', reason: 'SCHEME', note: '', refundCash: false, customerId: 'c1', amount: 750.5 });
    expect(body).not.toHaveProperty('lines');
  });

  it('is not ready until each part is there and the amount is above zero', () => {
    const ok = { customerId: 'c1', amount: 10, reason: 'SCHEME' as const, note: '' };
    expect(withoutReferenceBody({ ...ok, customerId: null })).toBeNull();
    expect(withoutReferenceBody({ ...ok, amount: null })).toBeNull();
    expect(withoutReferenceBody({ ...ok, amount: 0 })).toBeNull();
    expect(withoutReferenceBody({ ...ok, reason: '' })).toBeNull();
  });
});
