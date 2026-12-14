import { describe, expect, it } from 'vitest';
import { FREIGHT_GST_RATE, FREIGHT_SAC, freightAmounts, freightWithGst, lineAmounts, orderTotals } from './calc';

// Freight taxed at 18%, SAC 9965, as its own line whatever the goods' rate (D2-52, piece 9e). Every figure below is worked
// out by hand to the paisa with the house rounding: intra CGST = SGST = round2(taxable x rate / 200), inter IGST =
// round2(taxable x rate / 100), the grand total to the rupee.
describe('freight at 18% (D2-52, piece 9e)', () => {
  it('is 18% under SAC 9965', () => {
    expect(FREIGHT_GST_RATE).toBe(18);
    expect(FREIGHT_SAC).toBe('9965');
  });

  it('5% goods plus freight, within the state', () => {
    // 10 x 25.50 = 255.00 at 5%: CGST = SGST = round2(255 x 5 / 200) = round2(6.375) = 6.38
    // 2 x 420 = 840.00 at 5%: CGST = SGST = 21.00
    // freight 350.00 at 18%: CGST = SGST = round2(350 x 18 / 200) = 31.50
    // raw = 1,095.00 + 2 x 27.38 + 350.00 + 63.00 = 1,562.76; grand total 1,563, round-off +0.24
    const t = orderTotals([lineAmounts(10, 25.5, 5, false), lineAmounts(2, 420, 5, false)], 350, 0, false);
    expect(t).toMatchObject({ subtotal: 1095, cgstAmount: 27.38, sgstAmount: 27.38, igstAmount: 0, extraCharges: 350, freightCgst: 31.5, freightSgst: 31.5, freightIgst: 0 });
    expect(t.grandTotal).toBe(1563);
    expect(t.roundOff).toBe(0.24);
  });

  it('0% goods plus freight, within the state: the freight alone is taxed', () => {
    // 50 x 110 = 5,500.00 at 0%; freight 500.00: CGST = SGST = 45.00; raw 6,090.00, round-off 0
    const t = orderTotals([lineAmounts(50, 110, 0, false)], 500, 0, false);
    expect(t).toMatchObject({ subtotal: 5500, cgstAmount: 0, sgstAmount: 0, freightCgst: 45, freightSgst: 45, freightIgst: 0 });
    expect(t.grandTotal).toBe(6090);
    expect(t.roundOff).toBe(0);
  });

  it('inter-state plus freight: IGST at 18% on the freight', () => {
    // 3 x 348.50 = 1,045.50 at 5%: IGST = round2(52.275) = 52.28
    // freight 275.50 at 18%: IGST = round2(49.59) = 49.59
    // raw = 1,045.50 + 52.28 + 275.50 + 49.59 = 1,422.87; grand total 1,423, round-off +0.13
    const t = orderTotals([lineAmounts(3, 348.5, 5, true)], 275.5, 0, true);
    expect(t).toMatchObject({ subtotal: 1045.5, cgstAmount: 0, sgstAmount: 0, igstAmount: 52.28, extraCharges: 275.5, freightCgst: 0, freightSgst: 0, freightIgst: 49.59 });
    expect(t.grandTotal).toBe(1423);
    expect(t.roundOff).toBe(0.13);
  });

  it('rounds the freight split as a line: 9% halves each rounded, 18% across states rounded once', () => {
    // 123.45 x 9% = 11.1105 -> 11.11 each; 123.45 x 18% = 22.221 -> 22.22
    expect(freightAmounts(123.45, false)).toEqual({ taxableAmount: 123.45, cgstAmount: 11.11, sgstAmount: 11.11, igstAmount: 0, lineTotal: 145.67 });
    expect(freightAmounts(123.45, true)).toEqual({ taxableAmount: 123.45, cgstAmount: 0, sgstAmount: 0, igstAmount: 22.22, lineTotal: 145.67 });
    expect(freightWithGst(0, false)).toBe(0);
    expect(freightWithGst(50, false)).toBe(59);
  });

  it('the discount still comes after tax, freight GST included', () => {
    // 100.00 at 5%: 2.50 + 2.50; freight 100.00: 9.00 + 9.00; less 20.00: raw 203.00
    const t = orderTotals([lineAmounts(1, 100, 5, false)], 100, 20, false);
    expect(t.grandTotal).toBe(203);
    expect(t.roundOff).toBe(0);
  });

  it('no freight: the totals are the goods alone', () => {
    const t = orderTotals([lineAmounts(1, 100.49, 0, false)], 0, 0, false);
    expect(t).toMatchObject({ extraCharges: 0, freightCgst: 0, freightSgst: 0, freightIgst: 0, grandTotal: 100, roundOff: -0.49 });
  });
});
