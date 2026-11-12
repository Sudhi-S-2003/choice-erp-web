// Collections & customer ledger (blueprint Module H; Tally "Bill-wise Details"). A payment against
// old bills is allocated oldest-first or to the bills the customer names, issues an RCT receipt and
// lowers each bill's pending and the customer's outstanding — credit standing recomputes from that.
import { round2 } from '../lib/calc';
import type { BillAllocation, CustomerBill, Database, Receipt } from '../types';
import { ageBills, type AgedBill } from './credit';
import { CREDIT_NOTE_KIND_LABEL, creditOnAccount, creditsOnAccount } from './creditNotes';
import { getDb, nowIso, transact, uid } from './db';
import { emailReceipt } from './email';
import { badRequest } from './errors';
import { audit, findCustomer, inr, nextReceiptNo, normalizeTenders } from './orders';
import { collectionSchema, parse } from './schemas';
import { toCustomerView, toReceiptView, type CustomerView } from './views';

export type AgeBucket = 'CURRENT' | 'D0_7' | 'D8_15' | 'D16_30' | 'D30_PLUS';

/** Blueprint Module K collection ageing (7, 15, 30+ days), by days past the due date. */
export const AGE_BUCKETS: { key: AgeBucket; label: string }[] = [
  { key: 'CURRENT', label: 'Not yet due' },
  { key: 'D0_7', label: '0–7 days' },
  { key: 'D8_15', label: '8–15 days' },
  { key: 'D16_30', label: '16–30 days' },
  { key: 'D30_PLUS', label: '30+ days' },
];

export function ageBucket(overdueDays: number): AgeBucket {
  if (overdueDays <= 0) return 'CURRENT';
  if (overdueDays <= 7) return 'D0_7';
  if (overdueDays <= 15) return 'D8_15';
  if (overdueDays <= 30) return 'D16_30';
  return 'D30_PLUS';
}

export interface BucketTotal {
  key: AgeBucket;
  label: string;
  amount: number;
  bills: number;
}

