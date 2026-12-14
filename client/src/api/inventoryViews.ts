// The live godown answers (./inventory.ts) in the shapes the godown screens read (the views of domain/inventory.ts,
// stocktake.ts, alerts.ts, transfers.ts and stockDocs.ts). As for billing (./billingViews.ts): hooks/useApi.ts calls
// these, and gaps are filled from what the desk has loaded.
//
// The one real reshaping is picking. The API verifies by pick line (one reserved batch), not by order line, and an
// order line can span several batches. So a picking task becomes an order whose lines ARE the pick lines (a line's id
// is the pick `lineId`): the screen's verify results then name exactly what the API verifies.
import type { ExpiryAlert, LowStockAlert } from '../domain/alerts';
import type { ReturnView } from '../domain/creditNotes';
import type { DamageLogView } from '../domain/inventory';
import type { StockDocView } from '../domain/stockDocs';
import type { TransferLineView, TransferView } from '../domain/transfers';
import type { ItemView, OrderView } from '../domain/views';
import type { YardRow } from '../domain/yards';
import type { DiscrepancyReason, Godown, ItemBatch, OrderStatus, StockDocReason, User, UserRole, WmLink } from '../types';
import { companyOf, toOrderView, type OrderLookups } from './billingViews';
import type { ApiAlerts, ApiBatchRow, ApiCountSheet, ApiDamageRow, ApiPickedTask, ApiPickTask, ApiReturnInspection, ApiStockDoc, ApiTransfer, ApiTransferListItem, ApiTransferVehicle, ApiYard } from './inventory';
import type { ApiOrder } from './orders';
import { EXPIRY_STAGES, type ApiNearExpiryPage, type ExpiryStage } from './billingStock';
import { totalOf } from './paging';

const userStub = (id: string | null | undefined, lookups: OrderLookups, fullName?: string | null): User | null =>
  id ? (lookups.users?.get(id) ?? { id, username: id, fullName: fullName || id, roles: [] as UserRole[], phone: '' }) : null;

// ---------------------------------------------------------------- picking

/** The order status a picking card stands for (the queue holds PENDING and RECHECK cards). */
const STATUS_OF_CARD: Record<string, OrderStatus> = {
  PENDING: 'PENDING_INVENTORY',
  RECHECK: 'RECHECK',
  VERIFIED: 'VERIFIED',
  DISCREPANCY_FLAGGED: 'DISCREPANCY_FLAGGED',
  ON_HOLD: 'CREDIT_HOLD',
  CANCELLED: 'CANCELLED',
  BILLED: 'ASSIGNED_TO_VEHICLE',
  DELIVERED: 'DELIVERED',
};

