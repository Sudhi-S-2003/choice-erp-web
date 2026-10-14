// Billing module (B) + credit control + settlement. Mirrors api-specification.md §3.
import { lineAmounts, orderTotals, round2 } from '../lib/calc';
import type { AuditRefs, Customer, Database, OrderItem, OrderStatus, PaymentComponent, PaymentMode, Receipt, SalesOrder } from '../types';
import { issueEInvoice, needsEInvoice, shortIrn } from './compliance';
import { assessCredit, type CreditAssessment } from './credit';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import {
  adjustOrderSchema,
  counterPaymentSchema,
  createOrderSchema,
  creditDecisionSchema,
  parse,
  type CounterPaymentInput,
  type CreateOrderInput,
} from './schemas';
import { allocateFefo, billLine, releaseLine, reserve, sellDirect } from './stock';
import { toOrderView, toReceiptView } from './views';

export interface CreditCheck extends Omit<CreditAssessment, 'bills'> {
  previousOutstanding: number;
  newProjectedOutstanding: number;
  creditLimitExceeded: boolean;
  overrideRequired: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Local calendar date as YYYY-MM-DD. */
export const localDate = (d = new Date()) => d.toLocaleDateString('en-CA');
export const addDays = (iso: string, days: number) => new Date(new Date(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Shared helpers (also used by dispatch & inventory services)
// ---------------------------------------------------------------------------

/** Appends to the audit trail (blueprint Module L). Entries are never edited or removed. */
export function audit(db: Database, userId: string, orderId: string | null, action: string, detail: string, refs?: AuditRefs) {
  db.audit.push({ id: uid('evt'), at: nowIso(), userId, orderId, action, detail, ...(refs && { refs }) });
}

export function findOrder(db: Database, id: string) {
  const o = db.orders.find((x) => x.id === id);
  if (!o) throw notFound(`Order ${id}`);
  return o;
}

export function findCustomer(db: Database, id: string) {
  const c = db.customers.find((x) => x.id === id);
  if (!c) throw notFound(`Customer ${id}`);
  return c;
}

export function assertStatus(order: SalesOrder, allowed: OrderStatus[], action: string) {
  if (!allowed.includes(order.status)) {
    throw conflict('INVALID_STATE', `${order.orderNo} is ${order.status}; cannot ${action}.`);
  }
}

export function applyTotals(order: SalesOrder) {
  Object.assign(order, orderTotals(order.items, order.extraCharges));
  order.updatedAt = nowIso();
}

export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Place of supply: buyer's state vs. the supplier's state decides CGST+SGST or IGST. */
function placeOfSupply(db: Database, customer: Customer) {
  return { placeOfSupply: customer.stateCode, isInterState: customer.stateCode !== db.settings.companyStateCode };
}

function buildLines(db: Database, order: SalesOrder, inputs: CreateOrderInput['items']): OrderItem[] {
  return inputs.map((l) => {
    const item = db.items.find((i) => i.id === l.itemId);
    if (!item) throw notFound(`Item ${l.itemId}`);
    if (!db.godowns.some((g) => g.id === l.godownId)) throw notFound(`Godown ${l.godownId}`);
    const step = 10 ** -item.uomPrecision;
    if (Math.abs(Math.round(l.quantity / step) * step - l.quantity) > 1e-9) {
      throw badRequest('UOM_PRECISION', `${item.name} is sold in whole ${item.primaryUom}${item.uomPrecision ? ` (max ${item.uomPrecision} decimals)` : ''}.`);
    }
    return {
      id: uid('oi'),
      orderId: order.id,
      itemId: item.id,
      batchId: null,
      godownId: l.godownId,
      requestedQty: l.quantity,
      verifiedQty: null,
      unitPrice: l.unitPrice,
      gstRate: item.gstRate, // tax rate always comes from the item master, never the client
      ...lineAmounts(l.quantity, l.unitPrice, item.gstRate, order.isInterState),
      isDiscrepancy: false,
      discrepancyReason: null,
      discrepancyNotes: null,
      reservedQty: 0,
    };
  });
}

export function releaseOrder(db: Database, order: SalesOrder) {
  for (const line of order.items) releaseLine(db, line);
}

/** Allocates every line FEFO within its godown, splitting lines that span batches. */
function allocateLines(db: Database, order: SalesOrder, onAllocate: (batchId: string, qty: number) => void) {
  const out: OrderItem[] = [];
  for (const line of order.items) {
    allocateFefo(db, line.itemId, line.godownId, line.requestedQty).forEach((a, i) => {
      onAllocate(a.batchId, a.qty);
      out.push({
        ...line,
        id: i === 0 ? line.id : uid('oi'),
        batchId: a.batchId,
        requestedQty: a.qty,
        verifiedQty: null,
        isDiscrepancy: false,
        discrepancyReason: null,
        discrepancyNotes: null,
        ...lineAmounts(a.qty, line.unitPrice, line.gstRate, order.isInterState),
      });
    });
  }
  order.items = out;
  applyTotals(order);
}

export function creditCheckFor(db: Database, customer: Customer, order: SalesOrder): CreditCheck {
  const { bills: _bills, ...a } = assessCredit(customer, db.bills, db.settings, order.grandTotal, order.paymentMode);
  void _bills;
  const covered = order.creditOverrideApproved && order.creditApprovedAmount != null && order.grandTotal <= order.creditApprovedAmount;
  return {
    ...a,
    previousOutstanding: customer.currentOutstanding,
    newProjectedOutstanding: a.projected,
    creditLimitExceeded: a.applies && a.projected > a.limit,
    overrideRequired: a.applies && a.stage === 'BLOCK' && !covered,
  };
}

/** Locks stock in qty_reserved_in_progress, then routes to inventory or the credit hold queue. */
function submit(db: Database, order: SalesOrder, actorId: string): CreditCheck {
  releaseOrder(db, order);
  allocateLines(db, order, (batchId, qty) => reserve(db, batchId, qty));
  for (const line of order.items) line.reservedQty = line.requestedQty;
  const check = creditCheckFor(db, findCustomer(db, order.customerId), order);
  order.creditReasons = check.reasons;
  if (!check.applies) order.creditStatus = 'APPROVED';
  else if (check.overrideRequired) order.creditStatus = 'BLOCKED';
  else if (check.stage === 'BLOCK') order.creditStatus = 'OVERRIDDEN';
  else order.creditStatus = check.stage === 'WARN' ? 'WARNED' : 'APPROVED';
  order.status = check.overrideRequired ? 'CREDIT_HOLD' : 'PENDING_INVENTORY';
  order.discrepancyNote = null;
  order.discrepancyFlaggedAt = null;
  audit(
    db,
    actorId,
    order.id,
    'SUBMITTED',
    check.overrideRequired
      ? `Credit blocked (${check.reasons.join('; ')}); held for supervisor approval`
      : `Submitted to inventory; stock reserved${order.creditStatus === 'WARNED' ? ` — credit warning: ${check.reasons.join('; ')}` : ''}`,
  );
  return check;
}

export function fiscalYear(d = new Date()) {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/**
 * FW = "Sales ( I ) Instituitions", FR = "Sales (R) Retailers" in Tally. HoReCa and
 * supermarket accounts bill on FW; retail and walk-in counter customers on FR.
 */
export function invoiceSeriesFor(customer: Customer): 'FW' | 'FR' {
  return customer.customerType === 'HORECA' || customer.customerType === 'SUPERMARKET' ? 'FW' : 'FR';
}

function mintInvoice(db: Database, order: SalesOrder) {
  const customer = findCustomer(db, order.customerId);
  const series = invoiceSeriesFor(customer);
  const n = db.series[series]++;
  order.invoiceNo = `${series}-${String(n).padStart(5, '0')}/${fiscalYear()}`;
  order.invoicedAt = nowIso();
  // Blueprint Module E: the IRN is requested on invoice save for registered (B2B) buyers.
  if (needsEInvoice(customer)) order.einvoice = issueEInvoice(db, order, customer, new Date(order.invoicedAt));
  return order.invoiceNo;
}

/** Activity-log line for an IRN minted with the invoice (no-op for B2C invoices). */
export function auditEInvoice(db: Database, actorId: string, order: SalesOrder, refs?: AuditRefs) {
  if (!order.einvoice) return;
  audit(db, actorId, order.id, 'EINVOICE_GENERATED', `${order.invoiceNo}: IRN ${shortIrn(order.einvoice.irn)}, Ack ${order.einvoice.ackNo} (DEMO)`, refs);
}

/** Converts a verified order into a tax invoice: bills stock and mints the number. */
export function finalizeBilling(db: Database, order: SalesOrder) {
  for (const line of order.items) billLine(db, line);
  return mintInvoice(db, order);
}

/** Puts (part of) an invoice on account: a new bill-wise entry due after the credit days. */
export function chargeToAccount(db: Database, order: SalesOrder, amount: number) {
  if (amount <= 0) return;
  const c = findCustomer(db, order.customerId);
  const billDate = localDate();
  order.creditAmount = round2(order.creditAmount + amount);
  order.dueDate = addDays(billDate, c.creditDays);
  c.currentOutstanding = round2(c.currentOutstanding + amount);
  db.bills.push({ id: uid('bill'), customerId: c.id, ref: order.invoiceNo!, billDate, dueDate: order.dueDate, amount, pending: amount, orderId: order.id });
}

/** Next number in the shared receipt series (counter, delivery and collection receipts). */
export const nextReceiptNo = (db: Database) => `RCT-${String(db.series.RCT++).padStart(5, '0')}/${fiscalYear()}`;

/** Trims references and enforces them where the bank needs one (cheque no., UTR). */
export function normalizeTenders(raw: { mode: PaymentComponent['mode']; amount: number; reference?: string }[]): PaymentComponent[] {
  const components = raw.map((c) => ({ mode: c.mode, amount: round2(c.amount), reference: c.reference?.trim() || null }));
  for (const c of components) {
    if ((c.mode === 'CHEQUE' || c.mode === 'BANK') && !c.reference) {
      throw badRequest('REFERENCE_REQUIRED', `${c.mode === 'CHEQUE' ? 'Cheque number' : 'Bank transfer reference'} is required.`);
    }
  }
  return components;
}

/** Auto-receipt (blueprint Module D): one receipt for every non-credit settlement. */
export function issueReceipt(
  db: Database,
  order: SalesOrder,
  components: PaymentComponent[],
  context: Receipt['context'],
  actorId: string,
  change = 0,
) {
  const total = round2(components.reduce((s, c) => s + c.amount, 0));
  if (total <= 0) return null;
  const receipt: Receipt = {
    id: uid('rct'),
    receiptNo: nextReceiptNo(db),
    orderId: order.id,
    customerId: order.customerId,
    components,
    total,
    change: round2(change),
    context,
    allocations: [],
    createdBy: actorId,
    createdAt: nowIso(),
  };
  db.receipts.push(receipt);
  order.receiptIds.push(receipt.id);
  order.amountReceived = round2(order.amountReceived + total);
  return receipt;
}

const settlementMode = (components: PaymentComponent[], creditAmount: number): PaymentMode => {
  const parts = components.length + (creditAmount > 0 ? 1 : 0);
  if (parts > 1) return 'SPLIT';
  return creditAmount > 0 ? 'CREDIT' : components[0]?.mode ?? 'CASH';
};

/** Validates a split payment against the bill total and settles it (receipt + on-account part). */
function settleCounter(db: Database, order: SalesOrder, input: CounterPaymentInput, actorId: string) {
  const pay = parse(counterPaymentSchema, input);
  const components = normalizeTenders(pay.components);
  const tendered = round2(components.reduce((s, c) => s + c.amount, 0) + pay.creditAmount);
  if (Math.abs(tendered - order.grandTotal) > 0.005) {
    throw badRequest(
      'UNBALANCED',
      tendered < order.grandTotal
        ? `Payment is ${inr(round2(order.grandTotal - tendered))} short of the ${inr(order.grandTotal)} bill.`
        : `Payment exceeds the ${inr(order.grandTotal)} bill by ${inr(round2(tendered - order.grandTotal))}. Record extra cash as notes tendered.`,
    );
  }
  const cash = round2(components.filter((c) => c.mode === 'CASH').reduce((s, c) => s + c.amount, 0));
  if (pay.cashTendered != null && pay.cashTendered < cash) throw badRequest('CASH_SHORT', `Notes tendered are less than the ${inr(cash)} cash portion.`);

  if (pay.creditAmount > 0) {
    const customer = findCustomer(db, order.customerId);
    if (customer.creditLimit <= 0) throw badRequest('NO_CREDIT', `${customer.name} has no credit facility; collect the full amount.`);
    const a = assessCredit(customer, db.bills, db.settings, pay.creditAmount, 'CREDIT');
    const covered = order.creditOverrideApproved && order.creditApprovedAmount != null && pay.creditAmount <= order.creditApprovedAmount;
    if (a.stage === 'BLOCK' && !covered) {
      throw conflict('CREDIT_BLOCKED', `On-account portion blocked: ${a.reasons[0]}. Collect payment, or raise a credit order for supervisor approval.`);
    }
  }

  const receipt = issueReceipt(db, order, components, 'COUNTER', actorId, pay.cashTendered != null ? pay.cashTendered - cash : 0);
  chargeToAccount(db, order, pay.creditAmount);
  order.paymentMode = settlementMode(components, pay.creditAmount);
  order.paymentReference = components.map((c) => c.reference).filter(Boolean).join(', ') || null;
  return { receipt, change: receipt?.change ?? 0 };
}

function newOrder(db: Database, body: CreateOrderInput, actorId: string): SalesOrder {
  const id = uid('ord');
  const now = nowIso();
  return {
    id,
    orderNo: `ORD-${new Date().getFullYear()}-${String(db.series.orderNo++).padStart(4, '0')}`,
    invoiceNo: null,
    customerId: body.customerId,
    billingAgentId: actorId,
    inventoryCheckerId: null,
    priceLevel: body.priceLevel,
    status: 'DRAFT',
    priority: body.priority,
    wantedBy: body.wantedBy ?? localDate(),
    deliveryRequired: body.deliveryRequired,
    deliveryTripId: null,
    tripStopPriority: null,
    placeOfSupply: db.settings.companyStateCode,
    isInterState: false,
    subtotal: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    extraCharges: 0,
    roundOff: 0,
    grandTotal: 0,
    paymentMode: body.paymentMode,
    paymentReference: null,
    amountReceived: 0,
    creditAmount: 0,
    receiptIds: [],
    creditStatus: null,
    creditReasons: [],
    creditRequestNote: null,
    creditOverrideApproved: false,
    creditOverrideBy: null,
    creditOverrideNote: null,
    creditApprovedAmount: null,
    invoicedAt: null,
    dueDate: null,
    podPhotoUrl: null,
    podReceiverName: null,
    podNotes: null,
    podGeo: null,
    deliveredByDriverId: null,
    deliveredAt: null,
    discrepancyNote: null,
    discrepancyFlaggedAt: null,
    einvoice: null,
    ewayBill: null,
    items: [],
    createdAt: now,
    updatedAt: now,
  };
}

function upsertDraft(db: Database, body: CreateOrderInput, actorId: string) {
  const customer = findCustomer(db, body.customerId);
  const wantedBy = body.wantedBy ?? addDays(localDate(), body.deliveryRequired ? 1 : 0);
  if (wantedBy < localDate()) throw badRequest('PAST_DATE', 'Wanted-by date cannot be in the past.');
  let order: SalesOrder;
  if (body.orderId) {
    order = findOrder(db, body.orderId);
    assertStatus(order, ['DRAFT'], 'edit');
  } else {
    order = newOrder(db, body, actorId);
    db.orders.push(order);
  }
  Object.assign(order, {
    customerId: body.customerId,
    priceLevel: body.priceLevel,
    deliveryRequired: body.deliveryRequired,
    paymentMode: body.paymentMode,
    priority: body.priority,
    wantedBy,
    creditRequestNote: body.creditRequestNote?.trim() || order.creditRequestNote,
    ...placeOfSupply(db, customer),
  });
  order.items = buildLines(db, order, body.items);
  applyTotals(order);
  return order;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** POST /api/orders */
export function createOrder(input: unknown, actorId: string) {
  const body = parse(createOrderSchema, input);
  return transact((db) => {
    const order = upsertDraft(db, body, actorId);
    let creditCheck: CreditCheck | null = null;
    if (body.submitToInventory) {
      creditCheck = submit(db, order, actorId);
    } else {
      audit(db, actorId, order.id, 'DRAFT_SAVED', 'Draft saved');
    }
    return { ...toOrderView(db, order), creditCheck };
  });
}

/** Immediate Counter Cash Sale (PRD B.1 Action 2): bypasses the picking queue. */
export function createCounterSale(input: unknown, paymentInput: CounterPaymentInput, actorId: string) {
  const body = parse(createOrderSchema, input);
  return transact((db) => {
    const order = upsertDraft(db, { ...body, deliveryRequired: false, paymentMode: 'CASH', wantedBy: localDate() }, actorId);
    allocateLines(db, order, (batchId, qty) => sellDirect(db, batchId, qty));
    for (const line of order.items) line.verifiedQty = line.requestedQty;
    mintInvoice(db, order);
    const { receipt, change } = settleCounter(db, order, paymentInput, actorId);
    order.status = 'COMPLETED_COUNTER';
    order.creditStatus = order.creditAmount > 0 ? 'APPROVED' : null;
    audit(db, actorId, order.id, 'COUNTER_SALE', `Invoice ${order.invoiceNo}${receipt ? `, receipt ${receipt.receiptNo}` : ''} (${order.paymentMode})`, receipt ? { receiptId: receipt.id } : undefined);
    auditEInvoice(db, actorId, order);
    return { ...toOrderView(db, order), paymentStatus: order.creditAmount > 0 ? ('PART_CREDIT' as const) : ('PAID' as const), changeDue: change };
  });
}

/** POST /api/orders/:id/counter-complete — verified counter-pickup orders. */
export function counterComplete(orderId: string, paymentInput: CounterPaymentInput, actorId: string) {
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['VERIFIED'], 'complete at counter');
    if (order.deliveryRequired) throw conflict('DELIVERY_ORDER', `${order.orderNo} is a delivery order; assign it to a vehicle.`);
    finalizeBilling(db, order);
    const { receipt, change } = settleCounter(db, order, paymentInput, actorId);
    order.status = 'COMPLETED_COUNTER';
    order.updatedAt = nowIso();
    audit(db, actorId, order.id, 'COUNTER_COMPLETE', `Invoice ${order.invoiceNo}${receipt ? `, receipt ${receipt.receiptNo}` : ''} (${order.paymentMode})`, receipt ? { receiptId: receipt.id } : undefined);
    auditEInvoice(db, actorId, order);
    return {
      id: order.id,
      invoiceNo: order.invoiceNo,
      status: order.status,
      paymentStatus: order.creditAmount > 0 ? ('PART_CREDIT' as const) : ('PAID' as const),
      changeDue: change,
    };
  });
}

/** PUT /api/orders/:id/adjust — discrepancy resolution (PRD B.2). */
export function adjustOrder(orderId: string, input: unknown, actorId: string) {
  const body = parse(adjustOrderSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['DISCREPANCY_FLAGGED', 'DRAFT'], 'adjust');
    releaseOrder(db, order);
    order.items = buildLines(db, order, body.adjustedItems);
    applyTotals(order);
    audit(db, actorId, order.id, 'ADJUSTED', `Lines adjusted; new total ₹${order.grandTotal}`);
    let creditCheck: CreditCheck | null = null;
    if (body.resubmitToInventory) creditCheck = submit(db, order, actorId);
    return {
      id: order.id,
      status: order.status,
      grandTotal: order.grandTotal,
      creditCheck,
      message:
        order.status === 'CREDIT_HOLD'
          ? 'Order adjusted but credit is blocked; sent for supervisor approval.'
          : 'Order adjusted and resubmitted to godown picking queue.',
    };
  });
}

