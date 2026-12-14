// Customer groups (0.2.0 step 5-11, GROUPS.md section 3) on customer-receivables-service: named sets of one book's customers
// that a notice or a statement goes to. The list (by name; ACTIVE, INACTIVE or ALL; a search on the name; page 1 counts, then
// by cursor) and one group are open to customer:read for the pickers (a notice's group); the members and every write are
// customer:group_manage. A change of the group sends the version it was opened at (409 VERSION_CONFLICT); deactivate and
// reactivate too. Never deleted. Members: added and taken off 1 to 100 a call (sent in batches of 100 here), newest first by
// cursor (100 a page at most; a page number past 1 is 400 USE_CURSOR), searched on name or code. "From the customer list's
// filters" (area, collection owner or UNASSIGNED, customer type; at least one, else 400 NO_FILTER) adds one page of matching
// customers a call: the screen calls it page by page, following nextCursor until it is null. Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();

export const CustomerGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  active: z.boolean(),
  memberCount: z.number(),
  version: z.number(),
  createdAt: text,
  updatedAt: text,
  createdByName: text,
  updatedByName: text,
});
export type ApiCustomerGroup = z.infer<typeof CustomerGroupSchema>;

const PageMeta = z.object({ totalItems: z.number().nullish(), totalCapped: z.boolean().nullish(), limit: z.number().nullish() }).passthrough().nullish();
const GroupPageSchema = z.object({ items: z.array(CustomerGroupSchema), pagination: PageMeta, nextCursor: z.string().nullish() });
export type ApiCustomerGroupPage = z.infer<typeof GroupPageSchema>;

export const CUSTOMER_TYPES = ['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'] as const;
export type GroupCustomerType = (typeof CUSTOMER_TYPES)[number];

export const CustomerGroupMemberSchema = z.object({
  customerId: z.string(),
  code: text,
  name: z.string(),
  customerType: text,
  area: text,
  hasEmail: z.boolean().nullish(),
  active: z.boolean().nullish(),
  sisterCompany: z.boolean().nullish(),
  addedAt: z.string(),
  addedBy: text,
  addedByName: text,
});
export type ApiCustomerGroupMember = z.infer<typeof CustomerGroupMemberSchema>;
const MemberPageSchema = z.object({ items: z.array(CustomerGroupMemberSchema), pagination: PageMeta, nextCursor: z.string().nullish() });

/** The service's limits: a name of 2 to 80 characters, a description of 300, 100 customers a call and 100 rows a page. */
export const CUSTOMER_GROUP_LIMITS = { nameMin: 2, nameMax: 80, description: 300, perCall: 100, pageMax: 100 } as const;

export type CustomerGroupStatus = 'ACTIVE' | 'INACTIVE' | 'ALL';
export interface CustomerGroupQuery {
  q?: string;
  status?: CustomerGroupStatus;
}

const limitOf = (limit: number) => Math.min(CUSTOMER_GROUP_LIMITS.pageMax, Math.max(1, Math.floor(limit)));

export const listCustomerGroups = (q: CustomerGroupQuery, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.customers.groups, {
    query: { limit: limitOf(limit), status: q.status ?? 'ACTIVE', ...(cursor ? { cursor } : {}), ...(q.q?.trim() ? { search: q.q.trim().slice(0, 100) } : {}) },
    signal,
    schema: GroupPageSchema,
  });
export const getCustomerGroup = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.customers.group, { id }), { signal, schema: CustomerGroupSchema });
export const createCustomerGroup = (body: { name: string; description: string }) => request(ENDPOINTS.customers.groups, { body, schema: CustomerGroupSchema });
export const patchCustomerGroup = (id: string, version: number, body: { name?: string; description?: string }) =>
  request(pathOf(ENDPOINTS.customers.group, { id }), { method: 'PATCH', body: { version, ...body }, schema: CustomerGroupSchema });
export const deactivateCustomerGroup = (id: string, version: number) => request(pathOf(ENDPOINTS.customers.groupDeactivate, { id }), { body: { version }, schema: CustomerGroupSchema });
export const reactivateCustomerGroup = (id: string, version: number) => request(pathOf(ENDPOINTS.customers.groupReactivate, { id }), { body: { version }, schema: CustomerGroupSchema });

export const listCustomerGroupMembers = (id: string, q: { q?: string }, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.groupMembers, { id }), {
    query: { limit: limitOf(limit), ...(cursor ? { cursor } : {}), ...(q.q?.trim() ? { search: q.q.trim().slice(0, 100) } : {}) },
    signal,
    schema: MemberPageSchema,
  });

export const NOT_ADDED_REASONS = ['UNKNOWN', 'INACTIVE', 'SISTER_COMPANY'] as const;
const AddAnswerSchema = z.object({
  added: z.number(),
  alreadyMembers: z.array(z.string()).nullish(),
  notAdded: z.array(z.object({ customerId: z.string(), reason: z.string() })).nullish(),
  memberCount: z.number(),
});
const RemoveAnswerSchema = z.object({ removed: z.number(), memberCount: z.number() });
const FromFiltersAnswerSchema = z.object({ scanned: z.number(), added: z.number(), alreadyMembers: z.number(), memberCount: z.number(), nextCursor: z.string().nullish() });

