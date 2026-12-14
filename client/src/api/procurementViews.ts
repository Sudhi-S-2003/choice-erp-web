// The purchase desk's live answers in the shapes its screens read (the read models in domain/purchase.ts,
// domain/payables.ts and domain/intercompany.ts). The service was built to the same design, so most fields carry over;
// what the answers leave out (full item and supplier records, cost for the godown) is joined from what the desk has
// loaded, or left at a neutral value.
import type { AgeBucket, BucketTotal } from '../domain/collections';
import type { IncomingRow } from '../domain/intercompany';
import type { AgedPayable, BillCheck, BillFlagView, BillLineView, BillView, ExpectedLine, PaymentView, SupplierLedgerEntry, SupplierView } from '../domain/payables';
import type { GrnView, PoRowView, PoView } from '../domain/purchase';
import type { ReorderSuggestion } from '../domain/reorder';
import type { BillFlag, Company, CompanyCode, Godown, IncomingLine, PurchaseBillLine, StockItem, Supplier, User, UserRole } from '../types';
import type { OrderLookups } from './billingViews';
import { costQuestionsOf, type BillCostQuestion } from '../domain/costRule';
import type {
  ApiBill,
  ApiBillCheck,
  ApiBillFlag,
  ApiBillLine,
  ApiBillRowFlag,
  ApiBillRowLine,
  ApiDocCompany,
  ApiExpectedLine,
  ApiGrn,
  ApiIncoming,
  ApiOpenBill,
  ApiPayment,
  ApiPo,
  ApiPoRow,
  ApiReorderRow,
  ApiRules,
  ApiSupplier,
  ApiSupplierLedger,
  ApiUserRef,
} from './procurement';
import { round2 } from '../lib/calc';
import { tallyFieldsOf } from '../domain/tallyRequest';

/** What the purchase adapters join: the desk's loaded masters, plus the supplier list where an answer names only the supplier. */
export interface PurchaseLookups extends OrderLookups {
  suppliers?: ReadonlyMap<string, ApiSupplier>;
}


/** A person the answer names: the loaded record when there is one, with the name the answer gives. */
function userOf(ref: ApiUserRef | null | undefined, id: string | null | undefined, lookups: PurchaseLookups): User | null {
  const key = ref?.id ?? id;
  if (!key) return null;
  const known = lookups.users?.get(key);
  const fullName = ref?.fullName ?? known?.fullName ?? key;
  return known ? { ...known, fullName } : { id: key, username: key, fullName, roles: [] as UserRole[], phone: '' };
}

function itemOf(
  l: { itemId: string; sku?: string | null; name: string; uom?: string | null; uomPrecision?: number | null; hsnCode?: string | null; gstRate: number; rate?: number },
  lookups: PurchaseLookups,
): StockItem {
  const known = lookups.items?.get(l.itemId);
  return {
    id: l.itemId,
    sku: l.sku ?? known?.sku ?? '',
    name: l.name,
    primaryUom: l.uom ?? known?.primaryUom ?? '',
    uomPrecision: l.uomPrecision ?? known?.uomPrecision ?? 3,
    hsnCode: l.hsnCode ?? known?.hsnCode ?? '',
    gstRate: l.gstRate,
    mrp: known?.mrp ?? 0,
    // The godown sees no cost; where the item master has no purchase rate, the line's own rate
    lastPurchaseRate: known?.lastPurchaseRate || l.rate || 0,
    reorderLevel: known?.reorderLevel ?? 0,
    shortCode: known?.shortCode ?? null,
    group: known?.group ?? '',
  };
}

const godownOf = (id: string, name: string | null | undefined, lookups: PurchaseLookups): Godown =>
  lookups.godowns?.get(id) ?? { id, companyId: '', name: name ?? id, code: id, address: '', pincode: '' };

