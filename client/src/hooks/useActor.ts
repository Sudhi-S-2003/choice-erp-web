import { canAny, heldByName as nameHeld } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import { everyRoleCan, heldByName, heldCan, listsByName, rolePermissions } from '../services/roles';
import { useSession } from '../store/session';
import type { User } from '../types';
import { useUsers } from './useApi';

/**
 * The person signed in and the role they act as (C2) — the person is stamped on every write for traceability.
 * Checks ask for permissions (rule.md, section 1), always a set from data/demoAccess.ts, and pass when one is held:
 * `can` reads the acting role's permissions, as menus do; `heldCan` reads every role the person holds, as the demo's
 * backend gates do; `everyRoleCan` is for rules that one role of theirs rules out. The `ByName` pair is for one desk's
 * own work: the role must name the permission itself, and the supervisor's wildcard does not count.
 *
 * In the real app (its desks on practice data, plan section 9) the person and the permissions are the real session's:
 * the acting role's permissions answer every check, as the real backend reads only the acting role.
 */
export function useActor() {
  const { role, userId, real } = useSession();
  const { data: users = [] } = useUsers();
  const known = users.find((u) => u.id === (real?.id ?? userId));
  if (real) {
    // A real person the practice data does not know (staff added on staging) still gets a name on screen
    const user: User = known ?? { id: real.id, username: real.username, fullName: real.fullName, roles: [role], phone: '' };
    const held = real.permissions;
    const can = (anyOf: readonly Permission[]) => canAny(held, anyOf);
    const byName = (anyOf: readonly Permission[]) => anyOf.some((p) => nameHeld(held, p));
    return { role, user, id: real.id, can, heldCan: can, everyRoleCan: can, canByName: byName, heldByName: byName };
  }
  const user = known;
  const acting = rolePermissions(role);
  return {
    role,
    user,
    id: user?.id ?? '',
    can: (anyOf: readonly Permission[]) => canAny(acting, anyOf),
    heldCan: (anyOf: readonly Permission[]) => heldCan(user, anyOf),
    everyRoleCan: (anyOf: readonly Permission[]) => everyRoleCan(user, anyOf),
    canByName: (anyOf: readonly Permission[]) => listsByName(acting, anyOf),
    heldByName: (anyOf: readonly Permission[]) => heldByName(user, anyOf),
  };
}
