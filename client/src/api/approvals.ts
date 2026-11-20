// The supervisor's approval routes across the services: credit and price holds (order-sales-service), credit notes and
// petty cash (customer-receivables-service), stock documents, counts and returned-goods flags (inventory-godown-service).
// Shapes are the real answers, read from the staging traces and the services' DTOs. Paths come from ./endpoints.ts.
//
// Where the API differs from 05-ADMIN-AND-SUPERVISOR-DESK.md (the services are the truth):
// - A decision body is `{ note }` only: no approvedAmount, no `approved` flag, no reason codes. The note is required by
//   the service for approve and reject alike (422 OVERRIDE_NOTE_REQUIRED on an order).
// - Approving a credit hold covers the order's whole total and moves it at once (PENDING_INVENTORY for a first hold; back
//   to where it was for a hold raised by an edit after picking). Rejecting returns the order to DRAFT (not CANCELLED) and
//   releases its stock.
// - Approving a price hold runs the credit check, so the order can go on to CREDIT_HOLD. There is no price-hold queue:
//   the orders list filtered on PRICE_HOLD is it. The price review is itself gated by pricing:cost_view, so it always
//   carries cost and margin; its lines have no quantity (they are joined to the order's lines by `lineId`).
// - Nothing here takes an idempotency key: a repeat after success is refused (409), and a screen reloads.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PriceCheckSchema } from './orders';

const text = z.string().nullish();
const PageMetaSchema = z.object({
  totalItems: z.number(),
  totalPages: z.number(),
  currentPage: z.number(),
  limit: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});
const byId = (id: string) => ({ id });
const noteBody = (note: string) => ({ note: note.trim() });

// ---------------------------------------------------------------- credit holds

/** A credit hold waiting for the supervisor (the request, not the order: its figures are only wording in `reasons`). */
const CreditOverrideSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  orderNo: z.string(),
  orderStatus: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  priority: z.string(),
  orderAmount: z.number(),
  reasons: z.array(z.string()),
  requestNote: text,
  requestedBy: z.string(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']),
  createdAt: z.string(),
});
export type ApiCreditOverride = z.infer<typeof CreditOverrideSchema>;
const CreditOverridePageSchema = z.object({ items: z.array(CreditOverrideSchema), pagination: PageMetaSchema });

/** The decided order, as far as the queue needs it (the screens reload the order itself). */
const DecidedOrderSchema = z.object({ id: z.string(), orderNo: z.string(), status: z.string() });

/** GET /orders/credit-overrides (order:credit_override): the waiting requests, oldest first. */
export async function listCreditOverrides(signal?: AbortSignal): Promise<ApiCreditOverride[]> {
  const out: ApiCreditOverride[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await request(ENDPOINTS.approvals.creditOverrides, { query: { status: 'PENDING', page, limit: 100 }, signal, schema: CreditOverridePageSchema });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

export const approveCredit = (orderId: string, note: string) => request(pathOf(ENDPOINTS.approvals.creditApprove, byId(orderId)), { body: noteBody(note), schema: DecidedOrderSchema });
export const rejectCredit = (orderId: string, note: string) => request(pathOf(ENDPOINTS.approvals.creditReject, byId(orderId)), { body: noteBody(note), schema: DecidedOrderSchema });

// ---------------------------------------------------------------- price holds

const PriceApprovalSchema = z.object({ at: z.string(), by: z.string(), note: text, lines: z.array(z.object({ itemId: z.string(), rate: z.number() })), discount: z.number() });
export const PriceReviewSchema = z.object({ check: PriceCheckSchema, approval: PriceApprovalSchema.nullish(), holdReasons: z.array(z.string()) });
export type ApiPriceReview = z.infer<typeof PriceReviewSchema>;

/** GET /orders/:id/price-review (pricing:cost_view): the check re-run now, with cost and margin on every line. */
export const getPriceReview = (orderId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.approvals.priceReview, byId(orderId)), { signal, schema: PriceReviewSchema });
/** pricing:approve. The credit check runs next: the order can go on to CREDIT_HOLD. */
export const approvePrice = (orderId: string, note: string) => request(pathOf(ENDPOINTS.approvals.priceApprove, byId(orderId)), { body: noteBody(note), schema: DecidedOrderSchema });
/** Back to DRAFT, stock released. */
export const rejectPrice = (orderId: string, note: string) => request(pathOf(ENDPOINTS.approvals.priceReject, byId(orderId)), { body: noteBody(note), schema: DecidedOrderSchema });

// ---------------------------------------------------------------- credit notes, petty cash, a returned-goods flag
// Each decision carries an idempotency key (`sourceRequestId`): the same key returns the first decision. The approver
// may not be the person who raised a credit note or a petty voucher (403 SELF_APPROVAL).

/** A key for one decision: a retry of the same click sends the same key. */
export const decisionKey = (kind: string, id: string) => `${kind}-${id}-${Date.now().toString(36)}`.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 64);

