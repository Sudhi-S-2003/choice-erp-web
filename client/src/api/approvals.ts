// The supervisor's approval routes across the services: credit and price holds (order-sales-service), credit notes and
// petty cash (customer-receivables-service), stock documents, counts and returned-goods flags (inventory-godown-service).
// Shapes are the real answers, read from the staging traces and the services' DTOs. Paths come from ./endpoints.ts.
//
// Where the API differs from 05-ADMIN-AND-SUPERVISOR-DESK.md (the services are the truth):
// - A decision body is `{ note }` only: no approvedAmount, no `approved` flag, no reason codes. The note is required by
//   the service for approve and reject alike (422 OVERRIDE_NOTE_REQUIRED on an order). Since release 0.1.0 (S2) a credit
//   approval may also carry `allowance { kind, amount, endDate? }`, the supervisor's allowance for the customer.
// - Approving a credit hold covers the order's whole total and moves it at once (PENDING_INVENTORY for a first hold; back
//   to where it was for a hold raised by an edit after picking). Rejecting returns the order to DRAFT (not CANCELLED) and
//   releases its stock.
// - Approving a price hold runs the credit check, so the order can go on to CREDIT_HOLD. There is no price-hold queue:
//   the orders list filtered on PRICE_HOLD is it. The price review is itself gated by pricing:cost_view, so it always
//   carries cost and margin; its lines have no quantity (they are joined to the order's lines by `lineId`).
// - Nothing here takes an idempotency key: a repeat after success is refused (409), and a screen reloads.
import { z } from 'zod';
import type { AllowanceGrant } from '../domain/creditAllowance';
import { request } from './client';
import { CreditAllowanceSchema } from './creditAllowances';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';
import { PriceCheckSchema } from './orders';
import { CountHeadSchema, CountSheetSchema, getCount } from './inventory';
import { countOf } from '../lib/format';

const text = z.string().nullish();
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

/** What GET /orders/credit-overrides filters the waiting requests on (ListCreditOverridesQueryDto); days are on createdAt. */
export interface CreditOverridePageQuery {
  page: number;
  limit: number;
  customerId?: string;
  from?: string;
  to?: string;
}

/**
 * GET /orders/credit-overrides (order:credit_override): one page of the waiting requests, oldest first, with the server's count
 * of every one matching (29 Nov 2026: up to 500 were read at once and paged in the browser).
 */
export async function listCreditOverridePage(q: CreditOverridePageQuery, signal?: AbortSignal): Promise<{ items: ApiCreditOverride[]; total: number; capped: boolean }> {
  const res = await request(ENDPOINTS.approvals.creditOverrides, {
    query: { status: 'PENDING', page: q.page, limit: Math.min(Math.max(1, q.limit), 100), customerId: q.customerId || undefined, from: q.from || undefined, to: q.to || undefined },
    signal,
    schema: CreditOverridePageSchema,
  });
  return { items: res.items, ...totalOf(res.pagination) };
}

/** The approved order and the allowance given with the approval (release 0.1.0, S2), or null for this bill only. */
const CreditApprovedSchema = DecidedOrderSchema.extend({ creditAllowance: CreditAllowanceSchema.nullable() });
export type ApiCreditApproved = z.infer<typeof CreditApprovedSchema>;

/**
 * POST /orders/:id/credit/approve. With `allowance { kind, amount, endDate? }` (release 0.1.0, S2) the supervisor also gives
 * the customer an allowance; left out, the approval covers this bill only. The note is the allowance's reason too.
 */
export const approveCredit = (orderId: string, note: string, allowance?: AllowanceGrant) =>
  request(pathOf(ENDPOINTS.approvals.creditApprove, byId(orderId)), { body: allowance ? { ...noteBody(note), allowance } : noteBody(note), schema: CreditApprovedSchema });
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

