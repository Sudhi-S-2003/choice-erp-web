// Staff groups (0.2.0 part 3, GROUPS.md section 3) on auth-staff-service, read from staff-groups.controller.ts, staff-groups.service.ts
// and dto/staff-group.dto.ts (9 Dec 2026): named sets of staff that every part of the app can name where people are chosen.
// The list (by name; ACTIVE, INACTIVE or ALL; a search on the name; page 1 counts, then by cursor) and one group are open to
// staff:crew_view for the pickers; the members and every write are staff:group_manage. A change of the group sends the version
// it was opened at (409 VERSION_CONFLICT); deactivate and reactivate too. Never deleted. Members: added and taken off 1 to 100
// a call (sent in batches of 100 here), newest first by cursor (100 a page at most), searched on name or sign-in code.
// Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();

export const StaffGroupSchema = z.object({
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
export type ApiStaffGroup = z.infer<typeof StaffGroupSchema>;

const PageMeta = z.object({ totalItems: z.number().nullish(), totalCapped: z.boolean().nullish(), limit: z.number().nullish() }).passthrough().nullish();
const GroupPageSchema = z.object({ items: z.array(StaffGroupSchema), pagination: PageMeta, nextCursor: z.string().nullish() });
export type ApiStaffGroupPage = z.infer<typeof GroupPageSchema>;

export const StaffGroupMemberSchema = z.object({
  userId: z.string(),
  fullName: z.string(),
  username: text,
  isActive: z.boolean().nullish(),
  addedAt: z.string(),
  addedBy: text,
  addedByName: text,
});
export type ApiStaffGroupMember = z.infer<typeof StaffGroupMemberSchema>;
const MemberPageSchema = z.object({ items: z.array(StaffGroupMemberSchema), pagination: PageMeta, nextCursor: z.string().nullish() });

/** The service's limits: a name of 2 to 80 characters, a description of 300, 100 people a call and 100 rows a page. */
export const STAFF_GROUP_LIMITS = { nameMin: 2, nameMax: 80, description: 300, perCall: 100, pageMax: 100 } as const;

export type StaffGroupStatus = 'ACTIVE' | 'INACTIVE' | 'ALL';
export interface StaffGroupQuery {
  q?: string;
  status?: StaffGroupStatus;
}

const limitOf = (limit: number) => Math.min(STAFF_GROUP_LIMITS.pageMax, Math.max(1, Math.floor(limit)));

export const listStaffGroups = (q: StaffGroupQuery, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.staff.staffGroups, {
    query: { limit: limitOf(limit), status: q.status ?? 'ACTIVE', ...(cursor ? { cursor } : {}), ...(q.q?.trim() ? { search: q.q.trim().slice(0, 100) } : {}) },
    signal,
    schema: GroupPageSchema,
  });
export const getStaffGroup = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.staff.staffGroup, { id }), { signal, schema: StaffGroupSchema });
export const createStaffGroup = (body: { name: string; description: string }) => request(ENDPOINTS.staff.staffGroups, { body, schema: StaffGroupSchema });
export const patchStaffGroup = (id: string, version: number, body: { name?: string; description?: string }) =>
  request(pathOf(ENDPOINTS.staff.staffGroup, { id }), { method: 'PATCH', body: { version, ...body }, schema: StaffGroupSchema });
export const deactivateStaffGroup = (id: string, version: number) => request(pathOf(ENDPOINTS.staff.staffGroupDeactivate, { id }), { body: { version }, schema: StaffGroupSchema });
export const reactivateStaffGroup = (id: string, version: number) => request(pathOf(ENDPOINTS.staff.staffGroupReactivate, { id }), { body: { version }, schema: StaffGroupSchema });

export const listStaffGroupMembers = (id: string, q: { q?: string }, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.staff.staffGroupMembers, { id }), {
    query: { limit: limitOf(limit), ...(cursor ? { cursor } : {}), ...(q.q?.trim() ? { search: q.q.trim().slice(0, 100) } : {}) },
    signal,
    schema: MemberPageSchema,
  });

const AddAnswerSchema = z.object({
  added: z.number(),
  alreadyMembers: z.array(z.string()).nullish(),
  notAdded: z.array(z.object({ userId: z.string(), reason: z.string() })).nullish(),
  memberCount: z.number(),
});
const RemoveAnswerSchema = z.object({ removed: z.number(), memberCount: z.number() });

/** Split ids into the service's calls of at most 100. */
export const staffGroupBatches = <T,>(ids: readonly T[], size: number = STAFF_GROUP_LIMITS.perCall): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
};

/** Adds people in calls of up to 100, one after another: how many were added, who was in already, who was refused and why. */
export async function addStaffGroupMembers(id: string, userIds: readonly string[]) {
  let added = 0;
  const already: string[] = [];
  const refused: { userId: string; reason: string }[] = [];
  for (const batch of staffGroupBatches([...new Set(userIds)])) {
    const r = await request(pathOf(ENDPOINTS.staff.staffGroupMembers, { id }), { body: { userIds: batch }, schema: AddAnswerSchema });
    added += r.added;
    already.push(...(r.alreadyMembers ?? []));
    refused.push(...(r.notAdded ?? []));
  }
  return { added, already, refused };
}

/** Takes people off in calls of up to 100 (someone not in the group is fine): how many were taken off. */
export async function removeStaffGroupMembers(id: string, userIds: readonly string[]) {
  let removed = 0;
  for (const batch of staffGroupBatches([...new Set(userIds)])) {
    removed += (await request(pathOf(ENDPOINTS.staff.staffGroupMembersRemove, { id }), { body: { userIds: batch }, schema: RemoveAnswerSchema })).removed;
  }
  return { removed };
}

/** A refusal of these routes in words, or null for the app's usual message. */
export function staffGroupRefusal(e: unknown): string | null {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  switch (code) {
    case 'STAFF_GROUP_TAKEN':
      return (e as { message?: string }).message || 'A staff group already has that name.';
    case 'VERSION_CONFLICT':
      return 'Someone else changed this group just now. It has been read again: look, then try once more.';
    case 'STAFF_GROUP_NOT_FOUND':
      return 'That staff group is not there any more.';
    case 'NAME_REQUIRED':
      return 'Give the group a name with a letter or a number.';
    default:
      return null;
  }
}
