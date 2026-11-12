import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { canAny } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import type { DashboardPeriod } from '../services/dashboard';
import { rolePermissions, setActingRole } from '../services/roles';
import type { UserRole } from '../types';

// The persona bar's data (a demo-only tool that picks who to act as). Never an access check: what a person may open
// or do comes from the permissions of the role they act as (`useCan`).

/** Who each desk button opens as until another person is picked for it (the seeded personas). */
export const DESK_DEFAULT: Record<UserRole, string> = {
  BILLING: 'usr-anjali',
  INVENTORY: 'usr-manoj',
  SECURITY: 'usr-security',
  DRIVER: 'usr-suresh',
  ADMIN: 'usr-arun',
  MANAGEMENT: 'usr-mohan',
  PURCHASE: 'usr-divya',
};

/** The page each desk button lands on. The session keeps the one last chosen as `home`. */
export const ROLE_HOME: Record<UserRole, string> = {
  BILLING: '/billing/new',
  INVENTORY: '/inventory/queue',
  DRIVER: '/driver/run-sheet',
  ADMIN: '/admin/overrides',
  MANAGEMENT: '/management/dashboard',
  SECURITY: '/security/trips',
  PURCHASE: '/purchase/orders',
};

/** The demo's desks (each layout is one). */
export type DeskKey = 'billing' | 'purchase' | 'inventory' | 'security' | 'driver' | 'admin' | 'management';

/** The persona each desk belongs to: a desk's gate switches a person to it when they hold it (see `useDeskPersona`). */
export const DESK_PERSONA: Record<DeskKey, UserRole> = {
  billing: 'BILLING',
  purchase: 'PURCHASE',
  inventory: 'INVENTORY',
  security: 'SECURITY',
  driver: 'DRIVER',
  admin: 'ADMIN',
  management: 'MANAGEMENT',
};

/**
 * The real app's signed-in person, while its desks run on practice data (plan section 9). Set by real/DeskFrame.tsx,
 * never stored. When present, permissions come from here (the real session), not from the demo's role table.
 */
export interface RealPerson {
  id: string;
  username: string;
  fullName: string;
  /** The acting role's permissions, as the real session holds them. */
  permissions: ReadonlySet<string>;
}

interface SessionState {
  /** The real app's person, when the desks run inside it; null in the demo. */
  real: RealPerson | null;
  /** C2: the person signed in (the persona bar picks the person)… */
  userId: string;
  /** …and the role they act as (one of the roles they hold). Menus follow its permissions. */
  role: UserRole;
  /** Where `/` and unknown paths land: the page of the desk the persona bar last chose. */
  home: string;
  /** The person each desk button last acted as, so switching desks keeps a chosen colleague. */
  deskPerson: Partial<Record<UserRole, string>>;
  /** Period the management dashboard's lower sections cover. */
  dashboardPeriod: DashboardPeriod;
  /** Act as `userId` in `role`. */
  actAs: (userId: string, role: UserRole) => void;
  /** Switch the acting role, keeping the person (they must hold it). */
  setRole: (role: UserRole) => void;
  setDashboardPeriod: (p: DashboardPeriod) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      real: null,
      userId: DESK_DEFAULT.BILLING,
      role: 'BILLING',
      home: ROLE_HOME.BILLING,
      deskPerson: {},
      dashboardPeriod: 'MTD',
      actAs: (userId, role) => set((s) => ({ userId, role, home: ROLE_HOME[role], deskPerson: { ...s.deskPerson, [role]: userId } })),
      setRole: (role) => set((s) => ({ role, home: ROLE_HOME[role], deskPerson: { ...s.deskPerson, [role]: s.userId } })),
      setDashboardPeriod: (dashboardPeriod) => set({ dashboardPeriod }),
    }),
    // v2 (C2): the session holds a person plus an acting role instead of a role and a driver.
    {
      name: 'choice-erp-session-v2',
      // 1: the session keeps its home page. Before, it was always the acting role's desk page, so that is what it becomes.
      version: 1,
      // The real person is never stored: it comes from the real session each time
      partialize: ({ real: _real, ...kept }) => kept,
      migrate: (persisted, version) => {
        const s = persisted as Partial<SessionState>;
        return (version < 1 ? { ...s, home: ROLE_HOME[s.role as UserRole] } : s) as SessionState;
      },
    },
  ),
);

// The acting role travels with every API call, as a request header would once the backend lands.
setActingRole(useSession.getState().role);
useSession.subscribe((s) => setActingRole(s.role));

/** The acting role's permissions: the real session's in the real app, else the demo seed data's for the acting role. */
export const usePermissions = () => useSession((s) => s.real?.permissions ?? rolePermissions(s.role));

/**
 * The demo's `useCan`, with the same wildcard rule as real mode's (`can`/`canAny` from auth/can.ts): it passes when the
 * acting role holds one of the set. `const allowed = useCan(); allowed(DEMO_ACCESS.billingDesk)`.
 */
export function useCan() {
  const held = usePermissions();
  return (anyOf: readonly Permission[]) => canAny(held, anyOf);
}