export function ageingBuckets(bills: AgedBill[]): BucketTotal[] {
  return AGE_BUCKETS.map(({ key, label }) => {
    const inBucket = bills.filter((b) => ageBucket(b.overdueDays) === key);
    return { key, label, amount: round2(inBucket.reduce((s, b) => s + b.pending, 0)), bills: inBucket.length };
  });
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
    .sort((a, b) => a.billDate.localeCompare(b.billDate) || a.ref.localeCompare(b.ref));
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

/** POST /api/collections — payment against old bills, split across tender modes. */
export function recordCollection(input: unknown, actorId: string) {
  const body = parse(collectionSchema, input);
  return transact((db) => {
    const customer = findCustomer(db, body.customerId);
    if (body.allocation === 'SELECTED' && body.billIds.length === 0) throw badRequest('NO_BILLS', 'Select at least one bill to settle.');
    const components = normalizeTenders(body.components);
    const amount = round2(components.reduce((s, c) => s + c.amount, 0));
    const cash = round2(components.filter((c) => c.mode === 'CASH').reduce((s, c) => s + c.amount, 0));
    if (body.cashTendered != null && body.cashTendered < cash) throw badRequest('CASH_SHORT', `Notes tendered are less than the ${inr(cash)} cash portion.`);

    const before = toCustomerView(db, customer).standing.stage;
    const open = db.bills.filter((b) => b.customerId === customer.id);
    const allocations = allocatePayment(open, amount, body.allocation === 'SELECTED' ? body.billIds : undefined);
    for (const a of allocations) {
      const bill = db.bills.find((b) => b.id === a.billId)!;
      bill.pending = round2(bill.pending - a.amount);
    }
    customer.currentOutstanding = round2(customer.currentOutstanding - amount);

    const receipt: Receipt = {
      id: uid('rct'),
      receiptNo: nextReceiptNo(db),
      orderId: null,
      customerId: customer.id,
      components,
      total: amount,
      change: body.cashTendered != null ? round2(body.cashTendered - cash) : 0,
      context: 'COLLECTION',
      allocations,
      createdBy: actorId,
      createdAt: nowIso(),
    };
    db.receipts.push(receipt);
    const standing = toCustomerView(db, customer).standing;
    audit(
      db,
      actorId,
      null,
      'COLLECTION',
      `${receipt.receiptNo}: ${inr(amount)} from ${customer.name} against ${allocations.map((a) => `${a.ref} ${inr(a.amount)}`).join(', ')}${
        before !== standing.stage ? `; credit standing ${before} → ${standing.stage}` : ''
      }`,
      { customerId: customer.id, receiptId: receipt.id },
    );
    emailReceipt(db, receipt, actorId);
    return { receipt: toReceiptView(db, receipt), standing, change: receipt.change };
  });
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
  ref: string;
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

const settled = (o: { grandTotal: number; amountReceived: number; creditAmount: number }) => o.amountReceived + o.creditAmount >= o.grandTotal - 0.005;

/**
 * Running ledger: opening bills and invoices on the debit side, every receipt on the credit side.
 * Cash-on-delivery invoices still with the driver are listed apart — they are not on account —
 * so the closing balance always equals the customer's currentOutstanding.
 */
export function buildLedger(db: Database, customerId: string, now = new Date()) {
  const customer = findCustomer(db, customerId);
  const rows: Omit<LedgerEntry, 'balance'>[] = [];
  for (const b of db.bills.filter((x) => x.customerId === customerId && !x.orderId)) {
    rows.push({ id: b.id, date: b.billDate, kind: 'OPENING_BILL', ref: b.ref, detail: 'Opening balance bill (carried from Tally)', debit: b.amount, credit: 0, orderId: null, receiptId: null });
  }
  const invoiced = db.orders.filter((o) => o.customerId === customerId && o.invoiceNo && o.invoicedAt && o.status !== 'CANCELLED');
  for (const o of invoiced.filter(settled)) {
    const how = o.creditAmount >= o.grandTotal - 0.005 ? 'on account' : o.creditAmount > 0 ? `part on account (${inr(o.creditAmount)})` : o.deliveryRequired ? 'paid on delivery' : 'paid at counter';
    rows.push({ id: o.id, date: o.invoicedAt!, kind: 'INVOICE', ref: o.invoiceNo!, detail: `Sales invoice · ${how}`, debit: o.grandTotal, credit: 0, orderId: o.id, receiptId: null });
  }
  for (const r of db.receipts.filter((x) => x.customerId === customerId)) {
    const against = r.allocations.length ? r.allocations.map((a) => a.ref).join(', ') : db.orders.find((o) => o.id === r.orderId)?.invoiceNo ?? '';
    const where = r.context === 'COLLECTION' ? 'Collection' : r.context === 'DELIVERY' ? 'Collected on delivery' : 'Paid at counter';
    rows.push({ id: r.id, date: r.createdAt, kind: 'RECEIPT', ref: r.receiptNo, detail: `${where} · against ${against}`, debit: 0, credit: r.total, orderId: r.orderId, receiptId: r.id });
  }
  for (const n of db.creditNotes.filter((x) => x.customerId === customerId && x.status === 'ISSUED')) {
    const against = [n.invoiceNo ? `against ${n.invoiceNo}` : 'on account', n.onAccount > 0 && n.invoiceNo ? `${inr(n.onAccount)} on account` : ''].filter(Boolean).join(' · ');
    rows.push({ id: n.id, date: n.issuedAt!, kind: 'CREDIT_NOTE', ref: n.cnNo!, detail: `Credit note · ${CREDIT_NOTE_KIND_LABEL[n.kind].toLowerCase()} · ${against}`, debit: 0, credit: n.total, orderId: n.orderId, receiptId: null, creditNoteId: n.id });
    if (n.cashRefunded > 0) rows.push({ id: `${n.id}-refund`, date: n.issuedAt!, kind: 'CASH_REFUND', ref: n.cnNo!, detail: 'Credit paid back in cash', debit: n.cashRefunded, credit: 0, orderId: n.orderId, receiptId: null, creditNoteId: n.id });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || b.debit - a.debit);
  let balance = 0;
  const entries: LedgerEntry[] = rows.map((r) => {
    balance = round2(balance + r.debit - r.credit);
    return { ...r, balance };
  });

  const openBills: OpenBill[] = ageBills(db.bills.filter((b) => b.customerId === customerId), now).map((b) => ({ ...b, bucket: ageBucket(b.overdueDays) }));
  const awaitingCollection = invoiced
    .filter((o) => !settled(o))
    .map((o) => ({ orderId: o.id, invoiceNo: o.invoiceNo!, amount: round2(o.grandTotal - o.amountReceived - o.creditAmount), status: o.status }));

  return {
    customer: toCustomerView(db, customer),
    entries,
    closingBalance: balance,
    /** A4: credit notes with credit left on account (New Ref), to be set against bills. */
    credits: creditsOnAccount(db, customerId).map((n) => ({ id: n.id, cnNo: n.cnNo!, issuedAt: n.issuedAt!, total: n.total, onAccount: n.onAccount })),
    creditOnAccount: creditOnAccount(db, customerId),
    openBills,
    buckets: ageingBuckets(openBills),
    awaitingCollection,
  };
}

export const customerLedger = (customerId: string) => buildLedger(getDb(), customerId);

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

export function receivables(db: Database, now = new Date()): ReceivableRow[] {
  return db.customers
    .map((c) => {
      const bills = ageBills(db.bills.filter((b) => b.customerId === c.id), now);
      const view = toCustomerView(db, c);
      const last = db.receipts.filter((r) => r.customerId === c.id).reduce<string | null>((m, r) => (!m || r.createdAt > m ? r.createdAt : m), null);
      return {
        customer: view,
        buckets: ageingBuckets(bills),
        overdueAmount: view.standing.overdueAmount,
        oldestOverdueDays: view.standing.oldestOverdueDays,
        riskScore: round2(bills.reduce((s, b) => s + b.pending * b.overdueDays, 0)),
        openBills: bills.length,
        onAccount: creditOnAccount(db, c.id),
        lastReceiptAt: last,
      };
    })
    .sort((a, b) => b.customer.currentOutstanding - a.customer.currentOutstanding);
}

export const listReceivables = () => receivables(getDb());
