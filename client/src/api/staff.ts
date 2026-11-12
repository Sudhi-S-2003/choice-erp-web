// The staff, roles and own-account routes Stage 3 uses, with the shapes of their real answers (read from auth-staff-service's
// code, 11 Nov 2026: staff.controller.ts, staff.dto.ts, staff-accounts.service.ts, staff.service.ts, auth.controller.ts).
// The schemas name only what the screens read; anything else in an answer is dropped.
import { z } from 'zod';
import { request, type Query } from './client';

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
  sendInvite?: boolean;
}

export const staffApi = {
  list: (query: StaffListQuery, signal?: AbortSignal) => request('/staff/users', { query, signal, schema: StaffPageSchema }),
  get: (id: string, signal?: AbortSignal) => request(`/staff/users/${encodeURIComponent(id)}`, { signal, schema: AccountSchema }),
  create: (body: NewStaff) => request('/staff/users', { body, schema: CreatedSchema }),
  /** An empty phone clears it here (unlike create). */
  update: (id: string, body: { fullName?: string; email?: string; phone?: string }) =>
    request(`/staff/users/${encodeURIComponent(id)}`, { method: 'PATCH', body, schema: AccountSchema }),
  disable: (id: string, reason: string) => request(`/staff/users/${encodeURIComponent(id)}/disable`, { body: { reason }, schema: DisabledSchema }),
  enable: (id: string) => request(`/staff/users/${encodeURIComponent(id)}/enable`, { method: 'POST', schema: AccountSchema }),
  resetPassword: (id: string, method: 'TEMPORARY_PASSWORD' | 'EMAIL_CODE') =>
    request(`/staff/users/${encodeURIComponent(id)}/reset-password`, { body: { method }, schema: ResetSchema }),
  setRoles: (id: string, roles: string[], primaryRole?: string) =>
    request(`/staff/users/${encodeURIComponent(id)}/roles`, { method: 'PUT', body: { roles, primaryRole }, schema: RolesSetSchema }),
  setCompanies: (id: string, companies: string[]) =>
    request(`/staff/users/${encodeURIComponent(id)}/companies`, { method: 'PUT', body: { companies }, schema: CompaniesSetSchema }),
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
});
export type Role = z.infer<typeof RoleSchema>;

// No `.default()` in these schemas: the client's request() types its answer from the schema, and a default makes the
// input and output types differ. Missing lists are filled in code instead.
const RoleDetailSchema = RoleSchema.extend({
  assignedUsers: z.array(z.object({ id: z.string(), username: z.string(), fullName: z.string() })).optional(),
});
export type RoleDetail = z.infer<typeof RoleDetailSchema>;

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
    .object({ id: z.string(), code: z.string(), name: z.string(), isSystemRole: z.boolean(), isCustom: z.boolean(), hasWildcard: z.boolean(), editable: z.boolean() })
    .nullish(),
  selectedCodes: z.array(z.string()).optional(),
  unknownCodes: z.array(z.string()).optional(),
});
export type CataloguePage = Omit<z.infer<typeof CataloguePageSchema>, 'selectedCodes' | 'unknownCodes'> & { selectedCodes: string[]; unknownCodes: string[] };

const RoleSavedSchema = z.object({ roleId: z.string(), code: z.string().optional(), affectedUserCount: z.number().optional(), message: z.string().optional() });
const RoleCreatedSchema = RoleSchema.omit({ userCount: true, parentRoleId: true });

export const rolesApi = {
  list: (query: { search?: string; isCustom?: boolean; page?: number; limit?: number }, signal?: AbortSignal) =>
    request('/admin/roles', { query, signal, schema: RolePageSchema }),
  /** Every role, for pickers (the API pages by 100 at most). */
  async all(signal?: AbortSignal): Promise<Role[]> {
    const out: Role[] = [];
    for (let page = 1; page <= 50; page++) {
      const res = await rolesApi.list({ page, limit: MAX_PAGE_SIZE }, signal);
      out.push(...res.items);
      if (!res.pagination.hasNextPage) break;
    }
    return out;
  },
  get: (id: string, signal?: AbortSignal) => request(`/admin/roles/${encodeURIComponent(id)}`, { signal, schema: RoleDetailSchema }),
  create: (body: { name: string; code?: string; description?: string; permissionCodes: string[] }) => request('/admin/roles', { body, schema: RoleCreatedSchema }),
  /** Replaces the role's whole permission list. There is no route to rename, deactivate or delete a role. */
  setPermissions: (id: string, permissionCodes: string[]) =>
    request(`/admin/roles/${encodeURIComponent(id)}`, { method: 'PUT', body: { permissionCodes }, schema: RoleSavedSchema }),
  /** The whole catalogue, with what the caller may grant and, for a role, what it holds now. */
  async catalogue(roleId: string | undefined, signal?: AbortSignal): Promise<CataloguePage> {
    let first: z.infer<typeof CataloguePageSchema> | null = null;
    const items: CatalogueItem[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await request('/admin/permissions', { query: { roleId, page, limit: MAX_PAGE_SIZE }, signal, schema: CataloguePageSchema });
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

export const accountApi = {
  /** Every session of the person, whatever its state: the screen keeps the active ones. */
  sessions: (signal?: AbortSignal) => request('/auth/sessions', { query: { limit: MAX_PAGE_SIZE }, signal, schema: SessionPageSchema, company: null }),
  revokeSession: (id: string) => request(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', schema: OkSchema, company: null }),
  revokeOthers: () => request('/auth/sessions/revoke-others', { method: 'POST', schema: OkSchema, company: null }),
  /** Ends every session of the person, this one too (the cookies are cleared): they sign in again. */
  changePassword: (currentPassword: string, newPassword: string) =>
    request('/auth/change-password', { body: { currentPassword, newPassword }, schema: OkSchema, company: null, noRefresh: true }),
};
