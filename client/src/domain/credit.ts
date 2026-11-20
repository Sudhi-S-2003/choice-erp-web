// Credit standing types (blueprint Module B): the stage, the aged bills behind it and the assessment the screens
// show. The assessment itself is computed by the API; these are its shapes.
//   Stage 1 — Warn:  overdue bills inside the grace window, or utilisation ≥ the warn %.
//   Stage 2 — Block: projected outstanding above the limit, or a bill overdue past the grace
//                    window. Blocked credit orders wait for a logged supervisor override.
import type { CustomerBill } from '../types';

export type CreditStage = 'GOOD' | 'WARN' | 'BLOCK';

export interface AgedBill extends CustomerBill {
  /** Days past the due date (0 when not yet due). */
  overdueDays: number;
}

export interface CreditAssessment {
  stage: CreditStage;
  reasons: string[];
  /** False for cash/UPI-on-delivery orders: they never add to the ledger, so never block. */
  applies: boolean;
  limit: number;
  outstanding: number;
  overdueAmount: number;
  oldestOverdueDays: number;
  available: number;
  orderAmount: number;
  projected: number;
  availableAfter: number;
  utilisationPct: number;
  bills: AgedBill[];
}
