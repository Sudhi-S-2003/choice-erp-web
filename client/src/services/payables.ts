// E (point 18): supplier bills with the 3-way check, supplier payments, the supplier ledger and
// payables ageing — the mirror image of customer collections (services/collections.ts).
//   3-way check: per PO line, PO rate × accepted quantity (from the receiving notes) vs the billed line.
//   Quantity, rate and GST differences are flagged with their value effect; they need purchase's note
//   or the supervisor's acceptance before the bill can be paid.
//   Payments (cash, bank or cheque) are allocated oldest-first or to chosen bills. Cash comes out of the
//   billing counter drawer, so it lowers that day's expected collected cash (counter closing).
import { lineAmounts, orderTotals, round2, round3 } from '../lib/calc';
import type { BillFlag, Database, PurchaseBill, PurchaseBillLine, PurchaseBillStatus, Supplier, SupplierPayMode, SupplierPayment } from '../types';
import { AGE_BUCKETS, ageBucket, allocatePayment, type AgeBucket, type BucketTotal } from './collections';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { addDays, audit, inr, localDate } from './orders';
import { DEMO_ACCESS } from '../data/demoAccess';
import { findGrn, findPo, findSupplier, isInterStateSupplier, requirePurchase } from './purchase';
import { requirePermission } from './roles';
import { noteSchema, parse, purchaseBillSchema, supplierPaymentSchema, type PurchaseBillInput } from './schemas';
import { mintNo } from './numbering';

const DAY_MS = 24 * 60 * 60 * 1000;

export const BILL_STATUS_LABEL: Record<PurchaseBillStatus, string> = {
  OPENING: 'Opening balance',
  MATCHED: 'Matched',
  NOTED: 'Difference noted',
  AWAITING_ACCEPTANCE: 'Awaiting supervisor',
  ACCEPTED: 'Difference accepted',
  CANCELLED: 'Cancelled',
};

export const FLAG_LABEL: Record<BillFlag['kind'], string> = { QTY: 'Quantity', RATE: 'Rate', TAX: 'GST rate', TOTAL: 'Bill total' };
export const PAY_MODE_LABEL: Record<SupplierPayMode, string> = { CASH: 'Cash (from the counter)', BANK: 'Bank transfer', CHEQUE: 'Cheque' };

/** Bills that can be paid: not cancelled and not waiting for the supervisor to accept a difference. */
const PAYABLE: PurchaseBillStatus[] = ['OPENING', 'MATCHED', 'NOTED', 'ACCEPTED'];
export const isPayable = (b: PurchaseBill) => PAYABLE.includes(b.status) && b.pending > 0;
const live = (b: PurchaseBill) => b.status !== 'CANCELLED';

const firstName = (db: Readonly<Database>, id: string | null) => db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id ?? '';

function findBill(db: Readonly<Database>, id: string) {
  const b = db.purchaseBills.find((x) => x.id === id);
  if (!b) throw notFound(`Supplier bill ${id}`);
  return b;
}

// ---------------------------------------------------------------------------
// Supplier bills and the 3-way check
// ---------------------------------------------------------------------------

export interface ExpectedLine {
  poLineId: string;
  poNo: string;
  itemId: string;
  expectedQty: number;
  expectedRate: number;
  expectedGstRate: number;
}

/** What the chosen receiving notes say the supplier may bill: accepted quantity at the PO rate and GST, per PO line. */
export function billExpectation(db: Readonly<Database>, supplierId: string, grnIds: string[]): ExpectedLine[] {
  const out = new Map<string, ExpectedLine>();
  for (const id of new Set(grnIds)) {
    const g = findGrn(db, id);
    if (g.supplierId !== supplierId) throw badRequest('OTHER_SUPPLIER', `${g.grnNo} is from another supplier.`);
    if (g.status !== 'INSPECTED') throw conflict('NOT_INSPECTED', `${g.grnNo} has not been inspected yet; bill it once the godown has checked it.`);
    if (g.billId) throw conflict('ALREADY_BILLED', `${g.grnNo} is already on ${db.purchaseBills.find((b) => b.id === g.billId)?.billRef}.`);
    const po = findPo(db, g.poId);
    for (const l of g.lines) {
      const pl = po.lines.find((x) => x.id === l.poLineId)!;
      const row = out.get(pl.id) ?? { poLineId: pl.id, poNo: po.poNo, itemId: pl.itemId, expectedQty: 0, expectedRate: pl.rate, expectedGstRate: pl.gstRate };
      row.expectedQty = round3(row.expectedQty + (l.acceptedQty ?? 0));
      out.set(pl.id, row);
    }
  }
  const rows = [...out.values()];
  if (!rows.some((r) => r.expectedQty > 0)) throw badRequest('NOTHING_ACCEPTED', 'Nothing was accepted on the chosen receiving notes, so there is nothing to bill.');
  return rows;
}

