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
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  /** Freight (A3: posted to the company's carriage ledger, CTL CARRIAGE OUTWARDS). Untaxed, as before. */
  extraCharges: number;
  /** A3: the invoice-level discount, after tax (Tally's Trade Discount / DISCOUNT ALLOWED line). */
  discountAmount: number;
  roundOff: number;
  grandTotal: number;
}

/**
 * Sums line amounts and rounds the payable to the nearest rupee (Tally "ROUNDED OFF"). A3: the discount comes after
 * tax, as Tally books it: GST stays on the full taxable value and the discount is its own negative line before the
 * round-off.
 */
export function orderTotals(lines: LineAmounts[], extraCharges = 0, discountAmount = 0): OrderTotals {
  const sum = (f: (l: LineAmounts) => number) => round2(lines.reduce((s, l) => s + f(l), 0));
  const subtotal = sum((l) => l.taxableAmount);
  const cgstAmount = sum((l) => l.cgstAmount);
  const sgstAmount = sum((l) => l.sgstAmount);
  const igstAmount = sum((l) => l.igstAmount);
  const raw = round2(subtotal + cgstAmount + sgstAmount + igstAmount + extraCharges - discountAmount);
  const grandTotal = Math.round(raw);
  return {
    subtotal, cgstAmount, sgstAmount, igstAmount, extraCharges: round2(extraCharges), discountAmount: round2(discountAmount), roundOff: round2(grandTotal - raw), grandTotal,
  };
}

/** A3: what a discount is measured against: taxable value + GST + freight, before the discount. */
export const grossBeforeDiscount = (t: Pick<OrderTotals, 'subtotal' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'extraCharges'>) =>
  round2(t.subtotal + t.cgstAmount + t.sgstAmount + t.igstAmount + t.extraCharges);

/** HSN-wise tax summary printed under GST invoices. */
export function hsnSummary(lines: { hsnCode: string; gstRate: number; taxableAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number }[]) {
  const map = new Map<string, { hsnCode: string; gstRate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of lines) {
    const key = `${l.hsnCode}|${l.gstRate}`;
    const row = map.get(key) ?? { hsnCode: l.hsnCode, gstRate: l.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    row.taxable = round2(row.taxable + l.taxableAmount);
    row.cgst = round2(row.cgst + l.cgstAmount);
    row.sgst = round2(row.sgst + l.sgstAmount);
    row.igst = round2(row.igst + l.igstAmount);
    map.set(key, row);
  }
  return [...map.values()];
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function belowThousand(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? belowHundred(r) : ''].filter(Boolean).join(' ');
}

/** Indian numbering in words: 1,25,759.50 → "Rupees One Lakh Twenty Five Thousand ... and Fifty Paise Only". */
export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7);
  const lakh = Math.floor((rupees % 1e7) / 1e5);
  const thousand = Math.floor((rupees % 1e5) / 1e3);
  const rest = rupees % 1e3;
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  const words = parts.join(' ') || 'Zero';
  return `Rupees ${words}${paise ? ` and ${belowHundred(paise)} Paise` : ''} Only`;
}
