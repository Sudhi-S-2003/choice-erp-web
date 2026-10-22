// Targeted reports with CSV export (blueprint Module K): sales register, HSN-wise tax summary,
// collections register, receivables ageing, stock position and damage / quarantine register.
// Each report is a pure function of the store and a business-day range, so its totals are the same
// numbers the MD dashboard shows for the same dates. Columns are plain data (key, label, kind),
// shared by the on-screen table and the CSV, so both always show the same figures.
import { round2, round3 } from '../lib/calc';
import { toCsv, type CsvCell } from '../lib/csv';
import { placeOfSupplyLabel } from '../lib/gstStates';
import type { CustomerType, Database, DamageCategory, DiscrepancyReason, PaymentMode, Receipt, TenderMode, UserRole } from '../types';
import { AGE_BUCKETS, receivables } from './collections';
import { daysToExpiry, expiryState, isInvoiced, type ExpiryState } from './dashboard';
import { getDb } from './db';
import { inr, localDate } from './orders';
import { parse, reportQuerySchema, type ReportQuery } from './schemas';
import { availableQty } from './stock';

export type ReportId = 'SALES' | 'HSN' | 'COLLECTIONS' | 'AGEING' | 'STOCK' | 'DAMAGE';

export const REPORTS: { id: ReportId; title: string; description: string; snapshot: boolean; roles: UserRole[] }[] = [
  { id: 'SALES', title: 'Sales register', description: 'Invoice-wise: taxable value, CGST / SGST / IGST, round-off, total and payment mode.', snapshot: false, roles: ['BILLING', 'ADMIN', 'MANAGEMENT'] },
  { id: 'HSN', title: 'HSN-wise tax summary', description: 'Quantity, taxable value and tax per HSN code and GST rate (GSTR-1 table 12).', snapshot: false, roles: ['BILLING', 'ADMIN', 'MANAGEMENT'] },
  { id: 'COLLECTIONS', title: 'Collections register', description: 'Every receipt, split by mode: counter, on delivery and against old bills.', snapshot: false, roles: ['BILLING', 'ADMIN', 'MANAGEMENT'] },
  { id: 'AGEING', title: 'Receivables ageing', description: 'Open bills per customer by days past due: 0–7, 8–15, 16–30, 30+.', snapshot: true, roles: ['ADMIN', 'MANAGEMENT'] },
  { id: 'STOCK', title: 'Stock position', description: 'Godown × batch: physical, reserved, quarantined, available, expiry and value at cost.', snapshot: true, roles: ['ADMIN', 'MANAGEMENT'] },
  { id: 'DAMAGE', title: 'Damage & quarantine register', description: 'Stock quarantined from the damage logger and from damaged / expired picks, at cost.', snapshot: false, roles: ['ADMIN', 'MANAGEMENT'] },
];

export const reportsFor = (role: UserRole) => REPORTS.filter((r) => r.roles.includes(role));

/** money = ₹ to 2 places; qty = item quantity (3 places at most); int = counts and days. */
export type ColumnKind = 'text' | 'date' | 'money' | 'qty' | 'int' | 'pct';

export interface ReportColumn<R> {
  key: keyof R & string;
  label: string;
  kind?: ColumnKind;
  /** Summed into the totals row. */
  total?: boolean;
  /** Exported but left off the on-screen table to keep it readable. */
  csvOnly?: boolean;
}

export interface ReportSummary {
  label: string;
  value: number;
  kind: 'money' | 'int';
  hint?: string;
}

export interface Report<R = Record<string, unknown>> {
  id: ReportId;
  title: string;
  description: string;
  /** Live position as of now (ageing, stock); the date range does not apply. */
  snapshot: boolean;
  from: string;
  to: string;
  asOf: string;
  columns: ReportColumn<R>[];
  rows: R[];
  totals: Partial<Record<keyof R & string, number>>;
  summary: ReportSummary[];
  notes: string[];
}

