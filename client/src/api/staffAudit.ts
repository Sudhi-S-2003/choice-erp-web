// Web 0.1.0 (26 Nov 2026): the staff audit log on auth-staff-service, GET /staff/audit (audit:trail_view). Read from
// staff.controller.ts listAudit, duty.service.ts listAudit and dto/staff.dto.ts ListStaffAuditQueryDto that day: role changes,
// staff accounts, passwords, claims and handovers, each with the role the person acted as. Filters: `action` (a comma list
// of STAFF_AUDIT_ACTIONS), `actorId`, `from`/`to` (business dates on createdAt); newest first; numbered pages for the first
// 1,000 rows and the cursor past them (api/paging.ts does that for every GET with a `page`). Rows of the open book and the
// rows of no book (a role belongs to none) come together. Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';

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
} as const;
/** The actions the service takes as a filter. */
export const STAFF_AUDIT_ACTIONS = Object.keys(STAFF_AUDIT_ACTION_LABEL) as (keyof typeof STAFF_AUDIT_ACTION_LABEL)[];
export type StaffAuditAction = (typeof STAFF_AUDIT_ACTIONS)[number];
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
const PageSchema = z.object({ items: z.array(RowSchema), pagination: PageMetaSchema });

export interface StaffAuditFilters {
  actorId?: string;
  action?: string;
  from?: string;
  to?: string;
}

/** The query the service takes: only the filters set, a valid action, and the dates as given (YYYY-MM-DD). */
export function staffAuditQuery(f: StaffAuditFilters, page: number, limit: number) {
  const action = f.action && (STAFF_AUDIT_ACTIONS as readonly string[]).includes(f.action) ? f.action : undefined;
  return { page: Math.max(1, page), limit: Math.min(Math.max(1, limit), 100), actorId: f.actorId || undefined, action, from: f.from || undefined, to: f.to || undefined, sortOrder: 'desc' as const };
}

/** GET /staff/audit: one page, newest first, with the total (capped at 1,000: "1,000+"). */
export async function getStaffAuditPage(f: StaffAuditFilters, page: number, limit: number, signal?: AbortSignal) {
  const r = await request(ENDPOINTS.screens010.staffAudit, { query: staffAuditQuery(f, page, limit), signal, schema: PageSchema });
  return { rows: r.items, ...totalOf(r.pagination) };
}
