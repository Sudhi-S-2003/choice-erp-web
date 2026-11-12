// Billing module (B) + credit control + settlement. Mirrors api-specification.md §3.
import { lineAmounts, orderTotals, round2 } from '../lib/calc';
import type { AuditRefs, Channel, Customer, Database, InvoiceSeriesKey, OrderItem, OrderStatus, PaymentComponent, PaymentMode, Receipt, SalesOrder, TripStatus } from '../types';
import { CHANNEL_LABEL, CHANNEL_SERIES, channelOf, orderChannel, seriesFor } from './channels';
import { issueEInvoice, needsEInvoice, shortIrn } from './compliance';
import { assessCredit, type CreditAssessment } from './credit';
import { getDb, nowIso, transact, uid } from './db';
import { emailCreditHold, emailInvoiced, emailReceipt } from './email';
import { badRequest, conflict, notFound } from './errors';
import {
  adjustOrderSchema,
  counterPaymentSchema,
  createOrderSchema,
  creditDecisionSchema,
  parse,
  recheckSchema,
  revokeSchema,
  type CounterPaymentInput,
  type CreateOrderInput,
} from './schemas';
import { queueSisterInvoice } from './intercompany';
import { fiscalYear, mintNo } from './numbering';
import { DISCOUNT_REASON_LABEL, LEVEL_LABEL, RATE_REASON_LABEL, applicablePrice, approvalCovers, checkOrder, type PriceCheck } from './pricing';
import { DEMO_ACCESS } from '../data/demoAccess';
import { auditRole, requirePermission } from './roles';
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

/**
 * Appends to the audit trail (blueprint Module L). Entries are never edited or removed. Order entries
 * carry the order's status at that moment (C1), so the activity log replays before → after exactly.
 */
export function audit(db: Database, userId: string, orderId: string | null, action: string, detail: string, refs?: AuditRefs) {
  const status = orderId ? db.orders.find((o) => o.id === orderId)?.status : undefined;
  const role = auditRole(db, userId); // C2: the role the person acted as
  db.audit.push({ id: uid('evt'), at: nowIso(), userId, ...(role && { role }), orderId, action, detail, ...(refs && { refs }), ...(status && { status }) });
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
  Object.assign(order, orderTotals(order.items, order.extraCharges, order.discountAmount ?? 0));
  order.updatedAt = nowIso();
}

export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Place of supply: buyer's state vs. the supplier's state decides CGST+SGST or IGST. */
function placeOfSupply(db: Database, customer: Customer) {
  return { placeOfSupply: customer.stateCode, isInterState: customer.stateCode !== db.settings.companyStateCode };
}

function buildLines(db: Database, order: SalesOrder, inputs: CreateOrderInput['items']): OrderItem[] {
  return inputs.map((l) => {
    const applies = db.items.some((i) => i.id === l.itemId) ? applicablePrice(db, order.customerId, db.items.find((i) => i.id === l.itemId)!, order.priceLevel) : null;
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
      loaded: false,
      // A3: the price that applied, and billing's reason for a different rate (checked at submit).
      listPrice: applies?.price ?? null,
      priceSource: applies?.source ?? 'NONE',
      rateReason: l.rateReason ?? null,
      rateNote: l.rateNote?.trim() || null,
    };
  });
}

// ---------------------------------------------------------------------------
// A3: price rules at submit — reasons, the price hold, line audits
// ---------------------------------------------------------------------------

/**
 * Refuses the order while a reason is missing (a rate other than the price that applies, a discount) and audits each
 * line billed at another rate once per order (rate, price that applied, reason — never a cost). Returns the check.
 */
function enforcePriceRules(db: Database, order: SalesOrder, actorId: string): PriceCheck {
  const check = checkOrder(db, order);
  if (check.missing.length) throw badRequest('PRICE_REASON', `${order.orderNo}: ${check.missing.join('; ')}.`);
  const logged = new Set(db.audit.filter((e) => e.orderId === order.id && e.action === 'RATE_OVERRIDE').map((e) => e.detail));
  const seen = new Set<string>();
  for (const l of check.lines) {
    if (!l.needsReason) continue;
    const line = order.items[l.index];
    const why = `${RATE_REASON_LABEL[line.rateReason!]}${line.rateNote ? `: ${line.rateNote}` : ''}`;
    const detail =
      l.listPrice == null
        ? `${l.name}: ${inr(l.rate)} typed (no list price) — ${why}`
        : `${l.name}: ${inr(l.rate)} instead of the ${l.source === 'CUSTOMER' ? 'customer' : LEVEL_LABEL[order.priceLevel]} price ${inr(l.listPrice)} (${l.deviationPct! > 0 ? '+' : ''}${l.deviationPct}%) — ${why}`;
    if (seen.has(detail) || logged.has(detail)) continue;
    seen.add(detail);
    audit(db, actorId, order.id, 'RATE_OVERRIDE', detail);
  }
  return check;
}