/** Split ids into the service's calls of at most 100. */
export const customerGroupBatches = <T,>(ids: readonly T[], size: number = CUSTOMER_GROUP_LIMITS.perCall): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
};

export interface CustomerAddResult {
  added: number;
  already: string[];
  refused: { customerId: string; reason: string }[];
  memberCount: number | null;
}

/** Adds customers in calls of up to 100, one after another: how many were added, who was in already, who was refused and why. */
export async function addCustomerGroupMembers(id: string, customerIds: readonly string[]): Promise<CustomerAddResult> {
  let added = 0;
  let memberCount: number | null = null;
  const already: string[] = [];
  const refused: { customerId: string; reason: string }[] = [];
  for (const batch of customerGroupBatches([...new Set(customerIds)])) {
    const r = await request(pathOf(ENDPOINTS.customers.groupMembers, { id }), { body: { customerIds: batch }, schema: AddAnswerSchema });
    added += r.added;
    memberCount = r.memberCount;
    already.push(...(r.alreadyMembers ?? []));
    refused.push(...(r.notAdded ?? []));
  }
  return { added, already, refused, memberCount };
}

/** Takes customers off in calls of up to 100 (one not in the group is fine): how many were taken off. */
export async function removeCustomerGroupMembers(id: string, customerIds: readonly string[]) {
  let removed = 0;
  for (const batch of customerGroupBatches([...new Set(customerIds)])) {
    removed += (await request(pathOf(ENDPOINTS.customers.groupMembersRemove, { id }), { body: { customerIds: batch }, schema: RemoveAnswerSchema })).removed;
  }
  return { removed };
}

/** The customer list's filters a group takes customers from: at least one of them. */
export interface GroupFilters {
  area?: string;
  /** An owner's id, or 'UNASSIGNED' for the customers with none. */
  ownerId?: string;
  customerType?: GroupCustomerType | '';
}

/** The filters as the service takes them (blank ones left out), or null when none is set (the service's 400 NO_FILTER). */
export function filtersBody(f: GroupFilters): { area?: string; ownerId?: string; customerType?: GroupCustomerType } | null {
  const area = f.area?.trim().slice(0, 100);
  const body = { ...(area ? { area } : {}), ...(f.ownerId ? { ownerId: f.ownerId } : {}), ...(f.customerType ? { customerType: f.customerType } : {}) };
  return Object.keys(body).length ? body : null;
}

export interface FromFiltersTotal {
  /** Customers matching the filters looked at so far. */
  scanned: number;
  added: number;
  /** Matching customers that were in the group already. */
  alreadyMembers: number;
  memberCount: number | null;
  /** Every page was read (false while running, or when stopped). */
  done: boolean;
}

/**
 * Adds every customer matching the filters, a page of 100 a call, following nextCursor until it is null. `onPage` gets the
 * running total after each page; `stop()` true ends it after the page in hand (what was added stays added).
 */
export async function addCustomerGroupMembersFromFilters(id: string, filters: GroupFilters, onPage?: (t: FromFiltersTotal) => void, stop?: () => boolean): Promise<FromFiltersTotal> {
  const body = filtersBody(filters);
  if (!body) throw Object.assign(new Error('Choose an area, a collection owner or a customer type.'), { code: 'NO_FILTER' });
  const total: FromFiltersTotal = { scanned: 0, added: 0, alreadyMembers: 0, memberCount: null, done: false };
  let cursor: string | undefined;
  for (;;) {
    const r = await request(pathOf(ENDPOINTS.customers.groupMembersFromFilters, { id }), { body: { ...body, limit: CUSTOMER_GROUP_LIMITS.pageMax, ...(cursor ? { cursor } : {}) }, schema: FromFiltersAnswerSchema });
    total.scanned += r.scanned;
    total.added += r.added;
    total.alreadyMembers += r.alreadyMembers;
    total.memberCount = r.memberCount;
    cursor = r.nextCursor ?? undefined;
    if (!cursor) total.done = true;
    onPage?.({ ...total });
    if (!cursor || stop?.()) return { ...total };
  }
}

/** Why a customer was not added, in words. */
export function notAddedWords(reason: string): string {
  switch (reason) {
    case 'UNKNOWN':
      return 'not a customer of this book';
    case 'INACTIVE':
      return 'deactivated';
    case 'SISTER_COMPANY':
      return "the sister company's ledger is never in a group";
    default:
      return 'refused';
  }
}

/** A refusal of these routes in words, or null for the app's usual message. */
export function customerGroupRefusal(e: unknown): string | null {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  switch (code) {
    case 'CUSTOMER_GROUP_TAKEN':
      return (e as { message?: string }).message || 'A customer group already has that name.';
    case 'VERSION_CONFLICT':
      return 'Someone else changed this group just now. It has been read again: look, then try once more.';
    case 'CUSTOMER_GROUP_NOT_FOUND':
      return 'That customer group is not there any more.';
    case 'NAME_REQUIRED':
      return 'Give the group a name with a letter or a number.';
    case 'NO_FILTER':
      return 'Choose an area, a collection owner or a customer type.';
    case 'USE_CURSOR':
      return 'The list moved on: it has been read again from the start.';
    default:
      return null;
  }
}
