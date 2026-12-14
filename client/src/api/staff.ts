// The staff, roles and own-account routes Stage 3 uses, with the shapes of their real answers (read from auth-staff-service's
// code, 11 Nov 2026: staff.controller.ts, staff.dto.ts, staff-accounts.service.ts, staff.service.ts, auth.controller.ts).
// The schemas name only what the screens read; anything else in an answer is dropped.
import { z } from 'zod';
import { request, type Query } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { TimeZonePreferenceSchema } from './auth';
import { refusesParam } from './errors';

const RoleRef = z.object({ id: z.string(), code: z.string(), name: z.string() });
// Who recorded something: an actor column holds a user id, or "system" for the staff loader and the seed, and the service
// names only ids it finds, so `name` is null for "system" (or a removed user). 13 Dec 2026: a required name refused every
// seeded staff member's page ("employment.periods.0.joinedRecordedBy.name: Expected string, received null").
const PersonRef = z.object({ id: z.string(), name: z.string().nullable() }).nullish();
export type PersonRefValue = z.infer<typeof PersonRef>;

/** The words for who recorded something: their name, "the system" for the loader, nothing when unknown. */
export const recordedByName = (by: PersonRefValue): string | null => by?.name ?? (by?.id === 'system' ? 'the system' : null);

export const PaginationSchema = z.object({
  page: z.number(),
  limit: z.number(),
  totalItems: z.number(),
  totalPages: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
  /** 0.2.0: page 1 counts at most 1,000 people; past that the total is "at least". */
  totalCapped: z.boolean().optional(),
});
export type Pagination = z.infer<typeof PaginationSchema>;

/** The most a list returns per page (the API's own limit). */
export const MAX_PAGE_SIZE = 100;

// ---------------------------------------------------------------- staff

/** Employment (0.2.0 part 8), apart from ERP access: a person who left is always disabled, a disabled one has not always left. */
export const EMPLOYMENT = ['WORKING', 'LEFT'] as const;
export type Employment = (typeof EMPLOYMENT)[number];

export const StaffRowSchema = z.object({
  id: z.string(),
  username: z.string(),
  fullName: z.string(),
  isActive: z.boolean(),
  role: RoleRef.extend({ isCustom: z.boolean().optional() }),
  /** Role codes, the primary first. */
  roles: z.array(z.string()),
  companies: z.array(z.string()),
  phone: z.string().nullish(),
  // 0.1.0 (M13): only for someone who manages staff, of people they can manage
  isDriver: z.boolean().nullish(),
  licenceNo: z.string().nullish(),
  licenceExpiry: z.string().nullish(),
  // 0.2.0 part 8 (staff records): the staff number, the job title's name (never a grant), working or left, the current
  // period's joining day and the last leaving day, and the colleague whose phone reaches someone with none
  employeeCode: z.string().nullish(),
  designation: z.string().nullish(),
  employment: z.enum(EMPLOYMENT).nullish(),
  joinedOn: z.string().nullish(),
  leftOn: z.string().nullish(),
  contactVia: z.object({ id: z.string(), name: z.string(), phone: z.string().nullish(), left: z.boolean() }).nullish(),
});
export type StaffRow = z.infer<typeof StaffRowSchema>;

const StaffPageSchema = z.object({ items: z.array(StaffRowSchema), pagination: PaginationSchema });

/** One employment period, newest first in the person's record (50 at most). */
const PeriodSchema = z.object({
  id: z.string(),
  joinedOn: z.string(),
  joinNote: z.string().nullish(),
  joinedRecordedBy: PersonRef,
  joinedRecordedAt: z.string().nullish(),
  leftOn: z.string().nullish(),
  leftReason: z.object({ id: z.string(), name: z.string() }).nullish(),
  leftNote: z.string().nullish(),
  leftRecordedBy: PersonRef,
  leftRecordedAt: z.string().nullish(),
});
export type EmploymentPeriod = z.infer<typeof PeriodSchema>;

const EmploymentSchema = z.object({
  status: z.enum(EMPLOYMENT),
  /** The current (latest) period's joining day: the service badge counts from it, so a rejoiner counts from the rejoining. */
  joinedOn: z.string().nullish(),
  leftOn: z.string().nullish(),
  periods: z.array(PeriodSchema),
});
export type EmploymentRecord = z.infer<typeof EmploymentSchema>;

/** The colleague whose phone reaches a person with none (D2-37), read live from the colleague's own record. */
const ContactViaSchema = z.object({
  id: z.string(),
  name: z.string(),
  designation: z.string().nullish(),
  companies: z.array(z.string()),
  phone: z.string().nullish(),
  employment: z.enum(EMPLOYMENT),
  isActive: z.boolean(),
});
export type ContactVia = z.infer<typeof ContactViaSchema>;

