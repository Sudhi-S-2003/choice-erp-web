import { round3 } from './calc';

/**
 * A quantity field's value after a stepper tap: one unit up or down (`delta`), never below zero, with no floating-point
 * dust (2.3 + 1 is "3.3", not "3.3000000000000003"). An empty or unreadable field counts as zero, so + starts at 1.
 */
export function stepQuantity(current: string, delta: number): string {
  const now = Number(current);
  const base = current.trim() !== '' && Number.isFinite(now) && now > 0 ? now : 0;
  return String(round3(Math.max(0, base + delta)));
}
