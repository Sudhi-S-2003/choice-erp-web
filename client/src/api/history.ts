// The documents' trails (0.2.0 part 5-20b; LISTS-AND-QUERIES section 5: each audit index has its history route): one shape for
// every service's history route, read a page at a time by components/HistoryPanel.tsx. Each route answers newest first, the first
// page with a count and `nextCursor`, a later page by its cursor alone (`totalItems: null`). The services differ only in what a
// row carries beside `id`, `action` and `at`, so the schema names every field as optional (read 11 Dec 2026 from the code):
//   - customer (receivables): detail, reason, actorId, actorName, actorRole, refs
//   - PO, receiving note, bill (procurement): detail (amounts "[amount hidden]" without the rates, shown as given), actorName, actorRole
//   - e-Invoice, e-Way Bill, the book (compliance): details (field names and codes only), actorId, no actor name
//   - trip, the book or one order (logistics): detail, actorId, actorName, tripId, orderId
//   - a guide or tag (support): details, actorId, actorName
import { z } from 'zod';
import type { RouteKey } from '../auth/routes.generated';
import { request } from './client';
import { ENDPOINTS, pathOf, type Endpoint } from './endpoints';

const text = z.string().nullish();

const HistoryItemSchema = z.object({
  id: z.string(),
  action: z.string(),
  at: z.string(),
  actorId: text,
  actorName: text,
  actorRole: text,
  /** A line in words (receivables, procurement, logistics). */
  detail: text,
  /** Why, when the change took one (receivables). */
  reason: text,
  /** Field names and codes (compliance, support): shown as "name: value" pairs. */
  details: z.unknown().nullish(),
});
export type ApiHistoryItem = z.infer<typeof HistoryItemSchema>;

const HistoryPageSchema = z.object({
  items: z.array(HistoryItemSchema),
  pagination: z.object({ totalItems: z.number().nullish(), totalCapped: z.boolean().nullish(), limit: z.number().nullish() }).passthrough().nullish(),
  nextCursor: z.string().nullish(),
});
export type ApiHistoryPage = z.infer<typeof HistoryPageSchema>;

/** What a trail is of: the route it reads (its permission decides whether the panel shows) and the path it is read from. */
export const HISTORY_KINDS = {
  customer: { route: 'GET /customers/:id/history', path: ENDPOINTS.customers.history },
  purchaseOrder: { route: 'GET /purchase/orders/:id/history', path: ENDPOINTS.purchase.orderHistory },
  receivingNote: { route: 'GET /purchase/receiving/:id/history', path: ENDPOINTS.purchase.receivingHistory },
  bill: { route: 'GET /payables/bills/:id/history', path: ENDPOINTS.payables.billHistory },
  einvoice: { route: 'GET /compliance/einvoices/:id/history', path: ENDPOINTS.statutory.einvoiceHistory },
  ewayBill: { route: 'GET /compliance/eway-bills/:id/history', path: ENDPOINTS.statutory.ewayHistory },
  statutoryBook: { route: 'GET /compliance/history', path: ENDPOINTS.compliance.history },
  trip: { route: 'GET /dispatch/trips/:id/history', path: ENDPOINTS.dispatch.tripHistory },
  orderDispatch: { route: 'GET /dispatch/history', path: ENDPOINTS.dispatch.history },
  guide: { route: 'GET /blogs/manage/history', path: ENDPOINTS.blogs.history },
} as const satisfies Record<string, { route: RouteKey; path: Endpoint }>;
export type HistoryKind = keyof typeof HISTORY_KINDS;

/** One trail: its kind and the record it is of (none for the book's statutory trail). */
export interface HistoryTarget {
  kind: HistoryKind;
  /** The record: a customer, PO, note, bill, e-Invoice, e-Way Bill, trip, order (orderDispatch) or guide (guide). */
  id?: string;
}

/** A page of a trail: 20 rows, inside every service's cap (support's is 50, the others' 100). */
export const HISTORY_PAGE = 20;

/** Exactly the query each route takes: the limit, the cursor after page 1, and the record where it is a filter. */
export function historyQuery(t: HistoryTarget, cursor: string | undefined, limit = HISTORY_PAGE) {
  return {
    limit: Math.min(50, Math.max(1, Math.floor(limit))),
    ...(cursor ? { cursor } : {}),
    ...(t.kind === 'orderDispatch' && t.id ? { orderId: t.id } : {}),
    ...(t.kind === 'guide' && t.id ? { entity: 'ARTICLE', entityId: t.id } : {}),
  };
}

/** The path of a trail: the record in the path, except the book's statutory trail, one order's dispatch trail and a guide's (a filter). */
export function historyPath(t: HistoryTarget): string {
  const { path } = HISTORY_KINDS[t.kind];
  return path.includes(':id') ? pathOf(path, { id: t.id ?? '' }) : path;
}

/** One page of a trail, newest first. */
export const readHistory = (t: HistoryTarget, cursor: string | undefined, signal?: AbortSignal, limit = HISTORY_PAGE): Promise<ApiHistoryPage> =>
  request(historyPath(t), { query: historyQuery(t, cursor, limit), signal, schema: HistoryPageSchema });