export const AccountSchema = z.object({
  id: z.string(),
  username: z.string(),
  fullName: z.string(),
  /** 0.2.0 (D2-36): optional, unique when set. */
  email: z.string().nullish(),
  phone: z.string().nullish(),
  employeeCode: z.string().nullish(),
  designation: z.object({ id: z.string(), name: z.string(), active: z.boolean() }).nullish(),
  contactVia: ContactViaSchema.nullish(),
  employment: EmploymentSchema.nullish(),
  companies: z.array(z.string()),
  isActive: z.boolean(),
  role: RoleRef,
  roles: z.array(RoleRef),
  mustChangePassword: z.boolean(),
  temporaryPasswordExpiresAt: z.string().nullish(),
  lastLoginAt: z.string().nullish(),
  passwordChangedAt: z.string().nullish(),
  createdAt: z.string(),
  createdBy: PersonRef,
  disabledAt: z.string().nullish(),
  disabledBy: PersonRef,
  disabledReason: z.string().nullish(),
  activeSessions: z.number(),
  /** 0.1.0 (M13): whether a role of theirs drives trips, the licence number and its last good day (YYYY-MM-DD). */
  isDriver: z.boolean().nullish(),
  licenceNo: z.string().nullish(),
  licenceExpiry: z.string().nullish(),
});
export type Account = z.infer<typeof AccountSchema>;

const InviteSchema = z.object({ sent: z.boolean(), status: z.string(), expiresAt: z.string().nullish(), note: z.string().nullish() });

const CreatedSchema = z.object({
  user: AccountSchema,
  temporaryPassword: z.string().optional(),
  temporaryPasswordExpiresAt: z.string().optional(),
  invite: InviteSchema.optional(),
  note: z.string().optional(),
});
export type Created = z.infer<typeof CreatedSchema>;

const DisabledSchema = AccountSchema.extend({ sessionsEnded: z.number().optional() });

const ResetSchema = z.object({
  method: z.enum(['TEMPORARY_PASSWORD', 'EMAIL_CODE']),
  temporaryPassword: z.string().optional(),
  temporaryPasswordExpiresAt: z.string().optional(),
  sessionsEnded: z.number().optional(),
  codeSent: z.boolean().optional(),
  mailStatus: z.string().optional(),
  expiresAt: z.string().optional(),
  note: z.string().optional(),
});
export type ResetResult = z.infer<typeof ResetSchema>;

// 0.2.0 part 8: what would refuse a leaving now, and what the supervisor moves after it
const ToMoveSchema = z.object({
  trips: z.array(z.object({ tripId: z.string(), companyId: z.string(), tripNumber: z.string(), status: z.string(), as: z.array(z.enum(['DRIVER', 'SECURITY', 'COLLECTOR'])) })),
  picks: z.array(z.object({ orderId: z.string(), orderNo: z.string().nullish(), status: z.string() })),
  handovers: z.array(z.object({ id: z.string(), companyId: z.string(), kind: z.string(), docNo: z.string(), direction: z.enum(['FROM', 'TO']), otherPerson: z.string() })),
  /** More exist than are listed. */
  cut: z.boolean(),
});
export type ToMove = z.infer<typeof ToMoveSchema>;

const BlockerSchema = z.object({
  kind: z.enum(['TRIP_ON_ROAD', 'CASH_HELD']),
  companyId: z.string(),
  tripId: z.string().nullish(),
  tripNumber: z.string().nullish(),
  context: z.string().nullish(),
});
export type LeavingBlocker = z.infer<typeof BlockerSchema>;

const LeavingCheckSchema = z.object({
  userId: z.string(),
  employment: z.enum(EMPLOYMENT),
  joinedOn: z.string().nullish(),
  /** No period recorded: the leaving needs the joining day too. */
  joinedOnRequired: z.boolean(),
  ownAccount: z.boolean(),
  canLeave: z.boolean(),
  blockers: z.array(BlockerSchema),
  toMove: ToMoveSchema,
});
export type LeavingCheck = z.infer<typeof LeavingCheckSchema>;

/** The blockers a 409 LEAVING_BLOCKED carries in its details (none when they do not read as blockers). */
export function blockersOf(details: unknown): LeavingBlocker[] {
  const parsed = z.object({ blockers: z.array(BlockerSchema) }).safeParse(details);
  return parsed.success ? parsed.data.blockers : [];
}

