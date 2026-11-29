// The billing desk's stock reads from inventory-godown-service (release 0.1.0), none of which carries a cost:
//  - GET /inventory/order-batches (A7): the batches billing may choose for an order line, one item at one godown, in the order
//    allocation takes them (earliest expiry, then lot), expired and empty batches left out (stock.service.ts orderBatches,
//    OrderBatchesQueryDto). Offset paged; `preselectedBatchId` is the earliest with the customer's minimum left, and `short`
//    marks a batch with fewer days left than it. order:create or inventory:stock_read.
//  - GET /inventory/near-expiry (A8): batches with free stock near expiry, on their last day or expired, soonest first, by keyset
//    on (expiryDate, id) with no total (stock.service.ts nearExpiryList, NearExpiryQueryDto). It takes only `limit` (1 to 100),
//    `cursor` (the previous page's `nextCursor`, passed back exactly as it came), `stage` (comma-separated), `godownId` and
//    `itemId`: no `page`, which the service would refuse. inventory:stock_read, order:create or inventory:pick_verify.
// Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';
import { PageMetaSchema } from './paging';
import { isRealDate } from '../lib/time';

const day = z.string().refine(isRealDate, 'a business date, YYYY-MM-DD');

// ---------------------------------------------------------------- the batch picker on an order line (A7)

export const OrderBatchSchema = z.object({
  batchId: z.string(),
  batchNumber: z.string(),
  lot: z.number(),
  expiryDate: day,
  /** Whole days from today's business date to the expiry date (always above 0: expired batches are left out). */
  daysLeft: z.number(),
  qtyFree: z.number(),
  /** Fewer days left than the customer's minimum (only when `minShelfLifeDays` was sent). */
  short: z.boolean(),
  /** The batch allocation would take first: the earliest with the customer's minimum left. */
  preselected: z.boolean(),
});
export type ApiOrderBatch = z.infer<typeof OrderBatchSchema>;

const OrderBatchPageSchema = z.object({
  items: z.array(OrderBatchSchema),
  pagination: PageMetaSchema,
  preselectedBatchId: z.string().nullable(),
});
export type ApiOrderBatchPage = z.infer<typeof OrderBatchPageSchema>;

/** The most batches one line's picker reads: the route's own page limit. A line with more shows the earliest 100. */
export const ORDER_BATCH_LIMIT = 100;

export interface OrderBatchQuery {
  itemId: string;
  godownId: string;
  /** The customer's minimum shelf life (0 to 365): marks the short batches and keeps them from the pre-selection. */
  minShelfLifeDays?: number;
}

/** One page (the first, of up to 100) of an item's batches at a godown, earliest expiry first. */
export function listOrderBatches(q: OrderBatchQuery, signal?: AbortSignal) {
  const min = q.minShelfLifeDays && q.minShelfLifeDays > 0 ? Math.min(365, Math.floor(q.minShelfLifeDays)) : undefined;
  return request(ENDPOINTS.inventory.orderBatches, {
    query: { itemId: q.itemId, godownId: q.godownId, ...(min ? { minShelfLifeDays: min } : {}), page: 1, limit: ORDER_BATCH_LIMIT },
    signal,
    schema: OrderBatchPageSchema,
  });
}

// ---------------------------------------------------------------- the near-expiry list (A8)

export const EXPIRY_STAGES = ['NEAR_EXPIRY', 'LAST_DAY', 'EXPIRED'] as const;
export type ExpiryStage = (typeof EXPIRY_STAGES)[number];

export const NearExpiryRowSchema = z.object({
  batchId: z.string(),
  batchNumber: z.string(),
  lot: z.number(),
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  uomPrecision: z.number(),
  godownId: z.string(),
  godownName: z.string(),
  binCode: z.string().nullable(),
  expiryDate: day,
  /** 0 or below: expired (from the expiry day itself). */
  daysLeft: z.number(),
  /** Null only for a batch outside every stage (cannot happen in this list); kept as text so a new stage never breaks the page. */
  stage: z.string().nullable(),
  qtyFree: z.number(),
});
export type ApiNearExpiryRow = z.infer<typeof NearExpiryRowSchema>;

const NearExpiryPageSchema = z.object({
  /** Today's business date the days were counted from, and the book's near-expiry window. */
  businessDate: day,
  nearExpiryDays: z.number(),
  items: z.array(NearExpiryRowSchema),
  pagination: z.object({ limit: z.number(), totalItems: z.null() }),
  /** The next page's cursor, null on the last page. Sent back exactly as it came. */
  nextCursor: z.string().nullable(),
});
export type ApiNearExpiryPage = z.infer<typeof NearExpiryPageSchema>;

/** The largest page the route gives. */
export const NEAR_EXPIRY_MAX_LIMIT = 100;

export interface NearExpiryQuery {
  stages?: readonly ExpiryStage[];
  godownId?: string;
  itemId?: string;
  /** 1 to 100 (the route's own bounds). */
  limit: number;
  cursor?: string | null;
}

/** One keyset page of the near-expiry list, soonest first. Only the keys the route takes are sent. */
export function listNearExpiry(q: NearExpiryQuery, signal?: AbortSignal) {
  const limit = Math.min(NEAR_EXPIRY_MAX_LIMIT, Math.max(1, Math.floor(q.limit)));
  const stages = (q.stages ?? []).filter((s) => EXPIRY_STAGES.includes(s));
  return request(ENDPOINTS.inventory.nearExpiry, {
    query: {
      limit,
      ...(q.cursor ? { cursor: q.cursor } : {}),
      // Every stage is the route's own default: sending all three would only lengthen the address
      ...(stages.length > 0 && stages.length < EXPIRY_STAGES.length ? { stage: stages.join(',') } : {}),
      ...(q.godownId ? { godownId: q.godownId } : {}),
      ...(q.itemId ? { itemId: q.itemId } : {}),
    },
    signal,
    schema: NearExpiryPageSchema,
  });
}
