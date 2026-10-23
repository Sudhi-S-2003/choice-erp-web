// Notes and coins at the counter (Module H). Pure helpers shared by the counter service and the demo
// history (which cannot import services without a cycle through the store).
import { round2 } from './calc';

/** Notes and coins counted at the counter, ₹500 down to ₹1. */
export const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

export function countCash(denominations: Record<string, number>) {
  return round2(Object.entries(denominations).reduce((s, [face, n]) => s + Number(face) * n, 0));
}

/**
 * C2: a usual make-up of the change float — half in ₹100, a quarter in ₹50, the rest in ₹20 and ₹10
 * (₹4,000 = 20 × ₹100 + 20 × ₹50 + 25 × ₹20 + 50 × ₹10); any remainder in the largest notes that fit.
 */
export function floatBreakdown(amount: number): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.round(amount);
  for (const [face, share] of [[100, 0.5], [50, 0.25], [20, 0.125], [10, 0.125]] as const) {
    const n = Math.floor((amount * share) / face);
    if (n > 0) out[face] = n;
    left -= n * face;
  }
  for (const face of DENOMINATIONS) {
    const n = Math.floor(left / face);
    if (n > 0) out[face] = (out[face] ?? 0) + n;
    left -= n * face;
  }
  return out;
}

/** "₹100 × 20, ₹50 × 20, …", largest note first. */
export const denominationText = (d: Record<string, number>) =>
  Object.entries(d)
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([face, n]) => `₹${face} × ${n}`)
    .join(', ');
