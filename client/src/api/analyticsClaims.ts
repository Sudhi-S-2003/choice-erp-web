// Possible claims (release 0.1.0, A10) on analytics-reporting-service: its own controller (claims.controller.ts,
// claims.service.ts, dto/claims.dto.ts), not an entry of the generic report registry, behind reports:claims_view.
// - GET /reports/CLAIMS: one keyset page (limit 1 to 100, the previous page's `nextCursor`; no `page`, which the route refuses),
//   newest invoice first. Filters: kind (LOSS or TAGGED; both when left out), brandId (the brands list; a brand merged into it counts with it), supplierId, from/to (invoice
//   dates; this month when left out) and "tagged between" taggedFrom/taggedTo (TAGGED only: it orders by tag time, and the
//   service refuses kind LOSS with it, 400 FILTER_NOT_SUPPORTED). Any range: none is refused for its length.
// - The first page carries `totals`, `summary` and `pagination.totalItems`; later pages carry null there.
// - Loss amounts (`cost`, `loss`, their totals and the "Loss at cost" card) are cost: they come only to a caller holding
//   pricing:cost_view or reports:margin_view (canSeeMargin), as the columns list itself says.
// - GET /reports/CLAIMS/export.csv: every row of the filters, streamed page by page, with a totals line (dates YYYY-MM-DD).
// Paths from ./endpoints.ts.
import { z } from 'zod';
import { download, request } from './client';
import { ENDPOINTS } from './endpoints';

export const CLAIM_KINDS = ['LOSS', 'TAGGED'] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

const text = z.string().nullish();
const num = z.number().nullish();

const ColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(['text', 'date', 'money', 'rate', 'qty', 'int', 'pct']).nullish(),
  total: z.boolean().nullish(),
  csvOnly: z.boolean().nullish(),
});

const ClaimRowSchema = z.object({
  /** "L:<line>" for a loss line, "T:<key>" for a tag: unique across both. */
  id: z.string(),
  kindCode: z.string(),
  kind: z.string(),
  date: z.string(),
  invoiceNo: text,
  orderId: z.string(),
  lineId: text,
  customerId: text,
  customer: text,
  itemId: text,
  item: z.string(),
  /** Its name as it was written, and its id in the brands list. */
  brand: text,
  brandId: text,
  supplierId: text,
  supplier: text,
  qty: num,
  value: num,
  /** Cost: only for pricing:cost_view or reports:margin_view. */
  cost: num,
  loss: num,
  expected: num,
  note: text,
  taggedById: text,
  taggedBy: text,
  taggedOn: text,
});
export type ApiClaimRow = z.infer<typeof ClaimRowSchema>;

const ClaimsPageSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  /** The invoice dates that filter; null with tagged between and no invoice dates given. */
  from: z.string().nullable(),
  to: z.string().nullable(),
  taggedFrom: z.string().nullable(),
  taggedTo: z.string().nullable(),
  asOf: z.string(),
  columns: z.array(ColumnSchema),
  items: z.array(ClaimRowSchema),
  pagination: z.object({ limit: z.number(), totalItems: z.number().nullable() }),
  nextCursor: z.string().nullable(),
  /** First page only (null later). */
  totals: z.record(z.string(), z.number().nullable()).nullable(),
  summary: z.array(z.object({ label: z.string(), value: z.number(), kind: z.string(), hint: text })).nullable(),
  /** First page, loss lines only: how far the background gathering of loss lines is (null asOf: not begun). */
  gathered: z.object({ asOf: z.string().nullable(), complete: z.boolean(), stopped: z.boolean() }).nullish(),
  notes: z.array(z.string()),
});
export type ApiClaimsPage = z.infer<typeof ClaimsPageSchema>;

export interface ClaimsFilters {
  kind?: ClaimKind;
  brandId?: string;
  supplierId?: string;
  from?: string;
  to?: string;
  taggedFrom?: string;
  taggedTo?: string;
}

/**
 * The filters exactly as the route takes them. Tagged between lists tagged sales only, so kind LOSS is never sent with it
 * (the service would refuse the pair); kind TAGGED is then implied and left out.
 */
export function claimsQuery(f: ClaimsFilters) {
  const tagged = !!(f.taggedFrom || f.taggedTo);
  return {
    ...(f.kind && !tagged ? { kind: f.kind } : {}),
    ...(f.brandId ? { brandId: f.brandId } : {}),
    ...(f.supplierId ? { supplierId: f.supplierId } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(f.taggedFrom ? { taggedFrom: f.taggedFrom } : {}),
    ...(f.taggedTo ? { taggedTo: f.taggedTo } : {}),
  };
}

/** One keyset page of Possible claims. */
export const getClaimsPage = (f: ClaimsFilters, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.analytics.claims, {
    query: { ...claimsQuery(f), limit: Math.min(100, Math.max(1, Math.floor(limit))), ...(cursor ? { cursor } : {}) },
    signal,
    schema: ClaimsPageSchema,
  });

/** The streamed CSV of every row of the filters (the service names the file). */
export const downloadClaimsCsv = (f: ClaimsFilters) => download(ENDPOINTS.analytics.claimsCsv, { query: claimsQuery(f) });
