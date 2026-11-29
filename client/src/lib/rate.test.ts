import { describe, expect, it } from 'vitest';
import { formatRate, formatRateBare, rateOf, rateProblem, rateText, sameRate } from './rate';

describe('a selling rate, 2 to 4 decimals', () => {
  it('shows 2 at least and 4 at most, in Indian grouping', () => {
    expect([12, 12.5, 12.34, 12.345, 12.3456, 0.0001].map(formatRate)).toEqual(['₹12.00', '₹12.50', '₹12.34', '₹12.345', '₹12.3456', '₹0.0001']);
    expect(formatRate(123456.7891)).toBe('₹1,23,456.7891');
  });
  it('writes the same without grouping for a box or a file', () => {
    expect([12, 10.1, 12.345, 12.3456, 12.3405, 123456.7].map(rateText)).toEqual(['12.00', '10.10', '12.345', '12.3456', '12.3405', '123456.70']);
  });
  it('takes up to 4 decimals as typed and says what is wrong with a fifth', () => {
    expect(['12', '12.', '.5', '12.3456', '₹1,234.5'].map((x) => rateOf(x))).toEqual([12, 12, 0.5, 12.3456, 1234.5]);
    expect(rateProblem('12.34567')).toBe('A rate has at most 4 decimals.');
    expect(rateProblem('12.00000')).toBe('A rate has at most 4 decimals.');
    expect(rateProblem('1e-7')).toBe('Enter the rate in rupees, such as 12.50.');
    expect(['', '12.34567', '1e-7', '-1'].map((x) => rateOf(x))).toEqual([null, null, null, null]);
    expect(rateProblem('')).toBeNull();
  });
  it('takes fewer decimals where told to, and compares two rates to the 4th decimal', () => {
    expect([rateOf('12.34', 2), rateOf('12.345', 2), rateProblem('12.345', 2)]).toEqual([12.34, null, 'A rate has at most 2 decimals.']);
    expect([sameRate(12.3456, 12.3457), sameRate(0.1 + 0.2, 0.3)]).toEqual([false, true]);
    expect(formatRateBare(1234.5)).toBe('1,234.50');
  });
});
