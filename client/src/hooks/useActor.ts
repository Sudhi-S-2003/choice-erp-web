import { useMemo } from 'react';
import { allows as rulePasses, canAny, heldByName as nameHeld } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import { useSession } from '../auth/session';
import type { User } from '../types';
import { useTimeZones } from './useTimeZones';

/**
 * The person signed in and the role they act as (C2): the person is stamped on every write for traceability. Everything
 * comes from the real session (GET /auth/me): the acting role's permissions answer every check, as the backend reads only
 * the acting role.
 *
 * Checks ask for permissions (rule.md, section 1), always a set from auth/deskAccess.ts, and pass when one is held:
 * - `can` / `heldCan` / `everyRoleCan`: any one of the set is held (the supervisor's `*` holds them all);
 * - `allows`: the same with the access map's rule semantics (an empty rule is anyone signed in), for the desks' menus;
 * - `canByName` / `heldByName`: for one desk's own work (separation of duties): the role must name the permission itself,
 *   and the supervisor's wildcard does not count.
 * The three names for "any one is held" stay because screens were written against them; they answer the same.
 *
 * `role` is the acting role's code, used only as part of a cache key; `roleName` is its name, for display. Never compare
 * either, never branch on them.
 */
export function useActor() {
  const me = useSession((s) => s.me);
  const held = useSession((s) => s.permissions);
  const zones = useTimeZones();
  return useMemo(() => {
    const role = me?.actingRole ?? '';
    const user: User | undefined = me ? { id: me.id, username: me.username, fullName: me.fullName, roles: [], phone: me.phone ?? '' } : undefined;
    const can = (anyOf: readonly Permission[]) => canAny(held, anyOf);
    const byName = (anyOf: readonly Permission[]) => anyOf.some((p) => nameHeld(held, p));
    return {
      // The acting role's name, for display only: no screen may decide anything by role, so the raw code is not handed out
      roleName: me?.roles.find((r) => r.code === me.actingRole)?.name ?? role,
      user,
      id: me?.id ?? '',
      can,
      allows: (rule: readonly Permission[]) => rulePasses(held, rule),
      heldCan: can,
      everyRoleCan: can,
      canByName: byName,
      heldByName: byName,
      // P9: the company's business zone (decides the day) and the person's display zone (shows the times); hooks/useTimeZones.ts
      businessTimeZone: zones.businessZone,
      displayTimeZone: zones.displayZone,
      /** The person chose a display zone (false: it follows the company's). */
      displayTimeZoneSet: !zones.followsCompany,
    };
  }, [me, held, zones]);
}