function companyOf(c: ApiDocCompany | null | undefined, lookups: PurchaseLookups): Company {
  if (!c) return lookups.company ?? { id: '', code: '', name: '', gstin: '', pan: '', stateCode: '', address: '', city: '', phone: '', email: '', fssai: '', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' };
  const known = lookups.company?.code === c.code ? lookups.company : null;
  return {
    id: known?.id ?? c.code,
    code: c.code,
    name: c.name,
    gstin: c.gstin ?? '',
    pan: c.pan ?? '',
    stateCode: c.stateCode ?? '',
    address: c.address ?? known?.address ?? '',
    city: c.city ?? '',
    phone: c.phone ?? '',
    email: c.email ?? '',
    fssai: c.fssai ?? '',
    bankName: known?.bankName ?? '',
    bankBranch: known?.bankBranch ?? '',
    bankAccount: known?.bankAccount ?? '',
    bankIfsc: known?.bankIfsc ?? '',
  };
}

/** A supplier as the answer names it, completed from the supplier list when it is loaded. */
function supplierOf(
  s: { id: string; code: string; name: string; gstin?: string | null; stateCode?: string | null; address?: string | null; city?: string | null; phone?: string | null; email?: string | null; paymentTermsDays?: number },
  lookups: PurchaseLookups,
): Supplier {
  const known = lookups.suppliers?.get(s.id);
  const gstin = s.gstin ?? known?.gstin ?? '';
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    gstin,
    stateCode: s.stateCode ?? known?.stateCode ?? gstin.slice(0, 2),
    address: s.address ?? known?.address ?? '',
    city: s.city ?? known?.city ?? '',
    phone: s.phone ?? known?.phone ?? '',
    email: s.email ?? known?.email ?? '',
    paymentTermsDays: s.paymentTermsDays ?? known?.paymentTermsDays ?? 0,
    openingBalance: known?.openingBalance ?? 0,
    openingAsOf: known?.openingAsOf ?? '',
    createdBy: '',
    createdAt: known?.createdAt ?? '',
    sisterCompany: known?.sisterCompany ?? null,
    tallyName: known?.tallyName ?? null,
  };
}

// ---------------------------------------------------------------- the company's rules and reorder

export interface CompanyRules {
  poApprovalLimit: number;
  companyStateCode: string;
  nearExpiryDays: number;
}
export const toRules = (r: ApiRules): CompanyRules => ({ poApprovalLimit: r.poApprovalLimit, companyStateCode: r.companyStateCode, nearExpiryDays: r.nearExpiryDays });

export const toReorderSuggestion = (r: ApiReorderRow): ReorderSuggestion => ({
  itemId: r.itemId,
  sku: r.sku,
  name: r.name,
  uom: r.uom,
  precision: r.uomPrecision ?? 3,
  gstRate: r.gstRate,
  available: r.currentStock,
  reorderLevel: r.reorderLevel,
  onOrder: r.onOrder,
  suggestedQty: r.suggestedQty,
  rate: r.lastPurchaseRate ?? 0,
  supplierId: r.supplierId ?? null,
  supplierName: r.supplierName ?? null,
});

// ---------------------------------------------------------------- suppliers

export const toSupplierView = (s: ApiSupplier): SupplierView => ({
  id: s.id,
  code: s.code,
  name: s.name,
  gstin: s.gstin,
  stateCode: s.stateCode,
  address: s.address,
  city: s.city,
  phone: s.phone,
  email: s.email,
  paymentTermsDays: s.paymentTermsDays,
  openingBalance: s.openingBalance,
  openingAsOf: s.openingAsOf ?? '',
  createdBy: '',
  createdAt: s.createdAt,
  sisterCompany: s.sisterCompany ?? null,
  tallyName: s.tallyName ?? null,
  bankName: s.bankName ?? null,
  bankAccountNo: s.bankAccountNo ?? null,
  bankIfsc: s.bankIfsc ?? null,
  bankBranch: s.bankBranch ?? null,
  active: s.active,
  deactivatedAt: s.deactivatedAt ?? null,
  deactivateReason: s.deactivateReason ?? null,
  interState: s.interState,
  outstanding: s.outstanding,
  overdue: s.overdue,
  oldestOverdueDays: s.oldestOverdueDays,
  openBills: s.openBills,
  awaitingAcceptance: s.awaitingAcceptance,
  nextDue: s.nextDue ?? null,
  lastPaymentAt: s.lastPaymentAt ?? null,
  openPos: s.openPos,
});