/** A3: an order whose prices need the supervisor waits in PRICE_HOLD (stock stays reserved). */
function holdForPrice(db: Database, order: SalesOrder, check: PriceCheck, actorId: string, refs?: AuditRefs) {
  order.status = 'PRICE_HOLD';
  order.priceHoldReasons = check.holdReasons;
  order.updatedAt = nowIso();
  audit(db, actorId, order.id, 'PRICE_HOLD', `Held for supervisor price approval: ${check.holdReasons.join('; ')}`, refs);
}

/** True (and the order held) when its rates or discount need an approval it does not have. */
function priceGate(db: Database, order: SalesOrder, actorId: string, refs?: AuditRefs) {
  const check = enforcePriceRules(db, order, actorId);
  if (check.needsApproval && !approvalCovers(order.priceApproval, check)) {
    holdForPrice(db, order, check, actorId, refs);
    return true;
  }
  return false;
}

/** A3: records a changed invoice discount (amount and reason) on the audit trail. */
function setDiscount(order: SalesOrder, body: { discountAmount?: number; discountReason?: SalesOrder['discountReason']; discountNote?: string }) {
  const amount = round2(body.discountAmount ?? 0);
  const reason = amount > 0 ? body.discountReason ?? null : null;
  const note = amount > 0 ? body.discountNote?.trim() || null : null;
  const before = { amount: order.discountAmount ?? 0, reason: order.discountReason ?? null, note: order.discountNote ?? null };
  order.discountAmount = amount;
  order.discountReason = reason;
  order.discountNote = note;
  if (before.amount === amount && before.reason === reason && before.note === note) return null;
  return amount > 0
    ? `discount ${inr(before.amount)} → ${inr(amount)} after tax (${reason ? DISCOUNT_REASON_LABEL[reason] : 'no reason'}${note ? `: ${note}` : ''})`
    : `discount ${inr(before.amount)} removed`;
}

export function releaseOrder(db: Database, order: SalesOrder) {
  for (const line of order.items) releaseLine(db, line);
}

/** Allocates lines FEFO within their godown (every line, or those `only` picks), splitting lines that span batches. */
function allocateLines(db: Database, order: SalesOrder, onAllocate: (batchId: string, qty: number) => void, only: (l: OrderItem) => boolean = () => true) {
  const out: OrderItem[] = [];
  for (const line of order.items) {
    if (!only(line)) {
      out.push(line);
      continue;
    }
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
        loaded: false,
        ...lineAmounts(a.qty, line.unitPrice, line.gstRate, order.isInterState),
      });
    });
  }
  order.items = out;
  applyTotals(order);
}

