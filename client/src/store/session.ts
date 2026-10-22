import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DashboardPeriod } from '../services/dashboard';
import type { UserRole } from '../types';

interface SessionState {
  role: UserRole;
  /** Which seeded driver the Driver persona is acting as. */
  driverId: string;
  /** Period the management dashboard's lower sections cover. */
  dashboardPeriod: DashboardPeriod;
  setRole: (role: UserRole) => void;
  setDriver: (id: string) => void;
  setDashboardPeriod: (p: DashboardPeriod) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      role: 'BILLING',
      driverId: 'usr-suresh',
      dashboardPeriod: 'MTD',
      setRole: (role) => set({ role }),
      setDriver: (driverId) => set({ driverId }),
      setDashboardPeriod: (dashboardPeriod) => set({ dashboardPeriod }),
    }),
    { name: 'choice-erp-session' },
  ),
);

export const ROLE_HOME: Record<UserRole, string> = {
  BILLING: '/billing/new',
  INVENTORY: '/inventory/queue',
  DRIVER: '/driver/run-sheet',
  ADMIN: '/admin/overrides',
  MANAGEMENT: '/management/dashboard',
  SECURITY: '/security/trips',
};
