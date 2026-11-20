import { describe, expect, it } from 'vitest';
import { quickCashAmounts } from './quickCash';

describe('quickCashAmounts', () => {
  it('offers the exact amount, then the next ₹100, ₹500 and ₹1,000 above it', () => {
    expect(quickCashAmounts(1240)).toEqual([1240, 1300, 1500, 2000]);
    expect(quickCashAmounts(60)).toEqual([60, 100, 500, 1000]);
    expect(quickCashAmounts(2150)).toEqual([2150, 2200, 2500, 3000]);
  });

  it('keeps paise in the exact amount and rounds up past them', () => {
    expect(quickCashAmounts(1240.5)).toEqual([1240.5, 1300, 1500, 2000]);
    expect(quickCashAmounts(99.99)).toEqual([99.99, 100, 500, 1000]);
    expect(quickCashAmounts(0.1 + 0.2)).toEqual([0.3, 100, 500, 1000]);
  });

  it('leaves out a round amount equal to the exact amount or to one already listed', () => {
    expect(quickCashAmounts(1500)).toEqual([1500, 2000]);
    expect(quickCashAmounts(1200)).toEqual([1200, 1500, 2000]);
    expect(quickCashAmounts(1900)).toEqual([1900, 2000]);
    expect(quickCashAmounts(2000)).toEqual([2000]);
    expect(quickCashAmounts(400)).toEqual([400, 500, 1000]);
  });

  it('is not thrown off by floating-point sums that land on a round amount', () => {
    // 0.1 * 12000 = 1200.0000000000002 in floating point
    expect(quickCashAmounts(0.1 * 12000)).toEqual([1200, 1500, 2000]);
  });

  it('offers nothing when no cash is due', () => {
    expect(quickCashAmounts(0)).toEqual([]);
    expect(quickCashAmounts(-50)).toEqual([]);
    expect(quickCashAmounts(Number.NaN)).toEqual([]);
  });

  it('takes other steps, in any order', () => {
    expect(quickCashAmounts(730, [500, 50])).toEqual([730, 750, 1000]);
    expect(quickCashAmounts(730, [])).toEqual([730]);
  });
});