const sum = <T>(xs: T[], f: (x: T) => number) => round2(xs.reduce((s, x) => s + f(x), 0));
const dayOf = (iso: string) => localDate(new Date(iso));
const inRange = (iso: string | null | undefined, from: string, to: string) => {
  if (!iso) return false;
  const d = dayOf(iso);
  return d >= from && d <= to;
};
const userName = (db: Database, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : '');
const godownName = (db: Database, id: string) => db.godowns.find((g) => g.id === id)?.name ?? id;

function totalsOf<R>(columns: ReportColumn<R>[], rows: R[]) {
  const out: Partial<Record<keyof R & string, number>> = {};
  for (const c of columns.filter((x) => x.total)) {
    const s = rows.reduce((acc, r) => acc + (Number(r[c.key]) || 0), 0);
    out[c.key] = c.kind === 'qty' ? round3(s) : round2(s);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sales register
// ---------------------------------------------------------------------------

export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  BANK: 'Bank transfer',
  CHEQUE: 'Cheque',
  CREDIT: 'Credit (on account)',
  SPLIT: 'Split',
};

export interface SalesRow {
  date: string;
  invoiceNo: string;
  orderNo: string;
  customer: string;
  customerType: CustomerType;
  gstin: string;
  placeOfSupply: string;
  supply: 'B2B' | 'B2C';
  channel: 'Counter' | 'Delivery';
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  freight: number;
  roundOff: number;
  total: number;
  paymentMode: string;
  orderId: string;
  customerId: string;
}

export const SALES_COLUMNS: ReportColumn<SalesRow>[] = [
  { key: 'date', label: 'Date', kind: 'date' },
  { key: 'invoiceNo', label: 'Invoice no' },
  { key: 'orderNo', label: 'Order no', csvOnly: true },
  { key: 'customer', label: 'Customer' },
  { key: 'customerType', label: 'Customer type', csvOnly: true },
  { key: 'gstin', label: 'GSTIN' },
  { key: 'placeOfSupply', label: 'Place of supply' },
  { key: 'supply', label: 'B2B / B2C', csvOnly: true },
  { key: 'channel', label: 'Sale type', csvOnly: true },
  { key: 'taxable', label: 'Taxable value', kind: 'money', total: true },
  { key: 'cgst', label: 'CGST', kind: 'money', total: true },
  { key: 'sgst', label: 'SGST', kind: 'money', total: true },
  { key: 'igst', label: 'IGST', kind: 'money', total: true },
  { key: 'freight', label: 'Freight', kind: 'money', total: true, csvOnly: true },
  { key: 'roundOff', label: 'Round-off', kind: 'money', total: true },
  { key: 'total', label: 'Invoice total', kind: 'money', total: true },
  { key: 'paymentMode', label: 'Payment mode' },
];

/** Invoices dated in the range (the invoice date, not the order date), oldest first. */
export const invoicesIn = (db: Database, from: string, to: string) =>
  db.orders.filter((o) => isInvoiced(o) && inRange(o.invoicedAt, from, to)).sort((a, b) => a.invoicedAt!.localeCompare(b.invoicedAt!) || a.invoiceNo!.localeCompare(b.invoiceNo!));

export function salesRegister(db: Database, from: string, to: string): SalesRow[] {
  return invoicesIn(db, from, to).map((o) => {
    const c = db.customers.find((x) => x.id === o.customerId)!;
    return {
      date: dayOf(o.invoicedAt!),
      invoiceNo: o.invoiceNo!,
      orderNo: o.orderNo,
      customer: c.name,
      customerType: c.customerType,
      gstin: c.gstin ?? '',
      placeOfSupply: placeOfSupplyLabel(o.placeOfSupply),
      supply: c.gstin ? 'B2B' : 'B2C',
      channel: o.deliveryRequired ? 'Delivery' : 'Counter',
      taxable: o.subtotal,
      cgst: o.cgstAmount,
      sgst: o.sgstAmount,
      igst: o.igstAmount,
      freight: o.extraCharges,
      roundOff: o.roundOff,
      total: o.grandTotal,
      paymentMode: o.paymentMode ? PAYMENT_MODE_LABEL[o.paymentMode] : '',
      orderId: o.id,
      customerId: c.id,
    };
  });
}

// ---------------------------------------------------------------------------
// HSN-wise summary
// ---------------------------------------------------------------------------

export interface HsnRow {
  hsnCode: string;
  description: string;
  uom: string;
  gstRate: number;
  quantity: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  value: number;
}

export const HSN_COLUMNS: ReportColumn<HsnRow>[] = [
  { key: 'hsnCode', label: 'HSN' },
  { key: 'description', label: 'Description' },
  { key: 'uom', label: 'UQC' },
  { key: 'quantity', label: 'Quantity', kind: 'qty' },
  { key: 'gstRate', label: 'GST rate %', kind: 'pct' },
  { key: 'taxable', label: 'Taxable value', kind: 'money', total: true },
  { key: 'cgst', label: 'CGST', kind: 'money', total: true },
  { key: 'sgst', label: 'SGST', kind: 'money', total: true },
  { key: 'igst', label: 'IGST', kind: 'money', total: true },
  { key: 'totalTax', label: 'Total tax', kind: 'money', total: true },
  { key: 'value', label: 'Total value', kind: 'money', total: true },
];

/** One row per HSN × GST rate × unit, from the billed lines of the invoices in the range. */
export function hsnSummaryReport(db: Database, from: string, to: string): HsnRow[] {
  const map = new Map<string, HsnRow & { names: Set<string> }>();
  for (const o of invoicesIn(db, from, to)) {
    for (const l of o.items) {
      const item = db.items.find((i) => i.id === l.itemId)!;
      const key = `${item.hsnCode}|${l.gstRate}|${item.primaryUom}`;
      const row = map.get(key) ?? { hsnCode: item.hsnCode, description: '', uom: item.primaryUom, gstRate: l.gstRate, quantity: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, value: 0, names: new Set<string>() };
      row.names.add(item.name);
      row.quantity = round3(row.quantity + l.requestedQty);
      row.taxable = round2(row.taxable + l.taxableAmount);
      row.cgst = round2(row.cgst + l.cgstAmount);
      row.sgst = round2(row.sgst + l.sgstAmount);
      row.igst = round2(row.igst + l.igstAmount);
      map.set(key, row);
    }
  }
  return [...map.values()]
    .map(({ names, ...r }) => {
      const totalTax = round2(r.cgst + r.sgst + r.igst);
      return { ...r, description: [...names].sort().join('; '), totalTax, value: round2(r.taxable + totalTax) };
    })
    .sort((a, b) => a.hsnCode.localeCompare(b.hsnCode) || a.gstRate - b.gstRate || a.uom.localeCompare(b.uom));
}

// ---------------------------------------------------------------------------
// Collections register
// ---------------------------------------------------------------------------

export const RECEIPT_CONTEXT_LABEL: Record<Receipt['context'], string> = { COUNTER: 'Counter sale', DELIVERY: 'On delivery', COLLECTION: 'Against old bills' };
export const TENDER_LABEL: Record<TenderMode, string> = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank transfer', CHEQUE: 'Cheque' };
const TENDERS: TenderMode[] = ['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE'];

export interface CollectionRow {
  date: string;
  receiptNo: string;
  customer: string;
  context: string;
  against: string;
  cash: number;
  upi: number;
  card: number;
  bank: number;
  cheque: number;
  /** Cheque no. · bank · date for each cheque on the receipt (driver cheques carry all three, C1). */
  chequeDetails: string;
  total: number;
  reference: string;
  receivedBy: string;
  receiptId: string;
  orderId: string | null;
  customerId: string;
  contextKey: Receipt['context'];
}

export const COLLECTION_COLUMNS: ReportColumn<CollectionRow>[] = [
  { key: 'date', label: 'Date', kind: 'date' },
  { key: 'receiptNo', label: 'Receipt no' },
  { key: 'customer', label: 'Customer' },
  { key: 'context', label: 'Received' },
  { key: 'against', label: 'Against' },
  { key: 'cash', label: 'Cash', kind: 'money', total: true },
  { key: 'upi', label: 'UPI', kind: 'money', total: true },
  { key: 'card', label: 'Card', kind: 'money', total: true },
  { key: 'bank', label: 'Bank', kind: 'money', total: true },
  { key: 'cheque', label: 'Cheque', kind: 'money', total: true },
  { key: 'chequeDetails', label: 'Cheque no. · bank · date' },
  { key: 'total', label: 'Total', kind: 'money', total: true },
  { key: 'reference', label: 'Reference', csvOnly: true },
  { key: 'receivedBy', label: 'Received by' },
];

export function collectionsRegister(db: Database, from: string, to: string): CollectionRow[] {
  return db.receipts
    .filter((r) => inRange(r.createdAt, from, to))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.receiptNo.localeCompare(b.receiptNo))
    .map((r) => {
      const mode = (m: TenderMode) => sum(r.components.filter((c) => c.mode === m), (c) => c.amount);
      const order = r.orderId ? db.orders.find((o) => o.id === r.orderId) : undefined;
      return {
        date: dayOf(r.createdAt),
        receiptNo: r.receiptNo,
        customer: db.customers.find((c) => c.id === r.customerId)?.name ?? '',
        context: RECEIPT_CONTEXT_LABEL[r.context],
        against: r.allocations.length ? r.allocations.map((a) => a.ref).join(', ') : order?.invoiceNo ?? '',
        cash: mode('CASH'),
        upi: mode('UPI'),
        card: mode('CARD'),
        bank: mode('BANK'),
        cheque: mode('CHEQUE'),
        chequeDetails: r.components
          .filter((c) => c.mode === 'CHEQUE')
          .map((c) => [c.reference, c.cheque?.bankName, c.cheque?.chequeDate].filter(Boolean).join(' · '))
          .join('; '),
        total: r.total,
        reference: r.components.map((c) => c.reference).filter(Boolean).join(', '),
        receivedBy: userName(db, r.createdBy),
        receiptId: r.id,
        orderId: r.orderId,
        customerId: r.customerId,
        contextKey: r.context,
      };
    });
}

