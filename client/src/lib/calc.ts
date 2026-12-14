// Line & order arithmetic from prd-requirements.md §2 (B.1 Line Calculation Engine), extended
// with IGST for inter-state supplies (blueprint Module D: "CGST, SGST, and IGST based on HSN
// codes and Place of Supply rules").

// A3: Tally rounds the decimal value, so an exact half paisa goes up (175.80 × 2.5% = 4.395 → 4.40). Adding EPSILON
// to the binary value gave 4.39 on 26 of 1,056 sampled CTL invoices; rounding the value to 12 significant digits
// first matches Tally on all of them (the research PoC's verified calc).
export const round2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;
export const round3 = (n: number) => Math.round(Number((n * 1000).toPrecision(12))) / 1000;

export interface LineAmounts {
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export function lineAmounts(quantity: number, unitPrice: number, gstRate: number, interState = false): LineAmounts {
  const taxableAmount = round2(quantity * unitPrice);
  if (interState) {
    const igstAmount = round2((taxableAmount * gstRate) / 100);
    return { taxableAmount, cgstAmount: 0, sgstAmount: 0, igstAmount, lineTotal: round2(taxableAmount + igstAmount) };
  }
  const cgstAmount = round2((taxableAmount * gstRate) / 200);
  const sgstAmount = round2((taxableAmount * gstRate) / 200);
  return { taxableAmount, cgstAmount, sgstAmount, igstAmount: 0, lineTotal: round2(taxableAmount + cgstAmount + sgstAmount) };
}

export interface OrderTotals {
  subtotal: number;
  /** The goods lines' tax only: freight's GST is apart, in FreightGst (0.2.0 piece 9e, D2-52). */
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  /**
   * Freight's taxable value (A3: posted to the company's carriage ledger, CTL CARRIAGE OUTWARDS). Taxed at 18% as a
   * service, SAC 9965, as its own line whatever the goods' rate (the client accountant's decision, D2-52, piece 9e).
   */
  extraCharges: number;
  /** A3: the invoice-level discount, after tax (Tally's Trade Discount / DISCOUNT ALLOWED line). */
  discountAmount: number;
  roundOff: number;
  grandTotal: number;
}

/** Freight's GST rate and SAC (D2-52, piece 9e): the same in order-sales, compliance and tally-sync. */
export const FREIGHT_GST_RATE = 18;
export const FREIGHT_SAC = '9965';

/** Freight's own GST (D2-52, piece 9e): CGST 9% + SGST 9% within the state, IGST 18% across, each rounded as a line is. */
export interface FreightGst {
  freightCgst: number;
  freightSgst: number;
  freightIgst: number;
}

/** A sale's totals: the order's figures and freight's GST, which is inside grandTotal. */
export interface SaleTotals extends OrderTotals, FreightGst {}

/** Freight as a taxed line: 18% (SAC 9965), rounded exactly as lineAmounts rounds a goods line (D2-52, piece 9e). */
export function freightAmounts(freight: number, interState: boolean): LineAmounts {
  return lineAmounts(1, freight, FREIGHT_GST_RATE, interState);
}

/** Freight with its GST: what it adds to an invoice before the round-off. */
export const freightWithGst = (freight: number, interState: boolean) => (freight > 0 ? freightAmounts(freight, interState).lineTotal : 0);

/**
 * Sums line amounts and rounds the payable to the nearest rupee (Tally "ROUNDED OFF"). A3: the discount comes after
 * tax, as Tally books it: GST stays on the full taxable value and the discount is its own negative line before the
 * round-off. Freight is taxed at 18% (D2-52, piece 9e): its GST, split by `interState`, goes into the total before the
 * round-off and is answered apart (freightCgst, freightSgst, freightIgst); cgstAmount and the others stay the goods' tax.
 */
export function orderTotals(lines: LineAmounts[], extraCharges: number, discountAmount: number, interState: boolean): SaleTotals {
  const sum = (f: (l: LineAmounts) => number) => round2(lines.reduce((s, l) => s + f(l), 0));
  const subtotal = sum((l) => l.taxableAmount);
  const cgstAmount = sum((l) => l.cgstAmount);
  const sgstAmount = sum((l) => l.sgstAmount);
  const igstAmount = sum((l) => l.igstAmount);
  const freight = freightAmounts(extraCharges, interState);
  const raw = round2(subtotal + cgstAmount + sgstAmount + igstAmount + freight.lineTotal - discountAmount);
  const grandTotal = Math.round(raw);
  return {
    subtotal,
    cgstAmount,
    sgstAmount,
    igstAmount,
    extraCharges: freight.taxableAmount,
    freightCgst: freight.cgstAmount,
    freightSgst: freight.sgstAmount,
    freightIgst: freight.igstAmount,
    discountAmount: round2(discountAmount),
    roundOff: round2(grandTotal - raw),
    grandTotal,
  };
}