const LeftSchema = AccountSchema.extend({ sessionsEnded: z.number().optional(), toMove: ToMoveSchema.optional() });
export type LeftAccount = z.infer<typeof LeftSchema>;

const RolesSetSchema = z.object({ userId: z.string(), primaryRoleId: z.string(), roles: z.array(RoleRef) });
const CompaniesSetSchema = z.object({ userId: z.string(), companies: z.array(z.string()) });

export interface StaffListQuery extends Query {
  /** Matches name, username, phone or staff number. */
  search?: string;
  roleId?: string;
  isActive?: boolean;
  /** The staff screen (0.2.0 part 8): with it and no isActive, people signed in or not both come. Pickers send nothing. */
  employment?: Employment | 'ALL';
  sortBy?: 'name' | 'code' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface NewStaff {
  username: string;
  fullName: string;
  /** 0.2.0: optional; left out when empty. An invite needs one (400 EMAIL_REQUIRED). */
  email?: string;
  /** Left out when empty. Any spelling of a 10-digit Indian mobile (+91 or 0 in front is fine). */
  phone?: string;
  /** 0.2.0 part 8: the company joining day (may be years back), the staff number, the job title, the colleague who reaches them. */
  joinedOn?: string;
  employeeCode?: string;
  designationId?: string;
  contactViaUserId?: string;
  roles: string[];
  primaryRole?: string;
  companies: string[];
  /** 0.1.0 (M13): left out when empty. */
  licenceNo?: string;
  licenceExpiry?: string;
  sendInvite?: boolean;
}

export const staffApi = {
  list: (query: StaffListQuery, signal?: AbortSignal) => request(ENDPOINTS.staff.users, { query, signal, schema: StaffPageSchema }),
  get: (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.staff.user, { id }), { signal, schema: AccountSchema }),
  create: (body: NewStaff) => request(ENDPOINTS.staff.users, { body, schema: CreatedSchema }),
  /** An empty e-mail, phone, staff number, licence number or licence day clears it here (unlike create); a null id clears the link. */
  update: (id: string, body: StaffChanges) => request(pathOf(ENDPOINTS.staff.user, { id }), { method: 'PATCH', body, schema: AccountSchema }),
  disable: (id: string, reason: string) => request(pathOf(ENDPOINTS.staff.userDisable, { id }), { body: { reason }, schema: DisabledSchema }),
  enable: (id: string) => request(pathOf(ENDPOINTS.staff.userEnable, { id }), { method: 'POST', schema: AccountSchema }),
  resetPassword: (id: string, method: 'TEMPORARY_PASSWORD' | 'EMAIL_CODE') =>
    request(pathOf(ENDPOINTS.staff.userResetPassword, { id }), { body: { method }, schema: ResetSchema }),
  setRoles: (id: string, roles: string[], primaryRole?: string) =>
    request(pathOf(ENDPOINTS.staff.userRoles, { id }), { method: 'PUT', body: { roles, primaryRole }, schema: RolesSetSchema }),
  setCompanies: (id: string, companies: string[]) =>
    request(pathOf(ENDPOINTS.staff.userCompanies, { id }), { method: 'PUT', body: { companies }, schema: CompaniesSetSchema }),

  // 0.2.0 part 8: employment. Leaving ends access (the account is disabled, every session ends); rejoining keeps it disabled
  /** Reads only: what would refuse a leaving now (a trip on the road, cash held) and what will need moving. */
  leavingCheck: (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.staff.userLeavingCheck, { id }), { signal, schema: LeavingCheckSchema }),
  /** `joinedOn` only when the check said joinedOnRequired. Answers the person, how many sessions ended and what to move. */
  leave: (id: string, body: { leftOn: string; reasonId: string; note?: string; joinedOn?: string }) =>
    request(pathOf(ENDPOINTS.staff.userLeave, { id }), { body, schema: LeftSchema }),
  /** A new period with the roles chosen again (old roles do not come back); the account stays disabled until enabled. */
  rejoin: (id: string, body: { joinedOn: string; roles: string[]; primaryRole?: string; note?: string }) =>
    request(pathOf(ENDPOINTS.staff.userRejoin, { id }), { body, schema: AccountSchema }),
  /** The first joining day of someone with none recorded (409 EMPLOYMENT_RECORDED once a period exists). */
  recordJoining: (id: string, body: { joinedOn: string; note?: string }) => request(pathOf(ENDPOINTS.staff.userEmployment, { id }), { body, schema: AccountSchema }),
  /** A mistake in a period put right; the leaving fields only on an ended period (400 PERIOD_OPEN). */
  correctPeriod: (id: string, periodId: string, body: PeriodChanges) =>
    request(pathOf(ENDPOINTS.staff.userEmploymentPeriod, { id, periodId }), { method: 'PATCH', body, schema: AccountSchema }),
};