/** A count in the supervisor's lists: its head, with its first variances where the answer carries them (the overview). */
export const SupervisorCountSchema = CountHeadSchema.extend({ lines: z.array(CountSheetSchema.shape.lines.element).optional() });
export type ApiSupervisorCount = z.infer<typeof SupervisorCountSchema>;
const CountPageSchema = z.object({ items: z.array(SupervisorCountSchema), pagination: PageMetaSchema });

export const ScheduleSchema = z.object({
  id: z.string(),
  name: z.string(),
  godownId: z.string(),
  godownName: text,
  scope: z.enum(['ITEMS', 'GROUP', 'GODOWN']),
  itemIds: z.array(z.string()),
  groupId: text,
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
  batchesCapped: z.boolean().optional(),
  /** The count being made from it now. */
  openCount: z.object({ id: z.string(), countNo: z.string() }).nullish(),
});
export type ApiSchedule = z.infer<typeof ScheduleSchema>;
const SchedulePageSchema = z.object({ items: z.array(ScheduleSchema), pagination: PageMetaSchema });
const OverviewSchema = z.object({
  health: z.object({ approving: z.number(), heldCounts: z.number() }),
  /** The first 20 waiting, each with its first 20 variances. */
  awaitingApproval: z.array(SupervisorCountSchema),
  /** Approved, and still going into stock. */
  approving: z.array(SupervisorCountSchema),
  /** Approved, with variances that could not be posted. */
  held: z.array(SupervisorCountSchema),
});
export type ApiStockTake = z.infer<typeof OverviewSchema>;

/** POST /inventory/stocktake/schedules: the assignee holds inventory:stocktake by name. */
export interface ScheduleBody {
  name: string;
  godownId: string;
  scope: 'ITEMS' | 'GROUP' | 'GODOWN';
  itemIds?: string[];
  /** A product group of the item masters (GET /inventory/taxa?kind=GROUP). */
  groupId?: string;
  frequency: ApiSchedule['frequency'];
  startDate: string;
  assignedTo: string;
}

/** GET /inventory/stocktake/overview (inventory:stocktake_approve): the counts going into stock and those with held variances, 20 of each. */
export const getStockTake = (signal?: AbortSignal) => request(ENDPOINTS.approvals.stocktakeOverview, { signal, schema: OverviewSchema });

