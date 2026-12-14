// Web 0.1.0 (26 Nov 2026): the staff audit log on auth-staff-service, GET /staff/audit (audit:trail_view). Read from
// staff.controller.ts listAudit, duty.service.ts listAudit and dto/staff.dto.ts ListStaffAuditQueryDto that day: role changes,
// staff accounts, passwords, claims and handovers, each with the role the person acted as. Filters: `action` (a comma list
// of STAFF_AUDIT_ACTIONS), `actorId`, `from`/`to` (business dates on createdAt); newest first unless asked; by cursor since 0.2.0
// step 2a-2 (page 1 counts, a later page sends its cursor only). Rows of the open book and the
// rows of no book (a role belongs to none) come together. Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';
import { PaginationSchema } from './staff';

const text = z.string().nullish();

/** The actions the log keeps (auth-staff business.constants.ts STAFF_AUDIT_ACTIONS), in words, in the order the filter offers them. */
export const STAFF_AUDIT_ACTION_LABEL = {
  ROLE_CREATED: 'Role created',
  ROLE_RENAMED: 'Role renamed',
  ROLE_PERMISSIONS_CHANGED: 'Role permissions changed',
  ROLE_DEACTIVATED: 'Role left out of use',
  ROLE_REACTIVATED: 'Role back in use',
  ROLES_CHANGED: 'Roles given or taken',
  COMPANIES_CHANGED: 'Books given or taken',
  STAFF_CREATED: 'Staff account created',
  STAFF_UPDATED: 'Staff details changed',
  STAFF_DISABLED: 'Account disabled',
  STAFF_ENABLED: 'Account enabled',
  PASSWORD_RESET_BY_ADMIN: 'Password reset by a supervisor',
  PASSWORD_RESET_REQUESTED: 'Password reset asked for',
  PASSWORD_RESET: 'Password reset',
  PASSWORD_CHANGED: 'Password changed',
  DISPLAY_TIME_ZONE_CHANGED: 'Display time zone changed',
  PICK_CLAIMED: 'Pick claimed',
  LOAD_CHECK_CLAIMED: 'Load check claimed',
  HANDOVER_REQUESTED: 'Handover asked for',
  HANDOVER_ACCEPTED: 'Handover accepted',
  HANDOVER_DECLINED: 'Handover declined',
  HANDOVER_FORCED: 'Handover forced',
  // Staff records (0.2.0 part 8): employment periods and the two managed lists
  STAFF_JOINED: 'Joining date recorded',
  STAFF_EMPLOYMENT_CORRECTED: 'Employment period corrected',
  STAFF_LEFT: 'Left the company',
  STAFF_REJOINED: 'Rejoined the company',
  DESIGNATION_CREATED: 'Designation added',
  DESIGNATION_RENAMED: 'Designation renamed',
  DESIGNATION_DEACTIVATED: 'Designation left out of use',
  DESIGNATION_REACTIVATED: 'Designation back in use',
  DESIGNATION_DELETED: 'Designation deleted',
  LEAVING_REASON_CREATED: 'Leaving reason added',
  LEAVING_REASON_RENAMED: 'Leaving reason renamed',
  LEAVING_REASON_DEACTIVATED: 'Leaving reason left out of use',
  LEAVING_REASON_REACTIVATED: 'Leaving reason back in use',
  LEAVING_REASON_DELETED: 'Leaving reason deleted',
  // Staff groups (0.2.0 part 3)
  STAFF_GROUP_CREATED: 'Staff group made',
  STAFF_GROUP_UPDATED: 'Staff group changed',
  STAFF_GROUP_DEACTIVATED: 'Staff group deactivated',
  STAFF_GROUP_REACTIVATED: 'Staff group brought back',
  STAFF_GROUP_MEMBERS_ADDED: 'People added to a staff group',
  STAFF_GROUP_MEMBERS_REMOVED: 'People taken off a staff group',
} as const;
/** The actions the service takes as a filter. */
export const STAFF_AUDIT_ACTIONS = Object.keys(STAFF_AUDIT_ACTION_LABEL) as (keyof typeof STAFF_AUDIT_ACTION_LABEL)[];
/** An action in words; one this app does not know shows as it came. */
export const staffAuditActionLabel = (a: string) => (STAFF_AUDIT_ACTION_LABEL as Record<string, string>)[a] ?? a;

const RowSchema = z.object({
  id: z.string(),
  companyId: text,
  action: z.string(),
  actorId: z.string(),
  actorRole: text,
  actorRoleName: text,
  orderId: text,
  tripId: text,
  detail: z.string(),
  createdAt: z.string(),
});
export type ApiStaffAuditRow = z.infer<typeof RowSchema>;
/** Page 1 counts (capped at 1,000); a page read by cursor does not (`totalItems: null`, 0.2.0 step 2a-2). */
const PageSchema = z.object({
  items: z.array(RowSchema),
  // Page 1: auth-staff-service's own meta (`page`, not the other services' `currentPage`: 13 Dec 2026, the screen refused
  // every page 1 on staging with "pagination: Invalid input"); a later page: the limit and no total
  pagination: z.union([PaginationSchema, z.object({ limit: z.number(), totalItems: z.null(), totalCapped: z.boolean().optional() })]),
  nextCursor: z.string().nullish(),
});

export interface StaffAuditFilters {
  actorId?: string;
  action?: string;
  from?: string;
  to?: string;
}

/** How one page is asked for (0.2.0 step 2a-2): no cursor on page 1, the previous page's cursor after it; newest or oldest first. */
export interface StaffAuditAsk {
  cursor?: string;
  limit: number;
  sortOrder: 'asc' | 'desc';
}

/** The query the service takes: only the filters set, a valid action, the dates as given (YYYY-MM-DD), the cursor only when there is one (never a page number). */
export function staffAuditQuery(f: StaffAuditFilters, p: StaffAuditAsk) {
  const action = f.action && (STAFF_AUDIT_ACTIONS as readonly string[]).includes(f.action) ? f.action : undefined;
  return { ...(p.cursor && { cursor: p.cursor }), limit: Math.min(Math.max(1, p.limit), 100), actorId: f.actorId || undefined, action, from: f.from || undefined, to: f.to || undefined, sortOrder: p.sortOrder };
}

/** GET /staff/audit: one page by cursor, by the time; page 1 with the total (capped at 1,000: "1,000+"), a later page with none. */
export async function getStaffAuditPage(f: StaffAuditFilters, p: StaffAuditAsk, signal?: AbortSignal) {
  const r = await request(ENDPOINTS.screens010.staffAudit, { query: staffAuditQuery(f, p), signal, schema: PageSchema });
  return { items: r.items, pagination: r.pagination, nextCursor: r.nextCursor ?? null };
}