/** PATCH /staff/users/:id: only what changed. */
export interface StaffChanges {
  fullName?: string;
  email?: string | null;
  phone?: string | null;
  employeeCode?: string | null;
  designationId?: string | null;
  contactViaUserId?: string | null;
  licenceNo?: string;
  licenceExpiry?: string;
}

/** PATCH /staff/users/:id/employment/:periodId: only what changed. */
export interface PeriodChanges {
  joinedOn?: string;
  joinNote?: string | null;
  leftOn?: string;
  leftReasonId?: string;
  leftNote?: string | null;
}

// ---------------------------------------------------------------- designations and leaving reasons (0.2.0 part 8)
// Two small managed lists of the same shape, behind admin:users:manage: paged on the server by name, searched there, each
// change made from the version the screen showed (409 VERSION_CONFLICT otherwise). A designation is a job title and never
// grants anything; a leaving reason is chosen when a leaving is recorded.

export const StaffListEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  version: z.number(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
});
export type StaffListEntry = z.infer<typeof StaffListEntrySchema>;

const StaffListPageSchema = z.object({ items: z.array(StaffListEntrySchema), pagination: PaginationSchema, nextCursor: z.string().nullish() });
export type StaffListPage = z.infer<typeof StaffListPageSchema>;

export type StaffListKind = 'designations' | 'leavingReasons';

export interface StaffListEntryQuery extends Query {
  search?: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'ALL';
  page?: number;
  limit?: number;
  cursor?: string;
}

const LIST_PATHS = {
  designations: { list: ENDPOINTS.staff.designations, one: ENDPOINTS.staff.designation, deactivate: ENDPOINTS.staff.designationDeactivate, reactivate: ENDPOINTS.staff.designationReactivate },
  leavingReasons: { list: ENDPOINTS.staff.leavingReasons, one: ENDPOINTS.staff.leavingReason, deactivate: ENDPOINTS.staff.leavingReasonDeactivate, reactivate: ENDPOINTS.staff.leavingReasonReactivate },
} as const;

const DeletedSchema = z.object({ id: z.string(), deleted: z.boolean() });

/** The calls of one managed list: designations or leaving reasons. */
export function staffListApi(kind: StaffListKind) {
  const p = LIST_PATHS[kind];
  return {
    list: (query: StaffListEntryQuery, signal?: AbortSignal) => request(p.list, { query, signal, schema: StaffListPageSchema }),
    get: (id: string, signal?: AbortSignal) => request(pathOf(p.one, { id }), { signal, schema: StaffListEntrySchema }),
    create: (name: string) => request(p.list, { body: { name }, schema: StaffListEntrySchema }),
    rename: (id: string, name: string, version: number) => request(pathOf(p.one, { id }), { method: 'PATCH', body: { name, version }, schema: StaffListEntrySchema }),
    deactivate: (id: string, version: number) => request(pathOf(p.deactivate, { id }), { body: { version }, schema: StaffListEntrySchema }),
    reactivate: (id: string, version: number) => request(pathOf(p.reactivate, { id }), { body: { version }, schema: StaffListEntrySchema }),
    /** Only one nothing uses (409 DESIGNATION_IN_USE / LEAVING_REASON_IN_USE: deactivate it instead). */
    remove: (id: string) => request(pathOf(p.one, { id }), { method: 'DELETE', schema: DeletedSchema }),
  };
}

// ---------------------------------------------------------------- roles and the permission catalogue

export const RoleSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  isSystemRole: z.boolean(),
  isCustom: z.boolean(),
  parentRoleId: z.string().nullish(),
  userCount: z.number().optional(),
  permissions: z.array(z.string()),
  // 0.1.0 (M5): whether the role is in use and, when not, since when, by whom and why; the active roles copied from it
  active: z.boolean(),
  deactivatedAt: z.string().nullish(),
  deactivatedBy: z.object({ id: z.string(), name: z.string().nullish() }).nullish(),
  deactivateReason: z.string().nullish(),
  cloneCount: z.number().nullish(),
});
export type Role = z.infer<typeof RoleSchema>;

// No `.default()` in these schemas: the client's request() types its answer from the schema, and a default makes the
// input and output types differ. Missing lists are filled in code instead.
const RoleDetailSchema = RoleSchema.extend({
  assignedUsers: z.array(z.object({ id: z.string(), username: z.string(), fullName: z.string() })).optional(),
});

