// A rate per unit, selling or purchase, is shown with 2 to 4 decimals (0.1.0). A selling rate (price lists, customer prices, order
// lines, invoices, credit notes) is typed with up to 4. Amounts and MRP keep 2: formatINR (./format.ts) and their own boxes.

export const RATE_DECIMALS = 4;
/** The `step` of a box a selling rate is typed in: any decimals may be typed (rateProblem counts them), and the Up and Down keys move by 1 rupee. */
export const RATE_STEP = 'any';

/**
 * A purchase rate (PO and bill lines, an item's purchase rate) is typed with as many as procurement, inventory and scan take:
 * 4, like a selling rate. The boxes and the words follow this constant.
 */
export const PURCHASE_RATE_DECIMALS = 4;
export const PURCHASE_RATE_STEP = RATE_STEP;

const inrRate = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: RATE_DECIMALS });

/** A rate on screen and in print: 12.5 → "₹12.50", 12.345 → "₹12.345", 123456.7891 → "₹1,23,456.7891". */
export const formatRate = (n: number) => `${n < 0 ? '-' : ''}₹${inrRate.format(Math.abs(n))}`;

/** The same for a column that leaves the ₹ out. */
export const formatRateBare = (n: number) => formatRate(n).replace('₹', '');

/** The same without ₹ or grouping, for a box, a placeholder or a file: 12.5 → "12.50", 123456.7891 → "123456.7891". */
export const rateText = (n: number) => n.toFixed(RATE_DECIMALS).replace(/0{1,2}$/, '');

/** The same rate to the 4th decimal (a billed rate beside the PO's). */
export const sameRate = (a: number, b: number) => Math.abs(a - b) < 0.00005;

/** What is typed, without the ₹, commas and spaces a paste may bring. */
const bare = (raw: string) => raw.replace(/[₹,\s]/g, '');

/** What is wrong with a typed selling rate, in plain words; null when it can be used, or when nothing is typed yet. */
export function rateProblem(raw: string, decimals: number = RATE_DECIMALS): string | null {
  const t = bare(raw);
  if (t === '') return null;
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return 'Enter the rate in rupees, such as 12.50.';
  // Counted on the digits typed, never on the number: no rounding decides it
  return (t.split('.')[1] ?? '').length > decimals ? `A rate has at most ${decimals} decimals.` : null;
}

/** The rate typed, all its decimals kept; null when nothing is typed or it cannot be used (rateProblem says why). */
export const rateOf = (raw: string, decimals: number = RATE_DECIMALS): number | null => (bare(raw) === '' || rateProblem(raw, decimals) ? null : Number(bare(raw)));

/** rateProblem and rateOf for a purchase rate. */
export const purchaseRateProblem = (raw: string) => rateProblem(raw, PURCHASE_RATE_DECIMALS);
export const purchaseRateOf = (raw: string) => rateOf(raw, PURCHASE_RATE_DECIMALS);
