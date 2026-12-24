// The dashboard says why a figure is what it is (28 Dec 2026): nothing low, nothing near expiry, overdue above receivables.
import { describe, expect, it } from 'vitest';
import { noExpiryNote, nothingLow, overdueSub } from './dashboardWords';

describe('the dashboard’s words', () => {
  it('nothing low is not called good while no item has a level', () => {
    expect(nothingLow(false)).toMatch(/^No item has a reorder level yet/);
    expect(nothingLow(true)).toBe('Every item with a reorder level is above it.');
    expect(nothingLow(null)).toBe('No item is at or below a reorder level.');
  });
  it('batches without an expiry date are named, and nothing is said when every batch has one', () => {
    expect(noExpiryNote(0)).toBe('');
    expect(noExpiryNote(1)).toBe('1 batch in stock has no expiry date, so it is never counted as near expiry.');
    expect(noExpiryNote(42)).toBe('42 batches in stock have no expiry date, so they are never counted as near expiry.');
  });
  it('overdue explains itself only when it is above receivables', () => {
    expect(overdueSub({ overdue: 80, receivables: 100, overdueCustomers: 2 })).toBe('2 customers past due date');
    expect(overdueSub({ overdue: 187, receivables: 100, overdueCustomers: 1 })).toMatch(/^1 customer past due date · ₹87\.00 above receivables/);
  });
});
