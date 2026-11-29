// Brands, categories and product groups (release 0.1.0, M6): inventory-godown-service, the same for both books as the item master
// is. One kind a call, by name, a page at a time with the server's search; a picker leaves the inactive ones out. Nothing is
// deleted: one is merged into another of its kind, or deactivated with a reason once no active item uses it. Refusals come as
// sentences: 409 NAME_TAKEN, TAXON_IN_USE, TAXON_MERGED, TAXON_INACTIVE, MERGE_LOOP; 400 MERGE_INTO_SELF, MERGE_KIND.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

export const TAXON_KINDS = ['BRAND', 'CATEGORY', 'GROUP'] as const;
export type TaxonKind = (typeof TAXON_KINDS)[number];
/** The service's limits: a name of 60 characters, a Tally name of 80. */
export const TAXON_LIMITS = { name: 60, tallyName: 80 } as const;

const text = z.string().nullish();
export const TaxonSchema = z.object({
  id: z.string(),
  kind: z.enum(TAXON_KINDS),
  name: z.string(),
  /** A brand's stock group, or a category, as Tally names it; null: by its own name. */
  tallyName: text,
  /** Every item that has it, and those not dormant. */
  items: z.number().nullish(),
  activeItems: z.number().nullish(),
  active: z.boolean(),
  /** Merged: it stays as an alias of this one. */
  mergedIntoId: text,
  mergedIntoName: text,
  deactivatedAt: text,
  deactivatedByName: text,
  deactivateReason: text,
});
export type ApiTaxon = z.infer<typeof TaxonSchema>;
const TaxonPageSchema = z.object({ items: z.array(TaxonSchema), pagination: PageMetaSchema });

/** GET /inventory/taxa: one page of one kind, by name. */
export const listTaxa = (q: { kind: TaxonKind; page: number; limit: number; search?: string; includeInactive?: boolean }, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.taxa, {
    query: { kind: q.kind, page: q.page, limit: q.limit, search: q.search?.trim() || undefined, includeInactive: q.includeInactive || undefined },
    signal,
    schema: TaxonPageSchema,
  });

export interface TaxonBody {
  name: string;
  /** Null: Tally gets the name itself. */
  tallyName: string | null;
}
const bodyOf = (b: TaxonBody) => ({ name: b.name.trim(), tallyName: b.tallyName?.trim() || null });
const reasonOf = (reason: string) => ({ reason: reason.trim() });

export const createTaxon = (kind: TaxonKind, body: TaxonBody) => request(ENDPOINTS.inventory.taxa, { body: { kind, ...bodyOf(body) }, schema: TaxonSchema });
export const updateTaxon = (id: string, body: TaxonBody) => request(pathOf(ENDPOINTS.inventory.taxon, { id }), { method: 'PUT', body: bodyOf(body), schema: TaxonSchema });
/** Every item of `id` (and a group's count schedules) moves to `intoId`; answers the one that stays. */
export const mergeTaxon = (id: string, intoId: string, reason: string) => request(pathOf(ENDPOINTS.inventory.taxonMerge, { id }), { body: { intoId, ...reasonOf(reason) }, schema: TaxonSchema });
export const deactivateTaxon = (id: string, reason: string) => request(pathOf(ENDPOINTS.inventory.taxonDeactivate, { id }), { body: reasonOf(reason), schema: TaxonSchema });
export const reactivateTaxon = (id: string, reason: string) => request(pathOf(ENDPOINTS.inventory.taxonReactivate, { id }), { body: reasonOf(reason), schema: TaxonSchema });