const RolePageSchema = z.object({ items: z.array(RoleSchema), pagination: PaginationSchema });

const CatalogueItemSchema = z.object({
  code: z.string(),
  module: z.string(),
  name: z.string(),
  action: z.string(),
  description: z.string(),
  isSelected: z.boolean(),
  canGrant: z.boolean(),
});
export type CatalogueItem = z.infer<typeof CatalogueItemSchema>;

const CataloguePageSchema = z.object({
  items: z.array(CatalogueItemSchema),
  pagination: PaginationSchema,
  role: z
    .object({ id: z.string(), code: z.string(), name: z.string(), isSystemRole: z.boolean(), isCustom: z.boolean(), active: z.boolean(), hasWildcard: z.boolean(), editable: z.boolean() })
    .nullish(),
  selectedCodes: z.array(z.string()).optional(),
  unknownCodes: z.array(z.string()).optional(),
});
export type CataloguePage = Omit<z.infer<typeof CataloguePageSchema>, 'selectedCodes' | 'unknownCodes'> & { selectedCodes: string[]; unknownCodes: string[] };

const RoleSavedSchema = z.object({ roleId: z.string(), code: z.string().optional(), affectedUserCount: z.number().optional(), message: z.string().optional() });
const RoleCreatedSchema = RoleSchema.omit({ userCount: true, parentRoleId: true });
const RoleStatusSchema = RoleSchema.omit({ userCount: true, cloneCount: true });

export const rolesApi = {
  list: (query: { search?: string; isCustom?: boolean; includeInactive?: boolean; page?: number; limit?: number }, signal?: AbortSignal) =>
    request(ENDPOINTS.admin.roles, { query, signal, schema: RolePageSchema }),
  get: (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.admin.role, { id }), { signal, schema: RoleDetailSchema }),
  create: (body: { name: string; code?: string; description?: string; permissionCodes: string[] }) => request(ENDPOINTS.admin.roles, { body, schema: RoleCreatedSchema }),
  /** 0.1.0 (M5): the name only; the code, the permissions and who holds it stay. A role is never deleted, only deactivated. */
  rename: (id: string, name: string, reason: string) => request(pathOf(ENDPOINTS.admin.roleName, { id }), { method: 'PUT', body: { name, reason }, schema: RoleStatusSchema }),
  deactivate: (id: string, reason: string) => request(pathOf(ENDPOINTS.admin.roleDeactivate, { id }), { body: { reason }, schema: RoleStatusSchema }),
  reactivate: (id: string, reason: string) => request(pathOf(ENDPOINTS.admin.roleReactivate, { id }), { body: { reason }, schema: RoleStatusSchema }),
  /** Replaces the role's whole permission list. */
  setPermissions: (id: string, permissionCodes: string[]) =>
    request(pathOf(ENDPOINTS.admin.role, { id }), { method: 'PUT', body: { permissionCodes }, schema: RoleSavedSchema }),
  /** The whole catalogue, with what the caller may grant and, for a role, what it holds now. */
  async catalogue(roleId: string | undefined, signal?: AbortSignal): Promise<CataloguePage> {
    let first: z.infer<typeof CataloguePageSchema> | null = null;
    const items: CatalogueItem[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await request(ENDPOINTS.admin.permissions, { query: { roleId, page, limit: MAX_PAGE_SIZE }, signal, schema: CataloguePageSchema });
      first ??= res;
      items.push(...res.items);
      if (!res.pagination.hasNextPage) break;
    }
    return { ...first!, items, selectedCodes: first!.selectedCodes ?? [], unknownCodes: first!.unknownCodes ?? [] };
  },
};

// ---------------------------------------------------------------- the person's own sessions and password

export const SessionSchema = z.object({
  id: z.string(),
  deviceName: z.string().nullish(),
  deviceType: z.string().nullish(),
  browser: z.string().nullish(),
  os: z.string().nullish(),
  ipAddress: z.string().nullish(),
  isCurrentSession: z.boolean(),
  loginAt: z.string(),
  lastActivityAt: z.string().nullish(),
  refreshTokenExpiresAt: z.string().nullish(),
  status: z.string(),
});
export type SessionRow = z.infer<typeof SessionSchema>;

const SessionPageSchema = z.object({ items: z.array(SessionSchema), pagination: PaginationSchema.partial().optional(), nextCursor: z.string().nullish() });
const OkSchema = z.object({ message: z.string().optional() }).passthrough();
/** POST /auth/sessions/revoke-others: the 19 Nov 2026 update adds how many devices it signed out and says so ("Signed out 2 other devices."). */
const RevokedOthersSchema = z.object({ message: z.string().optional(), revokedCount: z.number().optional() }).passthrough();
export type RevokedOthers = z.infer<typeof RevokedOthersSchema>;

