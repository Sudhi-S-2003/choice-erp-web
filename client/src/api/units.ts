// The units items are measured in (release 0.1.0, M7): inventory-godown-service, one list for both books. A unit's code never
// changes (documents and Tally know it by that); its decimals can go up, not down once stock is kept in it. Never deleted:
// deactivated with a reason once no active item uses it. Refusals come as sentences: 409 NAME_TAKEN, UOM_LOCKED, UNIT_IN_USE.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

const text = z.string().nullish();
export const UnitSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  /** The GST unit quantity code it is reported under. */
  uqc: z.string(),
  uqcName: text,
  decimals: z.number(),
  /** Every item measured in it, and those not dormant. */
  items: z.number().nullish(),
  activeItems: z.number().nullish(),
  active: z.boolean(),
  deactivatedAt: text,
  deactivatedByName: text,
  deactivateReason: text,
});
export type ApiUnit = z.infer<typeof UnitSchema>;
const UnitPageSchema = z.object({ items: z.array(UnitSchema), pagination: PageMetaSchema });

/** The service's limits: a code of 1 to 20 letters, digits, spaces, dots, dashes or slashes, starting with a letter; a name of 60. */
export const UNIT_CODE = /^[A-Za-z][A-Za-z0-9 ./-]{0,19}$/;
export const UNIT_LIMITS = { code: 20, name: 60 } as const;

/** GET /inventory/units: one page, by code. */
export const listUnits = (q: { page: number; limit: number; search?: string; includeInactive?: boolean }, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.units, {
    query: { page: q.page, limit: q.limit, search: q.search?.trim() || undefined, includeInactive: q.includeInactive || undefined },
    signal,
    schema: UnitPageSchema,
  });

/** GET /inventory/units/uqc: the GST unit quantity codes, a short list fixed by law. */
export const listUqc = (signal?: AbortSignal) => request(ENDPOINTS.inventory.unitUqc, { signal, schema: z.array(z.object({ code: z.string(), name: z.string() })) });

export interface UnitBody {
  name: string;
  uqc: string;
  decimals: number;
}
const bodyOf = (b: UnitBody) => ({ name: b.name.trim(), uqc: b.uqc, decimals: b.decimals });
const reasonOf = (reason: string) => ({ reason: reason.trim() });

export const createUnit = (code: string, body: UnitBody) => request(ENDPOINTS.inventory.units, { body: { code: code.trim(), ...bodyOf(body) }, schema: UnitSchema });
export const updateUnit = (id: string, body: UnitBody) => request(pathOf(ENDPOINTS.inventory.unit, { id }), { method: 'PUT', body: bodyOf(body), schema: UnitSchema });
export const deactivateUnit = (id: string, reason: string) => request(pathOf(ENDPOINTS.inventory.unitDeactivate, { id }), { body: reasonOf(reason), schema: UnitSchema });
export const reactivateUnit = (id: string, reason: string) => request(pathOf(ENDPOINTS.inventory.unitReactivate, { id }), { body: reasonOf(reason), schema: UnitSchema });