/** GET /inventory/stocktake/schedules, one page: active first, the next due first. */
// `from`, `to`: the next due day (nextDue), business days, both included
export const listSchedulePage = (q: { page: number; limit: number; from?: string; to?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.approvals.schedules, { query: { page: q.page, limit: Math.min(Math.max(1, q.limit), 100), from: q.from || undefined, to: q.to || undefined }, signal, schema: SchedulePageSchema });

/** The counts the supervisor decides, and the rest (open on the godown desk, going into stock, matched, approved, rejected). */
export const COUNTS_WAITING = 'AWAITING_APPROVAL';
export const COUNTS_DONE = 'OPEN,APPROVING,MATCHED,APPROVED,REJECTED';
/** The variances a waiting count's card shows; the rest are in its sheet. */
const CARD_LINES = 20;

/**
 * GET /inventory/stocktake/counts, one page, newest first, of the statuses asked for (`status` CSV). A waiting count on the
 * page comes with its first variances: from the overview when it holds it, else a page of its sheet.
 */
// `from`, `to`: the day the count started (startedAt), business days, both included
export async function listCountPage(params: { status: string; page: number; limit: number; from?: string; to?: string }, signal?: AbortSignal): Promise<{ items: ApiSupervisorCount[]; total: number; capped?: boolean }> {
  const res = await request(ENDPOINTS.approvals.counts, { query: { status: params.status, page: params.page, limit: Math.min(Math.max(1, params.limit), 100), from: params.from || undefined, to: params.to || undefined }, signal, schema: CountPageSchema });
  const waiting = res.items.filter((c) => c.status === 'AWAITING_APPROVAL');
  if (!waiting.length) return { items: res.items, ...totalOf(res.pagination) };
  const overview = await getStockTake(signal);
  const lines = new Map(overview.awaitingApproval.map((c) => [c.id, c.lines ?? []] as const));
  const read = await Promise.all(waiting.filter((c) => !lines.has(c.id)).map((c) => getCount(c.id, { page: 1, limit: CARD_LINES, only: 'VARIANCE' }, signal)));
  for (const c of read) lines.set(c.id, c.lines);
  return { items: res.items.map((c) => (lines.has(c.id) ? { ...c, lines: lines.get(c.id) } : c)), ...totalOf(res.pagination) };
}

/**
 * The approval's answer: the count as it stands, APPROVING while its variances go into stock (a large count goes on in the
 * background), and the ADJ- documents posted: at most 500 lines each, so there may be several. The first of this approval is
 * adjustmentDocId/No, null when nothing moved, left out while it is posted.
 */
export const CountApprovalSchema = z.object({
  id: z.string(),
  countNo: z.string(),
  status: z.string(),
  adjustmentDocId: z.string().nullish(),
  adjustmentDocNo: z.string().nullish(),
  heldLines: z.number().optional(),
  adjustments: CountHeadSchema.shape.adjustments,
});
export type ApiCountApproval = z.infer<typeof CountApprovalSchema>;

/** Its variances go into stock as posted ADJ- documents (a positive variance adds stock). Held ones are tried again by approving again. */
export const approveCount = (id: string, note: string) =>
  request(pathOf(ENDPOINTS.approvals.countApprove, byId(id)), { body: note.trim() ? { note: note.trim() } : {}, schema: CountApprovalSchema });

/** The approval's success message: going into stock, the ADJ- documents it posted, what is held, or that nothing changed. */
export function countApprovedMessage(a: Pick<ApiCountApproval, 'countNo' | 'adjustmentDocNo'> & Partial<Pick<ApiCountApproval, 'status' | 'heldLines' | 'adjustments'>>): string {
  if (a.status === 'APPROVING') return `${a.countNo} approved: its variances are going into stock. The progress shows on this page.`;
  const held = a.heldLines ? ` ${countOf(a.heldLines, 'batch', 'batches')} held back: see why under Held.` : '';
  const docs = (a.adjustments ?? []).filter((d) => d.run === a.adjustments?.[0]?.run);
  if (a.adjustmentDocNo && docs.length > 1) return `${a.countNo} approved: physical stock adjusted by ${countOf(docs.length, 'document')}, ${docs[0].docNo} to ${docs[docs.length - 1].docNo}.${held}`;
  if (a.adjustmentDocNo) return `${a.countNo} approved: physical stock adjusted by ${a.adjustmentDocNo}.${held}`;
  if (a.adjustmentDocNo === null) return held ? `${a.countNo} approved.${held}` : `${a.countNo} approved: the count matched the books, so no adjustment was posted.`;
  return `${a.countNo} approved: physical stock adjusted.${held}`;
}
export const rejectCount = (id: string, note: string) =>
  request(pathOf(ENDPOINTS.approvals.countReject, byId(id)), { body: { note: note.trim() }, schema: z.object({ id: z.string(), countNo: z.string(), status: z.string() }) });
export const createSchedule = (body: ScheduleBody) => request(ENDPOINTS.approvals.schedules, { body, schema: ScheduleSchema });
/** PUT /inventory/stocktake/schedules/:id: the godown stays (a new one is a new schedule); 409 SCHEDULE_IN_RUN while it is counted. */
export const updateSchedule = (id: string, body: Omit<ScheduleBody, 'godownId'> & { nextDue: string }) => request(pathOf(ENDPOINTS.approvals.schedule, byId(id)), { method: 'PUT', body, schema: ScheduleSchema });
export const setScheduleActive = (id: string, active: boolean) => request(pathOf(ENDPOINTS.approvals.scheduleActive, byId(id)), { method: 'PUT', body: { active }, schema: ScheduleSchema });
