// C2: several roles per person. The persona bar picks the person and the role they act as; the app
// passes that acting role to the API the way a real client would send a request header
// (`setActingRole`). Role gates check the roles a person HOLDS (`requireRole`), and every audit
// entry records the role the person acted as: the role the gate accepted them under, else the acting
// role if they hold it, else their primary role.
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

/** Supervisor and MD keep their access to every screen (PRD §1). */
export const seesEverything = (user: Pick<User, 'roles'> | null | undefined) => holds(user, 'ADMIN') || holds(user, 'MANAGEMENT');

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
 * Throws 403 unless the person holds one of `roles`; returns the user. The audit entries of the same
 * write record the role the gate let them through as (their acting role when it is one of `roles`).
 */
export function requireRole(db: Database, actorId: string, roles: UserRole[], message: string): User {
  const user = db.users.find((u) => u.id === actorId);
  const held = roles.filter((r) => holds(user, r));
  if (!user || !held.length) throw forbidden(message);
  gateRole = { userId: user.id, role: actingRole && held.includes(actingRole) ? actingRole : held[0] };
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
