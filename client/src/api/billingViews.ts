// The live billing answers (./orders.ts, ./receivables.ts) in the shapes the billing screens read (domain/views.ts
// OrderView, the price check, the credit check, the overview); hooks/useApi.ts and hooks/useBillingActions.ts call them.
//
// Where the API sends less than a screen reads, the gap is filled from what the screen already has loaded (the live
// customers, godowns, items and staff, passed in as `lookups`), else with a stand-in built from the order itself (the
// customer's name and GSTIN, a line's SKU, name, unit and GST). A trip and its vehicle come with Stage 5 (null here).
import type { AgeBucket, CustomerLedger, LedgerEntry } from '../domain/collections';
import type { CounterDay, CounterReceipt, CounterTrip, DriverTripCash, HandoverWithTrip, MyCash } from '../domain/counter';
import type { CreditAssessment } from '../domain/credit';
import type { CreditNotePreview, CreditNoteView, InvoiceForCredit } from '../domain/creditNotes';
import type { OfficeCashOverview, OfficeCashRow, PettyView } from '../domain/officeCash';
import type { CreditCheck } from '../domain/orders';
import type { LineCheck, PriceCheck } from '../domain/pricing';
import { auditDetail, systemActor } from '../domain/auditWords';
import { tallyFieldsOf } from '../domain/tallyRequest';
import type { ClaimTagView, CustomerView, ItemView, OrderAllowanceView, OrderLineView, OrderView, ReceiptView } from '../domain/views';
import type {
  AuditEvent,
  CashHandover,
  Channel,
  Company,
  CounterClosing,
  CreditNoteReason,
  CreditStatus,
  DeliveryTrip,
  DiscountReason,
  DiscrepancyReason,
  ExpenseHead,
  Godown,
  OfficeCashKind,
  OrderPriority,
  OrderStatus,
  PaymentMode,
  PettyVoucherStatus,
  PriceSource,
  RateReason,
  TenderMode,
  TripStatus,
  User,
  UserRole,
  Vehicle,
} from '../types';
import { toOrderInvoices } from './invoiceParts';
import type { ApiAuditEntry, ApiClaim, ApiCreditCheck, ApiOrder, ApiOrderDetail, ApiOrderSummary, ApiOverview, ApiPriceCheck } from './orders';
import type {
  ApiBookRow,
  ApiClosing,
  ApiCounterDay,
  ApiCreditableInvoice,
  ApiCreditableInvoiceRow,
  ApiCreditNote,
  ApiCreditNoteRow,
  ApiCreditNotePreview,
  ApiCustomerCreditCheck,
  ApiDriverTripCash,
  ApiHandover,
  ApiLedger,
  ApiMyCash,
  ApiOfficeCash,
  ApiReceiptListItem,
  ApiReceivableRow,
  ApiTrip,
} from './receivables';

// ---------------------------------------------------------------- what a screen already has loaded

export interface OrderLookups {
  customers?: ReadonlyMap<string, CustomerView>;
  godowns?: ReadonlyMap<string, Godown>;
  items?: ReadonlyMap<string, ItemView>;
  users?: ReadonlyMap<string, User>;
  /** The invoicing company (null where the person may not read the company profiles: a stand-in by code). */
  company?: Company | null;
}

const userStub = (id: string | null | undefined, lookups: OrderLookups, fullName?: string): User | null =>
  id ? (lookups.users?.get(id) ?? { id, username: id, fullName: fullName ?? systemActor(id) ?? id, roles: [] as UserRole[], phone: '' }) : null;

/**
 * 0.2.0 C2: the customer a receipt or credit note prints: what the document froze when it was made (the service keeps it),
 * over the directory's row for what it did not freeze. Before, the live directory came first, so a customer renamed or
 * given a GSTIN later printed on an old document. An answer that names only the id (a collection's own answer, made a
 * moment ago) takes the directory's row.
 */
export function documentCustomer(
  customerId: string,
  doc: { name: string; code?: string; gstin?: string | null; phone?: string; address?: string; area?: string; pincode?: string; stateCode?: string },
  lookups: OrderLookups,
): CustomerView {
  const base = customerOf({ customerId, customerName: doc.name || customerId, customerGstin: doc.gstin ?? null, placeOfSupply: doc.stateCode }, lookups);
  if (!doc.name) return base;
  const { code, name, phone, address, area, pincode, stateCode } = doc;
  const frozen = Object.fromEntries(Object.entries({ code, name, phone, address, area, pincode, stateCode }).filter(([, value]) => typeof value === 'string' && value !== ''));
  return { ...base, ...frozen, gstin: doc.gstin ?? null };
}

function customerOf(o: Pick<ApiOrder, 'customerId' | 'customerName'> & Partial<Pick<ApiOrder, 'customerGstin' | 'placeOfSupply'>>, lookups: OrderLookups): CustomerView {
  const known = lookups.customers?.get(o.customerId);
  if (known) return known;
  // Not in the loaded directory (another page, or a customer added since): what the order itself says
  return {
    id: o.customerId,
    code: '',
    name: o.customerName,
    customerType: 'HORECA',
    gstin: o.customerGstin ?? null,
    address: '',
    area: '',
    pincode: '',
    distanceKm: 0,
    phone: '',
    stateCode: o.placeOfSupply ?? '',
    creditLimit: 0,
    currentOutstanding: 0,
    creditDays: 0,
    creditCycle: null,
    active: true,
    priceLevelId: null,
    priceLevelCode: null,
    email: null,
    channel: 'INSTITUTIONAL',
    seriesPrefix: '',
    owner: null,
    availableCredit: 0,
    isOverdue: false,
    standing: { stage: 'GOOD', reasons: [], applies: false, limit: 0, outstanding: 0, overdueAmount: 0, oldestOverdueDays: 0, available: 0, orderAmount: 0, projected: 0, availableAfter: 0, utilisationPct: 0, bills: [] },
  };
}

