// Price levels on inventory-godown-service (release 0.1.0, P6e): each book's own, at most 40 (20 in use). A level's code never
// changes: documents, the CSV and the other services know it by it. Its name, fallback (the level priced from where it has no
// price), Tally text and place in the order do. None is deleted: deactivated once nothing prices by it (409 LEVEL_IN_USE says what).
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

const text = z.string().nullish();

export const LEVEL_CODE = /^[A-Z][A-Z0-9_]{1,29}$/;
export const LEVEL_NAME_MAX = 60;

const LevelSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  /** MRP is the item's own price, not a list. */
  kind: z.enum(['LIST', 'MRP']),
  fallback: z.object({ id: z.string(), code: z.string(), name: z.string() }).nullable(),
  tallyUdf: text,
  sortOrder: z.number(),
  /** The channels whose customers are priced at it when they have no level of their own. */
  defaultOfChannels: z.array(z.string()),
  active: z.boolean(),
  deactivatedAt: text,
  deactivatedByName: text,
  deactivateReason: text,
});
export type ApiPriceLevel = z.infer<typeof LevelSchema>;
const LevelPageSchema = z.object({ items: z.array(LevelSchema), pagination: PageMetaSchema });

/** GET /inventory/price-levels, in their order; a book holds at most 40, so one page of 100 is all of them. */
export const listPriceLevels = (signal?: AbortSignal) => request(ENDPOINTS.settings.priceLevels, { query: { includeInactive: true, page: 1, limit: 100 }, signal, schema: LevelPageSchema });

export interface PriceLevelBody {
  name: string;
  fallbackLevelId: string | null;
  tallyUdf: string | null;
  sortOrder?: number;
}
const trimmed = (b: PriceLevelBody) => ({ ...b, name: b.name.trim(), tallyUdf: b.tallyUdf?.trim() || null });
export const createPriceLevel = (code: string, body: PriceLevelBody) => request(ENDPOINTS.settings.priceLevels, { body: { code: code.trim().toUpperCase(), ...trimmed(body) }, schema: LevelSchema });
export const updatePriceLevel = (id: string, body: PriceLevelBody) => request(pathOf(ENDPOINTS.settings.priceLevel, { id }), { method: 'PUT', body: trimmed(body), schema: LevelSchema });
export const deactivatePriceLevel = (id: string, reason: string) => request(pathOf(ENDPOINTS.settings.priceLevelDeactivate, { id }), { body: { reason: reason.trim() }, schema: LevelSchema });
export const reactivatePriceLevel = (id: string, reason: string) => request(pathOf(ENDPOINTS.settings.priceLevelReactivate, { id }), { body: { reason: reason.trim() }, schema: LevelSchema });
