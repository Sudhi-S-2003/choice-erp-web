// Sales-order helpers and shapes: the business date, the rupee text the domain messages use, the credit check an
// order submit answers with, and an order's audit entry.
import type { AuditEvent, User } from '../types';
import type { CreditAssessment } from './credit';
import { formatINR } from '../lib/format';

export interface CreditCheck extends Omit<CreditAssessment, 'bills'> {
  previousOutstanding: number;
  newProjectedOutstanding: number;
  creditLimitExceeded: boolean;
  overrideRequired: boolean;
}

/** Local calendar date as YYYY-MM-DD. */
export const localDate = (d = new Date()) => d.toLocaleDateString('en-CA');

/** The one Indian amount format (lib/format.ts), kept under this name for the domain rules' messages: -₹500.00, not ₹-500.00. */
export const inr = (n: number) => formatINR(n);

/** One entry of an order's audit trail, with the person who wrote it. */
export interface OrderAuditEntry extends AuditEvent {
  user: User | null;
}
