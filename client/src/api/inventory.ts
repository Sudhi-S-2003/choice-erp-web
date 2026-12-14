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
import { isApiError, refusesParam } from './errors';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';
import type { DiscrepancyReason } from '../types';

const text = z.string().nullish();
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
  /** S3 A6: the lot (1 for the first). */
  lot: z.number().optional(),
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
const PickedPageSchema = z.object({ items: z.array(PickedTaskSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullish() });
export type ApiPickedPage = z.infer<typeof PickedPageSchema>;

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
    reason?: DiscrepancyReason;
    /** WRONG_BATCH only, and required with it: the batch really picked (the line's item at its godown, any lot, expired included). */
    pickedBatchId?: string;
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
  lot: z.number().nullish(),
  binCode: text,
  quantity: z.number(),
  category: z.enum(['PEST_DAMAGE', 'CARTON_CRUSHED', 'LEAKING', 'SEAL_BROKEN', 'EXPIRED']),
  remarks: text,
  loggedBy: z.string(),
  loggedAt: z.string(),
});
export type ApiDamageRow = z.infer<typeof DamageRowSchema>;
const DamagePageSchema = z.object({ items: z.array(DamageRowSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });
export type ApiDamagePage = z.infer<typeof DamagePageSchema>;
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
          lot: z.number().nullish(),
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
  /** S3 A6: the lot (1 for the first), shown as "B-123 (lot 2)" when more than 1. */
  lot: z.number().optional(),
  expiryDate: z.string(),
  daysToExpiry: z.number().optional(),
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
  lineNo: z.number(),
  batchId: z.string(),
  batchNumber: z.string(),
  lot: z.number().nullish(),
  expiryDate: z.string(),
  binCode: text,
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  uomPrecision: z.number(),
  countedQty: z.number().nullable(),
  countedAt: text,
  /** Only on the supervisor's view of a submitted count. */
  systemQty: z.number().nullish(),
  variance: z.number().nullish(),
  /** Only for those who see cost. */
  varianceValue: z.number().optional(),
  postedAt: text,
  /** Why the variance could not go into stock (only=HELD). */
  heldReason: text,
});

/** The ADJ- documents an approved count posted: the latest approval's first, at most 500 lines each. */
const CountAdjustmentSchema = z.object({ docId: z.string(), docNo: z.string().nullish(), run: z.number().nullable(), lines: z.number().nullable() });
/** How far an approved count's posting is; stopped: it waits for a person (Jobs). */
const CountProgressSchema = z.object({ toPost: z.number(), posted: z.number(), held: z.number(), stopped: z.boolean() });

/** A count's head: the counter's (blind) has no variance figures; the supervisor's, once submitted, has them. */
export const CountHeadSchema = z.object({
  id: z.string(),
  countNo: z.string(),
  scheduleId: text,
  name: z.string(),
  scope: text,
  scopeText: z.string(),
  godown: GodownRefSchema,
  dueDate: z.string(),
  status: z.enum(['OPEN', 'AWAITING_APPROVAL', 'APPROVING', 'APPROVED', 'REJECTED', 'MATCHED']),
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
  lineCount: z.number(),
  countedLines: z.number(),
  varianceLines: z.number().optional(),
  postedLines: z.number().optional(),
  heldLines: z.number().optional(),
  /** Net variance at cost: only for those who see cost. */
  varianceValue: z.number().optional(),
  progress: CountProgressSchema.nullish(),
  adjustments: z.array(CountAdjustmentSchema).optional(),
});

/** A count and one page of its sheet. */
export const CountSheetSchema = CountHeadSchema.extend({ lines: z.array(CountLineSchema), pagination: PageMetaSchema, nextCursor: z.string().nullable() });
export type ApiCountSheet = z.infer<typeof CountSheetSchema>;

/** Which lines a page of the sheet shows: VARIANCE and HELD are the supervisor's (the counter's sheet is blind). */
export type CountSheetFilter = 'UNCOUNTED' | 'VARIANCE' | 'HELD';

const CountsDueSchema = z.object({
  due: z.array(z.object({ scheduleId: z.string(), name: z.string(), scope: z.string(), dueDate: z.string(), assignedTo: z.string(), assigneeName: text, batches: z.number(), batchesCapped: z.boolean().optional() })),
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
  lot: z.number().nullish(),
  goodQty: z.number().nullable(),
  damagedQty: z.number().nullable(),
  notReceivedQty: z.number().nullable(),
  note: text,
  tallyStockItem: text,
  batches: z.array(z.object({ id: z.string(), godownId: z.string(), batchNumber: z.string(), lot: z.number().nullish(), expiryDate: z.string() })),
});