const AGE_KEYS: readonly AgeBucket[] = ['CURRENT', 'D0_7', 'D8_15', 'D16_30', 'D30_PLUS'];
const ageOf = (key: string): AgeBucket => AGE_KEYS.find((k) => k === key) ?? 'CURRENT';

/** An open bill from the ledger (the list's own fields; the rest of a bill is not on it). */
const toAgedPayable = (b: ApiOpenBill, supplierId: string): AgedPayable => ({
  id: b.id,
  billRef: b.billRef ?? null,
  supplierId,
  supplierBillNo: b.supplierBillNo,
  billDate: b.billDate,
  dueDate: b.dueDate,
  grnIds: [],
  lines: [],
  isInterState: false,
  subtotal: 0,
  cgstAmount: 0,
  sgstAmount: 0,
  igstAmount: 0,
  roundOff: 0,
  total: b.total,
  supplierTotal: null,
  flags: [],
  status: b.status,
  differenceNote: null,
  acceptedBy: null,
  acceptedAt: null,
  acceptedNote: null,
  pending: b.pending,
  createdBy: '',
  createdAt: b.billDate,
  overdueDays: b.overdueDays,
  bucket: ageOf(b.bucket),
});

export function toSupplierLedger(l: ApiSupplierLedger) {
  const entries: SupplierLedgerEntry[] = l.items.map((e) => ({ ...e, ref: e.ref ?? null, billId: e.billId ?? null, paymentId: e.paymentId ?? null }));
  const buckets: BucketTotal[] = l.buckets.map((b) => ({ key: ageOf(b.key), label: b.label, amount: b.amount, bills: b.bills }));
  return { supplier: toSupplierView(l.supplier), entries, closingBalance: l.closingBalance, openBills: l.openBills.map((b) => toAgedPayable(b, l.supplier.id)), buckets };
}

// ---------------------------------------------------------------- purchase orders

/** A list row (A7): the header, `lineCount` and `grnCount`; its lines and receiving notes come with GET /purchase/orders/:id. */
export function toPoRowView(p: ApiPoRow, lookups: PurchaseLookups = {}): PoRowView {
  return { ...poHeaderOf(p, lookups), lineCount: p.lineCount, grnCount: p.grnCount };
}

export function toPoView(p: ApiPo, lookups: PurchaseLookups = {}): PoView {
  return {
    ...poHeaderOf(p, lookups),
    lines: p.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      qty: l.qty,
      rate: l.rate ?? 0,
      gstRate: l.gstRate,
      taxableAmount: l.taxableAmount ?? 0,
      cgstAmount: l.cgstAmount ?? 0,
      sgstAmount: l.sgstAmount ?? 0,
      igstAmount: l.igstAmount ?? 0,
      lineTotal: l.lineTotal ?? 0,
      item: itemOf({ itemId: l.itemId, sku: l.sku, name: l.itemName, uom: l.uom, uomPrecision: l.uomPrecision, hsnCode: l.hsnCode, gstRate: l.gstRate, rate: l.rate }, lookups),
      progress: { ...l.progress, itemId: l.itemId, rate: l.rate ?? 0 },
    })),
    grns: p.grns.map((g) => ({ id: g.id, grnNo: g.grnNo, status: g.status, supplierDocNo: g.supplierDocNo, createdAt: g.createdAt, billId: g.billId ?? null })),
  };
}