/** Reserves stock for lines that hold none yet (new or changed lines); lines still holding theirs keep it. */
function reserveOpenLines(db: Database, order: SalesOrder) {
  allocateLines(db, order, (batchId, qty) => reserve(db, batchId, qty), (l) => !l.batchId);
  for (const line of order.items) if (line.reservedQty === 0) line.reservedQty = line.requestedQty;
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

/** Runs the two-stage credit check on the order's current total and records the result on it. */
function runCreditCheck(db: Database, order: SalesOrder): CreditCheck {
  const check = creditCheckFor(db, findCustomer(db, order.customerId), order);
  order.creditReasons = check.reasons;
  if (!check.applies) order.creditStatus = 'APPROVED';
  else if (check.overrideRequired) order.creditStatus = 'BLOCKED';
  else if (check.stage === 'BLOCK') order.creditStatus = 'OVERRIDDEN';
  else order.creditStatus = check.stage === 'WARN' ? 'WARNED' : 'APPROVED';
  return check;
}

const creditBlockedDetail = (check: CreditCheck) => `Credit blocked (${check.reasons.join('; ')}); held for supervisor approval`;

/**
 * Locks stock in qty_reserved_in_progress, then routes to inventory or the credit hold queue. A3: rates and a
 * discount that need the supervisor go to the price hold first (credit is checked once they are approved).
 */
function submit(db: Database, order: SalesOrder, actorId: string): CreditCheck | null {
  releaseOrder(db, order);
  allocateLines(db, order, (batchId, qty) => reserve(db, batchId, qty));
  for (const line of order.items) line.reservedQty = line.requestedQty;
  order.discrepancyNote = null;
  order.discrepancyFlaggedAt = null;
  if (priceGate(db, order, actorId)) return null;
  const check = runCreditCheck(db, order);
  order.status = check.overrideRequired ? 'CREDIT_HOLD' : 'PENDING_INVENTORY';
  if (check.overrideRequired) emailCreditHold(db, order, check.reasons, actorId); // F: the customer hears it is on hold
  order.discrepancyNote = null;
  order.discrepancyFlaggedAt = null;
  audit(
    db,
    actorId,
    order.id,
    'SUBMITTED',
    check.overrideRequired
      ? creditBlockedDetail(check)
      : `Submitted to inventory; stock reserved${order.creditStatus === 'WARNED' ? ` — credit warning: ${check.reasons.join('; ')}` : ''}`,
  );
  return check;
}

// A1: the financial year comes from the document's Indian business date (gap G5).
export { fiscalYear };

/**
 * INST = "Sales (I) Institutions" (CTL CW-, FS FW-), RET = "Sales (R)" (CTL CR-, FS FR-), LULU = "Sales - Lulu"
 * (CTL CLU-, FS FLU-). A2: the channel picks the series — the order's own channel, else the customer's.
 */
export function invoiceSeriesFor(customer: Customer, channel?: Channel | null): InvoiceSeriesKey {
  return seriesFor(customer, channel);
}

function mintInvoice(db: Database, order: SalesOrder) {
  const customer = findCustomer(db, order.customerId);
  const at = new Date();
  order.invoiceNo = mintNo(db, invoiceSeriesFor(customer, order.channel), at);
  order.invoicedAt = at.toISOString();
  // Blueprint Module E: the IRN is requested on invoice save for registered (B2B) buyers.
  if (needsEInvoice(customer)) order.einvoice = issueEInvoice(db, order, customer, new Date(order.invoicedAt));
  // A1: a sale to the sister company arrives on its Purchase desk as Incoming once this save commits.
  if (customer.sisterCompany) queueSisterInvoice(order.id);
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
export const nextReceiptNo = (db: Database) => mintNo(db, 'RCT');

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
    recheckReason: null,
    recheckRequestedBy: null,
    recheckRequestedAt: null,
    billingOwnerId: null,
    pickerId: null,
    einvoice: null,
    ewayBill: null,
    discountAmount: 0,
    discountReason: null,
    discountNote: null,
    priceHoldReasons: [],
    priceApproval: null,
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
  const channel = orderChannel(customer, body.channel, body.channelReason);
  const channelChanged = order.channel !== channel.channel || (order.channelReason ?? null) !== channel.reason;
  Object.assign(order, {
    customerId: body.customerId,
    channel: channel.channel,
    channelReason: channel.reason,
    priceLevel: body.priceLevel,
    deliveryRequired: body.deliveryRequired,
    paymentMode: body.paymentMode,
    priority: body.priority,
    wantedBy,
    creditRequestNote: body.creditRequestNote?.trim() || order.creditRequestNote,
    ...placeOfSupply(db, customer),
  });
  const discountChange = setDiscount(order, body);
  order.items = buildLines(db, order, body.items);
  applyTotals(order);
  if (discountChange) audit(db, actorId, order.id, 'DISCOUNT_SET', `${order.orderNo}: ${discountChange}`);
  // A2: billing chose another channel than the customer's for this order (the series follows it).
  if (channel.reason && channelChanged) {
    audit(db, actorId, order.id, 'ORDER_CHANNEL_SET', `${order.orderNo}: billed as ${CHANNEL_LABEL[channel.channel]} (series ${db.series.prefix[CHANNEL_SERIES[channel.channel]]}) instead of ${CHANNEL_LABEL[channelOf(customer)]}: ${channel.reason}`, { customerId: customer.id });
  }
  return order;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/**
 * F: saves a DRAFT inside the caller's transaction, through the same rules as order entry (customer,
 * item master GST, units, wanted-by date, place of supply). Used by scanned customer orders: stock and
 * credit are checked when billing submits the draft, exactly as for a typed one.
 */
export function saveDraftInTx(db: Database, input: CreateOrderInput, actorId: string, detail: string, refs?: AuditRefs) {
  const body = parse(createOrderSchema, { ...input, submitToInventory: false });
  const order = upsertDraft(db, body, actorId);
  audit(db, actorId, order.id, 'DRAFT_SAVED', detail, refs);
  return order;
}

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
    // A3: an instant sale cannot wait for the supervisor: rates or a discount that need approval go through a counter pickup.
    const price = enforcePriceRules(db, order, actorId);
    if (price.needsApproval) {
      throw conflict('PRICE_APPROVAL_NEEDED', `This sale needs the supervisor's price approval (${price.holdReasons.join('; ')}). Submit it as a counter pickup instead; it is billed at the counter once approved.`);
    }
    allocateLines(db, order, (batchId, qty) => sellDirect(db, batchId, qty));
    for (const line of order.items) line.verifiedQty = line.requestedQty;
    mintInvoice(db, order);
    const { receipt, change } = settleCounter(db, order, paymentInput, actorId);
    order.status = 'COMPLETED_COUNTER';
    order.creditStatus = order.creditAmount > 0 ? 'APPROVED' : null;
    audit(db, actorId, order.id, 'COUNTER_SALE', `Invoice ${order.invoiceNo}${receipt ? `, receipt ${receipt.receiptNo}` : ''} (${order.paymentMode})`, receipt ? { receiptId: receipt.id } : undefined);
    auditEInvoice(db, actorId, order);
    emailInvoiced(db, order, actorId);
    emailReceipt(db, receipt, actorId);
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
    emailInvoiced(db, order, actorId);
    emailReceipt(db, receipt, actorId);
    return {
      id: order.id,
      invoiceNo: order.invoiceNo,
      status: order.status,
      paymentStatus: order.creditAmount > 0 ? ('PART_CREDIT' as const) : ('PAID' as const),
      changeDue: change,
    };
  });
}