/** A picking card as an order whose lines are its pick lines (one reserved batch each; a line's id is the pick lineId). */
export function pickTaskToOrderView(t: ApiPickTask, lookups: OrderLookups = {}): OrderView {
  // Only what the godown screens read; money and credit are billing's and stay at zero here
  const asOrder: ApiOrder = {
    id: t.orderId,
    companyId: '',
    orderNo: t.orderNo,
    invoiceNo: null,
    channel: 'INSTITUTIONAL',
    channelReason: null,
    seriesPrefix: '',
    sisterCompany: null,
    customerId: t.customerId ?? '',
    customerName: t.customerName,
    customerGstin: null,
    billingAgentId: t.billingAgentId ?? '',
    billingOwnerId: t.billingAgentId ?? '',
    inventoryCheckerId: t.verifiedBy ?? null,
    priceLevel: 'INSTITUTIONAL',
    status: STATUS_OF_CARD[t.status] ?? 'PENDING_INVENTORY',
    priority: t.priority,
    wantedBy: t.wantedBy,
    deliveryRequired: t.deliveryRequired,
    deliveryTripId: null,
    tripNumber: null,
    vehicleReg: null,
    tripStopPriority: null,
    placeOfSupply: '',
    placeOfSupplyLabel: '',
    isInterState: false,
    subtotal: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    extraCharges: 0,
    discountAmount: 0,
    discountReason: null,
    discountNote: null,
    roundOff: 0,
    grandTotal: 0,
    priceHoldReasons: [],
    priceApproval: null,
    paymentMode: null,
    paymentReference: null,
    amountReceived: 0,
    creditAmount: 0,
    creditStatus: null,
    creditReasons: [],
    creditRequestNote: null,
    creditOverrideApproved: false,
    creditOverrideBy: null,
    creditOverrideNote: null,
    creditApprovedAmount: null,
    receiptNo: null,
    invoicedAt: null,
    invoiceDate: null,
    dueDate: null,
    discrepancyNote: t.discrepancyNote ?? null,
    discrepancyFlaggedAt: null,
    discrepancyReasons: [],
    recheckReason: t.recheckReason ?? null,
    recheckRequestedBy: t.recheckBy ?? null,
    recheckRequestedAt: null,
    deliveredAt: null,
    podReceiverName: null,
    podPhotoUrl: null,
    podNotes: null,
    deliveredByDriverId: null,
    cancelReason: null,
    cancelledAt: null,
    editable: false,
    onLoadingTruck: false,
    collectable: 0,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    items: [],
  };
  const view = toOrderView(asOrder, lookups);
  const godownFor = (id: string, name: string) => lookups.godowns?.get(id) ?? { id, companyId: '', name, code: '', address: '', pincode: '' };
  return {
    ...view,
    customer: { ...view.customer, name: t.customerName, area: t.customerArea ?? view.customer.area },
    pickerId: t.claimedBy ?? null,
    picker: userStub(t.claimedBy, lookups),
    items: t.items.map((l) => ({
      id: l.lineId,
      orderId: t.orderId,
      itemId: l.itemId,
      batchId: l.batchId,
      godownId: l.godownId,
      requestedQty: l.requestedQty,
      verifiedQty: l.verifiedQty,
      unitPrice: 0,
      gstRate: 0,
      taxableAmount: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      lineTotal: 0,
      isDiscrepancy: l.isDiscrepancy,
      discrepancyReason: (l.reason ?? null) as DiscrepancyReason | null,
      discrepancyNotes: l.notes ?? null,
      reservedQty: l.reservedQty,
      loaded: false,
      item: {
        id: l.itemId,
        sku: l.sku,
        name: l.itemName,
        primaryUom: l.uom,
        uomPrecision: l.uomPrecision,
        hsnCode: '',
        gstRate: 0,
        mrp: 0,
        reorderLevel: 0,
        shortCode: lookups.items?.get(l.itemId)?.shortCode ?? null,
        group: '',
      },
      godown: godownFor(l.godownId, l.godownName),
      batch: {
        id: l.batchId,
        itemId: l.itemId,
        godownId: l.godownId,
        batchNumber: l.batchNumber,
        lot: l.lot,
        expiryDate: l.expiryDate,
        qtyPhysical: 0,
        qtyReservedInProgress: l.reservedQty,
        qtyQuarantinedDamaged: 0,
      },
      // The rack and the carton, for the picker's scan check
      binCode: l.binCode ?? null,
      barcode: l.barcode ?? null,
    })),
  };
}

/** A picked card not yet released (GET /inventory/picked): the order, when it was verified and by whom. */
export interface PickedRow {
  order: OrderView;
  verifiedAt: string | null;
  /** The picker's name from the answer, else the loaded staff record's; null when neither can say. */
  verifiedByName: string | null;
}

export const toPickedRow = (t: ApiPickedTask, lookups: OrderLookups = {}): PickedRow => ({
  order: pickTaskToOrderView(t, lookups),
  verifiedAt: t.verifiedAt ?? null,
  verifiedByName: t.verifiedByName ?? (t.verifiedBy ? (lookups.users?.get(t.verifiedBy)?.fullName ?? null) : null),
});

// ---------------------------------------------------------------- counts

/** A count sheet as the counting screen reads it. Each line's id is its batch: the API's submit is keyed by batch. */
export const toCountSheet = (s: ApiCountSheet) => ({
  id: s.id,
  countNo: s.countNo,
  name: s.name,
  scope: s.scopeText,
  godown: s.godown.name,
  dueDate: s.dueDate,
  status: s.status,
  assignedTo: s.assignedTo,
  assigneeName: s.assigneeName ?? null,
  submittedAt: s.submittedAt ?? null,
  lineCount: s.lineCount,
  countedLines: s.countedLines,
  lines: s.lines.map((l) => ({ id: l.batchId, lineNo: l.lineNo, batchNumber: l.batchNumber, lot: l.lot ?? null, expiryDate: l.expiryDate, binCode: l.binCode ?? null, itemName: l.itemName, sku: l.sku, uom: l.uom, precision: l.uomPrecision, countedQty: l.countedQty })),
  ...totalOf(s.pagination),
});

