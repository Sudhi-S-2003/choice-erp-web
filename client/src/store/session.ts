import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DashboardPeriod } from '../services/dashboard';
import { setActingRole } from '../services/roles';
import type { UserRole } from '../types';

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

interface SessionState {
  /** C2: the person signed in (the persona bar picks the person)… */
  userId: string;
  /** …and the role they act as (one of the roles they hold). Menus and the home screen follow it. */
  role: UserRole;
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
      userId: DESK_DEFAULT.BILLING,
      role: 'BILLING',
      deskPerson: {},
      dashboardPeriod: 'MTD',
      actAs: (userId, role) => set((s) => ({ userId, role, deskPerson: { ...s.deskPerson, [role]: userId } })),
      setRole: (role) => set((s) => ({ role, deskPerson: { ...s.deskPerson, [role]: s.userId } })),
      setDashboardPeriod: (dashboardPeriod) => set({ dashboardPeriod }),
    }),
    // v2 (C2): the session holds a person plus an acting role instead of a role and a driver.
    { name: 'choice-erp-session-v2' },
  ),
);

// The acting role travels with every API call, as a request header would once the backend lands.
setActingRole(useSession.getState().role);
useSession.subscribe((s) => setActingRole(s.role));

export const ROLE_HOME: Record<UserRole, string> = {
  BILLING: '/billing/new',
  INVENTORY: '/inventory/queue',
  DRIVER: '/driver/run-sheet',
  ADMIN: '/admin/overrides',
  MANAGEMENT: '/management/dashboard',
  SECURITY: '/security/trips',
  PURCHASE: '/purchase/orders',
};
