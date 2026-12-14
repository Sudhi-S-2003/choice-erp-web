// Web 0.1.0 (26 Nov 2026), inventory-godown-service: the pick discrepancy log and the code lookup. Read from
// picking.controller.ts / picking.service.ts listDiscrepancies / dto/picking.dto.ts and catalog.controller.ts lookup that day.
// - GET /inventory/discrepancies (inventory:pick_view or inventory:discrepancy_flag): every line a godown checker flagged
//   when verifying a pick (short, damaged, expired, wrong brand, wrong batch), newest first. Filters: `reason` (a comma
//   list), `godownId`, `itemId`, `orderId`, `search` (order number, SKU or item name), `from`/`to` (business dates on
//   verifiedAt). A discrepancy has no state of its own: billing settles the order (Discrepancies, the flagged orders).
// - GET /inventory/items/lookup?code= (inventory:stock_read or inventory:pick_view): the item whose barcode (exactly), SKU
//   (any case) or 3-letter short code matches, with its stocked batches, earliest expiry first; `godownId` narrows the
//   batches. No match is 404 ITEM_NOT_FOUND.
// Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';
import { PageMetaSchema } from './paging';

const text = z.string().nullish();
const num = z.number().nullish();

// ---------------------------------------------------------------- the discrepancy log

export const DISCREPANCY_REASONS = ['SHORTAGE', 'DAMAGED', 'EXPIRED', 'WRONG_BRAND', 'WRONG_BATCH'] as const;
export type DiscrepancyReason = (typeof DISCREPANCY_REASONS)[number];

const DiscrepancySchema = z.object({
  id: z.string(),
  orderId: z.string(),
  orderNo: text,
  customerName: text,
  itemId: z.string(),
  sku: text,
  itemName: text,
  godownId: text,
  batchNumber: text,
  lot: num,
  pickedBatchNumber: text,
  pickedLot: num,
  requestedQty: z.number(),
  verifiedQty: z.number(),
  discrepancyQty: z.number(),
  reason: z.string(),
  reasonLabel: text,
  notes: text,
  verifiedBy: text,
  verifiedAt: z.string(),
});
export type ApiDiscrepancy = z.infer<typeof DiscrepancySchema>;
// Page 1 numbered (the count); a page read by cursor has no total (0.2.0 step 2a-2)
const DiscrepancyPageSchema = z.object({
  items: z.array(DiscrepancySchema),
  pagination: z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null(), totalCapped: z.boolean().optional() })]),
  nextCursor: text,
});

export interface DiscrepancyFilters {
  reason?: DiscrepancyReason | '';
  godownId?: string;
  search?: string;
  from?: string;
  to?: string;
}

/** One page asked by cursor (0.2.0 step 2a-2): page 1 sends neither a page nor a cursor, a later page its cursor only. */
export interface DiscrepancyAsk {
  cursor?: string;
  limit: number;
  sortOrder?: 'asc' | 'desc';
}

/** The query the service takes: only what is set, the search trimmed (SearchText: at most 100, no control characters). */
export const discrepancyQuery = (f: DiscrepancyFilters, p: DiscrepancyAsk) => {
  const search = f.search?.trim() ?? '';
  return {
    ...(p.cursor && { cursor: p.cursor }),
    limit: Math.min(Math.max(1, p.limit), 100),
    reason: f.reason || undefined,
    godownId: f.godownId || undefined,
    search: lookupCode(search) || undefined,
    from: f.from || undefined,
    to: f.to || undefined,
    sortBy: 'verifiedAt' as const,
    sortOrder: p.sortOrder ?? ('desc' as const),
  };
};

/** GET /inventory/discrepancies: one page by cursor, newest first unless asked; page 1 with the total. */
export async function listDiscrepancies(f: DiscrepancyFilters, p: DiscrepancyAsk, signal?: AbortSignal) {
  const r = await request(ENDPOINTS.screens010.pickDiscrepancies, { query: discrepancyQuery(f, p), signal, schema: DiscrepancyPageSchema });
  return { rows: r.items, total: r.pagination.totalItems, capped: r.pagination.totalCapped === true, nextCursor: r.nextCursor ?? null };
}

// ---------------------------------------------------------------- the code lookup

const LookupBatchSchema = z.object({
  id: z.string(),
  batchNumber: z.string(),
  lot: num,
  expiryDate: text,
  daysToExpiry: num,
  godown: z.object({ id: z.string(), code: text, name: z.string() }).nullish(),
  bin: z.object({ id: z.string(), code: z.string(), zone: text }).nullish(),
  physical: z.number(),
  reserved: z.number(),
  quarantined: z.number(),
  available: z.number(),
});

const LookupSchema = z.object({
  id: z.string(),
  sku: z.string(),
  barcode: text,
  name: z.string(),
  brand: text,
  category: text,
  shortCode: text,
  primaryUom: text,
  uomPrecision: num,
  mrp: num,
  dormant: z.boolean().nullish(),
  storageZone: text,
  batches: z.array(LookupBatchSchema),
});
export type ApiItemLookup = z.infer<typeof LookupSchema>;

/** What a scanner or a person typed, as the service takes it: trimmed, no control characters, at most 100. Empty: nothing to ask. */
export function lookupCode(typed: string): string {
  // eslint-disable-next-line no-control-regex
  return typed.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
}

/** GET /inventory/items/lookup: the item a code names, with its batches (optionally one godown's); null when none matches. */
export async function lookupItem(code: string, godownId?: string, signal?: AbortSignal): Promise<ApiItemLookup | null> {
  try {
    return await request(ENDPOINTS.screens010.itemLookup, { query: { code: lookupCode(code), godownId: godownId || undefined }, signal, schema: LookupSchema });
  } catch (e) {
    if ((e as { status?: number; code?: string }).status === 404 && (e as { code?: string }).code === 'ITEM_NOT_FOUND') return null;
    throw e;
  }
}