// ---------------------------------------------------------------- alerts, damage

/** GET /inventory/alerts as the alerts screen reads it. */
/**
 * The alerts as the alerts screen and the MD dashboard read them: `lowStock` and
 * `expiring`, each row with its unit's precision. Typed against those rows, so a renamed field fails the typecheck.
 */
export function toAlerts(a: ApiAlerts): { nearExpiryDays: number; count: number; lowStock: LowStockAlert[]; expiring: ExpiryAlert[] } {
  const lowStock: LowStockAlert[] = (a.lowStock?.items ?? []).map((l) => ({
    itemId: l.itemId,
    sku: l.sku,
    name: l.name,
    uom: l.uom,
    precision: l.uomPrecision,
    reorderLevel: l.reorderLevel,
    available: l.available,
    shortfall: l.shortfall,
    onOrder: l.onOrder,
    byGodown: l.byGodown,
  }));
  const expiring: ExpiryAlert[] = (a.nearExpiry?.items ?? []).map((n) => ({
    batchId: n.batchId,
    batchNumber: n.batchNumber,
    lot: n.lot ?? null,
    itemId: n.itemId,
    sku: n.sku,
    name: n.itemName,
    uom: n.uom,
    precision: n.uomPrecision,
    godownId: n.godownId,
    godown: n.godownName,
    expiryDate: n.expiryDate,
    daysLeft: n.daysRemaining,
    expired: n.expired,
    onShelf: n.onShelf,
    available: n.available,
    reserved: n.reserved,
    // The godown sees no cost: the value is left out of its answer
    valueAtCost: n.valueAtCost ?? 0,
  }));
  // The badge counts what is listed (the answer's own count may cover rows beyond the first page)
  return { nearExpiryDays: a.nearExpiryWindowDays, count: lowStock.length + expiring.length, lowStock, expiring };
}

/** A batch near or past expiry on a paged alerts list: the value at cost is null when the answer left it out (no cost view). */
export type ExpiryAlertRow = Omit<ExpiryAlert, 'valueAtCost'> & { valueAtCost: number | null };

/** One page of one alerts list (GET /inventory/alerts?type=), with the list's own total across its pages. */
export interface AlertsPage {
  nearExpiryDays: number;
  lowStock: LowStockAlert[];
  expiring: ExpiryAlertRow[];
  /** Every row of the list asked for, across the pages (the other list's is 0: it was not asked). */
  total: number;
  capped: boolean;
}

/** A paged alerts answer: like toAlerts, but cost stays null where the service left it out instead of turning into 0. */
export function toAlertsPage(a: ApiAlerts): AlertsPage {
  const { lowStock, expiring } = toAlerts(a);
  const values = new Map((a.nearExpiry?.items ?? []).map((n) => [n.batchId, n.valueAtCost ?? null] as const));
  return {
    nearExpiryDays: a.nearExpiryWindowDays,
    lowStock,
    expiring: expiring.map((e) => ({ ...e, valueAtCost: values.get(e.batchId) ?? null })),
    total: (a.lowStock?.pagination.totalItems ?? 0) + (a.nearExpiry?.pagination.totalItems ?? 0),
    capped: a.lowStock?.pagination.totalCapped === true || a.nearExpiry?.pagination.totalCapped === true,
  };
}

/** A damage-log row as the damage screen reads it: the item, godown, batch and person as objects. */
export const toDamageLog = (d: ApiDamageRow, lookups: OrderLookups = {}): DamageLogView => ({
  id: d.id,
  godownId: d.godownId,
  batchId: d.batchId,
  quantity: d.quantity,
  category: d.category,
  remarks: d.remarks ?? null,
  loggedBy: d.loggedBy,
  loggedAt: d.loggedAt,
  item: { id: d.itemId, sku: d.sku, name: d.itemName, primaryUom: d.uom, uomPrecision: lookups.items?.get(d.itemId)?.uomPrecision ?? 3, lastPurchaseRate: lookups.items?.get(d.itemId)?.lastPurchaseRate ?? 0 },
  godown: { id: d.godownId, name: d.godownName },
  batch: { id: d.batchId, batchNumber: d.batchNumber, lot: d.lot ?? undefined },
  user: userStub(d.loggedBy, lookups),
});

// ---------------------------------------------------------------- stock documents, transfers, yards, returns