const CreditNoteDecidedSchema = z.object({ id: z.string(), cnNo: text, status: z.string() });
const PettyDecidedSchema = z.object({ id: z.string(), voucherNo: z.string(), status: z.string() });
const withNote = (key: string, note: string) => ({ sourceRequestId: key, ...(note.trim() ? { note: note.trim() } : {}) });

/** AWAITING_APPROVAL → ISSUED: the number is minted, the refund paid or the credit set against the bills. */
export const approveCreditNote = (id: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.creditNoteApprove, byId(id)), { body: withNote(key, note), schema: CreditNoteDecidedSchema });
/** A note is required. */
export const rejectCreditNote = (id: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.creditNoteReject, byId(id)), { body: { sourceRequestId: key, note: note.trim() }, schema: CreditNoteDecidedSchema });
export const approvePetty = (id: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.pettyApprove, byId(id)), { body: withNote(key, note), schema: PettyDecidedSchema });
export const rejectPetty = (id: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.pettyReject, byId(id)), { body: { sourceRequestId: key, note: note.trim() }, schema: PettyDecidedSchema });
/** `inspectionId` is the return inspection (not the credit note). */
export const acknowledgeReturnFlag = (inspectionId: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.returnAcknowledge, byId(inspectionId)), { body: { sourceRequestId: key, note: note.trim() }, schema: z.object({ id: z.string(), flagAckAt: text }) });

// ---------------------------------------------------------------- stock documents

const StockDocDecidedSchema = z.object({ id: z.string(), docNo: z.string(), status: z.string() });
/** AWAITING_APPROVAL → POSTED: stock moves now, at the last purchase rate. */
export const approveStockDoc = (id: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.stockDocApprove, byId(id)), { body: withNote(key, note), schema: StockDocDecidedSchema });
export const rejectStockDoc = (id: string, note: string, key: string) =>
  request(pathOf(ENDPOINTS.approvals.stockDocReject, byId(id)), { body: { sourceRequestId: key, note: note.trim() }, schema: StockDocDecidedSchema });

// ---------------------------------------------------------------- stock-take (the supervisor's side)