export function cancelOrder(orderId: string, reason: string, actorId: string) {
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['DRAFT', 'CREDIT_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'VERIFIED'], 'cancel');
    releaseOrder(db, order);
    order.status = 'CANCELLED';
    order.updatedAt = nowIso();
    audit(db, actorId, order.id, 'CANCELLED', reason || 'Cancelled');
    return toOrderView(db, order);
  });
}

// ---------------------------------------------------------------------------
// Admin: credit override (frontend-ui-spec.md §4.9)
// ---------------------------------------------------------------------------

export function approveCreditOverride(orderId: string, input: unknown, adminId: string) {
  const { note } = parse(creditDecisionSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['CREDIT_HOLD'], 'approve credit');
    order.creditOverrideApproved = true;
    order.creditOverrideBy = adminId;
    order.creditOverrideNote = note;
    order.creditApprovedAmount = order.grandTotal;
    order.creditStatus = 'OVERRIDDEN';
    order.status = 'PENDING_INVENTORY';
    order.updatedAt = nowIso();
    audit(db, adminId, order.id, 'CREDIT_OVERRIDE_APPROVED', note);
    return toOrderView(db, order);
  });
}

/** Rejecting returns the order to billing as a draft (e.g. to collect an advance). */
export function rejectCreditOverride(orderId: string, input: unknown, adminId: string) {
  const { note } = parse(creditDecisionSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['CREDIT_HOLD'], 'reject credit');
    releaseOrder(db, order);
    order.creditOverrideApproved = false;
    order.creditOverrideBy = adminId;
    order.creditOverrideNote = `Rejected: ${note}`;
    order.creditApprovedAmount = null;
    order.status = 'DRAFT';
    order.updatedAt = nowIso();
    audit(db, adminId, order.id, 'CREDIT_OVERRIDE_REJECTED', note);
    return toOrderView(db, order);
  });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function listOrders(statuses?: OrderStatus[]) {
  const db = getDb();
  return db.orders
    .filter((o) => !statuses || statuses.includes(o.status))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((o) => toOrderView(db, o));
}

export function getOrder(id: string) {
  const db = getDb();
  return toOrderView(db, findOrder(db, id));
}

export function orderAudit(orderId: string) {
  const db = getDb();
  return db.audit
    .filter((e) => e.orderId === orderId)
    .map((e) => ({ ...e, user: db.users.find((u) => u.id === e.userId) ?? null }));
}

export function listReceipts() {
  const db = getDb();
  return [...db.receipts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => toReceiptView(db, r));
}
