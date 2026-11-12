// C2: several roles per person. The persona bar picks the person and the role they act as; the app
// passes that acting role to the API the way a real client would send a request header
// (`setActingRole`). Gates check the permissions of the roles a person HOLDS (`requirePermission`,
// or `requireByName` for one desk's own work, where the supervisor's wildcard does not count),
// and every audit entry records the role the person acted as: the role the gate accepted them under,
// else the acting role if they hold it, else their primary role.
// Permissions inside, roles outside (rule.md, section 1): a role is a label for a group of permissions.
// The demo has no roles table, so each role's permissions come from the backend's standard roles as
// seed data (data/demoRolePermissions.generated.ts). Checks ask for permissions, never a role name,
// and every set they ask for is in data/demoAccess.ts.
import { canAny, heldByName as namedIn } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import { DEMO_ROLE_PERMISSIONS, type DemoRolePermission } from '../data/demoRolePermissions.generated';
import type { Database, User, UserRole } from '../types';
import { forbidden } from './errors';

export const ROLE_LABEL: Record<UserRole, string> = {
  BILLING: 'Billing',
  INVENTORY: 'Godown',
  SECURITY: 'Security',
  DRIVER: 'Driver',
  ADMIN: 'Supervisor',
  MANAGEMENT: 'MD',
  PURCHASE: 'Purchase',
};

/** Display order everywhere roles are listed. */
export const ROLE_ORDER: UserRole[] = ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN', 'MANAGEMENT'];

export const holds = (user: Pick<User, 'roles'> | null | undefined, role: UserRole) => !!user && user.roles.includes(role);
export const primaryRole = (user: Pick<User, 'roles'>): UserRole => user.roles[0];

// What each role holds. Typed against the demo's roles, so a role missing from the seed does not compile.
const ROLE_PERMISSIONS: Readonly<Record<UserRole, readonly DemoRolePermission[]>> = DEMO_ROLE_PERMISSIONS;
const roleSets = new Map<UserRole, ReadonlySet<string>>();

/** A role's permissions as a Set (the supervisor's is `*`). The same Set every time, so a component can select it. */
export function rolePermissions(role: UserRole): ReadonlySet<string> {
  let set = roleSets.get(role);
  if (!set) {
    set = new Set(ROLE_PERMISSIONS[role] ?? []);
    roleSets.set(role, set);
  }
  return set;
}

/** One of the roles the person holds gives one of `codes`. The demo's gates check this, so a second role counts too. */
export const heldCan = (user: Pick<User, 'roles'> | null | undefined, codes: readonly Permission[]) => !!user && user.roles.some((r) => canAny(rolePermissions(r), codes));

/**
 * Every role the person holds gives one of `codes`. For rules that keep a whole person out because of one of their roles:
 * Divya holds Purchase, but her Billing role keeps her off the collector list.
 */
export const everyRoleCan = (user: Pick<User, 'roles'> | null | undefined, codes: readonly Permission[]) => (user?.roles ?? []).every((r) => canAny(rolePermissions(r), codes));

/**
 * The role's own list names one of `codes`: the wildcard does NOT count (auth/can.ts `heldByName`). The backend's rule for
 * one desk's own work (separation of duties), so the supervisor, who holds only `*`, is kept out. The sets are
 * data/demoAccess.ts `DEMO_BY_NAME`.
 */
export const listsByName = (held: ReadonlySet<string>, codes: readonly Permission[]) => codes.some((c) => namedIn(held, c));

/** One of the roles the person holds names one of `codes` itself (the wildcard does not count). */
export const heldByName = (user: Pick<User, 'roles'> | null | undefined, codes: readonly Permission[]) => !!user && user.roles.some((r) => listsByName(rolePermissions(r), codes));

let actingRole: UserRole | null = null;
let gateRole: { userId: string; role: UserRole } | null = null;

/** The role the signed-in person acts as (the app's persona bar); null in tests unless they set it. */
export function setActingRole(role: UserRole | null) {
  actingRole = role;
}

/** A3: the role the signed-in person acts as (null in tests unless set). */
export const currentActingRole = () => actingRole;

/** Called by `transact` at the start of every write, so a gate's role never leaks into the next request. */
export function resetGateRole() {
  gateRole = null;
}

/**
 * Throws 403 unless one of the roles the person holds gives one of `codes`; returns the user. The audit
 * entries of the same write record the role the gate let them through as: their acting role when it
 * gives the permission, else the first of their roles that does.
 */
export function requirePermission(db: Database, actorId: string, codes: readonly Permission[], message: string): User {
  return gate(db, actorId, (r) => canAny(rolePermissions(r), codes), message);
}

/**
 * The same for one desk's own work: one of the roles the person holds must name one of `codes` itself, the wildcard not
 * counting (`listsByName`), so the supervisor is kept out as the backend keeps them out.
 */
export function requireByName(db: Database, actorId: string, codes: readonly Permission[], message: string): User {
  return gate(db, actorId, (r) => listsByName(rolePermissions(r), codes), message);
}

function gate(db: Database, actorId: string, grants: (role: UserRole) => boolean, message: string): User {
  const user = db.users.find((u) => u.id === actorId);
  const granting = user ? user.roles.filter(grants) : [];
  if (!user || !granting.length) throw forbidden(message);
  gateRole = { userId: user.id, role: actingRole && granting.includes(actingRole) ? actingRole : granting[0] };
  return user;
}

/** The role an audit entry records for this person. */
export function auditRole(db: Database, userId: string): UserRole | undefined {
  const user = db.users.find((u) => u.id === userId);
  if (!user) return undefined;
  if (gateRole?.userId === userId) return gateRole.role;
  if (actingRole && holds(user, actingRole)) return actingRole;
  return primaryRole(user);
}