/** A stock document with each line's unit precision; values only where the service sent cost (pricing:cost_view). */
export function toStockDoc(d: ApiStockDoc): StockDocView {
  const base = {
    id: d.id,
    docNo: d.docNo ?? null,
    origin: d.origin ?? null,
    kind: d.kind,
    kindLabel: d.kindLabel,
    source: d.source,
    sourceLabel: d.sourceLabel,
    status: d.status,
    statusLabel: d.statusLabel,
    // The service's reason codes (the labels come with them)
    reason: d.reason as StockDocReason,
    reasonLabel: d.reasonLabel,
    note: d.note ?? null,
    godownId: d.godownId,
    godownName: d.godownName,
    orderId: d.orderId ?? null,
    orderNo: d.orderNo ?? null,
    countId: d.countId ?? null,
    countNo: d.countNo ?? null,
    createdBy: d.createdBy,
    createdByName: d.createdByName,
    createdAt: d.createdAt,
    decidedBy: d.decidedBy ?? null,
    decidedByName: d.decidedByName ?? '',
    decidedAt: d.decidedAt ?? null,
    decisionNote: d.decisionNote ?? null,
    postedAt: d.postedAt ?? null,
  };
  const line = (l: ApiStockDoc['lines'][number]) => ({
    id: l.id,
    batchId: l.batchId,
    itemId: l.itemId,
    godownId: d.godownId,
    qty: l.qty,
    physicalBefore: l.physicalBefore,
    physicalAfter: l.physicalAfter,
    quarantinedBefore: l.quarantinedBefore,
    quarantinedAfter: l.quarantinedAfter,
    tallyStockItem: l.tallyStockItem ?? null,
    itemName: l.itemName,
    sku: l.sku,
    uom: l.uom,
    precision: l.uomPrecision,
    batchNumber: l.batchNumber,
    lot: l.lot ?? null,
    expiryDate: l.expiryDate,
    quarantinedNow: l.quarantinedNow,
  });
  return d.totalValue === null
    ? { ...base, totalValue: null, lines: d.lines.map((l) => ({ ...line(l), costRate: null, value: null })) }
    : { ...base, totalValue: d.totalValue, lines: d.lines.map((l) => ({ ...line(l), costRate: l.costRate, value: l.value })) };
}

/**
 * A transfer (a list row or one transfer) as the transfers screen and the printed challan read it: godowns, items and
 * the company from what the desk has loaded, else stand-ins from the transfer itself. A list row carries no lines. The
 * vehicle is named only by its number. Values and the rate come only to those who may see cost (0 otherwise).
 */
export function toTransferView(t: ApiTransferListItem | ApiTransfer, lookups: OrderLookups = {}): TransferView {
  const one = 'lines' in t ? t : null;
  const companyId = one?.companyId ?? lookups.godowns?.get(t.fromGodownId)?.companyId ?? '';
  const godown = (id: string, ref: string | { code: string; name: string }): Godown =>
    lookups.godowns?.get(id) ?? { id, companyId, name: typeof ref === 'string' ? ref : ref.name, code: typeof ref === 'string' ? '' : ref.code, address: '', pincode: '' };
  const lines: TransferLineView[] = (one?.lines ?? []).map((l) => {
    const known = lookups.items?.get(l.itemId);
    const rate = l.value != null && l.qty ? l.value / l.qty : (known?.lastPurchaseRate ?? 0);
    return {
      itemId: l.itemId,
      batchId: l.batchId,
      qty: l.qty,
      value: l.value ?? 0,
      toBatchId: l.toBatchId ?? null,
      item: known
        ? { ...known, lastPurchaseRate: rate }
        : { id: l.itemId, sku: l.sku, name: l.itemName, primaryUom: l.uom, uomPrecision: 3, hsnCode: '', gstRate: 0, mrp: 0, lastPurchaseRate: rate, reorderLevel: 0, shortCode: null, group: '' },
      batch: { id: l.batchId, itemId: l.itemId, godownId: t.fromGodownId, batchNumber: l.batchNumber, lot: l.lot ?? undefined, expiryDate: l.expiryDate, qtyPhysical: 0, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0 },
    };
  });
  // The transfer's e-Way Bill, compliance's (0.2.0 D2-52, D5): on the list row and on the one transfer alike
  const ewb = (one ?? t).ewayBill;
  return {
    id: t.id,
    challanNo: t.challanNo,
    fromGodownId: t.fromGodownId,
    toGodownId: t.toGodownId,
    vehicleId: t.vehicleId,
    totalValue: t.totalValue ?? 0,
    notes: one?.notes ?? null,
    status: t.status,
    // PENDING until compliance answers; an answer from before 9e named no status: its number was issued
    ewayBill: ewb ? { ewayBillId: ewb.ewayBillId ?? null, ewbNo: ewb.ewbNo ?? null, status: ewb.status ?? (ewb.ewbNo ? 'ACTIVE' : 'PENDING'), docNo: ewb.docNo ?? t.challanNo, generatedAt: ewb.generatedAt ?? null, validUpto: ewb.validUpto ?? null, vehicleNo: ewb.vehicleNo ?? null } : null,
    createdBy: t.createdBy,
    createdAt: t.createdAt,
    receivedBy: t.receivedBy ?? null,
    receivedAt: t.receivedAt ?? null,
    takenFromYardId: one?.takenFromYardId ?? null,
    recordedYardId: one?.recordedYardId ?? null,
    parkedAtYardId: one?.parkedAtYardId ?? null,
    from: godown(t.fromGodownId, t.fromGodown),
    to: godown(t.toGodownId, t.toGodown),
    vehicle: { id: t.vehicleId, regNumber: t.vehicleNo ?? t.vehicleId, model: '', payloadCapacity: 0, currentOdometer: 0, currentYardId: null },
    company: companyOf(companyId, lookups),
    createdByUser: userStub(t.createdBy, lookups, t.createdByName),
    receivedByUser: userStub(t.receivedBy, lookups, t.receivedByName),
    takenFromYard: t.takenFromYard ?? null,
    parkedAtYard: t.parkedAtYard ?? null,
    lines,
  };
}