/**
 * Sessions an older service still calls ACTIVE after their sign-in period ran out (it cannot use them any more). Release
 * the 19 Nov 2026 update reads those as EXPIRED itself and filters by status on the server; this is only the fallback for an older one.
 */
export function stillSignedIn(rows: readonly SessionRow[], now: number): SessionRow[] {
  return rows.filter((s) => s.status === 'ACTIVE' && (s.isCurrentSession || !s.refreshTokenExpiresAt || Date.parse(s.refreshTokenExpiresAt) > now));
}

/** The devices signed in now, and how many there are in all (`total`, the server's count when it gave one). */
export interface ActiveSessions {
  items: SessionRow[];
  total: number;
}

/** The revoke-others success message: the server's own sentence when it gave one, else the plain words. */
export const revokedOthersMessage = (r: RevokedOthers) => r.message?.trim() || 'Every other device is signed out.';

export const accountApi = {
  /** Every session of the person, whatever its state. */
  sessions: (signal?: AbortSignal) => request(ENDPOINTS.auth.sessions, { query: { limit: MAX_PAGE_SIZE }, signal, schema: SessionPageSchema, company: null }),
  /**
   * The devices signed in now: GET /auth/sessions?status=ACTIVE (the 19 Nov 2026 update: a session past its sign-in period reads
   * EXPIRED and is left out by the server, which counts the rest). An older service refuses `status` (400): then every
   * session is read and the ones still signed in are kept here, as before.
   */
  async activeSessions(signal?: AbortSignal): Promise<ActiveSessions> {
    try {
      const r = await request(ENDPOINTS.auth.sessions, { query: { status: 'ACTIVE', limit: MAX_PAGE_SIZE }, signal, schema: SessionPageSchema, company: null });
      return { items: r.items, total: r.pagination?.totalItems ?? r.items.length };
    } catch (e) {
      if (!refusesParam(e, 'status')) throw e;
    }
    const all = await accountApi.sessions(signal);
    const items = stillSignedIn(all.items, Date.now());
    return { items, total: items.length };
  },
  revokeSession: (id: string) => request(pathOf(ENDPOINTS.auth.session, { id }), { method: 'DELETE', schema: OkSchema, company: null }),
  revokeOthers: () => request(ENDPOINTS.auth.revokeOtherSessions, { method: 'POST', schema: RevokedOthersSchema, company: null }),
  /**
   * Web 0.1.0: POST /auth/sessions/revoke-all ends every session of the person, this one too, and clears the cookies
   * (auth.service.ts revokeAllSessions): the screen then forgets the session and shows the sign-in page.
   */
  revokeAll: () => request(ENDPOINTS.screens010.revokeAllSessions, { method: 'POST', schema: RevokedOthersSchema, company: null, noRefresh: true }),
  /**
   * Web 0.1.0: POST /auth/remember-me/revoke-all forgets every remembered device (scope REMEMBER only): sessions stay signed
   * in, but no device signs in again by itself once its session ends. Answers how many were forgotten.
   */
  forgetRememberedDevices: () => request(ENDPOINTS.screens010.forgetRememberedDevices, { body: {}, schema: RevokedOthersSchema, company: null }),
  /** Ends every session of the person, this one too (the cookies are cleared): they sign in again. */
  changePassword: (currentPassword: string, newPassword: string) =>
    request(ENDPOINTS.auth.changePassword, { body: { currentPassword, newPassword }, schema: OkSchema, company: null, noRefresh: true }),
  /**
   * PATCH /auth/me/preferences (P9e, the person's own; choice-doc plans/DATES-AND-TIME.md section 12): the display time zone,
   * an IANA name, or null to follow the company's business zone. Answers the three zone fields as `/auth/me` gives them.
   */
  setDisplayTimeZone: (displayTimeZone: string | null) =>
    request(ENDPOINTS.auth.mePreferences, { method: 'PATCH', body: { displayTimeZone }, schema: TimeZonePreferenceSchema, company: null }),
};

// ---------------------------------------------------------------- the crew: names, duties, handovers and the crew board
// Read from auth-staff-service on 17 Nov 2026: staff.service.ts listUsers (eligibleFor), duty.service.ts (claimDuty, toView,
// listHandovers, listMyHandovers), crew-board.service.ts (board), and the staging traces of 12 Nov.

const DUTY_KINDS = ['ORDER_BILLING', 'PICK', 'LOAD_CHECK', 'TRIP'] as const;
export type DutyKindCode = (typeof DUTY_KINDS)[number];

