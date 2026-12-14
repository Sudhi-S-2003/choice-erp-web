// Collections & customer ledger (blueprint Module H; Tally "Bill-wise Details"): the ageing buckets, the
// oldest-first allocation of a payment over open bills (customer collections and supplier payments), and the
// ledger and receivables shapes.
import { round2 } from '../lib/calc';
import type { BillAllocation, CustomerBill, OrderStatus } from '../types';
import type { AgedBill } from './credit';
import { badRequest } from './errors';
import { inr } from './orders';
import type { CustomerView } from './views';

export type AgeBucket = 'CURRENT' | 'D0_7' | 'D8_15' | 'D16_30' | 'D30_PLUS';

/** Blueprint Module K collection ageing (7, 15, 30+ days), by days past the due date. */
export const AGE_BUCKETS: { key: AgeBucket; label: string }[] = [
  { key: 'CURRENT', label: 'Not yet due' },
  { key: 'D0_7', label: '0–7 days' },
  { key: 'D8_15', label: '8–15 days' },
  { key: 'D16_30', label: '16–30 days' },
  { key: 'D30_PLUS', label: '30+ days' },
];

export interface BucketTotal {
  key: AgeBucket;
  label: string;
  amount: number;
  bills: number;
}

/**
 * Splits a payment across open bills, oldest bill date first. With `billIds` only those bills are
 * settled (still oldest first, the last one possibly in part). Advances are not modelled yet, so a
 * payment above what the target bills owe is refused.
 */
export function allocatePayment(
  bills: Pick<CustomerBill, 'id' | 'ref' | 'billDate' | 'pending'>[],
  amount: number,
  billIds?: string[],
  /** E: supplier payments reuse the same rule ("Advance payments to suppliers are not supported yet."). */
  advance = 'Advance receipts are not supported yet.',
): BillAllocation[] {
  const pay = round2(amount);
  if (pay <= 0) throw badRequest('NO_AMOUNT', 'Enter the amount received.');
  const targets = bills
    .filter((b) => b.pending > 0 && (!billIds || billIds.includes(b.id)))
    .sort((a, b) => a.billDate.localeCompare(b.billDate) || (a.ref ?? '').localeCompare(b.ref ?? ''));
  if (billIds && targets.length !== billIds.length) throw badRequest('BILL_NOT_OPEN', 'One of the selected bills is not open any more.');
  const owed = round2(targets.reduce((s, b) => s + b.pending, 0));
  if (pay > owed + 0.004) {
    throw badRequest('OVERPAYMENT', `${inr(pay)} is more than the ${inr(owed)} due on ${billIds ? 'the selected bills' : 'open bills'}. ${advance}`);
  }
  const out: BillAllocation[] = [];
  let left = pay;
  for (const b of targets) {
    if (left <= 0) break;
    const take = round2(Math.min(b.pending, left));
    out.push({ billId: b.id, ref: b.ref, amount: take });
    left = round2(left - take);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Ledger & receivables
// ---------------------------------------------------------------------------

export interface LedgerEntry {
  id: string;
  /** ISO timestamp, or YYYY-MM-DD for opening bills. */
  date: string;
  /** A4: a credit note (credit) and its cash refund (debit: the credit went back in cash, so the balance is unchanged). */
  kind: 'OPENING_BILL' | 'INVOICE' | 'RECEIPT' | 'CREDIT_NOTE' | 'CASH_REFUND';
  ref: string | null;
  detail: string;
  debit: number;
  credit: number;
  balance: number;
  orderId: string | null;
  receiptId: string | null;
  creditNoteId?: string;
}

export interface OpenBill extends AgedBill {
  bucket: AgeBucket;
}

/** A credit note with credit left on account (New Ref), to be set against bills. */
export interface LedgerCredit {
  id: string;
  cnNo: string | null;
  issuedAt: string;
  total: number;
  onAccount: number;
}

/** A cash-on-delivery invoice still with the driver: not on account yet. */
export interface AwaitingCollection {
  orderId: string;
  invoiceNo: string | null;
  amount: number;
  status: OrderStatus;
}

/**
 * Running ledger: opening bills and invoices on the debit side, every receipt on the credit side.
 * Cash-on-delivery invoices still with the driver are listed apart — they are not on account —
 * so the closing balance always equals the customer's currentOutstanding.
 */
export interface CustomerLedger {
  customer: CustomerView;
  entries: LedgerEntry[];
  closingBalance: number;
  /** A4: credit notes with credit left on account (New Ref), to be set against bills. */
  credits: LedgerCredit[];
  creditOnAccount: number;
  openBills: OpenBill[];
  buckets: BucketTotal[];
  awaitingCollection: AwaitingCollection[];
}

export interface ReceivableRow {
  customer: CustomerView;
  buckets: BucketTotal[];
  overdueAmount: number;
  oldestOverdueDays: number;
  /** Σ(pending × days past due): weights old money more than new. */
  riskScore: number;
  openBills: number;
  /** A4: credit notes still on account. Outstanding = open bills − this. */
  onAccount: number;
  lastReceiptAt: string | null;
}