// ---------------------------------------------------------------------------
// C1: edits before release, recheck, revoke from truck
// ---------------------------------------------------------------------------

/** Statuses billing can still edit: everything before release (a counter pickup: before payment). */
export const EDITABLE_STATUSES: OrderStatus[] = ['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'VERIFIED', 'RECHECK', 'LOADING', 'LOAD_CHECKED'];
/** A trip whose load can still change: assigned, not yet released by billing. */
export const LOADING_TRIP: TripStatus[] = ['LOADING', 'LOAD_CHECKED'];
/** A recheck can be asked for once the godown has verified, until release. */
export const RECHECKABLE: OrderStatus[] = ['VERIFIED', 'LOADING', 'LOAD_CHECKED'];

/** D: an invoiced order is never editable, including one returned to the depot and loading again. */
export const isEditable = (o: Pick<SalesOrder, 'status' | 'invoiceNo'>) => EDITABLE_STATUSES.includes(o.status) && !o.invoiceNo;

/** D: an order returned to the depot (already invoiced) that is on a truck being loaded again. */
export const isReloading = (o: Pick<SalesOrder, 'status' | 'invoiceNo'>) => !!o.invoiceNo && (o.status === 'LOADING' || o.status === 'LOAD_CHECKED');

export function findTrip(db: Database, id: string) {
  const t = db.trips.find((x) => x.id === id);
  if (!t) throw notFound(`Trip ${id}`);
  return t;
}

/** Refuses any change once the order is invoiced: released on a trip (or started), paid at the counter, or cancelled. */
export function assertBeforeRelease(db: Database, order: SalesOrder, action: string) {
  if (isEditable(order)) return;
  if (isReloading(order) || order.status === 'RETURNED_TO_DEPOT') {
    throw conflict('ORDER_LOCKED', `${order.orderNo} is already invoiced as ${order.invoiceNo} (returned to the depot); it can no longer be ${action}. Take it off the truck instead if it should not go.`);
  }
  const trip = order.deliveryTripId ? db.trips.find((t) => t.id === order.deliveryTripId) : undefined;
  const where =
    order.status === 'COMPLETED_COUNTER'
      ? `was completed at the counter as ${order.invoiceNo}`
      : order.status === 'CANCELLED'
        ? 'is cancelled'
        : trip
          ? `was released on ${trip.tripNumber} as ${order.invoiceNo}${order.status === 'ASSIGNED_TO_VEHICLE' ? '' : order.status === 'DELIVERED' ? ' and delivered' : ' and the trip has started'}`
          : `is ${order.status}`;
  throw conflict('ORDER_LOCKED', `${order.orderNo} ${where}; it can no longer be ${action}.`);
}

/**
 * Keeps a loading trip's status in step with its orders: back to LOADING when the load of a
 * load-checked truck changes, CANCELLED once its last order has been taken off.
 */
export function syncTripStatus(db: Database, tripId: string | null, actorId: string, contentsChanged = false) {
  const trip = tripId ? db.trips.find((t) => t.id === tripId) : undefined;
  if (!trip || !LOADING_TRIP.includes(trip.status)) return;
  const stops = db.orders.filter((o) => o.deliveryTripId === trip.id);
  const now = nowIso();
  if (stops.length === 0) {
    trip.status = 'CANCELLED';
    trip.loadCheckedBy = null;
    trip.loadCheckedAt = null;
    trip.closedAt = now;
    trip.updatedAt = now;
    const reg = db.vehicles.find((v) => v.id === trip.vehicleId)?.regNumber ?? '';
    audit(db, actorId, null, 'TRIP_CANCELLED', `${trip.tripNumber} cancelled before release: no orders left on ${reg}`, { tripId: trip.id });
    return;
  }
  if (trip.status === 'LOAD_CHECKED' && (contentsChanged || stops.some((o) => o.status !== 'LOAD_CHECKED'))) {
    trip.status = 'LOADING';
    trip.loadCheckedBy = null;
    trip.loadCheckedAt = null;
    trip.updatedAt = now;
  }
}

/** Takes an order off its (unreleased) trip: the stop, its freight and the load ticks go with it. */
function detachFromTrip(order: SalesOrder) {
  const tripId = order.deliveryTripId;
  if (!tripId) return null;
  order.deliveryTripId = null;
  order.tripStopPriority = null;
  order.extraCharges = 0;
  for (const l of order.items) l.loaded = false;
  applyTotals(order);
  return tripId;
}

const qtyText = (n: number, uom: string) => `${n} ${uom}`;

/**
 * Applies edited lines to a submitted order. A line that keeps its item, godown and quantity and still
 * holds its stock keeps its batch, reservation, pick verification and load tick (a rate change only
 * re-prices it). Changed and new lines release what they held and wait to be re-reserved and re-picked;
 * removed lines release their stock.
 */
function applyLineEdits(db: Database, order: SalesOrder, inputs: CreateOrderInput['items']) {
  const pool = [...order.items];
  const next: OrderItem[] = [];
  const changes: string[] = [];
  let contentChanged = false;
  const itemOf = (id: string) => db.items.find((i) => i.id === id)!;
  for (const input of inputs) {
    const [fresh] = buildLines(db, order, [input]); // validates item, godown and UOM precision
    const item = itemOf(input.itemId);
    const same = (l: OrderItem) => l.itemId === input.itemId && l.godownId === input.godownId;
    let i = input.lineId ? pool.findIndex((l) => l.id === input.lineId && same(l)) : -1;
    if (i < 0) i = pool.findIndex((l) => same(l) && l.requestedQty === input.quantity);
    if (i < 0 && !input.lineId) i = pool.findIndex(same);
    const old = i >= 0 ? pool.splice(i, 1)[0] : null;
    if (!old) {
      changes.push(`${item.name}: added ${qtyText(input.quantity, item.primaryUom)} @ ${inr(input.unitPrice)}`);
      contentChanged = true;
      next.push(fresh);
      continue;
    }
    const sameQty = old.requestedQty === input.quantity;
    const rate = old.unitPrice !== input.unitPrice ? `rate ${inr(old.unitPrice)} → ${inr(input.unitPrice)}` : '';
    // A3: a kept line takes the price that applies now and billing's reason from the edit.
    const priced = { listPrice: fresh.listPrice, priceSource: fresh.priceSource, rateReason: fresh.rateReason, rateNote: fresh.rateNote };
    if (sameQty && !old.isDiscrepancy && !!old.batchId && old.reservedQty === old.requestedQty) {
      if (rate) {
        changes.push(`${item.name}: ${rate}`);
        Object.assign(old, { unitPrice: input.unitPrice }, lineAmounts(old.requestedQty, input.unitPrice, old.gstRate, order.isInterState));
      }
      Object.assign(old, priced);
      next.push(old);
      continue;
    }
    releaseLine(db, old);
    changes.push(
      `${item.name}: ${sameQty ? `${qtyText(old.requestedQty, item.primaryUom)} to re-pick` : `${old.requestedQty} → ${qtyText(input.quantity, item.primaryUom)}`}${rate ? `, ${rate}` : ''}`,
    );
    contentChanged = true;
    next.push({ ...fresh, id: old.id });
  }
  for (const gone of pool) {
    releaseLine(db, gone);
    const item = itemOf(gone.itemId);
    changes.push(`${item.name}: removed ${qtyText(gone.requestedQty, item.primaryUom)}`);
    contentChanged = true;
  }
  order.items = next;
  applyTotals(order);
  return { changes, contentChanged };
}

/**
 * Where an edited order goes next: credit hold if a raised total is now blocked, the godown for lines
 * still to pick, otherwise back onto its truck for security's re-check, or into dispatch staging.
 */
function routeAfterEdit(db: Database, order: SalesOrder, prev: OrderStatus, opts: { checkCredit: boolean; contentChanged: boolean }, actorId: string) {
  reserveOpenLines(db, order);
  const trip = order.deliveryTripId ? db.trips.find((t) => t.id === order.deliveryTripId) : undefined;
  const tripRef = trip ? { tripId: trip.id } : undefined;
  if (trip && opts.contentChanged) for (const l of order.items) l.loaded = false; // security re-checks the whole order
  // A3: a rate cut, a line below cost or a discount over the limit that the last approval does not cover.
  if (priceGate(db, order, actorId, tripRef)) {
    syncTripStatus(db, order.deliveryTripId, actorId, opts.contentChanged);
    return null;
  }
  let check: CreditCheck | null = null;
  if (opts.checkCredit) {
    check = runCreditCheck(db, order);
    if (check.overrideRequired) {
      order.status = 'CREDIT_HOLD';
      order.updatedAt = nowIso();
      emailCreditHold(db, order, check.reasons, actorId);
      audit(db, actorId, order.id, 'SUBMITTED', creditBlockedDetail(check), tripRef);
      syncTripStatus(db, order.deliveryTripId, actorId, opts.contentChanged);
      return check;
    }
  }
  const toPick = order.items.filter((l) => l.verifiedQty == null).length;
  const warning = check && order.creditStatus === 'WARNED' ? ` — credit warning: ${check.reasons.join('; ')}` : '';
  if (prev === 'RECHECK') {
    order.status = 'RECHECK'; // the godown's recheck covers every line, edited ones included
  } else if (toPick > 0) {
    order.status = 'PENDING_INVENTORY';
    const kept = order.items.length - toPick;
    audit(
      db,
      actorId,
      order.id,
      'SUBMITTED',
      `Submitted to inventory; ${toPick} line(s) to pick${kept ? `, ${kept} kept as verified` : ''}${trip ? `; stays on ${trip.tripNumber} for the security re-check` : ''}${warning}`,
      tripRef,
    );
  } else if (trip) {
    const stay = !opts.contentChanged && (prev === 'LOADING' || prev === 'LOAD_CHECKED');
    order.status = stay ? prev : 'LOADING';
    if (!stay) audit(db, actorId, order.id, 'LOAD_RECHECK', `Load changed on ${trip.tripNumber}; security must re-check this order before sign-off`, tripRef);
  } else {
    order.status = 'VERIFIED';
    if (prev !== 'VERIFIED') audit(db, actorId, order.id, 'RESTAGED', 'Every line is verified; back in dispatch staging');
  }
  order.updatedAt = nowIso();
  syncTripStatus(db, order.deliveryTripId, actorId, opts.contentChanged);
  return check;
}

const EDIT_MESSAGES: Partial<Record<OrderStatus, string>> = {
  CREDIT_HOLD: 'Order adjusted but credit is blocked; sent for supervisor approval.',
  PRICE_HOLD: 'Order adjusted; its prices need the supervisor’s approval first.',
  PENDING_INVENTORY: 'Order adjusted; the changed lines are in the godown picking queue.',
  RECHECK: 'Order adjusted; the godown recheck covers every line.',
  LOADING: 'Order adjusted; security must re-check it on the truck.',
  LOAD_CHECKED: 'Order adjusted; the load check still stands.',
  VERIFIED: 'Order adjusted; it stays in dispatch staging.',
  DRAFT: 'Draft adjusted.',
};

/**
 * PUT /api/orders/:id/adjust — discrepancy resolution (PRD B.2) and, from C1, any edit before release:
 * quantity, rate, removed and added lines. Changed lines go back to the godown; a raised total re-runs
 * the credit check (an approved override still covers up to the approved amount).
 */
export function adjustOrder(orderId: string, input: unknown, actorId: string) {
  const body = parse(adjustOrderSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertBeforeRelease(db, order, 'edited');
    const prev = order.status;
    const before = order.grandTotal;
    const levelChange = body.priceLevel && body.priceLevel !== order.priceLevel ? `price level ${order.priceLevel} → ${body.priceLevel}` : null;
    if (body.priceLevel) order.priceLevel = body.priceLevel;
    if (body.creditRequestNote?.trim()) order.creditRequestNote = body.creditRequestNote.trim();
    // A3: the discount is part of the edit (absent = unchanged, for older callers).
    const discountChange = body.discountAmount !== undefined ? setDiscount(order, body) : null;
    let creditCheck: CreditCheck | null = null;
    if (prev === 'DRAFT') {
      order.items = buildLines(db, order, body.adjustedItems);
      applyTotals(order);
      audit(db, actorId, order.id, 'ADJUSTED', `Lines adjusted; new total ₹${order.grandTotal}`);
      if (discountChange) audit(db, actorId, order.id, 'DISCOUNT_SET', `${order.orderNo}: ${discountChange}`);
      if (body.resubmitToInventory) creditCheck = submit(db, order, actorId);
    } else {
      const { changes, contentChanged } = applyLineEdits(db, order, body.adjustedItems);
      if (levelChange) changes.unshift(levelChange);
      if (discountChange) changes.push(discountChange);
      if (changes.length === 0) throw badRequest('NO_CHANGES', `Nothing on ${order.orderNo} was changed.`);
      audit(
        db,
        actorId,
        order.id,
        'ADJUSTED',
        `Lines adjusted: ${changes.join('; ')}; total ${inr(before)} → ${inr(order.grandTotal)}`,
        order.deliveryTripId ? { tripId: order.deliveryTripId } : undefined,
      );
      const checkCredit = order.grandTotal > before || prev === 'CREDIT_HOLD' || prev === 'DISCREPANCY_FLAGGED';
      creditCheck = routeAfterEdit(db, order, prev, { checkCredit, contentChanged }, actorId);
    }
    return {
      id: order.id,
      status: order.status,
      grandTotal: order.grandTotal,
      creditCheck,
      message: EDIT_MESSAGES[order.status] ?? 'Order adjusted.',
    };
  });
}