// ---------------------------------------------------------------------------
// Receivables ageing (as of now)
// ---------------------------------------------------------------------------

export interface AgeingRow {
  customer: string;
  customerType: CustomerType;
  creditLimit: number;
  creditDays: number;
  notDue: number;
  d0_7: number;
  d8_15: number;
  d16_30: number;
  d30plus: number;
  outstanding: number;
  overdue: number;
  oldestDays: number;
  openBills: number;
  lastReceipt: string;
  customerId: string;
}

export const AGEING_COLUMNS: ReportColumn<AgeingRow>[] = [
  { key: 'customer', label: 'Customer' },
  { key: 'customerType', label: 'Customer type', csvOnly: true },
  { key: 'creditLimit', label: 'Credit limit', kind: 'money', csvOnly: true },
  { key: 'creditDays', label: 'Credit days', kind: 'int', csvOnly: true },
  { key: 'openBills', label: 'Open bills', kind: 'int', total: true },
  { key: 'notDue', label: 'Not yet due', kind: 'money', total: true },
  { key: 'd0_7', label: '0–7 days', kind: 'money', total: true },
  { key: 'd8_15', label: '8–15 days', kind: 'money', total: true },
  { key: 'd16_30', label: '16–30 days', kind: 'money', total: true },
  { key: 'd30plus', label: '30+ days', kind: 'money', total: true },
  { key: 'outstanding', label: 'Outstanding', kind: 'money', total: true },
  { key: 'overdue', label: 'Overdue', kind: 'money', total: true },
  { key: 'oldestDays', label: 'Oldest (days past due)', kind: 'int' },
  { key: 'lastReceipt', label: 'Last receipt', kind: 'date', csvOnly: true },
];