/**
 * The 3-way check. Each difference is split so the value effects add up to billed − expected:
 * quantity at the PO rate, then rate on the billed quantity, then GST rate on the billed value.
 */
export function checkBill(db: Readonly<Database>, supplier: Supplier, expected: ExpectedLine[], billed: PurchaseBillInput['lines'], supplierTotal?: number) {
  const inter = isInterStateSupplier(db, supplier);
  for (const b of billed) if (!expected.some((e) => e.poLineId === b.poLineId)) throw badRequest('NOT_RECEIVED', 'A billed line is not on the chosen receiving notes.');
  const total = (q: number, r: number, g: number) => lineAmounts(q, r, g, inter).lineTotal;
  const flags: BillFlag[] = [];
  const lines: PurchaseBillLine[] = expected.map((e) => {
    const b = billed.find((x) => x.poLineId === e.poLineId) ?? { qty: 0, rate: e.expectedRate, gstRate: e.expectedGstRate };
    const qty = round3(b.qty);
    const rate = round2(b.rate);
    if (Math.abs(qty - e.expectedQty) > 0.0005) flags.push({ kind: 'QTY', itemId: e.itemId, expected: e.expectedQty, billed: qty, amount: round2(total(qty, e.expectedRate, e.expectedGstRate) - total(e.expectedQty, e.expectedRate, e.expectedGstRate)) });
    if (Math.abs(rate - e.expectedRate) > 0.005) flags.push({ kind: 'RATE', itemId: e.itemId, expected: e.expectedRate, billed: rate, amount: round2(total(qty, rate, e.expectedGstRate) - total(qty, e.expectedRate, e.expectedGstRate)) });
    if (b.gstRate !== e.expectedGstRate) flags.push({ kind: 'TAX', itemId: e.itemId, expected: e.expectedGstRate, billed: b.gstRate, amount: round2(total(qty, rate, b.gstRate) - total(qty, rate, e.expectedGstRate)) });
    return { poLineId: e.poLineId, itemId: e.itemId, qty, rate, gstRate: b.gstRate, ...lineAmounts(qty, rate, b.gstRate, inter), expectedQty: e.expectedQty, expectedRate: e.expectedRate, expectedGstRate: e.expectedGstRate };
  });
  const t = orderTotals(lines);
  const raw = round2(t.subtotal + t.cgstAmount + t.sgstAmount + t.igstAmount);
  const payable = supplierTotal != null ? round2(supplierTotal) : t.grandTotal;
  if (supplierTotal != null && Math.abs(payable - t.grandTotal) > 1) flags.push({ kind: 'TOTAL', itemId: null, expected: t.grandTotal, billed: payable, amount: round2(payable - t.grandTotal) });
  const expectedTotal = Math.round(expected.reduce((s, e) => s + total(e.expectedQty, e.expectedRate, e.expectedGstRate), 0));
  return { lines, isInterState: inter, subtotal: t.subtotal, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount, roundOff: round2(payable - raw), total: payable, expectedTotal, flags };
}

export type BillCheck = ReturnType<typeof checkBill>;

/** GET /api/supplier-bills/check — the 3-way check for the bill being entered (nothing is saved). */
export function previewBill(input: unknown) {
  const body = parse(purchaseBillSchema, input);
  const db = getDb();
  const supplier = findSupplier(db, body.supplierId);
  return checkBill(db, supplier, billExpectation(db, supplier.id, body.grnIds), body.lines, body.supplierTotal);
}

/** Expected lines for the bill form (the receiving notes' accepted quantities at PO rates). */
export const expectedLines = (supplierId: string, grnIds: string[]) => billExpectation(getDb(), supplierId, grnIds);

export const flagText = (db: Readonly<Database>, f: BillFlag) => {
  const name = f.itemId ? db.items.find((i) => i.id === f.itemId)?.name ?? '' : '';
  const v = f.kind === 'RATE' || f.kind === 'TOTAL' ? (n: number) => inr(n) : f.kind === 'TAX' ? (n: number) => `${n}%` : (n: number) => String(n);
  return `${FLAG_LABEL[f.kind]}${name ? ` ${name}` : ''}: expected ${v(f.expected)}, billed ${v(f.billed)} (${f.amount >= 0 ? '+' : '−'}${inr(Math.abs(f.amount))})`;
};