/** Shared by billing / godown / security rechecks and security's line flags: the godown re-verifies every line. */
export function startRecheck(db: Database, order: SalesOrder, reason: string, actorId: string, action: 'RECHECK_REQUESTED' | 'LOAD_LINE_FLAGGED', detail: string) {
  const now = nowIso();
  order.recheckReason = reason;
  order.recheckRequestedBy = actorId;
  order.recheckRequestedAt = now;
  for (const l of order.items) {
    l.verifiedQty = null;
    l.loaded = false;
  }
  order.status = 'RECHECK';
  order.updatedAt = now;
  audit(db, actorId, order.id, action, detail, order.deliveryTripId ? { tripId: order.deliveryTripId } : undefined);
  syncTripStatus(db, order.deliveryTripId, actorId);
}

/** POST /api/orders/:id/recheck — godown, billing or security, from VERIFIED until release. */
export function requestRecheck(orderId: string, input: unknown, actorId: string) {
  const { reason } = parse(recheckSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertBeforeRelease(db, order, 'sent for a recheck');
    assertStatus(order, RECHECKABLE, 'request a recheck');
    const trip = order.deliveryTripId ? findTrip(db, order.deliveryTripId) : null;
    const by = db.users.find((u) => u.id === actorId);
    startRecheck(db, order, reason, actorId, 'RECHECK_REQUESTED', `Recheck requested${by ? ` by ${by.fullName.split(' (')[0]}` : ''}${trip ? ` on ${trip.tripNumber}` : ''}: ${reason}`);
    return toOrderView(db, order);
  });
}

