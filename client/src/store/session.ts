import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UserRole } from '../types';

interface SessionState {
  role: UserRole;
  /** Which seeded driver the Driver persona is acting as. */
  driverId: string;
  setRole: (role: UserRole) => void;
  setDriver: (id: string) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      role: 'BILLING',
      driverId: 'usr-suresh',
      setRole: (role) => set({ role }),
      setDriver: (driverId) => set({ driverId }),
    }),
    { name: 'choice-erp-session' },
  ),
);

export const ROLE_HOME: Record<UserRole, string> = {
  BILLING: '/billing/new',
  INVENTORY: '/inventory/queue',
  DRIVER: '/driver/run-sheet',
  ADMIN: '/admin/overrides',
};
