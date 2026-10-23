// C2: Staff & roles (supervisor). Each person holds one or more roles; at least one is required. The
// MD's MANAGEMENT role is fixed: nobody grants it to or removes it from anyone here. A supervisor
// cannot take their own supervisor role away (so the screen can never lock everyone out).
import { getDb, transact } from './db';
import { badRequest, forbidden, notFound } from './errors';
import { audit } from './orders';
import { ROLE_LABEL, ROLE_ORDER, holds, requireRole } from './roles';
import { parse, userRolesSchema } from './schemas';

/** GET /api/staff */
export const listStaff = () => getDb().users;

/** PUT /api/staff/:id/roles */
export function setUserRoles(userId: string, input: unknown, actorId: string) {
  const body = parse(userRolesSchema, input);
  return transact((db) => {
    requireRole(db, actorId, ['ADMIN'], 'Only the supervisor can change who holds which role.');
    const user = db.users.find((u) => u.id === userId);
    if (!user) throw notFound(`User ${userId}`);
    const roles = ROLE_ORDER.filter((r) => body.roles.includes(r));
    // Keep the person's primary role first when they still hold it.
    const next = roles.includes(user.roles[0]) ? [user.roles[0], ...roles.filter((r) => r !== user.roles[0])] : roles;
    if (holds(user, 'MANAGEMENT') !== next.includes('MANAGEMENT')) throw forbidden("The MD's Management role cannot be granted or removed here.");
    if (userId === actorId && !next.includes('ADMIN')) throw badRequest('OWN_ADMIN', 'You cannot remove your own supervisor role.');
    const label = (rs: typeof next) => rs.map((r) => ROLE_LABEL[r]).join(', ');
    if (next.length === user.roles.length && next.every((r) => user.roles.includes(r))) return user;
    const before = user.roles;
    user.roles = next;
    audit(db, actorId, null, 'ROLES_CHANGED', `${user.fullName.split(' (')[0]}: ${label(before)} → ${label(next)}`);
    return user;
  });
}