export const ReturnInspectionSchema = z.object({
  id: z.string(),
  creditNoteId: z.string(),
  cnNo: text,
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
const ReturnPageSchema = z.object({ items: z.array(ReturnInspectionSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullish() });
export type ApiReturnPage = z.infer<typeof ReturnPageSchema>;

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
  lot: z.number().nullish(),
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
  // Null while the number is pending from Tally (0.2.0 step 4-3); origin TALLY: brought in from Tally (D2-40)
  docNo: text,
  origin: text,
  kind: z.enum(['ADJUSTMENT', 'WRITE_OFF', 'RELEASE']),
  kindLabel: z.string(),
  source: z.enum(['PICK_SHORTAGE', 'STOCK_COUNT', 'MANUAL', 'COUNTER_SALE']),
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
export type ApiStockDocPage = z.infer<typeof StockDocPageSchema>;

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
  lot: z.number().nullish(),
  expiryDate: z.string(),
  qty: z.number(),
  value: z.number().optional(),
  toBatchId: text,
});

/**
 * A transfer's e-Way Bill, compliance's (0.2.0 D2-52, D5): read live from compliance by inventory, over what the dispatch stored.
 * PENDING: asked, compliance not answered yet. Every field nullish: an answer from before 9e had inventory's own number only.
 */
const TransferEwayBillSchema = z.object({ ewayBillId: text, ewbNo: text, status: text, docNo: text, generatedAt: text, validUpto: text, vehicleNo: text });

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
  ewayBill: TransferEwayBillSchema.nullish(),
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
  // Its e-Way Bill (0.2.0 D2-52, D5), live from compliance; absent from an older answer
  ewayBill: TransferEwayBillSchema.nullish(),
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
export type ApiTransferPage = z.infer<typeof TransferPageSchema>;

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

/** What GET /inventory/queue filters on (PickingQueueQueryDto); `from` / `to` are business days on wantedBy. */
export interface PickingQueueQuery {
  page: number;
  limit: number;
  godownId?: string;
  customerId?: string;
  priority?: readonly ('URGENT' | 'STANDARD')[];
  status?: readonly ('PENDING' | 'RECHECK')[];
  deliveryRequired?: boolean;
  /** Order number or customer name. */
  search?: string;
  from?: string;
  to?: string;
}

const pickingQueueQuery = (q: PickingQueueQuery): Query => ({
  page: q.page,
  limit: Math.min(Math.max(1, q.limit), 100),
  godownId: q.godownId || undefined,
  customerId: q.customerId || undefined,
  priority: q.priority?.length ? q.priority.join(',') : undefined,
  status: q.status?.length ? q.status.join(',') : undefined,
  deliveryRequired: q.deliveryRequired,
  search: q.search?.trim() || undefined,
  from: q.from || undefined,
  to: q.to || undefined,
});

/**
 * GET /inventory/queue (inventory:pick_view), one page: PENDING and RECHECK cards, counter pickups first, then urgent, then
 * the soonest wanted-by day, then the oldest, with the server's count of every card matching the filters (page 1 counts, up
 * to 1,000: `totalCapped`).
 */
export const listPickingQueue = (q: PickingQueueQuery, signal?: AbortSignal) => request(ENDPOINTS.inventory.queue, { query: pickingQueueQuery(q), signal, schema: PickQueueSchema });

/** How many cards wait in the queue for these filters: one row asked for, the server's total read (the tab badge, the header). */
export async function countPickingQueue(q: Omit<PickingQueueQuery, 'page' | 'limit'> = {}, signal?: AbortSignal): Promise<{ total: number; capped: boolean }> {
  const res = await listPickingQueue({ ...q, page: 1, limit: 1 }, signal);
  return totalOf(res.pagination);
}

/** What GET /inventory/picked filters on (PickedQueryDto); `from` / `to` are business days on verifiedAt. */
export interface PickedQuery {
  /** The page before's `nextCursor`; none on page 1 (never sent with a page number: 0.2.0 step 2a-2). The route has one order, newest pick first. */
  cursor?: string;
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
      cursor: q.cursor || undefined,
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
  brandId?: string;
  categoryId?: string;
}

/** The query one alerts page sends: empty filters left out, so an older service sees only what it knows. */
export const alertsQuery = (q: AlertsPageQuery): Query => ({
  type: q.type,
  page: q.page,
  limit: Math.min(Math.max(1, q.limit), 100),
  godownId: q.godownId || undefined,
  itemId: q.itemId || undefined,
  search: q.search?.trim().slice(0, 100) || undefined,
  brandId: q.brandId || undefined,
  categoryId: q.categoryId || undefined,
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

/** The most batches the wrong-batch choice lists for one item at one godown: the route's own page limit. */
export const LINE_BATCH_LIMIT = 100;

/**
 * GET /inventory/batches for one item at one godown (S3 A7, the pick's WRONG_BATCH): every batch of it with stock on the shelf,
 * expired and reserved ones included (what was picked is always recorded), first expiry first, one page of up to 100. No cost.
 * Without `godownId`, the item's batches in every godown of the book (a stock document from quarantine).
 */
export const listItemBatches = (q: { itemId: string; godownId?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.batches, { query: { itemId: q.itemId, godownId: q.godownId || undefined, page: 1, limit: LINE_BATCH_LIMIT }, signal, schema: BatchPageSchema });

/** GET /inventory/batches?estimated=true: one lot the opening import posted as estimated, if any (0.2.0 B5; the stock screen's note). */
export const listEstimatedBatches = (signal?: AbortSignal) => request(ENDPOINTS.inventory.batches, { query: { estimated: true, limit: 1 }, signal, schema: BatchPageSchema });

/** GET /inventory/stocktake/counts-due (inventory:stocktake or _approve): schedules due and counts in progress, mine. */
export const getCountsDue = (signal?: AbortSignal) => request(ENDPOINTS.inventory.countsDue, { query: { mine: true }, signal, schema: CountsDueSchema });

/**
 * GET /inventory/stocktake/counts/:id, one page of the sheet in its own order: the counter's blind sheet, or the supervisor's
 * view once submitted. `only` narrows it (the lines left to count; a variance; held back from stock).
 */
export const getCount = (countId: string, q: { page: number; limit: number; only?: CountSheetFilter }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.inventory.count, byId(countId)), { query: { page: q.page, limit: Math.min(Math.max(1, q.limit), 100), only: q.only }, signal, schema: CountSheetSchema });

/** POST /inventory/stocktake/schedules/:id/start (the assignee, on or after the due date): opens the count, or returns the open one. */
export const startCount = (scheduleId: string) => request(pathOf(ENDPOINTS.inventory.countStart, byId(scheduleId)), { method: 'POST', schema: CountHeadSchema });

/** The most lines one saved part carries. */
export const COUNT_PART_LINES = 200;
export interface CountPart {
  /** This part's own key: sent again (its answer was lost), it changes nothing. */
  sourceRequestId: string;
  countedLines: { batchId: string; countedQty: number }[];
}
const CountSavedSchema = z.object({ counted: z.number(), total: z.number() });

/** PUT /inventory/stocktake/counts/:id/lines (inventory:stocktake BY NAME): a part of the sheet, compared with the stock at that moment. */
export const saveCountLines = (countId: string, part: CountPart) =>
  request(pathOf(ENDPOINTS.inventory.countLines, byId(countId)), { method: 'PUT', body: part, schema: CountSavedSchema });

/** Counted lines in parts of at most COUNT_PART_LINES, each with a key of its own made from `key`. */
export function countParts(lines: CountPart['countedLines'], key: string): CountPart[] {
  const parts: CountPart[] = [];
  for (let i = 0; i < lines.length; i += COUNT_PART_LINES) parts.push({ sourceRequestId: lines.length > COUNT_PART_LINES ? `${key}-${parts.length + 1}` : key, countedLines: lines.slice(i, i + COUNT_PART_LINES) });
  return parts;
}

/** POST /inventory/stocktake/counts/:id/submit (inventory:stocktake BY NAME), no body: the sheet counted to its last line. Sent again, it answers the same. */
export const submitCount = (countId: string) => request(pathOf(ENDPOINTS.inventory.countSubmit, byId(countId)), { method: 'POST', schema: SubmitCountResultSchema });

/** The batches a refused submit names (400 COUNT_EVERY_LINE): how many are left, the first 50, and whether there are more. */
const MissingLinesSchema = z.object({
  missing: z.number(),
  missingLines: z.array(z.object({ batchId: z.string(), itemName: z.string(), batchNumber: z.string(), lot: z.number().nullish() })),
  more: z.boolean(),
});
export type CountMissing = z.infer<typeof MissingLinesSchema>;
export function missingLinesOf(e: unknown): CountMissing | null {
  if (!isApiError(e) || e.code !== 'COUNT_EVERY_LINE') return null;
  const parsed = MissingLinesSchema.safeParse(e.details);
  return parsed.success ? parsed.data : null;
}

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
export async function listParkingYards(signal?: AbortSignal): Promise<ApiYard[]> {
  const out: ApiYard[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await request(ENDPOINTS.fleet.yards, { query: { kind: 'PARKING', page, limit: 100 }, signal, schema: YardPageSchema });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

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
  lot: z.number().nullish(),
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
  /** Physical stock before the oldest movement on the page. */
  opening: number;
  /** Physical stock now. */
  closing: number;
  /** Newest first. */
  rows: ApiMovement[];
  /** Every movement the item has, `capped` from 1,000 on. */
  total: number;
  capped: boolean;
}

/**
 * GET /inventory/items/:id/movements (inventory:stock_read), one page, newest first, each with the running balance after it; in
 * one godown or all. The balance comes with every page, however deep (by number, then by cursor: paging.ts).
 */
// `range`: business days of the movement (createdAt), both included
export async function getItemMovements(itemId: string, godownId: string | null, page: number, limit: number, signal?: AbortSignal, range: { from?: string; to?: string } = {}): Promise<ApiItemMovements> {
  const r = await request(pathOf(ENDPOINTS.inventory.itemMovements, byId(itemId)), {
    query: { godownId, page, limit: Math.min(Math.max(1, limit), 100), sortOrder: 'desc', from: range.from || undefined, to: range.to || undefined },
    signal,
    schema: MovementPageSchema,
  });
  const oldest = r.items[r.items.length - 1];
  const opening = oldest && oldest.balanceAfter !== null ? Math.round((oldest.balanceAfter - oldest.delta) * 1000) / 1000 : r.openingBalance;
  return { item: r.item, opening, closing: r.closingBalance, rows: r.items, ...totalOf(r.pagination) };
}
