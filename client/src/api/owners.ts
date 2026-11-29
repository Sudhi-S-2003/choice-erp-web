// The collection owner master (release 0.1.0, M1; customer-receivables-service owners.service.ts): paged and searched on the
// server, added, changed, deactivated and brought back with a reason, never deleted. Refusals come as sentences: NAME_TAKEN,
// TALLY_GROUP_TAKEN, TALLY_GROUP_RESERVED, OWNER_IN_USE (its active customers), OWNER_INACTIVE.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { OwnersPageSchema, type ApiOwners } from './settings';

const text = z.string().nullish();
const OwnerSavedSchema = z.object({ id: z.string(), name: z.string(), title: text, tallyGroup: z.string(), active: z.boolean() });

export interface OwnerListQuery {
  page: number;
  limit: number;
  search?: string;
  includeInactive?: boolean;
}
export interface OwnerBody {
  name: string;
  /** Blank is none. */
  title: string;
  /** Blank on a new owner: the name in capitals. */
  tallyGroup: string;
}

/** GET /owners (customer:read): one page by name, with each owner's totals and the customers with none. */
export const listOwnerPage = (q: OwnerListQuery, signal?: AbortSignal) =>
  request(ENDPOINTS.settings.owners, {
    query: { page: q.page, limit: Math.min(Math.max(1, q.limit), 100), search: q.search?.trim().slice(0, 100) || undefined, includeInactive: q.includeInactive || undefined },
    signal,
    schema: OwnersPageSchema,
  });

/** Every owner, for the filters and totals by owner: a short list (one per person who chases dues), page after page. */
export async function listOwners(signal?: AbortSignal, includeInactive?: boolean): Promise<ApiOwners> {
  const first = await listOwnerPage({ page: 1, limit: 100, includeInactive }, signal);
  const items = [...first.items];
  for (let page = 2, more = first.pagination.hasNextPage; more && page <= 10; page++) {
    const res = await listOwnerPage({ page, limit: 100, includeInactive }, signal);
    items.push(...res.items);
    more = res.pagination.hasNextPage;
  }
  return { items, unassigned: first.unassigned };
}

export const createOwner = (b: OwnerBody) =>
  request(ENDPOINTS.settings.owners, { body: { name: b.name.trim(), ...(b.title.trim() && { title: b.title.trim() }), ...(b.tallyGroup.trim() && { tallyGroup: b.tallyGroup.trim() }) }, schema: OwnerSavedSchema });
/** Only what is sent changes. A new Tally group moves the owner's customers there at the next Tally sync; a new name does not. */
export const updateOwner = (id: string, b: Partial<OwnerBody>) =>
  request(pathOf(ENDPOINTS.settings.owner, { id }), {
    method: 'PUT',
    body: { ...(b.name !== undefined && { name: b.name.trim() }), ...(b.title !== undefined && { title: b.title.trim() || null }), ...(b.tallyGroup !== undefined && { tallyGroup: b.tallyGroup.trim() }) },
    schema: OwnerSavedSchema,
  });
export const deactivateOwner = (id: string, reason: string) => request(pathOf(ENDPOINTS.settings.ownerDeactivate, { id }), { body: { reason }, schema: OwnerSavedSchema });
export const reactivateOwner = (id: string, reason: string) => request(pathOf(ENDPOINTS.settings.ownerReactivate, { id }), { body: { reason }, schema: OwnerSavedSchema });