/** A yard as the pickers read it (active yards only come back). */
export const toYard = (y: ApiYard): YardRow => ({ id: y.id, name: y.name, active: true, vehicles: y.vehiclesParked ?? 0 });

/** A vehicle the transfer form offers. `busy` says what it is on, empty when it is free to go. */
export interface TransferVehicle {
  id: string;
  regNumber: string;
  model: string;
  currentYardId: string | null;
  yardName: string | null;
  busy: string;
}

/** Inventory refuses a vehicle on a trip or another transfer (409 VEHICLE_BUSY); one under maintenance is set aside too. */
export const toTransferVehicle = (v: ApiTransferVehicle): TransferVehicle => ({
  id: v.id,
  regNumber: v.regNumber,
  model: v.model ?? '',
  currentYardId: v.currentYardId ?? null,
  yardName: v.yardName ?? null,
  busy: v.onTrip ? `on ${v.onTrip}` : v.onTransfer ? `on ${v.onTransfer}` : v.status === 'MAINTENANCE' ? 'under maintenance' : '',
});

const WM_LINKS: readonly string[] = ['EXACT', 'NORMALISED', 'MANUAL', 'WM_ONLY'] satisfies WmLink[];
const isWmLink = (v: string | null | undefined): v is WmLink => !!v && WM_LINKS.includes(v);

/** A return of goods (GET /inventory/returns, /inventory/returns/:id) as the godown's inspection screen reads it. */
export const toReturnView = (r: ApiReturnInspection): ReturnView => ({
  id: r.id,
  creditNoteId: r.creditNoteId,
  cnNo: r.cnNo ?? null,
  customerId: r.customer.id,
  customer: r.customer,
  status: r.status,
  invoiceNo: r.invoiceNo ?? null,
  reasonLabel: r.reasonLabel,
  noteText: r.noteText ?? null,
  notReceivedQty: r.notReceivedQty,
  createdAt: r.createdAt,
  inspectedBy: r.inspectedBy ?? null,
  inspectedByName: r.inspectedByName ?? '',
  inspectedAt: r.inspectedAt ?? null,
  flagAckBy: r.flagAckBy ?? null,
  flagAckByName: r.flagAckByName ?? '',
  flagAckAt: r.flagAckAt ?? null,
  flagAckNote: r.flagAckNote ?? null,
  lines: r.lines.map((l) => ({
    id: l.id,
    creditNoteLineId: l.creditNoteLineId,
    itemId: l.itemId,
    returnedQty: l.returnedQty,
    godownId: l.godownId ?? null,
    batchId: l.batchId ?? null,
    goodQty: l.goodQty,
    damagedQty: l.damagedQty,
    notReceivedQty: l.notReceivedQty,
    note: l.note ?? null,
    tallyStockItem: l.tallyStockItem ?? null,
    item: { ...l.item, wmLink: isWmLink(l.item.wmLink) ? l.item.wmLink : null },
    batchNumber: l.batchNumber ?? null,
    lot: l.lot ?? null,
    batches: l.batches,
  })),
});