/**
 * A request to move a duty. The service adds what the screens show: the document's number, both people's short names
 * and the duty's label. The decision fields are kept for a handover history view.
 */
const DutyHandoverSchema = z.object({
  id: z.string(),
  kind: z.enum(DUTY_KINDS),
  orderId: z.string().nullable(),
  tripId: z.string().nullable(),
  fromUserId: z.string(),
  toUserId: z.string(),
  reason: z.string(),
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'FORCED']),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  doc: z.string(),
  from: z.string(),
  to: z.string(),
  label: z.string(),
});
export type DutyHandover = z.infer<typeof DutyHandoverSchema>;

const MyHandoverSchema = DutyHandoverSchema.extend({ direction: z.enum(['INCOMING', 'OUTGOING']) });
export type MyHandover = z.infer<typeof MyHandoverSchema>;

export interface HandoverQuery extends Query {
  /** Pending only, or one other status. GET /staff/handovers/my reads pending when left out. */
  status?: DutyHandover['status'];
  kind?: DutyKindCode;
  orderId?: string;
  tripId?: string;
  limit?: number;
}

export interface HandoverBody {
  kind: DutyKindCode;
  /** The order, for a billing duty or a pick. */
  orderId?: string;
  /** The trip, for a load check or a driver. */
  tripId?: string;
  toUserId: string;
  /** Up to 500 characters. */
  reason: string;
}

const ClaimSchema = z.object({ kind: z.enum(['PICK', 'LOAD_CHECK']), id: z.string(), holder: z.string() });

const CREW_STAGES = ['WAITING_PICK', 'RECHECK', 'STAGING', 'LOADING', 'LOAD_CHECKED', 'RELEASED', 'ON_ROAD', 'DELIVERED'] as const;
export type CrewStageKey = (typeof CREW_STAGES)[number];
const nameText = z.string().nullish();

const CrewOrderSchema = z.object({
  id: z.string(),
  orderNo: z.string(),
  invoiceNo: nameText,
  stage: z.enum(CREW_STAGES),
  customer: z.string(),
  area: z.string(),
  phone: z.string(),
  /** How many lines; the lines themselves come on tap (crewApi.crewBoardOrderLines, 0.2.0 A5). */
  itemCount: z.number(),
  /** A pick changed a quantity on one of its lines (the board tints the order). */
  pickChanged: z.boolean(),
  urgent: z.boolean(),
  /** Null when the order names no date (staging, 12 Nov). */
  wantedBy: nameText,
  counterPickup: z.boolean(),
  picker: nameText,
  trip: z.object({ tripNumber: z.string(), stop: z.number().nullish(), vehicle: z.string(), driver: z.string() }).nullish(),
});
export type CrewOrderView = z.infer<typeof CrewOrderSchema>;

/** One line of a crew-board order: what goes on the truck, and what was ordered when the pick changed it. Never a price. */
const CrewLineSchema = z.object({
  id: z.string(),
  code: nameText,
  name: z.string(),
  qty: z.number(),
  /** Only when the pick changed it. */
  orderedQty: z.number().nullable(),
  uom: z.string(),
  precision: z.number(),
  godown: z.string(),
});
export type CrewLineView = z.infer<typeof CrewLineSchema>;
/** GET /staff/crew-board/orders/:id/lines: the order's lines (as many as an order holds; `truncated` past them). */
const CrewOrderLinesSchema = z.object({ orderId: z.string(), items: z.array(CrewLineSchema), truncated: z.boolean() });
export type CrewOrderLines = z.infer<typeof CrewOrderLinesSchema>;

const CrewTripSchema = z.object({
  id: z.string(),
  tripNumber: z.string(),
  stage: z.enum(CREW_STAGES),
  route: nameText,
  vehicle: z.string(),
  driver: z.string(),
  driverPhone: z.string(),
  // 0.2.0 part 8: a driver with no phone is reached on a colleague's (read live; phone '' when that colleague has none),
  // and the joining date drives the service badge
  driverContactVia: z.object({ name: z.string(), phone: z.string().nullish(), left: z.boolean() }).nullish(),
  driverJoinedOn: z.string().nullish(),
  stops: z.number(),
  delivered: z.number(),
  load: z.array(z.object({ itemId: z.string(), code: nameText, name: z.string(), qty: z.number(), uom: z.string(), precision: z.number(), orders: z.number() })),
});
export type CrewTripView = z.infer<typeof CrewTripSchema>;

