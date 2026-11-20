// The godown desk's routes (inventory-godown-service, port 4004): picking, stock counts, returned goods, stock documents,
// transfers, damage and alerts. Shapes are the real answers, read from the staging traces
// (choice-doc/api-integration/services/inventory-godown-service) and the service's DTOs. The schemas name only
// what the app reads. Paths come from ./endpoints.ts.
//
// Where the API differs from 03-INVENTORY-DESK.md (the service is the truth):
// - Counts are under /inventory/stocktake: a count exists once its assignee starts the schedule; the whole sheet is
//   submitted once ({ countedLines: [{ batchId, countedQty }] }, every batch exactly once). The sheet is blind (no system
//   quantity). Any variance waits for the supervisor; there is no threshold. There is no `inventory:cycle_count`.
// - Submitting a count, inspecting returned goods and raising a stock document need the permission BY NAME
//   (inventory:stocktake, inventory:return_inspect, stock_doc:raise): the supervisor's `*` gets 403 GODOWN_ONLY.
// - Returns, stock documents and transfers take an idempotency key (`sourceRequestId`); the outbox passes its item id,
//   so a replay after a lost reply returns the first result instead of a duplicate.
// - Stock documents are at /stock-docs (no single-document route). A transfer needs a logistics vehicle and the yard it
//   is taken from; receiving takes only the yard it is parked at (the whole challan).
import { z } from 'zod';
import { request, type Query } from './client';
import { refusesParam } from './errors';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();
const PageMetaSchema = z.object({
  totalItems: z.number(),
  totalPages: z.number(),
  currentPage: z.number(),
  limit: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});
const ListPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null() })]);
const byId = (id: string) => ({ id });

// ---------------------------------------------------------------- picking

/** One reserved batch to pick: an order line can span several (first-expiry-first-out within its godown). */
const PickLineSchema = z.object({
  lineId: z.string(),
  orderItemId: text,
  itemId: z.string(),
  sku: z.string(),
  barcode: text,
  itemName: z.string(),
  uom: z.string(),
  uomPrecision: z.number(),
  batchId: z.string(),
  batchNumber: z.string(),
  expiryDate: z.string(),
  daysToExpiry: z.number(),
  godownId: z.string(),
  godownName: z.string(),
  binCode: text,
  zone: text,
  requestedQty: z.number(),
  reservedQty: z.number(),
  verifiedQty: z.number().nullable(),
  isDiscrepancy: z.boolean(),
  reason: text,
  notes: text,
});

/** A picking task. `id` is the task's own id; every /inventory/orders/:id route takes `orderId`. */
export const PickTaskSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  orderNo: z.string(),
  customerId: text,
  customerName: z.string(),
  customerArea: text,
  priority: z.string(),
  deliveryRequired: z.boolean(),
  wantedBy: z.string(),
  dueToday: z.boolean(),
  status: z.string(),
  billingAgentId: text,
  billingAgentName: text,
  claimedBy: text,
  claimedAt: text,
  recheckReason: text,
  recheckBy: text,
  verifiedBy: text,
  verifiedAt: text,
  discrepancyNote: text,
  linesToPick: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  items: z.array(PickLineSchema),
});
export type ApiPickTask = z.infer<typeof PickTaskSchema>;
const PickQueueSchema = z.object({ items: z.array(PickTaskSchema), pagination: PageMetaSchema });
/** A verified card on GET /inventory/picked: the queue's card with the picker's name (null when the directory cannot say). */
export const PickedTaskSchema = PickTaskSchema.extend({ verifiedByName: text });
export type ApiPickedTask = z.infer<typeof PickedTaskSchema>;
const PickedPageSchema = z.object({ items: z.array(PickedTaskSchema), pagination: PageMetaSchema });

const VerifyResultSchema = z.object({
  orderId: z.string(),
  orderNo: z.string(),
  status: z.enum(['VERIFIED', 'DISCREPANCY_FLAGGED']),
  quarantinedQty: z.number(),
  shortageQty: z.number(),
  releasedQty: z.number(),
  notification: z.string(),
});