/**
 * A low-stock row (GET /inventory/alerts?type=LOW_STOCK) as a stock-ledger card: the loaded item master's record when
 * the desk has it (its batches and prices), else what the row says; the available figure is always the row's, which the
 * server worked out for the godowns asked for.
 */
export function lowStockItemView(a: LowStockAlert, known?: ItemView): ItemView {
  if (known) return { ...known, totalAvailable: a.available, reorderLevel: a.reorderLevel };
  return {
    id: a.itemId,
    sku: a.sku,
    name: a.name,
    primaryUom: a.uom,
    uomPrecision: a.precision,
    hsnCode: '',
    gstRate: 0,
    mrp: 0,
    lastPurchaseRate: 0,
    reorderLevel: a.reorderLevel,
    shortCode: null,
    group: '',
    prices: {},
    stock: [],
    totalAvailable: a.available,
    batches: [],
    nextExpiry: null,
  };
}

// ---------------------------------------------------------------- the pick's wrong batch (S3 A7)

/** One batch the godown may name as picked instead of the line's (WRONG_BATCH): no cost, the lot shown when more than 1. */
export interface LineBatch {
  id: string;
  batchNumber: string;
  lot: number;
  expiryDate: string;
  /** Days from today's business date; 0 or below is expired. Null when an older answer leaves it out. */
  daysLeft: number | null;
  /** On the shelf, reserved and quarantined included: what could have been picked. */
  physical: number;
}

/** GET /inventory/batches rows for one item at one godown, as the wrong-batch choice lists them. */
/** A batch of GET /inventory/batches as the stock screens hold it (damage, stock documents, transfers, scan review). */
export const toItemBatch = (b: ApiBatchRow): ItemBatch => ({
  id: b.id,
  itemId: b.item.id,
  godownId: b.godown.id,
  batchNumber: b.batchNumber,
  ...(b.lot !== undefined ? { lot: b.lot } : {}),
  expiryDate: b.expiryDate,
  qtyPhysical: b.physical,
  qtyReservedInProgress: b.reserved,
  qtyQuarantinedDamaged: b.quarantined,
});

export const toLineBatch = (b: ApiBatchRow): LineBatch => ({
  id: b.id,
  batchNumber: b.batchNumber,
  lot: b.lot ?? 1,
  expiryDate: b.expiryDate,
  daysLeft: b.daysToExpiry ?? null,
  physical: b.physical,
});

// ---------------------------------------------------------------- the near-expiry list (A8)

/** One batch of the near-expiry list as the godown's alerts read it: no cost; the stage as the service gave it. */
export interface NearExpiryRowView {
  batchId: string;
  batchNumber: string;
  lot: number;
  itemId: string;
  sku: string;
  itemName: string;
  uom: string;
  precision: number;
  godownId: string;
  godownName: string;
  binCode: string | null;
  expiryDate: string;
  /** 0 or below: expired (from the expiry day itself). */
  daysLeft: number;
  stage: ExpiryStage | null;
  qtyFree: number;
}

export interface NearExpiryPageView {
  /** The business date the days were counted from, and the book's near-expiry window. */
  businessDate: string;
  nearExpiryDays: number;
  rows: NearExpiryRowView[];
  /** The next page's cursor; null on the last page (keyset, no total). */
  nextCursor: string | null;
}

/** GET /inventory/near-expiry's page: a stage this app does not know reads as none (shown by its days alone). */
export const toNearExpiryPage = (p: ApiNearExpiryPage): NearExpiryPageView => ({
  businessDate: p.businessDate,
  nearExpiryDays: p.nearExpiryDays,
  nextCursor: p.nextCursor,
  rows: p.items.map((r) => ({
    batchId: r.batchId,
    batchNumber: r.batchNumber,
    lot: r.lot,
    itemId: r.itemId,
    sku: r.sku,
    itemName: r.itemName,
    uom: r.uom,
    precision: r.uomPrecision,
    godownId: r.godownId,
    godownName: r.godownName,
    binCode: r.binCode,
    expiryDate: r.expiryDate,
    daysLeft: r.daysLeft,
    stage: EXPIRY_STAGES.find((s) => s === r.stage) ?? null,
    qtyFree: r.qtyFree,
  })),
});