/** The invoicing company: the loaded profile, else a stand-in named by its code. */
export const companyOf = (companyId: string, lookups: OrderLookups): Company =>
  lookups.company ?? { id: companyId, code: companyId, name: companyId, gstin: '', pan: '', stateCode: '', address: '', city: '', phone: '', email: '', fssai: '', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' };

const godownOf = (godownId: string, companyId: string, lookups: OrderLookups): Godown =>
  lookups.godowns?.get(godownId) ?? { id: godownId, companyId, name: godownId, code: godownId, address: '', pincode: '' };

// ---------------------------------------------------------------- orders

/** A claim tag as the screens read it (A10), the tagger named from the staff directory when it is loaded. */
function claimOf(c: ApiClaim | null | undefined, lookups: OrderLookups): ClaimTagView | null {
  if (!c) return null;
  return { ...c, byUser: userStub(c.by, lookups) };
}

function lineOf(l: ApiOrder['items'][number], o: ApiOrder, lookups: OrderLookups): OrderLineView {
  const known = lookups.items?.get(l.itemId);
  return {
    id: l.id,
    orderId: o.id,
    itemId: l.itemId,
    batchId: l.batchId ?? null,
    godownId: l.godownId,
    requestedQty: l.requestedQty,
    verifiedQty: l.verifiedQty,
    unitPrice: l.unitPrice,
    gstRate: l.gstRate,
    taxableAmount: l.taxableAmount,
    cgstAmount: l.cgstAmount,
    sgstAmount: l.sgstAmount,
    igstAmount: l.igstAmount,
    lineTotal: l.lineTotal,
    isDiscrepancy: l.isDiscrepancy,
    discrepancyReason: (l.discrepancyReason ?? null) as DiscrepancyReason | null,
    discrepancyNotes: l.discrepancyNotes ?? null,
    reservedQty: l.reservedQty,
    loaded: l.loaded,
    listPrice: l.listPrice,
    priceSource: l.priceSource as PriceSource,
    rateReason: (l.rateReason ?? null) as RateReason | null,
    rateNote: l.rateNote ?? null,
    // 0.1.0 (A7): the batch choice and its shelf note, and on a WRONG_BATCH line what the godown picked; (A10) the line's claim
    chosenBatchId: l.chosenBatchId ?? null,
    shelfNote: l.shelfNote ?? null,
    pickedBatch: l.pickedBatch ?? null,
    claim: claimOf(l.claim, lookups),
    // Billing never sees cost: the item without its purchase rate
    item: {
      id: l.itemId,
      sku: l.sku,
      name: l.itemName,
      primaryUom: l.uom,
      uomPrecision: known?.uomPrecision ?? 3,
      hsnCode: l.hsnCode ?? known?.hsnCode ?? '',
      gstRate: l.gstRate,
      mrp: known?.mrp ?? 0,
      reorderLevel: known?.reorderLevel ?? 0,
      shortCode: known?.shortCode ?? null,
      group: known?.group ?? '',
    },
    godown: godownOf(l.godownId, o.companyId, lookups),
    batch: null,
  };
}

/** The trip's status the order's own status pins down while it is on the truck. */
const TRIP_STATUS_OF_ORDER: Partial<Record<string, TripStatus>> = { LOADING: 'LOADING', LOAD_CHECKED: 'LOAD_CHECKED', ASSIGNED_TO_VEHICLE: 'STAGED', OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY' };

/**
 * The trip an order is on, as far as the order tells (GET /orders and GET /orders/:id send `deliveryTripId`, `tripNumber`
 * and `vehicleReg`, not the trip): its id and number. Route, distance and people are not on the order (empty here). Once an
 * order is delivered or back at the depot it cannot say whether its trip is still out or closed, so a screen that shows the
 * trip's status, route or distance reads the trip itself (useTrip); invoices and confirmations need only the number.
 */
export function tripOfOrder(o: Pick<ApiOrder, 'deliveryTripId' | 'tripNumber' | 'status' | 'createdAt' | 'updatedAt'>): DeliveryTrip | null {
  if (!o.deliveryTripId || !o.tripNumber) return null;
  return {
    id: o.deliveryTripId,
    tripNumber: o.tripNumber,
    vehicleId: '',
    driverId: '',
    routeName: '',
    startOdometer: null,
    endOdometer: null,
    totalDistance: null,
    status: TRIP_STATUS_OF_ORDER[o.status] ?? 'OUT_FOR_DELIVERY',
    loadCheckedBy: null,
    loadCheckedAt: null,
    releasedBy: null,
    releasedAt: null,
    securityId: null,
    collectorId: null,
    startedAt: null,
    closedAt: null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    takenFromYardId: null,
    recordedYardId: null,
    parkedAtYardId: null,
  };
}

/** The vehicle an order went (or goes) on, as far as the order tells: its registration number alone. */
export function vehicleOfOrder(o: Pick<ApiOrder, 'vehicleReg'>): Vehicle | null {
  return o.vehicleReg ? { id: '', regNumber: o.vehicleReg, model: '', payloadCapacity: 0, currentOdometer: 0, currentYardId: null } : null;
}

/** A live order (from POST /orders, a counter sale or GET /orders/:id) as the screens' OrderView. */
export function toOrderView(o: ApiOrder | ApiOrderDetail, lookups: OrderLookups = {}): OrderView {
  const receipts = 'receipts' in o ? o.receipts : [];
  return {
    id: o.id,
    companyCode: o.companyId === 'FS' ? 'FS' : 'CTL',
    orderNo: o.orderNo,
    invoiceNo: o.invoiceNo ?? null,
    origin: o.origin ?? null,
    customerId: o.customerId,
    billingAgentId: o.billingAgentId,
    inventoryCheckerId: o.inventoryCheckerId ?? null,
    priceLevel: o.priceLevel,
    status: o.status as OrderStatus,
    priority: o.priority as OrderPriority,
    wantedBy: o.wantedBy ?? '',
    deliveryRequired: o.deliveryRequired,
    deliveryTripId: o.deliveryTripId ?? null,
    tripStopPriority: o.tripStopPriority ?? null,
    placeOfSupply: o.placeOfSupply,
    isInterState: o.isInterState,
    shipTo: o.shipTo ? { name: o.shipTo.name, address: o.shipTo.address ?? '', city: o.shipTo.city ?? '', pincode: o.shipTo.pincode ?? '', stateCode: o.shipTo.stateCode ?? '', stateLabel: o.shipTo.stateLabel ?? null, gstin: o.shipTo.gstin ?? null } : null,
    thirdPartyDelivery: !!o.thirdPartyDelivery,
    subtotal: o.subtotal,
    cgstAmount: o.cgstAmount,
    sgstAmount: o.sgstAmount,
    igstAmount: o.igstAmount,
    extraCharges: o.extraCharges,
    freightCgst: o.freightCgst ?? 0,
    freightSgst: o.freightSgst ?? 0,
    freightIgst: o.freightIgst ?? 0,
    roundOff: o.roundOff,
    grandTotal: o.grandTotal,
    paymentMode: (o.paymentMode ?? null) as PaymentMode | null,
    paymentReference: o.paymentReference ?? null,
    amountReceived: o.amountReceived,
    creditAmount: o.creditAmount,
    receiptIds: receipts.map((r) => r.id),
    creditStatus: (o.creditStatus ?? null) as CreditStatus | null,
    creditReasons: o.creditReasons,
    creditRequestNote: o.creditRequestNote ?? null,
    creditOverrideApproved: o.creditOverrideApproved,
    creditOverrideBy: o.creditOverrideBy ?? null,
    creditOverrideNote: o.creditOverrideNote ?? null,
    creditApprovedAmount: o.creditApprovedAmount ?? null,
    invoicedAt: o.invoicedAt ?? null,
    invoiceDate: o.invoiceDate,
    dueDate: o.dueDate ?? null,
    podPhotoUrl: o.podPhotoUrl ?? null,
    podReceiverName: o.podReceiverName ?? null,
    podNotes: o.podNotes ?? null,
    podGeo: o.podGeo ?? null,
    deliveredByDriverId: o.deliveredByDriverId ?? null,
    deliveredAt: o.deliveredAt ?? null,
    discrepancyNote: o.discrepancyNote ?? null,
    discrepancyFlaggedAt: o.discrepancyFlaggedAt ?? null,
    recheckReason: o.recheckReason ?? null,
    recheckRequestedBy: o.recheckRequestedBy ?? null,
    recheckRequestedAt: o.recheckRequestedAt ?? null,
    billingOwnerId: o.billingOwnerId,
    pickerId: null,
    einvoice: null,
    ewayBill: null,
    channel: o.channel as Channel,
    channelReason: o.channelReason ?? null,
    discountAmount: o.discountAmount,
    discountReason: (o.discountReason ?? null) as DiscountReason | null,
    discountNote: o.discountNote ?? null,
    priceHoldReasons: o.priceHoldReasons,
    priceApproval: o.priceApproval ?? null,
    // 0.1.0 (A7): the customer's minimum the order was submitted with; (A10) the claim tag on the whole sale
    ...(o.minShelfLifeDays != null ? { minShelfLifeDays: o.minShelfLifeDays } : {}),
    claim: claimOf(o.claim, lookups),
    // Invoiced godown by godown: every invoice of the order (absent with one, or none)
    ...toOrderInvoices(o.invoices, lookups),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    // The screens' joins
    customer: customerOf(o, lookups),
    company: companyOf(o.companyId, lookups),
    billingAgent: userStub(o.billingAgentId, lookups),
    inventoryChecker: userStub(o.inventoryCheckerId, lookups),
    creditOverrideUser: userStub(o.creditOverrideBy, lookups),
    deliveredBy: userStub(o.deliveredByDriverId, lookups),
    trip: tripOfOrder(o),
    vehicle: vehicleOfOrder(o),
    items: o.items.map((l) => lineOf(l, o, lookups)),
    receipts: receipts.map((r) => ({
      id: r.id,
      receiptNo: r.receiptNo ?? null,
      orderId: o.id,
      customerId: o.customerId,
      components: r.components.map((c) => ({ mode: c.mode as 'CASH', amount: c.amount, reference: null })),
      total: r.total,
      change: 0,
      context: r.context as 'COUNTER' | 'DELIVERY' | 'COLLECTION',
      allocations: [],
      createdBy: '',
      createdAt: r.createdAt,
    })),
    placeOfSupplyLabel: o.placeOfSupplyLabel,
    collectable: o.collectable,
    ewayBillRequired: 'ewayBillRequired' in o ? o.ewayBillRequired : false,
    discrepancyReasons: o.discrepancyReasons as DiscrepancyReason[],
    editable: o.editable,
    onLoadingTruck: o.onLoadingTruck,
    recheckRequestedByUser: userStub(o.recheckRequestedBy, lookups),
    billingOwner: userStub(o.billingOwnerId, lookups),
    picker: null,
    // 0.1.0 (S2): the order itself says whether it passed under the supervisor's allowance
    ...('allowance' in o ? { passedUnderAllowance: orderAllowanceOf(o) } : {}),
  };
}

/** The allowance an order passed under (GET /orders/:id), or null. */
function orderAllowanceOf(o: ApiOrderDetail): OrderAllowanceView | null {
  if (!o.creditAllowanceId) return null;
  const a = o.allowance;
  return {
    allowanceId: o.creditAllowanceId,
    coveredUpTo: o.creditAllowanceAmount,
    allowance: a ? { kind: a.kind, label: a.label, status: a.status, counted: a.counted, leftToday: a.leftToday } : null,
  };
}

/**
 * A row of the live order register as an OrderView: everything the lists read. It has no lines (`items` is empty);
 * `itemCount` says how many there are. A screen that needs the lines loads the order (useOrder).
 */
export function summaryToOrderView(s: ApiOrderSummary, lookups: OrderLookups = {}): OrderView {
  const asOrder: ApiOrder = {
    ...s,
    customerGstin: null,
    sisterCompany: null,
    // The 19 Nov 2026 update rows say who checked and who delivered (with names); an older service's rows do not
    inventoryCheckerId: s.inventoryCheckerId ?? null,
    priceLevel: 'INSTITUTIONAL',
    tripStopPriority: null,
    placeOfSupply: '',
    placeOfSupplyLabel: '',
    isInterState: false,
    subtotal: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    extraCharges: 0,
    discountReason: null,
    discountNote: null,
    roundOff: 0,
    priceApproval: null,
    paymentReference: null,
    creditOverrideApproved: false,
    creditOverrideBy: null,
    creditOverrideNote: null,
    creditApprovedAmount: null,
    receiptNo: null,
    dueDate: null,
    discrepancyFlaggedAt: null,
    recheckRequestedBy: null,
    recheckRequestedAt: null,
    deliveredAt: s.deliveredAt ?? null,
    podReceiverName: null,
    podPhotoUrl: null,
    podNotes: null,
    deliveredByDriverId: s.deliveredByDriverId ?? null,
    cancelReason: null,
    cancelledAt: null,
    items: [],
  };
  const view = toOrderView(asOrder, lookups);
  return {
    ...view,
    inventoryChecker: s.inventoryCheckerId ? userStub(s.inventoryCheckerId, lookups, s.inventoryChecker?.fullName ?? undefined) : view.inventoryChecker,
    deliveredBy: s.deliveredByDriverId ? userStub(s.deliveredByDriverId, lookups, s.deliveredByDriver?.fullName ?? undefined) : view.deliveredBy,
    ...(s.deliveredLate !== undefined ? { deliveredLate: s.deliveredLate } : {}),
    itemCount: s.itemCount,
  };
}

// ---------------------------------------------------------------- price and credit checks

/** The live price check: the same shape the screens read. */
export function toPriceCheck(c: ApiPriceCheck): PriceCheck {
  const lines: LineCheck[] = c.lines.map((l) => ({
    index: l.index,
    lineId: l.lineId,
    itemId: l.itemId,
    name: l.name,
    rate: l.rate,
    listPrice: l.listPrice,
    source: l.source,
    priceLabel: l.priceLabel ?? null,
    priceLevelCode: l.priceLevelCode ?? null,
    fallback: l.fallback ?? false,
    priceState: l.priceState ?? 'CURRENT',
    customer: (l.customer ?? null) as LineCheck['customer'],
    deviationPct: l.deviationPct,
    needsReason: l.needsReason,
    reasonMissing: l.reasonMissing,
    cutHold: l.cutHold,
    above: l.above,
    belowCost: l.belowCost,
    belowMinMargin: l.belowMinMargin,
    // 0.1.0 (A7): the chosen batch as the service read it (never a cost), its shelf note, and whether it is short
    chosenBatchId: l.chosenBatchId ?? null,
    chosenBatch: l.chosenBatch ?? null,
    shelfNote: l.shelfNote ?? null,
    shortShelf: l.shortShelf ?? false,
    // Present only for those who may see cost
    ...(l.cost !== undefined && { cost: l.cost }),
    ...(l.marginPct !== undefined && { marginPct: l.marginPct }),
  }));
  return {
    lines,
    discount: { ...c.discount, reason: (c.discount.reason ?? null) as DiscountReason | null, note: c.discount.note ?? null },
    needsApproval: c.needsApproval,
    holdReasons: c.holdReasons,
    warnings: c.warnings,
    missing: c.missing,
    rules: c.rules,
  };
}

/** The credit check that came back with a submitted order. */
export const toCreditCheck = (c: ApiCreditCheck): CreditCheck => ({ ...c });

/** The service's reason for a limit of 0: the panel says so itself for a cash or UPI order. */
const NO_FACILITY = 'No credit facility on this account';

/** A block as a cash or UPI order sees it: a warning when there is something to collect or to look at, else nothing. */
const paidNowStage = (s: ApiCustomerCreditCheck['standing']) => (s.stage !== 'BLOCK' ? s.stage : s.limit > 0 || s.overdueAmount > 0 ? 'WARN' : 'GOOD');

/**
 * GET /customers/:id/credit-check's standing as the credit panel reads it. The route always assesses as a credit order;
 * `onCredit` false (a cash or UPI order) makes it not apply, as the order service does: those never block.
 */
export const toCreditAssessment = (c: ApiCustomerCreditCheck, onCredit: boolean): CreditAssessment => ({
  ...c.standing,
  ...(!onCredit && { stage: paidNowStage(c.standing), reasons: c.standing.reasons.filter((r) => r !== NO_FACILITY) }),
  applies: onCredit && c.standing.applies,
  bills: c.standing.bills.map((b) => ({ ...b, ref: b.ref ?? null, customerId: c.customerId, orderId: b.orderId ?? null })),
});

/** The invoice series a channel bills on in each book (CTL CW / CR / CLU, FS FW / FR / FLU): the API mints the number. */
const INVOICE_SERIES: Record<'CTL' | 'FS', Record<Channel, string>> = {
  CTL: { INSTITUTIONAL: 'CW', RETAIL: 'CR', LULU: 'CLU' },
  FS: { INSTITUTIONAL: 'FW', RETAIL: 'FR', LULU: 'FLU' },
};
export const invoiceSeries = (company: 'CTL' | 'FS', channel: Channel) => INVOICE_SERIES[company][channel];

// ---------------------------------------------------------------- receipts and customer prices

/** A row of GET /receivables/receipts as the receipts screen reads it. */
export function toReceiptView(r: ApiReceiptListItem, lookups: OrderLookups = {}): ReceiptView {
  return {
    id: r.id,
    receiptNo: r.receiptNo ?? null,
    origin: r.origin ?? null,
    orderId: r.orderId ?? null,
    customerId: r.customerId,
    components: r.components.map((c) => ({
      mode: c.mode as TenderMode,
      amount: c.amount,
      reference: c.reference ?? null,
      ...(c.bankName || c.chequeDate ? { cheque: { bankName: c.bankName ?? '', chequeDate: c.chequeDate ?? '', photoUrl: c.photoUrl ?? '' } } : {}),
    })),
    total: r.total,
    change: r.change,
    context: r.context as ReceiptView['context'],
    allocations: r.allocations.map((a) => ({ billId: a.billId, ref: a.ref, amount: a.amount }) as ReceiptView['allocations'][number]),
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    customer: documentCustomer(r.customerId, r.customer, lookups),
    company: companyOf(lookups.company?.code ?? '', lookups),
    order: r.order ? { id: r.order.id, orderNo: r.order.orderNo, invoiceNo: r.order.invoiceNo ?? null, grandTotal: r.order.grandTotal } : null,
    user: r.user ? userStub(r.user.id, lookups, r.user.fullName) : userStub(r.createdBy, lookups),
    // 0.2.0 piece 13a: the undo and the request waiting for Tally
    status: r.status ?? 'ACTIVE',
    reversedAt: r.reversedAt ?? null,
    reverseReason: r.reverseReason ?? null,
    ...tallyFieldsOf(r),
  };
}

// ---------------------------------------------------------------- overview and audit

const auditUser = (u: { id: string; fullName: string } | null | undefined, id: string, lookups: OrderLookups) => userStub(id, lookups, u?.fullName);

/** GET /orders/overview in the shape the billing overview reads. */
export function toOverview(o: ApiOverview, lookups: OrderLookups = {}) {
  return {
    ...o,
    // Only the statuses with orders come back; a missing one reads as none (the screens use `?? 0`)
    byStatus: o.byStatus as Record<OrderStatus, number>,
    collections: o.collections as Record<'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE', number>,
    recent: o.recent.map((e) => ({
      id: e.id,
      at: e.at,
      userId: e.userId,
      orderId: e.orderId,
      action: e.action,
      detail: auditDetail(e.detail),
      status: e.toStatus as OrderStatus,
      user: auditUser(e.user, e.userId, lookups),
      orderNo: e.orderNo as string | null,
    })),
  };
}

/** One entry of GET /orders/:id/audit as the order's history reads it. */
export const toAuditEvent = (e: ApiAuditEntry, orderId: string, lookups: OrderLookups = {}): AuditEvent & { user: User | null } => ({
  id: e.id,
  at: e.timestamp,
  userId: e.actorId,
  orderId,
  action: e.action,
  detail: auditDetail(e.detail),
  status: e.toStatus as OrderStatus,
  user: auditUser(e.user, e.actorId, lookups),
});

// ---------------------------------------------------------------- the counter, credit notes, office cash

/** A trip of GET /counter/day or GET /counter/my-cash as the counter reads it; `handover` where the answer has one. */
const toCounterTrip = (t: ApiTrip, handover: CashHandover | null = null): CounterTrip => ({
  id: t.id,
  tripNumber: t.tripNumber,
  status: t.status,
  routeName: t.routeName ?? null,
  vehicle: { regNumber: t.vehicle.regNumber ?? null },
  driverId: t.driverId,
  driver: t.driver,
  collectorId: t.collectorId ?? null,
  collector: t.collector ?? null,
  cashCollected: t.cashCollected,
  cheques: t.cheques.map((c) => ({ ...c, receiptNo: c.receiptNo ?? null, orderId: c.orderId ?? null })),
  chequeTotal: t.chequeTotal,
  handover,
  closedAt: t.closedAt ?? null,
});

/** A handover row of the counter's answers: the trip carries this handover (what the collector received, and when). */
function toHandoverWithTrip(h: ApiHandover, lookups: OrderLookups): HandoverWithTrip {
  const handover: CashHandover = {
    id: h.id,
    tripId: h.tripId ?? h.trip?.id ?? '',
    driverId: h.driverId ?? h.trip?.driverId ?? '',
    collectorId: h.collectorId ?? null,
    // No expected figure in the answer (nothing to compare against): the amount itself, so no variance shows
    expected: h.expected ?? h.amount,
    amount: h.amount,
    note: h.note ?? null,
    receivedBy: h.receivedBy,
    at: h.at,
    billingAmount: h.billingAmount ?? null,
    billingNote: h.billingNote ?? null,
    billingReceivedBy: h.billingReceivedBy ?? null,
    billingAt: h.billingAt ?? null,
  };
  const driver = h.driver ?? h.trip?.driver ?? null;
  const collector = h.collector ?? h.trip?.collector ?? null;
  // Without the trip in the answer: the trip as the handover names it (number, driver, collector)
  const trip: CounterTrip = h.trip
    ? toCounterTrip(h.trip, handover)
    : {
        id: handover.tripId,
        tripNumber: h.tripNumber ?? '',
        status: '',
        routeName: null,
        vehicle: { regNumber: null },
        driverId: handover.driverId,
        driver: driver ?? { id: handover.driverId, fullName: '' },
        collectorId: handover.collectorId,
        collector,
        cashCollected: handover.expected,
        cheques: [],
        chequeTotal: 0,
        handover,
        closedAt: null,
      };
  return {
    ...handover,
    trip,
    driver: userStub(handover.driverId, lookups, driver?.fullName) ?? { id: '', username: '', fullName: driver?.fullName ?? '', roles: [], phone: '' },
    collector: collector ? userStub(collector.id, lookups, collector.fullName) : null,
  };
}

/**
 * GET /counter/day in the shape the counter screen reads. The two were built on the same contract: a receipt's customer
 * is the screen's directory entry where loaded, and a trip is the counter's view of it (domain/counter.ts CounterTrip).
 */
export function toCounterDay(d: ApiCounterDay, lookups: OrderLookups = {}): CounterDay {
  const closing = (c: ApiClosing): CounterClosing => ({ ...c, notes: c.notes ?? null });
  return {
    date: d.date,
    counterId: d.counterId,
    opening: d.opening,
    changeFloat: d.changeFloat,
    cashSales: d.cashSales,
    cashCollections: d.cashCollections,
    driverCash: d.driverCash,
    receipts: d.receipts.map((r) => ({
      id: r.id,
      receiptNo: r.receiptNo ?? null,
      // The service's three receipt contexts
      context: r.context as CounterReceipt['context'],
      total: r.total,
      change: r.change,
      cash: r.cash,
      customerId: r.customerId,
      customer: customerOf({ customerId: r.customerId, customerName: r.customer.name }, lookups),
      orderId: r.orderId ?? null,
      invoiceNo: r.invoiceNo ?? null,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
    })),
    handovers: d.handovers.map((h) => toHandoverWithTrip(h, lookups)),
    supplierPayments: d.supplierPayments,
    supplierCash: d.supplierCash,
    pendingHandovers: d.pendingHandovers.map((t) => toCounterTrip(t)),
    awaitingCollector: d.awaitingCollector.map((t) => toCounterTrip(t)),
    onRoad: d.onRoad.map((t) => toCounterTrip(t)),
    fromCollectors: d.fromCollectors.map((h) => toHandoverWithTrip(h, lookups)),
    closing: d.closing ? closing(d.closing) : null,
    officeCash: d.officeCash,
    pettyToday: d.pettyToday.map((p) => ({ ...p, ref: p.ref ?? null })),
    history: d.history.map(closing),
    unclosedDays: d.unclosedDays ?? [],
  };
}

/**
 * GET /counter/my-cash: drivers' cash this person collects (closed trips, then trips on the road) and holds for billing,
 * and their own trips as the driver with each one's handover state. The 19 Nov 2026 update never sends a null
 * trip; an older service may (a trip the logistics view no longer finds), so a null is still left out here.
 */
export const toMyCash = (c: ApiMyCash, lookups: OrderLookups = {}): MyCash => ({
  toReceive: c.toReceive.filter((t): t is ApiTrip => !!t).map((t) => toCounterTrip(t)),
  onRoad: c.onRoad.filter((t): t is ApiTrip => !!t).map((t) => toCounterTrip(t)),
  holding: c.holding.map((h) => toHandoverWithTrip(h, lookups)),
  unhandedAmount: c.unhandedAmount ?? null,
  driverTrips: c.driverTrips ? c.driverTrips.map(toDriverTripCash) : null,
});

/** One of the caller's own trips as the driver, as the run sheet's handover card reads it. */
export const toDriverTripCash = (t: ApiDriverTripCash): DriverTripCash => ({
  tripId: t.tripId,
  tripNumber: t.tripNumber ?? null,
  status: t.status ?? null,
  closedAt: t.closedAt ?? null,
  cashCollected: t.cashCollected,
  cashHeld: t.cashHeld,
  chequeCount: t.chequeCount,
  chequeTotal: t.chequeTotal,
  handedOver: t.handedOver,
  handover: t.handover
    ? { id: t.handover.id, receivedAt: t.handover.receivedAt, receivedBy: t.handover.receivedBy, amount: t.handover.amount, toCollector: t.handover.toCollector, billingAt: t.handover.billingAt ?? null }
    : null,
});

/** The service's credit-note reasons (the screens' labels are keyed by them). */
const creditReason = (r: string) => r as CreditNoteReason;

/**
 * A live credit note as the credit-note screens read it: the inspection as one object, each line with its item. The
 * answer carries no e-invoice details: `einvoice` is null, so the printed note leaves out the IRN block.
 */
export function toCreditNoteView(n: ApiCreditNote | ApiCreditNoteRow, lookups: OrderLookups = {}): CreditNoteView {
  // Inspected (signed off at inspectedAt) or flagged short; the answer carries no acknowledgement note
  const inspection = n.inspectionId && (n.inspectedAt || n.notReceivedQty > 0)
    ? { id: n.inspectionId, status: n.inspectedAt ? ('INSPECTED' as const) : ('AWAITING_INSPECTION' as const), notReceivedQty: n.notReceivedQty, inspectedAt: n.inspectedAt ?? null, flagAckAt: n.flagAckAt ?? null, flagAckNote: null }
    : null;
  return {
    id: n.id,
    cnNo: n.cnNo ?? null,
    origin: n.origin ?? null,
    kind: n.kind,
    kindLabel: n.kindLabel,
    status: n.status,
    customerId: n.customerId,
    orderId: n.orderId ?? null,
    invoiceNo: n.invoiceNo ?? null,
    reason: creditReason(n.reason),
    reasonLabel: n.reasonLabel,
    note: n.note ?? null,
    isInterState: n.isInterState,
    placeOfSupply: n.placeOfSupply ?? n.customer.stateCode,
    subtotal: n.subtotal,
    cgstAmount: n.cgstAmount,
    sgstAmount: n.sgstAmount,
    igstAmount: n.igstAmount,
    discountAmount: n.discountAmount,
    roundOff: n.roundOff,
    total: n.total,
    allocations: 'allocations' in n ? n.allocations.map((a) => ({ ...a, ref: a.ref ?? null })) : [],
    onAccount: n.onAccount,
    refundCash: n.refundCash,
    cashRefunded: n.cashRefunded,
    approvalReasons: n.approvalReasons,
    hasGoods: n.hasGoods,
    goodsStage: n.goodsStage,
    customerHasOpenBills: n.customerHasOpenBills,
    inspectionId: n.inspectionId ?? null,
    einvoice: null,
    createdBy: n.createdBy,
    createdByName: n.createdByName,
    createdAt: n.createdAt,
    decidedBy: n.decidedBy ?? null,
    decidedByName: n.decidedByName,
    decidedAt: n.decidedAt ?? null,
    decisionNote: n.decisionNote ?? null,
    issuedAt: n.issuedAt ?? null,
    company: companyOf(lookups.company?.code ?? '', lookups),
    customer: documentCustomer(n.customerId, n.customer, lookups),
    inspection,
    inspectedByName: '',
    // 0.2.0 piece 13a: a reversal or set-off waiting for Tally, and the last refusal
    ...tallyFieldsOf(n),
    // A list row has the counts only (0.2.0 A8): one note (GET /receivables/credit-notes/:id) carries the lines and allocations
    lineCount: 'lineCount' in n ? n.lineCount : n.lines.length,
    allocationCount: 'allocationCount' in n ? n.allocationCount : n.allocations.length,
    lines: ('lines' in n ? n.lines : []).map((l) => {
      const known = lookups.items?.get(l.itemId);
      return {
        id: l.id,
        itemId: l.itemId,
        orderItemId: l.orderItemId ?? null,
        qty: l.qty,
        rate: l.rate,
        gstRate: l.gstRate,
        hsnCode: l.hsnCode ?? '',
        taxableAmount: l.taxableAmount,
        cgstAmount: l.cgstAmount,
        sgstAmount: l.sgstAmount,
        igstAmount: l.igstAmount,
        lineTotal: l.lineTotal,
        godownId: l.godownId ?? null,
        batchId: l.batchId ?? null,
        goodQty: l.goodQty,
        damagedQty: l.damagedQty,
        notReceivedQty: l.notReceivedQty,
        item: { id: l.itemId, sku: l.sku, name: l.itemName, primaryUom: l.uom, uomPrecision: known?.uomPrecision ?? 3, hsnCode: l.hsnCode ?? '' },
        batchNumber: null,
      };
    }),
  };
}

/** POST /receivables/credit-notes/preview: the figures and why it would wait for the supervisor (nothing is saved). */
export const toCreditNotePreview = (p: ApiCreditNotePreview): CreditNotePreview => ({
  subtotal: p.subtotal,
  cgstAmount: p.cgstAmount,
  sgstAmount: p.sgstAmount,
  igstAmount: p.igstAmount,
  discountAmount: p.discountAmount,
  roundOff: p.roundOff,
  grandTotal: p.grandTotal,
  approvalReasons: p.approvalReasons,
  isInterState: p.isInterState,
  invoiceNo: p.invoiceNo ?? null,
});

/** An invoice a credit note can be raised against: the same shape, each line with its unit's precision (a row of the list: no lines). */
export const toCreditableInvoice = (i: ApiCreditableInvoice | ApiCreditableInvoiceRow, lookups: OrderLookups = {}): InvoiceForCredit => ({
  ...i,
  orderId: i.orderId ?? i.id,
  invoiceNo: i.invoiceNo ?? null,
  invoicedAt: i.invoicedAt ?? '',
  customer: { id: i.customer.id, name: i.customer.name, gstin: i.customer.gstin ?? null, sisterCompany: i.customer.sisterCompany === 'CTL' || i.customer.sisterCompany === 'FS' ? i.customer.sisterCompany : null },
  // A row of the list has lineCount alone (0.2.0 A8): its lines come with the invoice chosen
  lines: 'lines' in i ? i.lines.map((l) => ({ ...l, precision: lookups.items?.get(l.itemId)?.uomPrecision ?? 3 })) : [],
});

/** One line of the office cash book (GET /office-cash rows, GET /office-cash/entries items); `kind` is the service's code. */
export const toOfficeCashRow = (r: ApiBookRow): OfficeCashRow => ({ ...r, ref: r.ref ?? null, kind: r.kind as OfficeCashKind });

/** GET /office-cash in the shape the office cash screen reads, with the cursor its book pages back by. */
export function toOfficeCash(o: ApiOfficeCash): OfficeCashOverview & { hasMore: boolean; nextCursor: string | null } {
  const head = (h: ApiOfficeCash['heads'][number]): ExpenseHead => ({ ...h, tallyName: h.tallyName ?? null, group: h.group ?? null });
  const petty = (v: ApiOfficeCash['petty'][number]): PettyView => ({
    ...v,
    // The service's petty-voucher statuses (the screen's tones are keyed by them)
    voucherNo: v.voucherNo ?? null,
    status: v.status as PettyVoucherStatus,
    note: v.note ?? null,
    decidedBy: v.decidedBy ?? null,
    decidedAt: v.decidedAt ?? null,
    decisionNote: v.decisionNote ?? null,
    paidAt: v.paidAt ?? null,
    head: head(v.head),
  });
  return {
    balance: o.balance,
    today: o.today,
    inToday: o.inToday,
    outToday: o.outToday,
    pettyLimit: o.pettyLimit,
    ledgers: o.ledgers,
    rows: o.rows.map(toOfficeCashRow),
    // The office cash screen shows how many entries the summary holds
    entries: o.rows.length,
    hasMore: o.hasMore,
    nextCursor: o.nextCursor,
    petty: o.petty.map(petty),
    pettyWaiting: o.pettyWaiting.map(petty),
    mdVouchers: o.mdVouchers.map((v) => ({ ...v, voucherNo: v.voucherNo ?? null, note: v.note ?? null })),
    contras: o.contras.map((v) => ({ ...v, voucherNo: v.voucherNo ?? null, note: v.note ?? null, reference: v.reference ?? null, fromBankId: v.fromBankId ?? null, toBankId: v.toBankId ?? null })),
    banks: o.banks.map((b) => ({ ...b, tallyName: b.tallyName ?? null })),
    heads: o.heads.map(head),
  };
}

/**
 * GET /customers/:id/ledger as the customer ledger reads it, with the balance before its first entry. `customer` comes
 * already in the directory's shape (masterViews.toCustomerView, which loads with the API client). Kinds, ages and
 * statuses are the service's codes.
 */
export const toCustomerLedger = (l: ApiLedger, customer: CustomerView): CustomerLedger & { openingBalance: number } => ({
  customer,
  openingBalance: l.openingBalance,
  entries: l.entries.map((e) => ({
    ...e,
    ref: e.ref ?? null,
    kind: e.kind as LedgerEntry['kind'],
    orderId: e.orderId ?? null,
    receiptId: e.receiptId ?? null,
    creditNoteId: e.creditNoteId ?? undefined,
  })),
  closingBalance: l.closingBalance,
  credits: l.credits.map((c) => ({ ...c, cnNo: c.cnNo ?? null, issuedAt: c.issuedAt ?? '' })),
  creditOnAccount: l.creditOnAccount,
  openBills: l.openBills.map((b) => ({ ...b, ref: b.ref ?? null, customerId: l.customerId, orderId: b.orderId ?? null, bucket: b.bucket as AgeBucket })),
  buckets: l.buckets.map((b) => ({ ...b, key: b.key as AgeBucket })),
  awaitingCollection: l.awaitingCollection.map((a) => ({ ...a, invoiceNo: a.invoiceNo ?? null, status: a.status as OrderStatus })),
});

// ---------------------------------------------------------------- who owes what (A2: Customers & dues)

/** One customer of GET /receivables as Customers & dues reads it: the customer in the directory's shape, bills by age. */
export interface ReceivableRowView {
  customer: CustomerView;
  /** 0.1.0 (M3): false for a deactivated customer, listed because it still owes money (or with "Show inactive"). */
  active: boolean;
  buckets: ApiReceivableRow['buckets'];
  overdueAmount: number;
  openBills: number;
  lastReceiptAt: string | null;
}

/** `customer` comes already in the directory's shape (masterViews.toCustomerView, which loads with the API client). */
export const toReceivableRow = (r: ApiReceivableRow, customer: CustomerView): ReceivableRowView => ({
  customer,
  active: r.active,
  buckets: r.buckets,
  overdueAmount: r.overdueAmount,
  openBills: r.openBills,
  lastReceiptAt: r.lastReceiptAt ?? null,
});