function poHeaderOf(p: Omit<ApiPo, 'lines' | 'grns'>, lookups: PurchaseLookups): Omit<PoView, 'lines' | 'grns'> {
  return {
    id: p.id,
    poNo: p.poNo,
    supplierId: p.supplierId,
    godownId: p.godownId,
    expectedDate: p.expectedDate,
    notes: p.notes ?? null,
    isInterState: p.isInterState,
    subtotal: p.subtotal ?? 0,
    cgstAmount: p.cgstAmount ?? 0,
    sgstAmount: p.sgstAmount ?? 0,
    igstAmount: p.igstAmount ?? 0,
    roundOff: p.roundOff ?? 0,
    grandTotal: p.grandTotal ?? 0,
    status: p.status,
    approvalBy: p.approvalBy ?? null,
    approvalAt: p.approvalAt ?? null,
    approvalNote: p.approvalNote ?? null,
    rejectedBy: p.rejectedBy ?? null,
    rejectedAt: p.rejectedAt ?? null,
    rejectedNote: p.rejectedNote ?? null,
    sentBy: p.sentBy ?? null,
    sentAt: p.sentAt ?? null,
    closedReason: p.closedReason ?? null,
    closedBy: p.closedBy ?? null,
    closedAt: p.closedAt ?? null,
    createdBy: p.createdBy,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    incomingId: p.sisterInvoiceId ?? null,
    supplier: supplierOf(p.supplier, lookups),
    godown: godownOf(p.godownId, p.godown?.name, lookups),
    company: companyOf(p.company, lookups),
    createdByUser: userOf(p.createdByUser, p.createdBy, lookups),
    approvedByUser: userOf(p.approvedByUser, p.approvalBy, lookups),
    rejectedByUser: userOf(p.rejectedByUser, p.rejectedBy, lookups),
    sentByUser: userOf(p.sentByUser, p.sentBy, lookups),
    needsApproval: p.needsApproval ?? false,
    approvalLimit: p.approvalLimit ?? 0,
    pendingQty: p.pendingQty,
  };
}

// ---------------------------------------------------------------- receiving

export function toGrnView(g: ApiGrn, lookups: PurchaseLookups = {}): GrnView {
  return {
    id: g.id,
    grnNo: g.grnNo,
    poId: g.poId,
    supplierId: g.supplierId,
    godownId: g.godownId,
    supplierDocNo: g.supplierDocNo,
    supplierDocDate: g.supplierDocDate,
    vehicleNo: g.vehicleNo ?? null,
    notes: g.notes ?? null,
    assignedTo: g.assignedTo,
    status: g.status,
    createdBy: g.createdBy,
    createdAt: g.createdAt,
    inspectedBy: g.inspectedBy ?? null,
    inspectedAt: g.inspectedAt ?? null,
    billId: g.billId ?? null,
    supplier: supplierOf(g.supplier, lookups),
    po: g.po,
    godown: godownOf(g.godownId, g.godown?.name, lookups),
    assignee: userOf(g.assignee, g.assignedTo, lookups),
    createdByUser: userOf(g.createdByUser, g.createdBy, lookups),
    inspectedByUser: userOf(g.inspectedByUser, g.inspectedBy, lookups),
    lines: g.lines.map((l) => ({
      id: l.id,
      poLineId: l.poLineId,
      itemId: l.itemId,
      deliveredQty: l.deliveredQty,
      receivedQty: l.receivedQty,
      batchNumber: l.batchNumber ?? null,
      expiryDate: l.expiryDate ?? null,
      condition: l.condition,
      acceptedQty: l.acceptedQty,
      notAccepted: l.notAccepted.map((n) => ({ reason: n.reason, qty: n.qty, note: n.note ?? null })),
      batchId: null,
      item: itemOf({ itemId: l.itemId, sku: l.sku, name: l.itemName, uom: l.uom, uomPrecision: l.uomPrecision, gstRate: l.gstRate, rate: l.rate }, lookups),
      ordered: l.ordered,
      rate: l.rate ?? 0,
      gstRate: l.gstRate,
      open: l.open,
      batch: null,
      existingBatches: l.existingBatches,
    })),
  };
}

// ---------------------------------------------------------------- the sister company's invoices

/** One incoming invoice as the Incoming screen reads it; a line also carries the seller's line id (receive maps by it). */
export type IncomingView = Omit<IncomingRow, 'lines'> & { lines: (IncomingLine & { lineId?: string })[] };