/** POST /api/orders/:id/revoke — billing takes an order off its truck before release; it returns to staging. */
export function revokeFromTrip(orderId: string, input: unknown, actorId: string) {
  const { reason } = parse(revokeSchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    // D: an invoiced order back on a loading truck goes back to the depot, keeping its invoice and freight.
    const reloading = isReloading(order);
    if (!reloading) assertBeforeRelease(db, order, 'revoked from its truck');
    if (!order.deliveryTripId) throw conflict('NOT_ON_TRUCK', `${order.orderNo} is not on a truck.`);
    const trip = findTrip(db, order.deliveryTripId);
    const reg = db.vehicles.find((v) => v.id === trip.vehicleId)?.regNumber ?? '';
    if (reloading) {
      order.deliveryTripId = null;
      order.tripStopPriority = null;
      for (const l of order.items) l.loaded = false;
      order.status = 'RETURNED_TO_DEPOT';
    } else {
      detachFromTrip(order);
      if (order.status === 'LOADING' || order.status === 'LOAD_CHECKED') order.status = 'VERIFIED';
    }
    order.updatedAt = nowIso();
    const note = reason?.trim();
    audit(
      db,
      actorId,
      order.id,
      'REVOKED_FROM_TRIP',
      `Revoked from ${trip.tripNumber} on ${reg}${note ? `: ${note}` : ''}; ${
        order.status === 'VERIFIED' ? 'back in dispatch staging' : order.status === 'RETURNED_TO_DEPOT' ? `back at the depot, still invoiced as ${order.invoiceNo}` : `stays ${order.status}`
      }`,
      { tripId: trip.id },
    );
    // The truck's contents changed: security signs the remaining load off again.
    syncTripStatus(db, trip.id, actorId, true);
    return toOrderView(db, order);
  });
}