/** Today's orders and trips by stage. It carries who, where and what, never money. */
const CrewBoardSchema = z.object({
  date: z.string(),
  stages: z.array(z.object({ key: z.enum(CREW_STAGES), label: z.string(), orders: z.array(CrewOrderSchema), trips: z.array(CrewTripSchema) })),
  /** More trips or orders are under way than the board holds. */
  truncated: z.boolean().optional(),
});
export type CrewBoardView = z.infer<typeof CrewBoardSchema>;

/** Every page of a staff list (the API pages by 100 at most). */
async function allStaff(query: Query, signal?: AbortSignal): Promise<StaffRow[]> {
  const out: StaffRow[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await request(ENDPOINTS.staff.users, { query: { ...query, page, limit: MAX_PAGE_SIZE, sortBy: 'name', sortOrder: 'asc' }, signal, schema: StaffPageSchema });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

const decision = (note?: string) => (note?.trim() ? { note: note.trim() } : {});

/** GET /staff/users?ids= (staff:crew_view): these people, those no longer active too (0.2.0 B2: the names beside a page of rows). */
export async function staffByIds(ids: readonly string[], signal?: AbortSignal): Promise<StaffRow[]> {
  if (ids.length === 0) return [];
  const res = await request(ENDPOINTS.staff.users, { query: { ids: ids.join(','), limit: MAX_PAGE_SIZE }, signal, schema: StaffPageSchema });
  return res.items;
}

/**
 * GET /staff/users?search=&inBook=true (staff:crew_view): one page of the active people of this book matching `search`, by name, for
 * a server-searched staff picker (0.2.0 B3); `holds` narrows to those whose roles grant a permission by name.
 */
export async function searchStaff(q: { search?: string; holds?: string; includeInactive?: boolean }, signal?: AbortSignal): Promise<{ rows: StaffRow[]; total: number; capped: boolean }> {
  const res = await request(ENDPOINTS.staff.users, {
    query: { search: q.search?.trim() || undefined, inBook: true, isActive: q.includeInactive ? undefined : true, holds: q.holds || undefined, limit: 50, sortBy: 'name', sortOrder: 'asc' },
    signal,
    schema: StaffPageSchema,
  });
  return { rows: res.items, total: res.pagination.totalItems, capped: res.pagination.totalCapped === true };
}

export const crewApi = {
  /** Who may take a duty over: active, in this book, holding the duty's permission by name; never the caller. */
  receivers: (kind: DutyKindCode, signal?: AbortSignal) => allStaff({ eligibleFor: kind }, signal),
  /** This book's handovers, newest first (one page). */
  handovers: (query: HandoverQuery, signal?: AbortSignal) => request(ENDPOINTS.staff.handovers, { query, signal, schema: z.object({ items: z.array(DutyHandoverSchema) }) }),
  /** The caller's handovers, pending unless a status is asked for, each INCOMING or OUTGOING. */
  myHandovers: (query: HandoverQuery, signal?: AbortSignal) => request(ENDPOINTS.staff.myHandovers, { query, signal, schema: z.object({ items: z.array(MyHandoverSchema) }) }),
  /** Ask a colleague to take a duty over; the caller stays responsible until they accept. */
  createHandover: (body: HandoverBody) => request(ENDPOINTS.staff.handovers, { body, schema: DutyHandoverSchema }),
  /** Only the named receiver; the duty moves on its document's own service. */
  acceptHandover: (id: string) => request(pathOf(ENDPOINTS.staff.handoverAccept, { id }), { method: 'POST', schema: DutyHandoverSchema }),
  declineHandover: (id: string, note?: string) => request(pathOf(ENDPOINTS.staff.handoverDecline, { id }), { body: decision(note), schema: DutyHandoverSchema }),
  /** staff:handover_force: apply a waiting handover without the receiver. */
  forceHandover: (id: string, note?: string) => request(pathOf(ENDPOINTS.staff.handoverForce, { id }), { body: decision(note), schema: DutyHandoverSchema }),
  /** A pick (the order's id) or a load check (the trip's id); the acting role must list the duty's permission itself. */
  claim: (kind: 'PICK' | 'LOAD_CHECK', id: string) => request(ENDPOINTS.staff.dutyClaim, { body: { kind, id }, schema: ClaimSchema }),
  crewBoard: (signal?: AbortSignal) => request(ENDPOINTS.staff.crewBoard, { signal, schema: CrewBoardSchema }),
  /** One order's lines, read when the board opens it (0.2.0 A5): the board itself carries the count. */
  crewBoardOrderLines: (orderId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.staff.crewBoardOrderLines, { id: orderId }), { signal, schema: CrewOrderLinesSchema }),
};