/** POST /api/supplier-bills — the supplier's bill against one or more inspected receiving notes. */
export function enterBill(input: unknown, actorId: string) {
  const body = parse(purchaseBillSchema, input);
  return transact((db) => enterBillInTx(db, body, actorId));
}

/**
 * The bill service itself, inside the caller's transaction (F: a scanned supplier bill goes through it
 * unchanged): duplicate bill numbers refused, the 3-way check, supervisor acceptance of differences.
 */
export function enterBillInTx(db: Database, body: PurchaseBillInput, actorId: string, scanNo?: string) {
  requirePurchase(db, actorId, DEMO_ACCESS.billWork, 'enter supplier bills');
  const supplier = findSupplier(db, body.supplierId);
  const no = body.supplierBillNo.trim();
  const dup = db.purchaseBills.find((b) => b.supplierId === supplier.id && live(b) && b.supplierBillNo.toLowerCase() === no.toLowerCase());
  if (dup) throw conflict('DUPLICATE_BILL', `${supplier.name}'s bill ${no} is already entered as ${dup.billRef}.`);
  if (body.billDate > localDate()) throw badRequest('FUTURE_DATE', 'A supplier bill cannot be dated in the future.');
  const check = checkBill(db, supplier, billExpectation(db, supplier.id, body.grnIds), body.lines, body.supplierTotal);
  if (!check.lines.some((l) => l.qty > 0)) throw badRequest('EMPTY_BILL', 'Enter the billed quantity for at least one line.');
  const note = body.note?.trim() || null;
  const status: PurchaseBillStatus = check.flags.length ? (note ? 'NOTED' : 'AWAITING_ACCEPTANCE') : 'MATCHED';
  const grnIds = [...new Set(body.grnIds)];
  const bill: PurchaseBill = {
    id: uid('pb'),
    billRef: mintNo(db, 'PB'),
    supplierId: supplier.id,
    supplierBillNo: no,
    billDate: body.billDate,
    dueDate: addDays(body.billDate, supplier.paymentTermsDays),
    grnIds,
    lines: check.lines,
    isInterState: check.isInterState,
    subtotal: check.subtotal,
    cgstAmount: check.cgstAmount,
    sgstAmount: check.sgstAmount,
    igstAmount: check.igstAmount,
    roundOff: check.roundOff,
    total: check.total,
    supplierTotal: body.supplierTotal != null ? round2(body.supplierTotal) : null,
    flags: check.flags,
    status,
    differenceNote: check.flags.length ? note : null,
    acceptedBy: null,
    acceptedAt: null,
    acceptedNote: null,
    pending: check.total,
    createdBy: actorId,
    createdAt: nowIso(),
  };
  db.purchaseBills.push(bill);
  for (const id of grnIds) findGrn(db, id).billId = bill.id;
  const tax = round2(bill.cgstAmount + bill.sgstAmount + bill.igstAmount);
  audit(
    db,
    actorId,
    null,
    'BILL_ENTERED',
    `${bill.billRef}: ${supplier.name} bill ${no} of ${bill.billDate}, ${inr(bill.total)} (input ${bill.isInterState ? 'IGST' : 'CGST + SGST'} ${inr(tax)}) against ${grnIds.map((id) => findGrn(db, id).grnNo).join(', ')}; due ${bill.dueDate}; ${
      check.flags.length ? `3-way check: ${check.flags.map((f) => flagText(db, f)).join('; ')}${note ? ` — noted: ${note}` : ' — waiting for supervisor acceptance'}` : 'matches the PO and receipts'
    }${scanNo ? `; read from scanned document ${scanNo}` : ''}`,
    { supplierId: supplier.id, billId: bill.id },
  );
  return bill;
}

/** POST /api/supplier-bills/:id/accept — the supervisor accepts the flagged differences (with a note). */
export function acceptBillDifference(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.billAcceptDifference, 'Only the supervisor accepts bill differences.');
    const bill = findBill(db, id);
    if (bill.status !== 'AWAITING_ACCEPTANCE' && bill.status !== 'NOTED') throw conflict('INVALID_STATE', `${bill.billRef} has no differences waiting for acceptance.`);
    Object.assign(bill, { status: 'ACCEPTED', acceptedBy: actorId, acceptedAt: nowIso(), acceptedNote: body.note.trim() });
    audit(db, actorId, null, 'BILL_DIFFERENCE_ACCEPTED', `${bill.billRef} (${findSupplier(db, bill.supplierId).name} ${bill.supplierBillNo}): ${bill.flags.map((f) => flagText(db, f)).join('; ')} accepted — ${bill.acceptedNote}`, {
      supplierId: bill.supplierId,
      billId: bill.id,
    });
    return bill;
  });
}