export function cancelOrder(orderId: string, reason: string, actorId: string) {
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'VERIFIED'], 'cancel');
    releaseOrder(db, order);
    const tripId = detachFromTrip(order);
    order.status = 'CANCELLED';
    order.updatedAt = nowIso();
    audit(db, actorId, order.id, 'CANCELLED', reason || 'Cancelled', tripId ? { tripId } : undefined);
    syncTripStatus(db, tripId, actorId, true);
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
    // A first hold goes to the godown; a hold raised by an edit after picking returns to its truck or to staging.
    order.status = order.items.some((l) => l.verifiedQty == null) ? 'PENDING_INVENTORY' : order.deliveryTripId ? 'LOADING' : 'VERIFIED';
    order.updatedAt = nowIso();
    audit(db, adminId, order.id, 'CREDIT_OVERRIDE_APPROVED', note, order.deliveryTripId ? { tripId: order.deliveryTripId } : undefined);
    syncTripStatus(db, order.deliveryTripId, adminId);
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
    const tripId = detachFromTrip(order);
    order.creditOverrideApproved = false;
    order.creditOverrideBy = adminId;
    order.creditOverrideNote = `Rejected: ${note}`;
    order.creditApprovedAmount = null;
    order.status = 'DRAFT';
    order.updatedAt = nowIso();
    audit(db, adminId, order.id, 'CREDIT_OVERRIDE_REJECTED', tripId ? `${note} (taken off its truck)` : note, tripId ? { tripId } : undefined);
    syncTripStatus(db, tripId, adminId, true);
    return toOrderView(db, order);
  });
}