/** Customers with an open balance, most overdue first. Buckets are days past each bill's due date. */
export function receivablesAgeing(db: Database, now = new Date()): AgeingRow[] {
  return receivables(db, now)
    .filter((r) => r.openBills > 0 || r.customer.currentOutstanding !== 0)
    .map((r) => {
      const b = Object.fromEntries(r.buckets.map((x) => [x.key, x.amount])) as Record<(typeof AGE_BUCKETS)[number]['key'], number>;
      return {
        customer: r.customer.name,
        customerType: r.customer.customerType,
        creditLimit: r.customer.creditLimit,
        creditDays: r.customer.creditDays,
        notDue: b.CURRENT,
        d0_7: b.D0_7,
        d8_15: b.D8_15,
        d16_30: b.D16_30,
        d30plus: b.D30_PLUS,
        outstanding: r.customer.currentOutstanding,
        overdue: r.overdueAmount,
        oldestDays: r.oldestOverdueDays,
        openBills: r.openBills,
        lastReceipt: r.lastReceiptAt ? dayOf(r.lastReceiptAt) : '',
        customerId: r.customer.id,
      };
    })
    .sort((a, b) => b.overdue - a.overdue || b.outstanding - a.outstanding);
}

// ---------------------------------------------------------------------------
// Stock position (as of now)
// ---------------------------------------------------------------------------

