// A customer's prices on customer-receivables-service (release 0.1.0, P6e). What a customer pays for a product is its own price (typed,
// or a percentage on a base level), else a wider rule's, else its level's or that level's fallback's. The products list pages by
// cursor; a save takes at most 100 rows, all or nothing, each with the version it was read with (409 PRICES_CHANGED names the rows
// somebody changed meanwhile). Prices, rules and the CSV need customer:pricing_manage; reading needs pricing:view.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { CursorMetaSchema } from './paging';

const text = z.string().nullish();
const n = z.number();
const byId = (id: string) => ({ id });
const cursorPage = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const MAX_PRICE_ROWS = 100;
/** The most a price may be: an order line's rate. */
export const MAX_PRICE = 99_999_999.99;

export const PriceStateSchema = z.enum(['CURRENT', 'UPDATING', 'STOPPED']);
export type PriceState = z.infer<typeof PriceStateSchema>;

const RefreshSchema = z.object({
  id: z.string(),
  kind: z.string(),
  key: text,
  cause: text,
  why: text,
  state: z.string(),
  errorCode: text,
  done: n,
  total: n,
  changed: n,
  startedAt: text,
  finishedAt: text,
});
export type ApiPriceRefresh = z.infer<typeof RefreshSchema>;

const ProductSchema = z.object({
  customerId: z.string(),
  itemId: z.string(),
  item: z.object({ id: z.string(), sku: text, name: text, uom: text }),
  /** The customer's own price, typed or a percentage; null: none of its own. */
  own: z
    .object({
      id: z.string(),
      kind: z.string(),
      unitPrice: n.nullable(),
      baseLevelCode: text,
      percent: n.nullish(),
      effectiveFrom: z.string(),
      effectiveTo: text,
      source: text,
      sampleCount: n.nullish(),
      lastDate: text,
      levelLabel: text,
      updatedAt: z.string(),
    })
    .nullable(),
  version: n.nullable(),
  /** What a bill made today takes. */
  price: n.nullable(),
  priceState: PriceStateSchema,
  source: z.string(),
  label: text,
  levelCode: text,
  fallback: z.boolean().nullish(),
  basePrice: n.nullish(),
  percent: n.nullish(),
  /** What it would be without a price of its own. */
  otherwise: z.object({ price: n.nullable(), source: z.string(), label: text }).nullable(),
  level: z.string(),
});
export type ApiCustomerProduct = z.infer<typeof ProductSchema>;

const ProductPageSchema = cursorPage(ProductSchema).extend({
  customer: z.object({ id: z.string(), name: z.string(), priceLevelCode: text, level: z.string(), levelName: z.string() }),
  /** The search stopped after many items with no match: the next page goes on looking. */
  searchCapped: z.boolean().nullish(),
  refresh: z.unknown(),
});
export type ApiCustomerProductPage = z.infer<typeof ProductPageSchema>;

/** GET /customers/:id/products (pricing:view): the products by name with what the customer pays and where it comes from. */
export const listCustomerProducts = (id: string, q: { search?: string; ownOnly?: boolean; cursor?: string; limit: number }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.products, byId(id)), { query: { ...q, search: q.search || undefined, ownOnly: q.ownOnly || undefined }, signal, schema: ProductPageSchema });

/** GET /customers/:id/prices (pricing:view): every price of the customer's own in force, for order entry. At most 5,000. */
export async function getOwnPrices(id: string, signal?: AbortSignal): Promise<{ itemId: string; price: number }[]> {
  const out: { itemId: string; price: number }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await request(pathOf(ENDPOINTS.customers.prices, byId(id)), { query: { limit: 100, sortBy: 'itemId', sortOrder: 'asc', cursor }, signal, schema: cursorPage(ProductSchema) });
    for (const r of res.items) if (r.price != null && r.source !== 'LEVEL' && r.source !== 'NONE') out.push({ itemId: r.itemId, price: r.price });
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return out;
}

/** One row of a save: a typed price, a percentage on a base level, or the customer's own price taken off. */
export interface PriceRowBody {
  itemId: string;
  action?: 'SET' | 'REMOVE';
  kind?: 'FIXED' | 'PERCENT';
  price?: number;
  baseLevelCode?: string;
  percent?: number;
  effectiveFrom?: string;
  /** Left out: the last day the row has; null: until it is changed. */
  effectiveTo?: string | null;
  version: number | null;
}
const SavedSchema = z.object({ changed: n, items: z.array(ProductSchema) });
export const saveCustomerPrices = (id: string, rows: PriceRowBody[], reason: string) =>
  request(pathOf(ENDPOINTS.customers.prices, byId(id)), { method: 'PUT', body: { rows, reason: reason.trim() }, schema: SavedSchema });

const ChangeSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  sku: text,
  itemName: text,
  oldPrice: n.nullable(),
  newPrice: n.nullable(),
  oldKind: text,
  newKind: text,
  detail: text,
  effectiveFrom: text,
  reason: text,
  source: text,
  byName: text,
  at: z.string(),
});
export type ApiCustomerPriceChange = z.infer<typeof ChangeSchema>;
// `from`, `to`: business days of the change, both included
export const listPriceChanges = (id: string, q: { itemId?: string; cursor?: string; limit: number; from?: string; to?: string }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.priceHistory, byId(id)), { query: { ...q, from: q.from || undefined, to: q.to || undefined }, signal, schema: cursorPage(ChangeSchema) });

// ---------------------------------------------------------------- the CSV

const FileKindSchema = z.object({ kind: z.string(), effectiveFrom: z.string(), effectiveTo: text }).nullable();
const FileRowSchema = z.object({
  line: n,
  ok: z.boolean(),
  error: text,
  sku: text,
  item: text,
  action: text,
  from: text,
  to: text,
  before: FileKindSchema.optional(),
  after: FileKindSchema.optional(),
});
const PreviewSchema = z.object({ valid: n, invalid: n, set: n, removed: n, unchanged: n, items: z.array(FileRowSchema), pagination: CursorMetaSchema });
export type ApiPriceFilePreview = z.infer<typeof PreviewSchema>;
export type ApiPriceFileRow = z.infer<typeof FileRowSchema>;

export const exportCustomerPrices = (id: string) => request(pathOf(ENDPOINTS.customers.pricesCsv, byId(id)), { schema: z.string() });
/** Every row checked, nothing saved; refused rows first, a page at a time. `removeBlank`: a blank price takes the customer's own off. */
export const previewCustomerPrices = (id: string, csv: string, removeBlank: boolean, page: number, limit: number) =>
  request(pathOf(ENDPOINTS.customers.pricesImportPreview, byId(id)), { body: { csv, removeBlank }, query: { page, limit }, schema: PreviewSchema });
export const importCustomerPrices = (id: string, csv: string, removeBlank: boolean, reason: string) =>
  request(pathOf(ENDPOINTS.customers.pricesImport, byId(id)), { body: { csv, removeBlank, reason: reason.trim() }, schema: z.object({ set: n, removed: n }) });

// ---------------------------------------------------------------- wider rules

const RuleSchema = z.object({
  id: z.string(),
  scope: z.enum(['ALL', 'CATEGORY', 'BRAND']),
  scopeId: text,
  scopeName: text,
  baseLevelCode: z.string(),
  baseLevelName: text,
  percent: n,
  effectiveFrom: z.string(),
  effectiveTo: text,
  label: text,
  reason: text,
  active: z.boolean(),
  deactivatedAt: text,
  deactivateReason: text,
  updatedAt: text,
});
export type ApiPriceRule = z.infer<typeof RuleSchema>;
export const listPriceRules = (id: string, q: { includeInactive?: boolean; cursor?: string; limit: number }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.priceRules, byId(id)), { query: q, signal, schema: cursorPage(RuleSchema) });
export interface RuleBody {
  baseLevelCode: string;
  percent: number;
  effectiveFrom?: string;
  effectiveTo: string | null;
  reason: string;
}
export const createPriceRule = (id: string, body: RuleBody & { scope: 'ALL' | 'CATEGORY' | 'BRAND'; scopeId?: string }) => request(pathOf(ENDPOINTS.customers.priceRules, byId(id)), { body, schema: RuleSchema });
export const updatePriceRule = (id: string, ruleId: string, body: RuleBody) => request(pathOf(ENDPOINTS.customers.priceRule, { id, ruleId }), { method: 'PUT', body, schema: RuleSchema });
export const deactivatePriceRule = (id: string, ruleId: string, reason: string) => request(pathOf(ENDPOINTS.customers.priceRuleDeactivate, { id, ruleId }), { body: { reason }, schema: RuleSchema });
export const reactivatePriceRule = (id: string, ruleId: string, reason: string) => request(pathOf(ENDPOINTS.customers.priceRuleReactivate, { id, ruleId }), { body: { reason }, schema: RuleSchema });

// ---------------------------------------------------------------- the updates at work or stopped

/** The book's, or one customer's: a list, level or rule changed and the prices that stand on it are being worked out again. */
export const listPriceRefreshes = (customerId: string | null, q: { state?: 'UPDATING' | 'STOPPED'; cursor?: string; limit: number }, signal?: AbortSignal) =>
  request(customerId ? pathOf(ENDPOINTS.customers.priceRefreshes, byId(customerId)) : ENDPOINTS.customers.bookRefreshes, { query: q, signal, schema: cursorPage(RefreshSchema) });
export const resumePriceRefresh = (id: string) => request(pathOf(ENDPOINTS.customers.refreshResume, byId(id)), { method: 'POST', schema: z.unknown() });