export function toIncomingView(r: ApiIncoming): IncomingView {
  const company = (code: string): CompanyCode => (code === 'FS' ? 'FS' : 'CTL');
  return {
    id: r.id,
    mode: 'real',
    fromCompany: company(r.fromCompany),
    toCompany: company(r.toCompany),
    sellerName: r.sellerName,
    sellerGstin: '',
    orderId: r.id,
    invoiceNo: r.invoiceNo,
    invoiceDate: r.invoiceDate,
    invoicedAt: r.invoiceDate,
    isInterState: r.isInterState,
    lines: r.lines.map((l, i) => {
      const rate = l.rate ?? 0;
      // The invoice's own amount; worked out only where the service does not send it
      const taxableAmount = l.taxableAmount ?? round2(l.qty * rate);
      return {
        lineNo: i + 1,
        lineId: l.lineId,
        sku: l.sku,
        name: l.name,
        tallyName: null,
        hsnCode: l.hsnCode ?? '',
        uom: l.uom,
        qty: l.qty,
        rate,
        gstRate: l.gstRate,
        taxableAmount,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        lineTotal: taxableAmount,
      };
    }),
    subtotal: r.subtotal ?? 0,
    cgstAmount: r.cgstAmount ?? 0,
    sgstAmount: r.sgstAmount ?? 0,
    igstAmount: r.igstAmount ?? 0,
    extraCharges: 0,
    roundOff: 0,
    grandTotal: r.grandTotal ?? 0,
    irn: r.irn ?? null,
    ewbNo: r.ewbNo ?? null,
    vehicleNo: r.vehicleNo ?? null,
    createdAt: r.invoiceDate,
    stage: r.stage,
    poNo: r.poNo ?? null,
    grnId: r.grnId ?? null,
    grnNo: r.grnNo ?? null,
    billRef: r.billRef ?? null,
    matches: r.lines.map((l) => l.match ?? null),
  };
}

// ---------------------------------------------------------------- supplier bills

const toFlag = (f: ApiBillFlag): BillFlag => ({ kind: f.kind, itemId: f.itemId ?? null, expected: f.expected, billed: f.billed, amount: f.amount });
const toBillLine = (l: ApiBillLine): PurchaseBillLine => ({
  poLineId: l.poLineId,
  itemId: l.itemId,
  qty: l.qty,
  rate: l.rate,
  gstRate: l.gstRate,
  taxableAmount: l.taxableAmount,
  cgstAmount: l.cgstAmount,
  sgstAmount: l.sgstAmount,
  igstAmount: l.igstAmount,
  lineTotal: l.lineTotal,
  expectedQty: l.expectedQty,
  expectedRate: l.expectedRate,
  expectedGstRate: l.expectedGstRate,
});

/** A saved bill's difference: its values null where the answer left them out (a payer without the rate permissions). */
export const toRowFlag = (f: ApiBillRowFlag): BillFlagView => ({ kind: f.kind, itemId: f.itemId ?? null, expected: f.expected ?? null, billed: f.billed ?? null, amount: f.amount ?? null });

/** A saved bill's line: the rate and amounts null where the answer left them out (the 19 Nov 2026 update, a payer's read). */
export const toBillRowLine = (l: ApiBillRowLine, lookups: PurchaseLookups = {}): BillLineView => ({
  poLineId: l.poLineId,
  itemId: l.itemId,
  qty: l.qty,
  rate: l.rate ?? null,
  gstRate: l.gstRate,
  taxableAmount: l.taxableAmount ?? null,
  cgstAmount: l.cgstAmount ?? null,
  sgstAmount: l.sgstAmount ?? null,
  igstAmount: l.igstAmount ?? null,
  lineTotal: l.lineTotal ?? null,
  expectedQty: l.expectedQty,
  expectedRate: l.expectedRate ?? null,
  expectedGstRate: l.expectedGstRate,
  item: itemOf({ itemId: l.itemId, name: l.itemName, uom: l.uom, uomPrecision: l.uomPrecision, gstRate: l.gstRate, rate: l.rate }, lookups),
  costRule: l.costRule ?? null,
  costRuleReason: l.costRuleReason ?? null,
});

