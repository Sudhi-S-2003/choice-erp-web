// A godown's bins (release 0.1.0, M2; inventory-godown-service modules/catalog/bins.service.ts): added, changed, deactivated
// and brought back with a reason, never deleted. Refusals (409) come as sentences: BIN_HAS_STOCK (with its batches),
// ZONE_NOT_IN_GODOWN, NAME_TAKEN, GODOWN_INACTIVE; a godown refuses to drop a zone its bins use (ZONE_IN_USE).
import { z } from 'zod';
import { ZONES, type Zone } from '../domain/bins';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

const text = z.string().nullish();
const BinSchema = z.object({
  id: z.string(),
  godownId: z.string(),
  code: z.string(),
  zone: z.enum(ZONES),
  label: text,
  stockedBatches: z.number(),
  active: z.boolean(),
  deactivatedAt: text,
  deactivatedByName: text,
  deactivateReason: text,
});
export type ApiBin = z.infer<typeof BinSchema>;
const BinPageSchema = z.object({ items: z.array(BinSchema), pagination: PageMetaSchema });

export interface BinListQuery {
  page: number;
  limit: number;
  search?: string;
  zone?: Zone;
  includeInactive?: boolean;
}
export interface BinBody {
  code: string;
  zone: Zone;
  label: string;
}

/** GET /inventory/godowns/:id/bins: one page by code. */
export const listBins = (godownId: string, q: BinListQuery, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.inventory.godownBins, { id: godownId }), {
    query: { page: q.page, limit: Math.min(Math.max(1, q.limit), 100), search: q.search?.trim().slice(0, 100) || undefined, zone: q.zone, includeInactive: q.includeInactive || undefined },
    signal,
    schema: BinPageSchema,
  });

export const createBin = (godownId: string, b: BinBody) =>
  request(pathOf(ENDPOINTS.inventory.godownBins, { id: godownId }), { body: { code: b.code, zone: b.zone, ...(b.label.trim() && { label: b.label.trim() }) }, schema: BinSchema });
/** An empty label clears it. */
export const updateBin = (id: string, b: BinBody) => request(pathOf(ENDPOINTS.inventory.bin, { id }), { method: 'PUT', body: { code: b.code, zone: b.zone, label: b.label.trim() || null }, schema: BinSchema });
export const deactivateBin = (id: string, reason: string) => request(pathOf(ENDPOINTS.inventory.binDeactivate, { id }), { body: { reason }, schema: BinSchema });
export const reactivateBin = (id: string, reason: string) => request(pathOf(ENDPOINTS.inventory.binReactivate, { id }), { body: { reason }, schema: BinSchema });