// ---------------------------------------------------------------------------
// A3: the supervisor's price approval (like the credit hold)
// ---------------------------------------------------------------------------

/** POST /api/orders/:id/price-approve — approves the rates and discount as they stand; then the credit check runs. */
export function approvePriceHold(orderId: string, input: unknown, adminId: string) {
  const { note } = parse(creditDecisionSchema, input);
  return transact((db) => {
    requirePermission(db, adminId, DEMO_ACCESS.priceDecide, 'Only the supervisor can approve prices');
    const order = findOrder(db, orderId);
    assertStatus(order, ['PRICE_HOLD'], 'approve prices');
    const check = checkOrder(db, order);
    order.priceApproval = {
      by: adminId, at: nowIso(), note,
      lines: check.lines.filter((l) => l.cutHold || l.belowCost).map((l) => ({ itemId: l.itemId, rate: l.rate })),
      discount: order.discountAmount ?? 0,
    };
    const refs = order.deliveryTripId ? { tripId: order.deliveryTripId } : undefined;
    audit(db, adminId, order.id, 'PRICE_APPROVED', `${(order.priceHoldReasons ?? []).join('; ')} — approved: ${note}`, refs);
    // A first hold goes on to the credit check and the godown; a hold raised by an edit after picking returns to its truck or to staging.
    const credit = runCreditCheck(db, order);
    if (credit.overrideRequired) {
      order.status = 'CREDIT_HOLD';
      emailCreditHold(db, order, credit.reasons, adminId);
      audit(db, adminId, order.id, 'SUBMITTED', creditBlockedDetail(credit), refs);
    } else if (order.items.some((l) => l.verifiedQty == null)) {
      order.status = 'PENDING_INVENTORY';
      audit(db, adminId, order.id, 'SUBMITTED', `Submitted to inventory after price approval; stock reserved${order.creditStatus === 'WARNED' ? ` — credit warning: ${credit.reasons.join('; ')}` : ''}`, refs);
    } else {
      order.status = order.deliveryTripId ? 'LOADING' : 'VERIFIED';
    }
    order.updatedAt = nowIso();
    syncTripStatus(db, order.deliveryTripId, adminId);
    return toOrderView(db, order);
  });
}

/** POST /api/orders/:id/price-reject — back to billing as a draft; stock released. */
export function rejectPriceHold(orderId: string, input: unknown, adminId: string) {
  const { note } = parse(creditDecisionSchema, input);
  return transact((db) => {
    requirePermission(db, adminId, DEMO_ACCESS.priceDecide, 'Only the supervisor can reject prices');
    const order = findOrder(db, orderId);
    assertStatus(order, ['PRICE_HOLD'], 'reject prices');
    releaseOrder(db, order);
    const tripId = detachFromTrip(order);
    order.status = 'DRAFT';
    order.updatedAt = nowIso();
    audit(db, adminId, order.id, 'PRICE_REJECTED', `${note}${tripId ? ' (taken off its truck)' : ''}`, tripId ? { tripId } : undefined);
    syncTripStatus(db, tripId, adminId, true);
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