export interface StockRow {
  godown: string;
  sku: string;
  item: string;
  batchNumber: string;
  expiry: string;
  daysToExpiry: number;
  expiryState: ExpiryState;
  uom: string;
  physical: number;
  reserved: number;
  quarantined: number;
  available: number;
  costRate: number;
  value: number;
  quarantinedValue: number;
  precision: number;
  itemId: string;
  godownId: string;
  batchId: string;
}

export const STOCK_COLUMNS: ReportColumn<StockRow>[] = [
  { key: 'godown', label: 'Godown' },
  { key: 'sku', label: 'SKU' },
  { key: 'item', label: 'Item' },
  { key: 'batchNumber', label: 'Batch' },
  { key: 'expiry', label: 'Expiry', kind: 'date' },
  { key: 'daysToExpiry', label: 'Days to expiry', kind: 'int', csvOnly: true },
  { key: 'expiryState', label: 'Expiry status' },
  { key: 'uom', label: 'Unit' },
  { key: 'physical', label: 'Physical', kind: 'qty' },
  { key: 'reserved', label: 'Reserved', kind: 'qty' },
  { key: 'quarantined', label: 'Quarantined', kind: 'qty' },
  { key: 'available', label: 'Available', kind: 'qty' },
  { key: 'costRate', label: 'Cost rate (est.)', kind: 'money' },
  { key: 'value', label: 'Value at cost (est.)', kind: 'money', total: true },
  { key: 'quarantinedValue', label: 'Quarantined value (est.)', kind: 'money', total: true, csvOnly: true },
];

/** Value = physical × estimated cost, as the dashboard's godown stock value. */
export function stockPosition(db: Database, now = new Date()): StockRow[] {
  return db.batches
    .map((b) => {
      const item = db.items.find((i) => i.id === b.itemId)!;
      return {
        godown: godownName(db, b.godownId),
        sku: item.sku,
        item: item.name,
        batchNumber: b.batchNumber,
        expiry: b.expiryDate,
        daysToExpiry: Math.ceil(daysToExpiry(b.expiryDate, now)),
        expiryState: expiryState(b.expiryDate, db.settings.nearExpiryDays, now),
        uom: item.primaryUom,
        physical: b.qtyPhysical,
        reserved: b.qtyReservedInProgress,
        quarantined: b.qtyQuarantinedDamaged,
        available: availableQty(b),
        costRate: item.lastPurchaseRate,
        value: round2(b.qtyPhysical * item.lastPurchaseRate),
        quarantinedValue: round2(b.qtyQuarantinedDamaged * item.lastPurchaseRate),
        precision: item.uomPrecision,
        itemId: item.id,
        godownId: b.godownId,
        batchId: b.id,
      };
    })
    .sort((a, b) => a.godown.localeCompare(b.godown) || a.item.localeCompare(b.item) || a.expiry.localeCompare(b.expiry));
}