export interface VerifyBody {
  verificationResults: {
    /** The pick line (one reserved batch), not the order line. */
    lineId: string;
    verifiedQty: number;
    /** Short means flagged: a short count without the flag is refused. */
    isDiscrepancy: boolean;
    reason?: 'DAMAGED' | 'SHORTAGE' | 'WRONG_BRAND_BATCH' | 'EXPIRED';
    notes?: string;
    /** Compared with the batch's bin label; skipped when the batch has no bin. */
    scannedBinCode?: string;
    /** Must equal the item's EAN or SKU (no GS1 parsing on the server: send the EAN). */
    scannedBarcode?: string;
  }[];
}

// ---------------------------------------------------------------- damage, alerts, batches

const DamageRowSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  godownId: z.string(),
  godownName: z.string(),
  batchId: z.string(),
  batchNumber: z.string(),
  binCode: text,
  quantity: z.number(),
  category: z.enum(['PEST_DAMAGE', 'CARTON_CRUSHED', 'LEAKING', 'SEAL_BROKEN', 'EXPIRED']),
  remarks: text,
  loggedBy: z.string(),
  loggedAt: z.string(),
});
export type ApiDamageRow = z.infer<typeof DamageRowSchema>;
const DamagePageSchema = z.object({ items: z.array(DamageRowSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });
const DamageResultSchema = z.object({ id: z.string(), godownId: z.string(), batchId: z.string(), category: z.string(), quarantinedQty: z.number(), loggedBy: z.string(), loggedAt: z.string(), message: z.string() });

export interface LogDamageBody {
  godownId: string;
  batchId: string;
  quantity: number;
  category: 'PEST_DAMAGE' | 'CARTON_CRUSHED' | 'LEAKING' | 'SEAL_BROKEN' | 'EXPIRED';
  remarks?: string;
}

const AlertsSchema = z.object({
  nearExpiryWindowDays: z.number(),
  lowStock: z
    .object({
      items: z.array(
        z.object({
          itemId: z.string(),
          sku: z.string(),
          name: z.string(),
          uom: z.string(),
          uomPrecision: z.number(),
          currentStock: z.number(),
          available: z.number(),
          reorderLevel: z.number(),
          shortfall: z.number(),
          onOrder: z.number(),
          byGodown: z.array(z.object({ godownId: z.string(), godown: z.string(), available: z.number() })),
        }),
      ),
      pagination: PageMetaSchema,
    })
    .optional(),
  nearExpiry: z
    .object({
      items: z.array(
        z.object({
          batchId: z.string(),
          batchNumber: z.string(),
          itemId: z.string(),
          sku: z.string(),
          itemName: z.string(),
          uom: z.string(),
          uomPrecision: z.number(),
          godownId: z.string(),
          godownName: z.string(),
          binCode: text,
          expiryDate: z.string(),
          daysRemaining: z.number(),
          expired: z.boolean(),
          onShelf: z.number(),
          physical: z.number(),
          reserved: z.number(),
          quarantined: z.number(),
          available: z.number(),
          valueAtCost: z.number().optional(),
        }),
      ),
      pagination: PageMetaSchema,
    })
    .optional(),
  count: z.number(),
});
export type ApiAlerts = z.infer<typeof AlertsSchema>;

const BatchRowSchema = z.object({
  id: z.string(),
  batchNumber: z.string(),
  expiryDate: z.string(),
  item: z.object({ id: z.string() }),
  godown: z.object({ id: z.string() }),
  physical: z.number(),
  reserved: z.number(),
  quarantined: z.number(),
  available: z.number(),
});
export type ApiBatchRow = z.infer<typeof BatchRowSchema>;
const BatchPageSchema = z.object({ items: z.array(BatchRowSchema), pagination: PageMetaSchema });

// ---------------------------------------------------------------- stock counts

const GodownRefSchema = z.object({ id: z.string(), code: z.string(), name: z.string() });

const CountLineSchema = z.object({
  id: z.string(),
  batchId: z.string(),
  batchNumber: z.string(),
  expiryDate: z.string(),
  binCode: text,
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  uomPrecision: z.number(),
  countedQty: z.number().nullable(),
  /** Only on the supervisor's view of a submitted count. */
  systemQty: z.number().nullish(),
  variance: z.number().nullish(),
  varianceValue: z.number().optional(),
});

export const CountSheetSchema = z.object({
  id: z.string(),
  countNo: z.string(),
  scheduleId: text,
  name: z.string(),
  scope: text,
  scopeText: z.string(),
  godown: GodownRefSchema,
  dueDate: z.string(),
  status: z.enum(['OPEN', 'AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'MATCHED']),
  assignedTo: z.string(),
  assigneeName: text,
  startedAt: z.string(),
  submittedBy: text,
  submittedAt: text,
  /** True for the counter's sheet: no system quantity, no variance. */
  blind: z.boolean(),
  decidedBy: text,
  decidedByName: text,
  decidedAt: text,
  decisionNote: text,
  lines: z.array(CountLineSchema),
});
export type ApiCountSheet = z.infer<typeof CountSheetSchema>;

const CountsDueSchema = z.object({
  due: z.array(z.object({ scheduleId: z.string(), name: z.string(), scope: z.string(), dueDate: z.string(), assignedTo: z.string(), assigneeName: text, batches: z.number() })),
  open: z.array(z.object({ countId: z.string(), countNo: z.string(), name: z.string(), dueDate: z.string(), assignedTo: z.string(), assigneeName: text, lines: z.number(), counted: z.number() })),
  count: z.number(),
});
export type ApiCountsDue = z.infer<typeof CountsDueSchema>;

const SubmitCountResultSchema = z.object({ id: z.string(), countNo: z.string(), linesCounted: z.number(), submittedAt: text, message: z.string() });

// ---------------------------------------------------------------- returned goods

const ReturnLineSchema = z.object({
  id: z.string(),
  creditNoteLineId: z.string(),
  itemId: z.string(),
  item: z.object({ id: z.string(), sku: z.string(), name: z.string(), primaryUom: z.string(), uomPrecision: z.number(), wmLink: text }),
  returnedQty: z.number(),
  godownId: text,
  batchId: text,
  batchNumber: text,
  goodQty: z.number().nullable(),
  damagedQty: z.number().nullable(),
  notReceivedQty: z.number().nullable(),
  note: text,
  tallyStockItem: text,
  batches: z.array(z.object({ id: z.string(), godownId: z.string(), batchNumber: z.string(), expiryDate: z.string() })),
});

export const ReturnInspectionSchema = z.object({
  id: z.string(),
  creditNoteId: z.string(),
  cnNo: z.string(),
  status: z.enum(['AWAITING_INSPECTION', 'INSPECTED', 'REVERSED']),
  customer: z.object({ id: z.string(), name: z.string() }),
  orderId: text,
  invoiceNo: text,
  reasonLabel: z.string(),
  noteText: text,
  notReceivedQty: z.number(),
  createdAt: z.string(),
  inspectedBy: text,
  inspectedByName: text,
  inspectedAt: text,
  flagAckBy: text,
  flagAckByName: text,
  flagAckAt: text,
  flagAckNote: text,
  reversedAt: text,
  reversalReason: text,
  lines: z.array(ReturnLineSchema),
});
export type ApiReturnInspection = z.infer<typeof ReturnInspectionSchema>;
const ReturnPageSchema = z.object({ items: z.array(ReturnInspectionSchema), pagination: PageMetaSchema });

export interface InspectReturnBody {
  lines: {
    lineId: string;
    goodQty: number;
    damagedQty: number;
    notReceivedQty: number;
    godownId?: string;
    batchId?: string;
    batchNumber?: string;
    expiryDate?: string;
    note?: string;
  }[];
}

// ---------------------------------------------------------------- stock documents

const StockDocLineSchema = z.object({
  id: z.string(),
  batchId: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  sku: z.string(),
  uom: z.string(),
  uomPrecision: z.number(),
  batchNumber: z.string(),
  expiryDate: z.string(),
  qty: z.number(),
  physicalBefore: z.number().nullable(),
  physicalAfter: z.number().nullable(),
  quarantinedBefore: z.number().nullable(),
  quarantinedAfter: z.number().nullable(),
  quarantinedNow: z.number(),
  tallyStockItem: text,
  /** Null without pricing:cost_view. */
  costRate: z.number().nullable(),
  value: z.number().nullable(),
});

export const StockDocSchema = z.object({
  id: z.string(),
  docNo: z.string(),
  kind: z.enum(['ADJUSTMENT', 'WRITE_OFF', 'RELEASE']),
  kindLabel: z.string(),
  source: z.enum(['PICK_SHORTAGE', 'STOCK_COUNT', 'MANUAL']),
  sourceLabel: z.string(),
  status: z.enum(['AWAITING_APPROVAL', 'POSTED', 'REJECTED']),
  statusLabel: z.string(),
  reason: z.string(),
  reasonLabel: z.string(),
  note: text,
  godownId: z.string(),
  godownName: z.string(),
  orderId: text,
  orderNo: text,
  countId: text,
  countNo: text,
  createdBy: z.string(),
  createdByName: z.string(),
  createdAt: z.string(),
  decidedBy: text,
  decidedByName: text,
  decidedAt: text,
  decisionNote: text,
  postedAt: text,
  totalValue: z.number().nullable(),
  lines: z.array(StockDocLineSchema),
});
export type ApiStockDoc = z.infer<typeof StockDocSchema>;
const StockDocPageSchema = z.object({ items: z.array(StockDocSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });

export interface RaiseStockDocBody {
  kind: 'ADJUSTMENT' | 'WRITE_OFF' | 'RELEASE';
  reason: string;
  note?: string;
  lines: { batchId: string; qty: number }[];
}

// ---------------------------------------------------------------- transfers

const TransferLineSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  batchId: z.string(),
  batchNumber: z.string(),
  expiryDate: z.string(),
  qty: z.number(),
  value: z.number().optional(),
  toBatchId: text,
});

export const TransferSchema = z.object({
  id: z.string(),
  challanNo: z.string(),
  companyId: z.string(),
  fromGodownId: z.string(),
  fromGodown: GodownRefSchema,
  toGodownId: z.string(),
  toGodown: GodownRefSchema,
  vehicleId: z.string(),
  vehicleNo: text,
  distanceKm: z.number(),
  totalValue: z.number().optional(),
  status: z.enum(['IN_TRANSIT', 'RECEIVED']),
  ewayBill: z.object({ ewbNo: z.string(), generatedAt: z.string(), validUpto: z.string(), distanceKm: z.number(), vehicleNo: z.string() }).nullish(),
  notes: text,
  takenFromYardId: text,
  takenFromYard: text,
  recordedYardId: text,
  yardMismatch: z.boolean(),
  parkedAtYardId: text,
  parkedAtYard: text,
  createdBy: z.string(),
  createdAt: z.string(),
  receivedBy: text,
  receivedAt: text,
  lines: z.array(TransferLineSchema),
  createdByName: text,
  receivedByName: text,
});
export type ApiTransfer = z.infer<typeof TransferSchema>;

const TransferListItemSchema = z.object({
  id: z.string(),
  challanNo: z.string(),
  fromGodownId: z.string(),
  /** The godown's name in the list (an object on one transfer). */
  fromGodown: z.string(),
  toGodownId: z.string(),
  toGodown: z.string(),
  vehicleId: z.string(),
  vehicleNo: text,
  takenFromYard: text,
  parkedAtYard: text,
  status: z.enum(['IN_TRANSIT', 'RECEIVED']),
  linesCount: z.number(),
  totalValue: z.number().optional(),
  createdBy: z.string(),
  createdAt: z.string(),
  receivedBy: text,
  receivedAt: text,
  createdByName: text,
  receivedByName: text,
});
export type ApiTransferListItem = z.infer<typeof TransferListItemSchema>;
const TransferPageSchema = z.object({ items: z.array(TransferListItemSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });

export interface CreateTransferBody {
  fromGodownId: string;
  toGodownId: string;
  vehicleId: string;
  distanceKm: number;
  takenFromYardId: string;
  notes?: string;
  lines: { batchId: string; qty: number }[];
}

// ---------------------------------------------------------------- logistics reads a transfer needs (logistics-dispatch-service)

const YardSchema = z.object({ id: z.string(), name: z.string(), kind: z.string(), vehiclesParked: z.number().nullish() });
export type ApiYard = z.infer<typeof YardSchema>;
const YardPageSchema = z.object({ items: z.array(YardSchema), pagination: PageMetaSchema });

/** A vehicle as the transfer form offers it; `onTrip` / `onTransfer` name the trip or challan a busy one is on. */
const TransferVehicleSchema = z.object({
  id: z.string(),
  regNumber: z.string(),
  model: text,
  status: z.string(),
  currentYardId: text,
  yardName: text,
  onTrip: text,
  onTransfer: text,
});
export type ApiTransferVehicle = z.infer<typeof TransferVehicleSchema>;
const TransferVehiclesSchema = z.object({ vehicles: z.array(TransferVehicleSchema) });

// ---------------------------------------------------------------- the calls

/** GET /inventory/queue (inventory:pick_view): PENDING and RECHECK cards, counter pickups and urgent first. */
export async function getPickingQueue(signal?: AbortSignal): Promise<ApiPickTask[]> {
  const out: ApiPickTask[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await request(ENDPOINTS.inventory.queue, { query: { page, limit: 100 }, signal, schema: PickQueueSchema });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

/** What GET /inventory/picked filters on (PickedQueryDto); `from` / `to` are business days on verifiedAt. */
export interface PickedQuery {
  page: number;
  limit: number;
  godownId?: string;
  itemId?: string;
  customerId?: string;
  deliveryRequired?: boolean;
  /** Order number or customer name. */
  search?: string;
  from?: string;
  to?: string;
}

/**
 * GET /inventory/picked (inventory:pick_view, so the godown needs no order:read): verified cards still waiting for their
 * invoice, newest pick first, one page. A service from before 19 Nov 2026 has no such route (404 "Cannot GET").
 */
export const listPicked = (q: PickedQuery, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.picked, {
    query: {
      page: q.page,
      limit: Math.min(Math.max(1, q.limit), 100),
      godownId: q.godownId || undefined,
      itemId: q.itemId || undefined,
      customerId: q.customerId || undefined,
      deliveryRequired: q.deliveryRequired,
      search: q.search?.trim() || undefined,
      from: q.from || undefined,
      to: q.to || undefined,
    },
    signal,
    schema: PickedPageSchema,
  });

/** GET /inventory/orders/:orderId (inventory:pick_view or order:update): the card, each line one reserved batch. */
export const getPickCard = (orderId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.inventory.pickCard, byId(orderId)), { signal, schema: PickTaskSchema });

/** POST /inventory/orders/:orderId/verify (inventory:pick_verify): VERIFIED, or DISCREPANCY_FLAGGED when any line is flagged. */
export const verifyPick = (orderId: string, body: VerifyBody) => request(pathOf(ENDPOINTS.inventory.verify, byId(orderId)), { body, schema: VerifyResultSchema });

/** GET /inventory/damage-log, newest first. */
export const listDamage = (params: Query = {}, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.damageLog, { query: { limit: 100, ...params }, signal, schema: DamagePageSchema });

/** POST /inventory/damage-log (inventory:damage_log): quarantines the quantity (it stays physical, leaves available). */
export const logDamage = (body: LogDamageBody, sourceRequestId: string) =>
  request(ENDPOINTS.inventory.damageLog, { body: { ...body, sourceRequestId }, schema: DamageResultSchema });

/** GET /inventory/alerts (inventory:stock_read): low stock and near expiry (no reorder bucket). */
export const getAlerts = (signal?: AbortSignal) => request(ENDPOINTS.inventory.alerts, { query: { limit: 100 }, signal, schema: AlertsSchema });

/** One page of one alerts list, and what it is narrowed by (AlertsQueryDto). `itemId` is new in the 19 Nov 2026 update. */
export interface AlertsPageQuery {
  type: 'LOW_STOCK' | 'NEAR_EXPIRY';
  page: number;
  limit: number;
  godownId?: string;
  /** One item's alerts (the desktop drill-downs). An older service refuses it (400). */
  itemId?: string;
  /** Low stock: SKU or item name, or the exact 3-letter code. Near expiry: batch number, SKU or item name. */
  search?: string;
  brand?: string;
  category?: string;
}

/** The query one alerts page sends: empty filters left out, so an older service sees only what it knows. */
export const alertsQuery = (q: AlertsPageQuery): Query => ({
  type: q.type,
  page: q.page,
  limit: Math.min(Math.max(1, q.limit), 100),
  godownId: q.godownId || undefined,
  itemId: q.itemId || undefined,
  search: q.search?.trim().slice(0, 100) || undefined,
  brand: q.brand || undefined,
  category: q.category || undefined,
});

/**
 * GET /inventory/alerts, one page of one list (LOW_STOCK or NEAR_EXPIRY), for one godown or every active one, searched
 * and narrowed by brand, category or one item; the list carries its own total. Near expiry comes first
 * expiry first, so expired batches lead page 1. The value at cost only for pricing:cost_view (left out otherwise).
 */
export const getAlertsPage = (q: AlertsPageQuery, signal?: AbortSignal) => request(ENDPOINTS.inventory.alerts, { query: alertsQuery(q), signal, schema: AlertsSchema });

/**
 * getAlertsPage, and from a service from before 19 Nov 2026 (which refuses `itemId`) the same page without it: `itemFiltered`
 * says whether the one item was picked out, so the screen can say the list is wider than asked.
 */
export async function getAlertsPageCompat(q: AlertsPageQuery, signal?: AbortSignal): Promise<ApiAlerts & { itemFiltered: boolean }> {
  try {
    return { ...(await getAlertsPage(q, signal)), itemFiltered: !!q.itemId };
  } catch (e) {
    if (!q.itemId || !refusesParam(e, 'itemId')) throw e;
    return { ...(await getAlertsPage({ ...q, itemId: undefined }, signal)), itemFiltered: false };
  }
}

/** GET /inventory/batches: every batch with stock, page after page (first expiry first). */
export async function listAllBatches(signal?: AbortSignal): Promise<ApiBatchRow[]> {
  const out: ApiBatchRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await request(ENDPOINTS.inventory.batches, { query: { page, limit: 100 }, signal, schema: BatchPageSchema });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

/** GET /inventory/stocktake/counts-due (inventory:stocktake or _approve): schedules due and counts in progress, mine. */
export const getCountsDue = (signal?: AbortSignal) => request(ENDPOINTS.inventory.countsDue, { query: { mine: true }, signal, schema: CountsDueSchema });

/** GET /inventory/stocktake/counts/:id: the counter's blind sheet, or the supervisor's view once submitted. */
export const getCount = (countId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.inventory.count, byId(countId)), { signal, schema: CountSheetSchema });

/** POST /inventory/stocktake/schedules/:id/start (the assignee, on or after the due date): opens the count, or returns the open one. */
export const startCount = (scheduleId: string) =>
  request(pathOf(ENDPOINTS.inventory.countStart, byId(scheduleId)), { method: 'POST', schema: CountSheetSchema.omit({ assigneeName: true, decidedBy: true, decidedByName: true, decidedAt: true, decisionNote: true }) });

/** POST /inventory/stocktake/counts/:id/submit (inventory:stocktake BY NAME): the whole sheet, every batch once. Not idempotent. */
export const submitCount = (countId: string, countedLines: { batchId: string; countedQty: number }[]) =>
  request(pathOf(ENDPOINTS.inventory.countSubmit, byId(countId)), { body: { countedLines }, schema: SubmitCountResultSchema });

/** GET /inventory/returns (inventory:return_view): waiting first. */
export const listReturns = (params: Query = {}, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.returns, { query: { limit: 100, ...params }, signal, schema: ReturnPageSchema });

export const getReturn = (returnId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.inventory.returnDetail, byId(returnId)), { signal, schema: ReturnInspectionSchema });

/** POST /inventory/returns/:id/inspect (inventory:return_inspect BY NAME): good + damaged + not received = returned, per line. */
export const inspectReturn = (returnId: string, body: InspectReturnBody, sourceRequestId: string) =>
  request(pathOf(ENDPOINTS.inventory.returnInspect, byId(returnId)), { body: { ...body, sourceRequestId }, schema: ReturnInspectionSchema });

/** GET /stock-docs (stock_doc:view; billing may not). */
export const listStockDocs = (params: Query = {}, signal?: AbortSignal) =>
  request(ENDPOINTS.stockDocs.list, { query: { limit: 100, ...params }, signal, schema: StockDocPageSchema });

/** POST /stock-docs (stock_doc:raise BY NAME): an adjustment, write-off or release, waiting for the supervisor. */
export const createStockDoc = (body: RaiseStockDocBody, sourceRequestId: string) =>
  request(ENDPOINTS.stockDocs.list, { body: { ...body, sourceRequestId }, schema: StockDocSchema });

/** GET /inventory/transfers (inventory:transfer or inventory:stock_read). */
export const listTransfers = (params: Query = {}, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.transfers, { query: { limit: 100, ...params }, signal, schema: TransferPageSchema });

export const getTransfer = (transferId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.inventory.transfer, byId(transferId)), { signal, schema: TransferSchema });

/** POST /inventory/transfers (inventory:transfer): dispatch a challan between two godowns of this book; mints an e-Way Bill. */
export const createTransfer = (body: CreateTransferBody, sourceRequestId: string) =>
  request(ENDPOINTS.inventory.transfers, { body: { ...body, sourceRequestId }, schema: TransferSchema });

/** POST /inventory/transfers/:id/receive (inventory:transfer): the whole challan arrives; where the vehicle is parked. */
export const receiveTransfer = (transferId: string, parkedAtYardId: string) =>
  request(pathOf(ENDPOINTS.inventory.transferReceive, byId(transferId)), { body: { parkedAtYardId }, schema: TransferSchema });

/** GET /fleet/yards (inventory:transfer may read it): the yards a vehicle is taken from or parked at. */
export const listYards = (signal?: AbortSignal) => request(ENDPOINTS.fleet.yards, { query: { limit: 100 }, signal, schema: YardPageSchema });

const DispatchFleetSchema = z.object({
  vehicles: z.array(
    z.object({
      id: z.string(),
      regNumber: z.string(),
      model: text,
      payloadCapacity: z.number().nullish(),
      currentOdometer: z.number().nullish(),
      status: z.string(),
      currentYardId: text,
      yardName: text,
      activeTrip: z.object({ id: z.string() }).passthrough().nullish(),
      activeTransfer: z.object({ id: z.string() }).passthrough().nullish(),
    }),
  ),
  drivers: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
});
export type ApiDispatchFleet = z.infer<typeof DispatchFleetSchema>;

/** GET /dispatch/fleet (dispatch:manifest_assign or dispatch:trip_override): vehicles with any open trip or transfer. */
export const getDispatchFleet = (signal?: AbortSignal) => request(ENDPOINTS.fleet.dispatchFleet, { signal, schema: DispatchFleetSchema });

/**
 * GET /fleet/transfer-vehicles (inventory:transfer): the vehicles a G2G transfer may go on, for the godown. The fleet
 * lists (GET /fleet/vehicles, GET /dispatch/fleet) stay dispatch's and the fleet manager's.
 */
export const getTransferVehicles = (signal?: AbortSignal) => request(ENDPOINTS.fleet.transferVehicles, { signal, schema: TransferVehiclesSchema });

// ---------------------------------------------------------------- product shortcodes (billing's 3-letter shorthands)

/** Exactly three letters A-Z, as the service checks (422 INVALID_SHORTCODE_FORMAT otherwise). */
export const SHORT_CODE = /^[A-Z]{3}$/;

const ShortcodeResultSchema = z.object({ id: z.string(), sku: z.string(), shortCode: z.string().nullable(), updatedAt: z.string() });
const ShortcodeSuggestionSchema = z.object({ itemId: z.string(), currentShortCode: z.string().nullable(), suggestions: z.array(z.string()) });

/**
 * PUT /inventory/items/:id/shortcode (product:shortcode_manage): set an item's code, or clear it with `null`. 409 when
 * another item holds the code (the message names it); the change is written to the item's audit.
 */
export const setItemShortcode = (itemId: string, shortCode: string | null) =>
  request(pathOf(ENDPOINTS.inventory.itemShortcode, byId(itemId)), { method: 'PUT', body: { shortCode }, schema: ShortcodeResultSchema });

/** GET /inventory/items/:id/suggest-shortcode (product:shortcode_manage): free codes drawn from the item's name, best first. */
export const suggestItemShortcode = (itemId: string, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.inventory.itemSuggestShortcode, byId(itemId)), { signal, schema: ShortcodeSuggestionSchema });

// ---------------------------------------------------------------- an item's movement history

const MovementSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  /** The service's own wording of the movement type ("Received (purchase)"). */
  label: z.string(),
  ref: text,
  godownId: z.string(),
  batchNumber: text,
  /** Change to physical stock (0 for a quarantine, which moves quarantinedDelta). */
  delta: z.number(),
  quarantinedDelta: z.number(),
  /** The item's physical stock after it, in the godown asked for or all of them. */
  balanceAfter: z.number().nullable(),
  note: text,
  createdByName: text,
});
export type ApiMovement = z.infer<typeof MovementSchema>;
const MovementPageSchema = z.object({
  item: z.object({ id: z.string(), sku: z.string(), name: z.string(), uom: z.string(), uomPrecision: z.number() }),
  openingBalance: z.number(),
  closingBalance: z.number(),
  items: z.array(MovementSchema),
  pagination: PageMetaSchema,
});
export interface ApiItemMovements {
  item: z.infer<typeof MovementPageSchema>['item'];
  /** Physical stock before the first movement shown. */
  opening: number;
  closing: number;
  /** Oldest first. */
  rows: ApiMovement[];
  /** Every movement the item has, shown or not. */
  total: number;
}

/** The most pages of 100 read: past that, the newest ones are shown. */
const MOVEMENT_PAGES = 5;

/** GET /inventory/items/:id/movements (inventory:stock_read): oldest first, with the running balance; in one godown or all. */
export async function getItemMovements(itemId: string, godownId: string | null, signal?: AbortSignal): Promise<ApiItemMovements> {
  const path = pathOf(ENDPOINTS.inventory.itemMovements, byId(itemId));
  const page = (n: number) => request(path, { query: { godownId, page: n, limit: 100 }, signal, schema: MovementPageSchema });
  const first = await page(1);
  const last = first.pagination.totalPages;
  const whole = last <= MOVEMENT_PAGES;
  const from = whole ? 2 : last - MOVEMENT_PAGES + 1;
  const rest = await Promise.all(Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => page(from + i)));
  const rows = [...(whole ? first.items : []), ...rest.flatMap((p) => p.items)];
  const head = rows[0];
  // All shown: the service's opening; else the balance before the first row shown
  const opening = whole || !head || head.balanceAfter === null ? first.openingBalance : Math.round((head.balanceAfter - head.delta) * 1000) / 1000;
  return { item: first.item, opening, closing: first.closingBalance, rows, total: first.pagination.totalItems };
}
