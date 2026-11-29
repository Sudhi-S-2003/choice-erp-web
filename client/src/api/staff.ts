// The staff, roles and own-account routes Stage 3 uses, with the shapes of their real answers (read from auth-staff-service's
// code, 11 Nov 2026: staff.controller.ts, staff.dto.ts, staff-accounts.service.ts, staff.service.ts, auth.controller.ts).
// The schemas name only what the screens read; anything else in an answer is dropped.
import { z } from 'zod';
import { request, type Query } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { TimeZonePreferenceSchema } from './auth';
import { refusesParam } from './errors';

const RoleRef = z.object({ id: z.string(), code: z.string(), name: z.string() });
const PersonRef = z.object({ id: z.string(), name: z.string() }).nullish();

export const PaginationSchema = z.object({
  page: z.number(),
  limit: z.number(),
  totalItems: z.number(),
  totalPages: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});
export type Pagination = z.infer<typeof PaginationSchema>;

/** The most a list returns per page (the API's own limit). */
export const MAX_PAGE_SIZE = 100;

// ---------------------------------------------------------------- staff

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
});
export type StaffRow = z.infer<typeof StaffRowSchema>;

const StaffPageSchema = z.object({ items: z.array(StaffRowSchema), pagination: PaginationSchema });

export const AccountSchema = z.object({
  id: z.string(),
  username: z.string(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string().nullish(),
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

const RolesSetSchema = z.object({ userId: z.string(), primaryRoleId: z.string(), roles: z.array(RoleRef) });
const CompaniesSetSchema = z.object({ userId: z.string(), companies: z.array(z.string()) });

export interface StaffListQuery extends Query {
  search?: string;
  roleId?: string;
  isActive?: boolean;
  sortBy?: 'name' | 'code' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface NewStaff {
  username: string;
  fullName: string;
  email: string;
  /** Left out when empty: an empty string is refused on create. */
  phone?: string;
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
  /** An empty phone, licence number or licence day clears it here (unlike create). */
  update: (id: string, body: { fullName?: string; email?: string; phone?: string; licenceNo?: string; licenceExpiry?: string }) =>
    request(pathOf(ENDPOINTS.staff.user, { id }), { method: 'PATCH', body, schema: AccountSchema }),
  disable: (id: string, reason: string) => request(pathOf(ENDPOINTS.staff.userDisable, { id }), { body: { reason }, schema: DisabledSchema }),
  enable: (id: string) => request(pathOf(ENDPOINTS.staff.userEnable, { id }), { method: 'POST', schema: AccountSchema }),
  resetPassword: (id: string, method: 'TEMPORARY_PASSWORD' | 'EMAIL_CODE') =>
    request(pathOf(ENDPOINTS.staff.userResetPassword, { id }), { body: { method }, schema: ResetSchema }),
  setRoles: (id: string, roles: string[], primaryRole?: string) =>
    request(pathOf(ENDPOINTS.staff.userRoles, { id }), { method: 'PUT', body: { roles, primaryRole }, schema: RolesSetSchema }),
  setCompanies: (id: string, companies: string[]) =>
    request(pathOf(ENDPOINTS.staff.userCompanies, { id }), { method: 'PUT', body: { companies }, schema: CompaniesSetSchema }),
};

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
  itemCount: z.number(),
  lines: z.array(
    z.object({
      id: z.string(),
      code: nameText,
      name: z.string(),
      qty: z.number(),
      /** Only when the pick changed it. */
      orderedQty: z.number().nullable(),
      uom: z.string(),
      precision: z.number(),
      godown: z.string(),
    }),
  ),
  urgent: z.boolean(),
  /** Null when the order names no date (staging, 12 Nov). */
  wantedBy: nameText,
  counterPickup: z.boolean(),
  picker: nameText,
  trip: z.object({ tripNumber: z.string(), stop: z.number().nullish(), vehicle: z.string(), driver: z.string() }).nullish(),
});
export type CrewOrderView = z.infer<typeof CrewOrderSchema>;

const CrewTripSchema = z.object({
  id: z.string(),
  tripNumber: z.string(),
  stage: z.enum(CREW_STAGES),
  route: nameText,
  vehicle: z.string(),
  driver: z.string(),
  driverPhone: z.string(),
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

/**
 * The people of one `holds` read per code, each once, in name order: someone holding any of the codes may do the work.
 * null when any read was refused by an older service (crewApi.holding), so the picker falls back as a whole.
 */
export function mergeHolders(lists: readonly (StaffRow[] | null)[]): StaffRow[] | null {
  if (lists.some((l) => l === null)) return null;
  const byId = new Map<string, StaffRow>();
  for (const l of lists) for (const r of l ?? []) if (!byId.has(r.id)) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
}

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

export const crewApi = {
  /** Everyone on the staff, active first, then those no longer active (their names stay on old documents). */
  async everyone(signal?: AbortSignal): Promise<StaffRow[]> {
    // Both asked at once (they were one after the other, a round trip apart); the order stays active first
    const [active, gone] = await Promise.all([allStaff({ isActive: true }, signal), allStaff({ isActive: false }, signal)]);
    return [...active, ...gone];
  },
  /** Who may take a duty over: active, in this book, holding the duty's permission by name; never the caller. */
  receivers: (kind: DutyKindCode, signal?: AbortSignal) => allStaff({ eligibleFor: kind }, signal),
  /**
   * Who may be given work checked by name (GET /staff/users?holds=, the 19 Nov 2026 update): active people of this book whose roles
   * grant `code` itself (the wildcard does not count). null when the service is older and does not know `holds` yet.
   */
  async holding(code: string, signal?: AbortSignal): Promise<StaffRow[] | null> {
    try {
      return await allStaff({ isActive: true, holds: code }, signal);
    } catch (e) {
      if (refusesParam(e, 'holds')) return null;
      throw e;
    }
  },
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
};