/** POST /api/supplier-bills/:id/cancel — an unpaid bill entered by mistake; its receiving notes can be billed again. */
export function cancelBill(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.billWork, 'cancel supplier bills');
    const bill = findBill(db, id);
    if (bill.status === 'OPENING' || bill.status === 'CANCELLED') throw conflict('INVALID_STATE', `${bill.billRef} cannot be cancelled.`);
    if (bill.pending !== bill.total) throw conflict('PAID', `${bill.billRef} already has payments against it.`);
    bill.status = 'CANCELLED';
    bill.pending = 0;
    for (const g of db.goodsReceipts.filter((x) => x.billId === bill.id)) g.billId = null;
    audit(db, actorId, null, 'BILL_CANCELLED', `${bill.billRef} (${bill.supplierBillNo}, ${inr(bill.total)}) cancelled: ${body.note.trim()}`, { supplierId: bill.supplierId, billId: bill.id });
    return bill;
  });
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

/** POST /api/supplier-payments — full or part payment, allocated oldest-first or to the bills chosen. */
export function recordSupplierPayment(input: unknown, actorId: string) {
  const body = parse(supplierPaymentSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.supplierPay, 'pay suppliers');
    const supplier = findSupplier(db, body.supplierId);
    if (body.allocation === 'SELECTED' && body.billIds.length === 0) throw badRequest('NO_BILLS', 'Select at least one bill to pay.');
    if (body.allocation === 'SELECTED') {
      const held = db.purchaseBills.find((b) => body.billIds.includes(b.id) && b.status === 'AWAITING_ACCEPTANCE');
      if (held) throw conflict('NEEDS_ACCEPTANCE', `${held.billRef} has differences waiting for the supervisor; it cannot be paid yet.`);
    }
    const fromCounter = body.mode === 'CASH';
    if (fromCounter && db.counterClosings.some((c) => c.date === localDate()))
      throw conflict('COUNTER_CLOSED', "Today's counter is already closed; pay this supplier by bank or cheque, or tomorrow from the counter.");
    const open = db.purchaseBills.filter((b) => b.supplierId === supplier.id && isPayable(b)).map((b) => ({ id: b.id, ref: b.billRef, billDate: b.billDate, pending: b.pending }));
    const allocations = allocatePayment(open, body.amount, body.allocation === 'SELECTED' ? body.billIds : undefined, 'Advance payments to suppliers are not supported yet.');
    for (const a of allocations) {
      const bill = findBill(db, a.billId);
      bill.pending = round2(bill.pending - a.amount);
    }
    const payment: SupplierPayment = {
      id: uid('pay'),
      voucherNo: mintNo(db, 'PAY'),
      supplierId: supplier.id,
      mode: body.mode,
      amount: round2(body.amount),
      reference: body.mode === 'CASH' ? null : body.reference?.trim() || null,
      bankName: body.mode === 'CHEQUE' ? body.bankName?.trim() || null : null,
      chequeDate: body.mode === 'CHEQUE' ? body.chequeDate ?? localDate() : null,
      fromCounter,
      allocations,
      note: body.note?.trim() || null,
      createdBy: actorId,
      createdAt: nowIso(),
    };
    db.supplierPayments.push(payment);
    const how = payment.mode === 'CASH' ? 'cash from the billing counter (lowers the counter’s expected cash)' : payment.mode === 'CHEQUE' ? `cheque ${payment.reference}${payment.bankName ? ` on ${payment.bankName}` : ''}` : `bank transfer ${payment.reference}`;
    audit(
      db,
      actorId,
      null,
      'SUPPLIER_PAYMENT',
      `${payment.voucherNo}: ${inr(payment.amount)} to ${supplier.name} by ${how} against ${allocations.map((a) => `${a.ref} ${inr(a.amount)}`).join(', ')}`,
      { supplierId: supplier.id, paymentId: payment.id },
    );
    return payment;
  });
}

// ---------------------------------------------------------------------------
// Ledger, ageing, read models
// ---------------------------------------------------------------------------

export interface AgedPayable extends PurchaseBill {
  overdueDays: number;
  bucket: AgeBucket;
}

