// Supervisor > Rate changes (release 0.1.0, A9) on inventory-godown-service (rate-changes.controller.ts, rate-changes.dto.ts,
// rate-changes.service.ts):
// - GET /inventory/rate-changes (pricing:rate_changes_view): newest first by keyset on (at, id), at most 100 a page, no total;
//   filters kind (comma-separated), itemId, customerId, big, seen and from/to (business dates on `at`, both ends included).
//   A PURCHASE_COST entry's rates are cost: they come, with `margins` (each price list's margin at the new cost), only to a
//   caller holding pricing:cost_view; otherwise `oldRate`/`newRate` are null and `ratesHidden` is true.
// - POST /inventory/rate-changes/seen (pricing:rate_changes_ack): `{ ids }` (1 to 500) or `{ upTo }` (an instant): marks them
//   seen by the caller now; entries already seen keep who saw them first. Answers `{ marked }`.
// - GET /inventory/rate-changes/unseen-count (pricing:rate_changes_view): `{ count }`, the menu's badge.
// Each row names who made the change (`byName`) and who saw it (`seenByName`, null while unseen); a service or an unknown id
// comes back as given. Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';

export const RATE_CHANGE_KINDS = ['LIST', 'SCHEDULED', 'SCHEDULE_CANCELLED', 'CSV', 'CUSTOMER', 'PURCHASE_COST', 'INVOICE_RATE'] as const;
export type RateChangeKind = (typeof RATE_CHANGE_KINDS)[number];

const text = z.string().nullish();

const RateChangeSchema = z.object({
  id: z.string(),
  /** Kept as text: a kind added on the server shows as its own words, never breaks the page. */
  kind: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  priceLevel: text,
  customerId: text,
  customerName: text,
  oldRate: z.number().nullable(),
  newRate: z.number().nullable(),
  /** A PURCHASE_COST entry read without pricing:cost_view. */
  ratesHidden: z.boolean(),
  pct: z.number().nullable(),
  reason: text,
  effectiveFrom: z.string(),
  documentRef: text,
  big: z.boolean(),
  by: z.string(),
  /** Who made the change, named by the service; a service or an unknown id comes back as given. */
  byName: z.string(),
  at: z.string(),
  seenBy: text,
  /** Who marked it seen (null while unseen), named the same way. */
  seenByName: z.string().nullable(),
  seenAt: text,
  /** PURCHASE_COST with pricing:cost_view only: each price list's price now and its margin at the new cost. */
  margins: z.array(z.object({ level: z.string(), price: z.number().nullable(), marginPct: z.number().nullable() })).optional(),
});
export type ApiRateChange = z.infer<typeof RateChangeSchema>;

const RateChangePageSchema = z.object({
  items: z.array(RateChangeSchema),
  pagination: z.object({ limit: z.number(), totalItems: z.null() }),
  nextCursor: z.string().nullable(),
});
export type ApiRateChangePage = z.infer<typeof RateChangePageSchema>;

export interface RateChangeQuery {
  kinds?: readonly RateChangeKind[];
  itemId?: string;
  customerId?: string;
  big?: boolean;
  seen?: boolean;
  from?: string;
  to?: string;
  cursor?: string;
  /** 1 to 100. */
  limit: number;
}

/** Exactly the keys the route takes; a filter left out is not sent. */
export function rateChangeQuery(q: RateChangeQuery) {
  return {
    limit: Math.min(100, Math.max(1, Math.floor(q.limit))),
    ...(q.cursor ? { cursor: q.cursor } : {}),
    ...(q.kinds?.length ? { kind: q.kinds.join(',') } : {}),
    ...(q.itemId ? { itemId: q.itemId } : {}),
    ...(q.customerId ? { customerId: q.customerId } : {}),
    ...(q.big !== undefined ? { big: q.big } : {}),
    ...(q.seen !== undefined ? { seen: q.seen } : {}),
    ...(q.from ? { from: q.from } : {}),
    ...(q.to ? { to: q.to } : {}),
  };
}

/** One keyset page of the rate-change log, newest first. */
export const listRateChanges = (q: RateChangeQuery, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.rateChanges, { query: rateChangeQuery(q), signal, schema: RateChangePageSchema });

/** How many entries nobody has marked seen. */
export const getRateChangesUnseen = async (signal?: AbortSignal) => (await request(ENDPOINTS.inventory.rateChangesUnseen, { signal, schema: z.object({ count: z.number() }) })).count;

/** The service's most ids in one mark (MarkRateChangesSeenDto). */
export const SEEN_IDS_MAX = 500;

/** Mark entries seen: these ids, or every unseen entry up to an instant (RFC 3339 with its offset). */
export const markRateChangesSeen = (body: { ids: string[] } | { upTo: string }) =>
  request(ENDPOINTS.inventory.rateChangesSeen, { body, schema: z.object({ marked: z.number() }) });
