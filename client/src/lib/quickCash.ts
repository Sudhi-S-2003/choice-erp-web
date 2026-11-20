import { round2 } from './calc';

/**
 * The steps the quick-cash buttons round up to: the next ₹100, ₹500 and ₹1,000 above the cash due. Not ₹2,000: RBI
 * withdrew those notes from circulation in 2023, so a customer rarely hands one over.
 */
export const QUICK_CASH_STEPS = [100, 500, 1000] as const;

/**
 * The amounts a cashier is likely to be handed for `due` in cash: the exact amount first, then the next round amount
 * above it for each step, smallest first. A round amount equal to the exact amount, or to one already listed, is left
 * out (₹1,500 due offers ₹1,500 and ₹2,000). Nothing for a due of zero or less.
 *
 * quickCashAmounts(1240) → [1240, 1300, 1500, 2000]
 */
export function quickCashAmounts(due: number, steps: readonly number[] = QUICK_CASH_STEPS): number[] {
  const exact = round2(due);
  if (!Number.isFinite(exact) || exact <= 0) return [];
  const out = [exact];
  for (const step of [...steps].filter((s) => s > 0).sort((a, b) => a - b)) {
    // The epsilon keeps 1200 at 1200 when the division leaves 12.000000000001
    const next = Math.ceil(exact / step - 1e-9) * step;
    if (next > exact && !out.includes(next)) out.push(next);
  }
  return out.sort((a, b) => a - b);
}