// ---------------------------------------------------------------------------
// Damage & quarantine register
// ---------------------------------------------------------------------------

export const DAMAGE_LABEL: Record<DamageCategory, string> = {
  PEST_DAMAGE: 'Pest damage',
  CARTON_CRUSHED: 'Carton crushed',
  LEAKING: 'Liquid leaking',
  SEAL_BROKEN: 'Seal tampered',
  EXPIRED: 'Expired',
};

/** Pick discrepancies whose missing quantity goes to quarantine (shortages correct the rack count instead). */
export const QUARANTINE_REASONS: DiscrepancyReason[] = ['DAMAGED', 'EXPIRED'];
const PICK_REASON_LABEL: Partial<Record<DiscrepancyReason, string>> = { DAMAGED: 'Damaged at pick', EXPIRED: 'Expired at pick' };

export interface DamageRow {
  date: string;
  source: 'Damage logger' | 'Pick discrepancy';
  godown: string;
  sku: string;
  item: string;
  batchNumber: string;
  reason: string;
  uom: string;
  quantity: number;
  costRate: number;
  value: number;
  by: string;
  reference: string;
  precision: number;
  batchId: string | null;
  orderId: string | null;
}

export const DAMAGE_COLUMNS: ReportColumn<DamageRow>[] = [
  { key: 'date', label: 'Date', kind: 'date' },
  { key: 'source', label: 'Source' },
  { key: 'godown', label: 'Godown' },
  { key: 'sku', label: 'SKU', csvOnly: true },
  { key: 'item', label: 'Item' },
  { key: 'batchNumber', label: 'Batch' },
  { key: 'reason', label: 'Reason' },
  { key: 'uom', label: 'Unit' },
  { key: 'quantity', label: 'Quantity', kind: 'qty' },
  { key: 'costRate', label: 'Cost rate (est.)', kind: 'money', csvOnly: true },
  { key: 'value', label: 'Value at cost (est.)', kind: 'money', total: true },
  { key: 'by', label: 'Logged by' },
  { key: 'reference', label: 'Order / remarks' },
];

