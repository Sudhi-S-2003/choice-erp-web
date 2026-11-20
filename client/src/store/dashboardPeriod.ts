// The MD dashboard's chosen period (month to date, last month, ...), remembered in this browser between visits.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DashboardPeriod } from '../domain/dashboard';

interface DashboardPeriodState {
  period: DashboardPeriod;
  setPeriod: (period: DashboardPeriod) => void;
}

export const useDashboardPeriod = create<DashboardPeriodState>()(
  persist((set) => ({ period: 'MTD', setPeriod: (period) => set({ period }) }), { name: 'choice-erp-dashboard-period' }),
);