export function toBillView(b: ApiBill, lookups: PurchaseLookups = {}): BillView {
  return {
    id: b.id,
    billRef: b.billRef ?? null,
    origin: b.origin ?? null,
    supplierId: b.supplierId,
    supplierBillNo: b.supplierBillNo,
    billDate: b.billDate,
    dueDate: b.dueDate,
    grnIds: b.grnIds,
    isInterState: b.isInterState,
    subtotal: b.subtotal,
    cgstAmount: b.cgstAmount,
    sgstAmount: b.sgstAmount,
    igstAmount: b.igstAmount,
    roundOff: b.roundOff,
    total: b.total,
    supplierTotal: b.supplierTotal,
    flags: b.flags.map(toRowFlag),
    status: b.status,
    differenceNote: b.differenceNote ?? null,
    acceptedBy: b.acceptedBy ?? null,
    acceptedAt: b.acceptedAt ?? null,
    acceptedNote: b.acceptedNote ?? null,
    pending: b.pending,
    createdBy: b.createdBy,
    createdAt: b.createdAt,
    supplier: supplierOf(b.supplier, lookups),
    grns: b.grns,
    lines: b.lines.map((l) => toBillRowLine(l, lookups)),
    flagTexts: b.flagTexts,
    payable: b.payable,
    payments: (b.payments ?? []).map((p) => ({ ...p, voucherNo: p.voucherNo ?? null })),
    createdByUser: userOf(b.createdByUser, b.createdBy, lookups),
    acceptedByUser: userOf(b.acceptedByUser, b.acceptedBy, lookups),
    // 0.2.0 piece 13a: a cancel waiting for Tally, who asked by name, and the last refusal
    ...tallyFieldsOf({ ...b, tallyRequestedByName: b.tallyRequestedByName ?? b.tallyRequestedByUser?.fullName ?? null }),
  };
}

export const toExpectedLine = (e: ApiExpectedLine): ExpectedLine => ({
  poLineId: e.poLineId,
  poNo: e.poNo,
  itemId: e.itemId,
  itemName: e.itemName,
  expectedQty: e.expectedQty,
  expectedRate: e.expectedRate,
  expectedGstRate: e.expectedGstRate,
});

/** The 3-way check of a bill being entered, with the service's own wording of each difference. */
/** The preview in the screen's shape; `costQuestions` are the lines that ask the cost rule (S3 A6), with their lots. */
export const toBillCheck = (c: ApiBillCheck): BillCheck & { flagTexts: string[]; costQuestions: BillCostQuestion[] } => ({
  lines: c.lines.map(toBillLine),
  costQuestions: costQuestionsOf(c.lines),
  isInterState: c.isInterState,
  subtotal: c.subtotal,
  cgstAmount: c.cgstAmount,
  sgstAmount: c.sgstAmount,
  igstAmount: c.igstAmount,
  roundOff: c.roundOff,
  total: c.total,
  expectedTotal: c.expectedTotal,
  flags: c.flags.map(toFlag),
  flagTexts: c.flagTexts,
});

// ---------------------------------------------------------------- supplier payments

export const toPaymentView = (p: ApiPayment, lookups: PurchaseLookups = {}): PaymentView => ({
  id: p.id,
  voucherNo: p.voucherNo ?? null,
  origin: p.origin ?? null,
  supplierId: p.supplierId,
  mode: p.mode,
  amount: p.amount,
  reference: p.reference ?? null,
  bankName: p.bankName ?? null,
  chequeDate: p.chequeDate ?? null,
  fromCounter: p.fromCounter,
  note: p.note ?? null,
  createdBy: p.paidById,
  createdAt: p.createdAt,
  allocations: p.allocations.map((a) => ({ billId: a.billId, ref: a.ref ?? null, amount: a.amount, supplierBillNo: a.supplierBillNo, billDate: a.billDate ?? '' })),
  supplier: supplierOf(p.supplier, lookups),
  company: companyOf(p.company, lookups),
  paidBy: p.paidBy,
  // 0.2.0 piece 13a: the undo and the request waiting for Tally
  status: p.status ?? 'ACTIVE',
  reversedAt: p.reversedAt ?? null,
  reversedByName: p.reversedByName ?? null,
  reverseReason: p.reverseReason ?? null,
  ...tallyFieldsOf(p),
});