export function damageRegister(db: Database, from: string, to: string): DamageRow[] {
  const item = (id: string) => db.items.find((i) => i.id === id)!;
  const logs: (DamageRow & { at: string })[] = db.damageLogs
    .filter((l) => inRange(l.loggedAt, from, to))
    .map((l) => {
      const batch = db.batches.find((b) => b.id === l.batchId)!;
      const it = item(batch.itemId);
      return {
        at: l.loggedAt,
        date: dayOf(l.loggedAt),
        source: 'Damage logger',
        godown: godownName(db, l.godownId),
        sku: it.sku,
        item: it.name,
        batchNumber: batch.batchNumber,
        reason: DAMAGE_LABEL[l.category],
        uom: it.primaryUom,
        quantity: l.quantity,
        costRate: it.lastPurchaseRate,
        value: round2(l.quantity * it.lastPurchaseRate),
        by: userName(db, l.loggedBy),
        reference: l.remarks ?? '',
        precision: it.uomPrecision,
        batchId: batch.id,
        orderId: null,
      };
    });
  const picks: (DamageRow & { at: string })[] = db.discrepancies
    .filter((d) => QUARANTINE_REASONS.includes(d.reason) && inRange(d.at, from, to))
    .map((d) => {
      const it = item(d.itemId);
      const qty = round3(d.requestedQty - d.verifiedQty);
      return {
        at: d.at,
        date: dayOf(d.at),
        source: 'Pick discrepancy',
        godown: godownName(db, d.godownId),
        sku: it.sku,
        item: it.name,
        batchNumber: d.batchId ? db.batches.find((b) => b.id === d.batchId)?.batchNumber ?? '' : '',
        reason: PICK_REASON_LABEL[d.reason]!,
        uom: it.primaryUom,
        quantity: qty,
        costRate: it.lastPurchaseRate,
        value: round2(qty * it.lastPurchaseRate),
        by: userName(db, d.checkerId),
        reference: db.orders.find((o) => o.id === d.orderId)?.orderNo ?? '',
        precision: it.uomPrecision,
        batchId: d.batchId,
        orderId: d.orderId,
      };
    });
  return [...logs, ...picks].sort((a, b) => a.at.localeCompare(b.at)).map(({ at: _at, ...r }) => r);
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

/** Runs one report for a business-day range (both ends inclusive). */
export function buildReport(db: Database, query: ReportQuery, now = new Date()): Report {
  const { report: id, from, to } = parse(reportQuerySchema, query);
  const meta = REPORTS.find((r) => r.id === id)!;
  const base = { id, title: meta.title, description: meta.description, snapshot: meta.snapshot, from, to, asOf: now.toISOString() };
  const make = <R>(columns: ReportColumn<R>[], rows: R[], summary: ReportSummary[], notes: string[]) =>
    ({ ...base, columns, rows, totals: totalsOf(columns, rows), summary, notes }) as unknown as Report;

  switch (id) {
    case 'SALES': {
      const rows = salesRegister(db, from, to);
      const tax = sum(rows, (r) => r.cgst + r.sgst + r.igst);
      return make(
        SALES_COLUMNS,
        rows,
        [
          { label: 'Invoices', value: rows.length, kind: 'int', hint: `${rows.filter((r) => r.supply === 'B2B').length} B2B · ${rows.filter((r) => r.supply === 'B2C').length} B2C` },
          { label: 'Taxable value', value: sum(rows, (r) => r.taxable), kind: 'money' },
          { label: 'GST', value: tax, kind: 'money', hint: `incl. IGST ${inr(sum(rows, (r) => r.igst))}` },
          { label: 'Sales incl. GST', value: sum(rows, (r) => r.total), kind: 'money', hint: 'Matches the MD dashboard for the same dates' },
        ],
        ['Invoices are dated when they are minted: at dispatch for deliveries, at payment for counter sales. Cancelled orders never carry an invoice.'],
      );
    }
    case 'HSN': {
      const rows = hsnSummaryReport(db, from, to);
      const sales = salesRegister(db, from, to);
      const freight = sum(sales, (r) => r.freight);
      const roundOff = sum(sales, (r) => r.roundOff);
      return make(
        HSN_COLUMNS,
        rows,
        [
          { label: 'HSN lines', value: rows.length, kind: 'int' },
          { label: 'Taxable value', value: sum(rows, (r) => r.taxable), kind: 'money' },
          { label: 'Total tax', value: sum(rows, (r) => r.totalTax), kind: 'money' },
          { label: 'Freight + round-off', value: round2(freight + roundOff), kind: 'money', hint: 'Outside HSN; adds up to the sales register total' },
        ],
        [`HSN value ${inr(sum(rows, (r) => r.value))} + freight ${inr(freight)} + round-off ${inr(roundOff)} = sales register ${inr(sum(sales, (r) => r.total))}.`],
      );
    }
    case 'COLLECTIONS': {
      const rows = collectionsRegister(db, from, to);
      return make(
        COLLECTION_COLUMNS,
        rows,
        [
          { label: 'Collected', value: sum(rows, (r) => r.total), kind: 'money', hint: `${rows.length} receipt(s) · matches the MD dashboard` },
          ...TENDERS.map((m) => ({ label: TENDER_LABEL[m], value: sum(rows, (r) => r[m.toLowerCase() as 'cash']), kind: 'money' as const })),
        ],
        (['COUNTER', 'DELIVERY', 'COLLECTION'] as Receipt['context'][]).map((c) => {
          const rs = rows.filter((r) => r.contextKey === c);
          return `${RECEIPT_CONTEXT_LABEL[c]}: ${rs.length} receipt(s), ${inr(sum(rs, (r) => r.total))}`;
        }),
      );
    }
    case 'AGEING': {
      const rows = receivablesAgeing(db, now);
      return make(
        AGEING_COLUMNS,
        rows,
        [
          { label: 'Receivables', value: sum(rows, (r) => r.outstanding), kind: 'money', hint: `${rows.length} customer(s) with open bills` },
          { label: 'Overdue', value: sum(rows, (r) => r.overdue), kind: 'money', hint: `${rows.filter((r) => r.overdue > 0).length} customer(s) past due` },
          { label: '30+ days', value: sum(rows, (r) => r.d30plus), kind: 'money' },
        ],
        ['As of now: open bills are aged by days past their due date (credit days after the bill date). The date range does not apply.'],
      );
    }
    case 'STOCK': {
      const rows = stockPosition(db, now);
      const risk = rows.filter((r) => r.expiryState !== 'OK');
      return make(
        STOCK_COLUMNS,
        rows,
        [
          ...db.godowns.map((g) => ({ label: g.name, value: sum(rows.filter((r) => r.godownId === g.id), (r) => r.value), kind: 'money' as const, hint: 'Stock at cost (estimate)' })),
          { label: 'Quarantined', value: sum(rows, (r) => r.quarantinedValue), kind: 'money' },
          {
            label: `Near expiry (≤ ${db.settings.nearExpiryDays} days)`,
            value: sum(risk, (r) => (r.physical - r.quarantined) * r.costRate),
            kind: 'money',
            hint: `${risk.filter((r) => r.physical - r.quarantined > 0).length} batch(es) on the shelf, expired included`,
          },
        ],
        ['As of now. Cost is each item’s demo last-purchase rate until Tally purchase rates sync, so values are estimates. The date range does not apply.'],
      );
    }
    case 'DAMAGE': {
      const rows = damageRegister(db, from, to);
      const logged = rows.filter((r) => r.source === 'Damage logger');
      const picked = rows.filter((r) => r.source === 'Pick discrepancy');
      return make(
        DAMAGE_COLUMNS,
        rows,
        [
          { label: 'Damage logger', value: sum(logged, (r) => r.value), kind: 'money', hint: `${logged.length} entr${logged.length === 1 ? 'y' : 'ies'} · MD dashboard “damage written off”` },
          { label: 'Damaged / expired at pick', value: sum(picked, (r) => r.value), kind: 'money', hint: `${picked.length} line(s)` },
          { label: 'Total at cost', value: sum(rows, (r) => r.value), kind: 'money' },
        ],
        ['Values at estimated cost. Shortages and wrong-brand picks do not go to quarantine, so they are not listed.'],
      );
    }
  }
}

/** GET /api/reports/:id?from=&to= */
export const runReport = (query: ReportQuery) => buildReport(getDb(), query);

const DECIMALS: Record<ColumnKind, number | null> = { text: 2, date: 2, money: 2, qty: null, int: 0, pct: null };

/** The report as CSV: every column (including CSV-only ones), then a totals row. */
export function reportCsv(report: Report) {
  const cols = report.columns;
  const rows: CsvCell[][] = report.rows.map((r) => cols.map((c) => r[c.key] as CsvCell));
  if (cols.some((c) => c.total)) rows.push(cols.map((c, i) => (i === 0 ? 'TOTAL' : c.total ? (report.totals[c.key] ?? 0) : null)));
  return toCsv(
    cols.map((c) => c.label),
    rows,
    cols.map((c) => DECIMALS[c.kind ?? 'text']),
  );
}
