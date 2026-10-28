// Dual-stage credit control (blueprint Module B):
//   Stage 1 — Warn:  overdue bills inside the grace window, or utilisation ≥ the warn %.
//   Stage 2 — Block: projected outstanding above the limit, or a bill overdue past the grace
//                    window. Blocked credit orders wait for a logged supervisor override.
import { round2 } from '../lib/calc';
import type { Customer, CustomerBill, PaymentMode, Settings } from '../types';

export type CreditStage = 'GOOD' | 'WARN' | 'BLOCK';

const DAY_MS = 24 * 60 * 60 * 1000;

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

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ageBills(bills: CustomerBill[], now = new Date()): AgedBill[] {
  // The business day is the local (IST) date, not the UTC one: between 00:00 and 05:30 IST they differ.
  const today = new Date(now.toLocaleDateString('en-CA')).getTime();
  return bills
    .filter((b) => b.pending > 0)
    .map((b) => ({ ...b, overdueDays: Math.max(0, Math.floor((today - new Date(b.dueDate).getTime()) / DAY_MS)) }))
    .sort((a, b) => a.billDate.localeCompare(b.billDate));
}

export function assessCredit(
  customer: Customer,
  allBills: CustomerBill[],
  settings: Settings,
  orderAmount: number,
  paymentMode: PaymentMode | null,
  now = new Date(),
): CreditAssessment {
  const bills = ageBills(
    allBills.filter((b) => b.customerId === customer.id),
    now,
  );
  const applies = paymentMode === 'CREDIT';
  const overdue = bills.filter((b) => b.overdueDays > 0);
  const overdueAmount = round2(overdue.reduce((s, b) => s + b.pending, 0));
  const oldest = overdue.reduce<AgedBill | null>((o, b) => (!o || b.overdueDays > o.overdueDays ? b : o), null);
  const oldestOverdueDays = oldest?.overdueDays ?? 0;
  const projected = round2(customer.currentOutstanding + (applies ? orderAmount : 0));
  const limit = customer.creditLimit;
  const utilisationPct = limit > 0 ? round2((projected / limit) * 100) : projected > 0 ? Infinity : 0;

  const block: string[] = [];
  const warn: string[] = [];
  if (applies && limit <= 0) block.push('No credit facility on this account');
  if (applies && limit > 0 && projected > limit) block.push(`Exceeds credit limit by ${inr(round2(projected - limit))}`);
  if (oldest && oldestOverdueDays > settings.overdueGraceDays) {
    (applies ? block : warn).push(`Bill ${oldest.ref} overdue ${oldestOverdueDays} days (grace ${settings.overdueGraceDays})`);
  } else if (overdueAmount > 0) {
    warn.push(`${inr(overdueAmount)} overdue, oldest ${oldestOverdueDays} day${oldestOverdueDays === 1 ? '' : 's'} past due`);
  }
  if (limit > 0 && utilisationPct >= settings.creditWarnPct && projected <= limit) {
    warn.push(`${Math.round(utilisationPct)}% of credit limit used`);
  }

  return {
    stage: block.length ? 'BLOCK' : warn.length ? 'WARN' : 'GOOD',
    reasons: [...block, ...warn],
    applies,
    limit,
    outstanding: customer.currentOutstanding,
    overdueAmount,
    oldestOverdueDays,
    available: round2(limit - customer.currentOutstanding),
    orderAmount,
    projected,
    availableAfter: round2(limit - projected),
    utilisationPct,
    bills,
  };
}