const CountLineSchema = z.object({
  id: z.string(),
  batchId: z.string(),
  batchNumber: z.string(),
  expiryDate: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  uom: z.string(),
  uomPrecision: z.number(),
  countedQty: z.number().nullable(),
  systemQty: z.number().nullish(),
  variance: z.number().nullish(),
  /** Only for those who see cost. */
  varianceValue: z.number().optional(),
});
export const SupervisorCountSchema = z.object({
  id: z.string(),
  countNo: z.string(),
  scheduleId: z.string(),
  name: z.string(),
  scopeText: z.string(),
  godown: z.object({ id: z.string(), name: z.string() }),
  dueDate: z.string(),
  status: z.enum(['OPEN', 'AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'MATCHED']),
  assignedTo: z.string(),
  startedAt: z.string(),
  submittedBy: text,
  submittedAt: text,
  decidedBy: text,
  decidedAt: text,
  decisionNote: text,
  varianceValue: z.number().optional(),
  assigneeName: text,
  decidedByName: text,
  lines: z.array(CountLineSchema).optional(),
});
export type ApiSupervisorCount = z.infer<typeof SupervisorCountSchema>;
const CountPageSchema = z.object({ items: z.array(SupervisorCountSchema), pagination: PageMetaSchema });

export const ScheduleSchema = z.object({
  id: z.string(),
  name: z.string(),
  godownId: z.string(),
  godownName: text,
  scope: z.enum(['ITEMS', 'GROUP', 'GODOWN']),
  itemIds: z.array(z.string()),
  group: text,
  frequency: z.enum(['DAILY', 'WEEKLY', 'BIWEEKLY', 'FOURWEEKLY', 'MONTHLY']),
  startDate: z.string(),
  nextDue: z.string(),
  assignedTo: z.string(),
  active: z.boolean(),
  createdBy: z.string(),
  createdAt: z.string(),
  scopeText: text,
  assigneeName: text,
  batches: z.number().optional(),
});
export type ApiSchedule = z.infer<typeof ScheduleSchema>;
const SchedulePageSchema = z.object({ items: z.array(ScheduleSchema), pagination: PageMetaSchema });
const OverviewSchema = z.object({ awaitingApproval: z.array(SupervisorCountSchema), groups: z.array(z.string()) });

/** POST /inventory/stocktake/schedules: the assignee holds inventory:stocktake by name. */
export interface ScheduleBody {
  name: string;
  godownId: string;
  scope: 'ITEMS' | 'GROUP' | 'GODOWN';
  itemIds?: string[];
  group?: string;
  frequency: ApiSchedule['frequency'];
  startDate: string;
  assignedTo: string;
}

export interface ApiStockTake {
  schedules: ApiSchedule[];
  counts: ApiSupervisorCount[];
  groups: string[];
}

/**
 * The supervisor's stock-take screen: every schedule, the recent counts (those waiting read whole, with their variance
 * lines) and the product groups a GROUP schedule can name.
 */
export async function getStockTake(signal?: AbortSignal): Promise<ApiStockTake> {
  const [overview, schedules, counts] = await Promise.all([
    request(ENDPOINTS.approvals.stocktakeOverview, { signal, schema: OverviewSchema }),
    request(ENDPOINTS.approvals.schedules, { query: { page: 1, limit: 100 }, signal, schema: SchedulePageSchema }),
    request(ENDPOINTS.approvals.counts, { query: { status: 'AWAITING_APPROVAL,APPROVED,REJECTED,MATCHED', page: 1, limit: 100 }, signal, schema: CountPageSchema }),
  ]);
  const whole = new Map(overview.awaitingApproval.map((c) => [c.id, c] as const));
  // A waiting count beyond the twenty the overview holds is read on its own, for its lines
  const missing = counts.items.filter((c) => c.status === 'AWAITING_APPROVAL' && !whole.has(c.id));
  const read = await Promise.all(missing.map((c) => request(pathOf(ENDPOINTS.inventory.count, byId(c.id)), { signal, schema: SupervisorCountSchema })));
  for (const c of read) whole.set(c.id, c);
  // The list row has the names; the whole count has the lines
  return {
    schedules: schedules.items,
    counts: counts.items.map((c) => {
      const full = whole.get(c.id);
      return { ...c, ...(full ?? {}), assigneeName: c.assigneeName ?? full?.assigneeName ?? null, decidedByName: c.decidedByName ?? full?.decidedByName ?? null };
    }),
    groups: overview.groups,
  };
}

/** The counts the supervisor decides, and the ones already done (open on the godown desk, matched, approved, rejected). */
export const COUNTS_WAITING = 'AWAITING_APPROVAL';
export const COUNTS_DONE = 'OPEN,MATCHED,APPROVED,REJECTED';

/**
 * GET /inventory/stocktake/counts, one page, newest first, of the statuses asked for (`status` CSV). A waiting count on the
 * page comes with its variance lines: from the overview when it holds it, else read on its own.
 */
export async function listCountPage(params: { status: string; page: number; limit: number }, signal?: AbortSignal): Promise<{ items: ApiSupervisorCount[]; total: number }> {
  const res = await request(ENDPOINTS.approvals.counts, { query: { status: params.status, page: params.page, limit: Math.min(Math.max(1, params.limit), 100) }, signal, schema: CountPageSchema });
  const waiting = res.items.filter((c) => c.status === 'AWAITING_APPROVAL');
  if (!waiting.length) return { items: res.items, total: res.pagination.totalItems };
  const overview = await request(ENDPOINTS.approvals.stocktakeOverview, { signal, schema: OverviewSchema });
  const whole = new Map(overview.awaitingApproval.map((c) => [c.id, c] as const));
  const read = await Promise.all(waiting.filter((c) => !whole.has(c.id)).map((c) => request(pathOf(ENDPOINTS.inventory.count, byId(c.id)), { signal, schema: SupervisorCountSchema })));
  for (const c of read) whole.set(c.id, c);
  const items = res.items.map((c) => {
    const full = whole.get(c.id);
    return { ...c, ...(full ?? {}), assigneeName: c.assigneeName ?? full?.assigneeName ?? null, decidedByName: c.decidedByName ?? full?.decidedByName ?? null };
  });
  return { items, total: res.pagination.totalItems };
}

/**
 * The approval's answer: the count, and the ADJ- document its variances posted, null when the count
 * matched the books. Both are left out by an older service, so they stay optional (undefined: the answer did not say).
 */
export const CountApprovalSchema = z.object({
  id: z.string(),
  countNo: z.string(),
  status: z.string(),
  adjustmentDocId: z.string().nullish(),
  adjustmentDocNo: z.string().nullish(),
});
export type ApiCountApproval = z.infer<typeof CountApprovalSchema>;

/** The variance goes into stock as one posted ADJ- document (a positive variance adds stock). */
export const approveCount = (id: string, note: string) =>
  request(pathOf(ENDPOINTS.approvals.countApprove, byId(id)), { body: note.trim() ? { note: note.trim() } : {}, schema: CountApprovalSchema });

/** The approval's success message: the ADJ- it posted, that nothing changed, or (an older service) the plain words. */
export function countApprovedMessage(a: Pick<ApiCountApproval, 'countNo' | 'adjustmentDocNo'>): string {
  if (a.adjustmentDocNo) return `${a.countNo} approved: physical stock adjusted by ${a.adjustmentDocNo}.`;
  if (a.adjustmentDocNo === null) return `${a.countNo} approved: the count matched the books, so no adjustment was posted.`;
  return `${a.countNo} approved: physical stock adjusted.`;
}
export const rejectCount = (id: string, note: string) =>
  request(pathOf(ENDPOINTS.approvals.countReject, byId(id)), { body: { note: note.trim() }, schema: z.object({ id: z.string(), countNo: z.string(), status: z.string() }) });
export const createSchedule = (body: ScheduleBody) => request(ENDPOINTS.approvals.schedules, { body, schema: ScheduleSchema });
export const setScheduleActive = (id: string, active: boolean) => request(pathOf(ENDPOINTS.approvals.scheduleActive, byId(id)), { method: 'PUT', body: { active }, schema: ScheduleSchema });