/** Open bills with days past their due date (0 when not yet due), oldest first. */
export function agePayables(bills: PurchaseBill[], now = new Date()): AgedPayable[] {
  const today = new Date(now.toLocaleDateString('en-CA')).getTime(); // the local business day, as for customer bills
  return bills
    .filter((b) => live(b) && b.pending > 0)
    .map((b) => {
      const overdueDays = Math.max(0, Math.floor((today - new Date(b.dueDate).getTime()) / DAY_MS));
      return { ...b, overdueDays, bucket: ageBucket(overdueDays) };
    })
    .sort((a, b) => a.billDate.localeCompare(b.billDate) || a.billRef.localeCompare(b.billRef));
}

export function payableBuckets(bills: AgedPayable[]): BucketTotal[] {
  return AGE_BUCKETS.map(({ key, label }) => {
    const inBucket = bills.filter((b) => b.bucket === key);
    return { key, label, amount: round2(inBucket.reduce((s, b) => s + b.pending, 0)), bills: inBucket.length };
  });
}

export interface SupplierLedgerEntry {
  id: string;
  date: string;
  kind: 'OPENING' | 'BILL' | 'PAYMENT';
  ref: string;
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

/** Running supplier ledger: opening balance and bills (Cr), payments (Dr). Closes at the open bills' total. */
export function buildSupplierLedger(db: Readonly<Database>, supplierId: string, now = new Date()) {
  const supplier = findSupplier(db, supplierId);
  const bills = db.purchaseBills.filter((b) => b.supplierId === supplierId && live(b));
  const rows: Omit<SupplierLedgerEntry, 'balance'>[] = [
    ...bills.map((b) => ({
      id: b.id,
      date: b.billDate,
      kind: (b.status === 'OPENING' ? 'OPENING' : 'BILL') as SupplierLedgerEntry['kind'],
      ref: b.billRef,
      detail: b.status === 'OPENING' ? 'Opening balance (carried from Tally)' : `Bill ${b.supplierBillNo} · due ${b.dueDate}${b.flags.length ? ` · ${BILL_STATUS_LABEL[b.status].toLowerCase()}` : ''}`,
      credit: b.total,
      debit: 0,
      billId: b.id,
      paymentId: null,
    })),
    ...db.supplierPayments
      .filter((p) => p.supplierId === supplierId)
      .map((p) => ({
        id: p.id,
        date: p.createdAt,
        kind: 'PAYMENT' as const,
        ref: p.voucherNo,
        detail: `${PAY_MODE_LABEL[p.mode]}${p.reference ? ` ${p.reference}` : ''} · against ${p.allocations.map((a) => a.ref).join(', ')}`,
        credit: 0,
        debit: p.amount,
        billId: null,
        paymentId: p.id,
      })),
  ];
  // Bill dates are business days; payments are timestamps, compared by their local business day.
  const day = (d: string) => (d.length === 10 ? d : localDate(new Date(d)));
  rows.sort((a, b) => day(a.date).localeCompare(day(b.date)) || b.credit - a.credit || a.date.localeCompare(b.date));
  let balance = 0;
  const entries: SupplierLedgerEntry[] = rows.map((r) => {
    balance = round2(balance + r.credit - r.debit);
    return { ...r, balance };
  });
  const openBills = agePayables(bills, now);
  return { supplier: toSupplierView(db, supplier, now), entries, closingBalance: balance, openBills, buckets: payableBuckets(openBills) };
}

export const supplierLedger = (supplierId: string) => buildSupplierLedger(getDb(), supplierId);

export function toSupplierView(db: Readonly<Database>, s: Supplier, now = new Date()) {
  const open = agePayables(db.purchaseBills.filter((b) => b.supplierId === s.id), now);
  const overdue = open.filter((b) => b.overdueDays > 0);
  const lastPayment = db.supplierPayments.filter((p) => p.supplierId === s.id).reduce<string | null>((m, p) => (!m || p.createdAt > m ? p.createdAt : m), null);
  return {
    ...s,
    interState: isInterStateSupplier(db, s),
    outstanding: round2(open.reduce((x, b) => x + b.pending, 0)),
    overdue: round2(overdue.reduce((x, b) => x + b.pending, 0)),
    oldestOverdueDays: overdue.reduce((m, b) => Math.max(m, b.overdueDays), 0),
    openBills: open.length,
    awaitingAcceptance: open.filter((b) => b.status === 'AWAITING_ACCEPTANCE').length,
    nextDue: open.filter((b) => b.overdueDays === 0).reduce<string | null>((m, b) => (!m || b.dueDate < m ? b.dueDate : m), null),
    lastPaymentAt: lastPayment,
    openPos: db.purchaseOrders.filter((p) => p.supplierId === s.id && !['RECEIVED', 'CLOSED', 'CANCELLED'].includes(p.status)).length,
  };
}
export type SupplierView = ReturnType<typeof toSupplierView>;

/** Payables per supplier (snapshot), most overdue first: the payables ageing. */
export function payables(db: Readonly<Database>, now = new Date()) {
  return db.suppliers
    .map((s) => ({ supplier: toSupplierView(db, s, now), buckets: payableBuckets(agePayables(db.purchaseBills.filter((b) => b.supplierId === s.id), now)) }))
    .sort((a, b) => b.supplier.overdue - a.supplier.overdue || b.supplier.outstanding - a.supplier.outstanding);
}

/** Dashboard figures: payables total and overdue. */
export function payablesSummary(db: Readonly<Database>, now = new Date()) {
  const open = agePayables(db.purchaseBills, now);
  const overdue = open.filter((b) => b.overdueDays > 0);
  return {
    total: round2(open.reduce((s, b) => s + b.pending, 0)),
    overdue: round2(overdue.reduce((s, b) => s + b.pending, 0)),
    overdueSuppliers: new Set(overdue.map((b) => b.supplierId)).size,
    buckets: payableBuckets(open),
  };
}

export function toBillView(db: Readonly<Database>, b: PurchaseBill) {
  return {
    ...b,
    supplier: findSupplier(db, b.supplierId),
    grns: b.grnIds.map((id) => {
      const g = findGrn(db, id);
      return { id: g.id, grnNo: g.grnNo, poNo: findPo(db, g.poId).poNo, poId: g.poId, supplierDocNo: g.supplierDocNo };
    }),
    lines: b.lines.map((l) => ({ ...l, item: db.items.find((i) => i.id === l.itemId)! })),
    flagTexts: b.flags.map((f) => flagText(db, f)),
    payable: isPayable(b),
    payments: db.supplierPayments.filter((p) => p.allocations.some((a) => a.billId === b.id)).map((p) => ({ id: p.id, voucherNo: p.voucherNo, amount: p.allocations.find((a) => a.billId === b.id)!.amount, createdAt: p.createdAt })),
    createdByUser: db.users.find((u) => u.id === b.createdBy) ?? null,
    acceptedByUser: db.users.find((u) => u.id === b.acceptedBy) ?? null,
  };
}
export type BillView = ReturnType<typeof toBillView>;

export function toPaymentView(db: Readonly<Database>, p: SupplierPayment) {
  return {
    ...p,
    supplier: findSupplier(db, p.supplierId),
    company: db.companies.find((c) => c.code === db.settings.invoicingCompanyCode)!,
    allocations: p.allocations.map((a) => {
      const b = db.purchaseBills.find((x) => x.id === a.billId);
      return { ...a, supplierBillNo: b?.supplierBillNo ?? '', billDate: b?.billDate ?? '' };
    }),
    paidBy: firstName(db, p.createdBy),
  };
}
export type PaymentView = ReturnType<typeof toPaymentView>;

const newest = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

export const listSupplierViews = () => {
  const db = getDb();
  return db.suppliers.map((s) => toSupplierView(db, s)).sort((a, b) => a.code.localeCompare(b.code));
};
export const listBills = () => {
  const db = getDb();
  return db.purchaseBills.filter((b) => b.status !== 'OPENING').sort(newest).map((b) => toBillView(db, b));
};
export const getBill = (id: string) => toBillView(getDb(), findBill(getDb(), id));
export const listPayments = () => {
  const db = getDb();
  return [...db.supplierPayments].sort(newest).map((p) => toPaymentView(db, p));
};
/** Inspected receiving notes not billed yet, with something accepted (the bill form's choices). */
export const unbilledGrns = (supplierId: string) => {
  const db = getDb();
  return db.goodsReceipts
    .filter((g) => g.supplierId === supplierId && g.status === 'INSPECTED' && !g.billId && g.lines.some((l) => (l.acceptedQty ?? 0) > 0))
    .map((g) => ({ id: g.id, grnNo: g.grnNo, poNo: findPo(db, g.poId).poNo, supplierDocNo: g.supplierDocNo, supplierDocDate: g.supplierDocDate, inspectedAt: g.inspectedAt }));
};
