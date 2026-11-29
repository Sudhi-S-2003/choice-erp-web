// Parking yards and staging bays (release 0.1.0, M15; logistics-dispatch-service). A yard is removed with a reason and can be brought
// back; nothing deletes one. Refusals (409) come as sentences: NAME_TAKEN, YARD_IN_USE, LAST_YARD, YARD_INACTIVE, YARD_ACTIVE.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

const text = z.string().nullish();
const YardSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['PARKING', 'STAGING_BAY']),
  active: z.boolean(),
  deactivatedAt: text,
  deactivateReason: text,
  vehiclesParked: z.number().nullish(),
});
export type ApiYardMaster = z.infer<typeof YardSchema>;
const YardPageSchema = z.object({ items: z.array(YardSchema), pagination: PageMetaSchema });

export interface YardListQuery {
  page: number;
  limit: number;
  kind?: 'PARKING' | 'STAGING_BAY';
  /** In use (the default), removed, or both. */
  active?: 'true' | 'false' | 'all';
  search?: string;
}
export interface YardBody {
  name: string;
  kind?: 'PARKING' | 'STAGING_BAY';
}

/** GET /fleet/yards: one page by name. */
export const listYardPage = (q: YardListQuery, signal?: AbortSignal) =>
  request(ENDPOINTS.fleet.yards, {
    query: { page: q.page, limit: Math.min(Math.max(1, q.limit), 100), kind: q.kind, active: q.active && q.active !== 'true' ? q.active : undefined, search: q.search?.trim().slice(0, 100) || undefined },
    signal,
    schema: YardPageSchema,
  });

export const createYard = (body: YardBody) => request(ENDPOINTS.fleet.yards, { body: { name: body.name.trim(), kind: body.kind }, schema: YardSchema });
export const updateYard = (id: string, body: YardBody) => request(pathOf(ENDPOINTS.fleet.yard, { id }), { method: 'PUT', body: { name: body.name.trim(), kind: body.kind }, schema: YardSchema });
export const deactivateYard = (id: string, reason: string) => request(pathOf(ENDPOINTS.fleet.yardDeactivate, { id }), { body: { reason: reason.trim() }, schema: YardSchema });
export const reinstateYard = (id: string, reason: string) => request(pathOf(ENDPOINTS.fleet.yardReinstate, { id }), { body: { reason: reason.trim() }, schema: YardSchema });
