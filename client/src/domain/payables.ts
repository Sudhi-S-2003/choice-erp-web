// E: supplier bills (checked 3 ways: PO, receipt, bill), supplier payments, the supplier ledger and payables
// ageing: the status and payment-mode labels and the shapes the purchase screens read.
import type { BillFlag, Company, PurchaseBill, PurchaseBillLine, PurchaseBillStatus, StockItem, Supplier, SupplierPayMode, SupplierPayment, User } from '../types';
import type { AgeBucket, BucketTotal } from './collections';
import type { CostRule } from '../api/procurement';
import type { TallyRequestFields } from './tallyRequest';

export const BILL_STATUS_LABEL: Record<PurchaseBillStatus, string> = {
  OPENING: 'Opening balance',
  MATCHED: 'Matched',
  NOTED: 'Difference noted',
  AWAITING_ACCEPTANCE: 'Awaiting supervisor',
  ACCEPTED: 'Difference accepted',
  CANCELLED: 'Cancelled',
};

/**
 * A bill brought in from Tally (origin TALLY) has no order or receiving note in the app: nothing to check 3 ways, so its noted
 * "difference" reads as this, and there is no difference to accept (the service refuses it too; 19 Dec 2026, M-10).
 */
export const TALLY_BILL_CHECK_LABEL = 'No order to check';
export const isFromTally = (bill: { origin?: string | null }) => bill.origin === 'TALLY';

export const PAY_MODE_LABEL: Record<SupplierPayMode, string> = { CASH: 'Cash (from the counter)', BANK: 'Bank transfer', CHEQUE: 'Cheque' };
/**
 * A saved payment's mode in words: cash is "from the counter" only when the counter's drawer paid it (fromCounter). A cash payment
 * typed in Tally and brought in was paid from the office cash, and the counter closing never counts it (19 Dec 2026, M-10).
 */
export const payModeText = (p: { mode: SupplierPayMode; fromCounter: boolean }) => (p.mode === 'CASH' && !p.fromCounter ? 'Cash' : PAY_MODE_LABEL[p.mode]);

// ---------------------------------------------------------------------------
// Supplier bills and the 3-way check
// ---------------------------------------------------------------------------

export interface ExpectedLine {
  poLineId: string;
  poNo: string;
  itemId: string;
  /** From the service: the bill screen shows it even when the person may not read the item catalogue. */
  itemName: string;
  expectedQty: number;
  expectedRate: number;
  expectedGstRate: number;
}

/** The 3-way check of a bill being entered: the lines as billed against what was expected, the totals and the flags. */
export interface BillCheck {
  lines: PurchaseBillLine[];
  isInterState: boolean;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  total: number;
  expectedTotal: number;
  flags: BillFlag[];
}

/** An inspected receiving note not billed yet, with something accepted (the bill form's choices). */
export interface UnbilledGrn {
  id: string;
  grnNo: string;
  poNo: string;
  supplierDocNo: string;
  supplierDocDate: string;
  inspectedAt: string | null;
}

// ---------------------------------------------------------------------------
// Ledger, ageing, read models
// ---------------------------------------------------------------------------

export interface AgedPayable extends PurchaseBill {
  overdueDays: number;
  bucket: AgeBucket;
}

export interface SupplierLedgerEntry {
  id: string;
  date: string;
  kind: 'OPENING' | 'BILL' | 'PAYMENT';
  ref: string | null;
  detail: string;
  /** Bill amounts: what we owe goes up. */
  credit: number;
  /** Payments: what we owe goes down. */
  debit: number;
  /** Payable after this entry (Cr). */
  balance: number;
  billId: string | null;
  paymentId: string | null;
}

export interface SupplierView extends Supplier {
  /** 0.1.0 (M4): false for one deactivated: no new purchase order; its bills, payments and ledger go on. */
  active: boolean;
  deactivatedAt: string | null;
  deactivateReason: string | null;
  interState: boolean;
  outstanding: number;
  overdue: number;
  oldestOverdueDays: number;
  openBills: number;
  awaitingAcceptance: number;
  nextDue: string | null;
  lastPaymentAt: string | null;
  openPos: number;
}

/** Running supplier ledger: opening balance and bills (Cr), payments (Dr). Closes at the open bills' total. */
export interface SupplierLedger {
  supplier: SupplierView;
  entries: SupplierLedgerEntry[];
  closingBalance: number;
  openBills: AgedPayable[];
  buckets: BucketTotal[];
}

/** The line fields a payer without the rate permissions does not get: null when the answer left them out. */
export type BillRateField = 'rate' | 'taxableAmount' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'lineTotal' | 'expectedRate';

/**
 * A saved bill's line: the rates and amounts null for a payer who may not see them (the screen shows a dash). S3 A6: how the
 * bill's rate applied to the lot of its receipts (D-B1), and why when not the average; null from a bill entered before 0.1.0.
 * Neither is cost, so every reader of the bill gets them. No PO line (null) on a bill brought in from Tally: it has no order.
 */
export type BillLineView = Omit<PurchaseBillLine, BillRateField | 'poLineId'> & { [K in BillRateField]: number | null } & {
  poLineId: string | null;
  item: StockItem;
  costRule: CostRule | null;
  costRuleReason: string | null;
};

/** A saved bill's difference: its values null for a payer who may not see them (only its kind and item come). */
export type BillFlagView = Omit<BillFlag, 'expected' | 'billed' | 'amount'> & { expected: number | null; billed: number | null; amount: number | null };

/** 0.2.0 piece 13a: with a cancel waiting for Tally (who asked, by name) and the last refusal. */
export interface BillView extends Omit<PurchaseBill, 'lines' | 'flags'>, TallyRequestFields {
  supplier: Supplier;
  grns: { id: string; grnNo: string; poNo: string; poId: string; supplierDocNo: string }[];
  lines: BillLineView[];
  flags: BillFlagView[];
  flagTexts: string[];
  payable: boolean;
  payments: { id: string; voucherNo: string | null; amount: number; createdAt: string; status?: string | null }[];
  createdByUser: User | null;
  acceptedByUser: User | null;
}

/** 0.2.0 piece 13a: with its undo (status ACTIVE or REVERSED, who by name, when, why) and its request waiting for Tally. */
export interface PaymentView extends Omit<SupplierPayment, 'allocations'>, TallyRequestFields {
  status?: string | null;
  reversedAt?: string | null;
  reversedByName?: string | null;
  reverseReason?: string | null;
  supplier: Supplier;
  company: Company;
  allocations: (SupplierPayment['allocations'][number] & { supplierBillNo: string; billDate: string })[];
  paidBy: string;
}
