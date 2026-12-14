// The vehicle master on the live API: the Vehicles list and page (modules/admin/Vehicles.tsx, VehiclePage.tsx). Reads go
// through useSourced (asked only with the route's permission, keyed under LIVE so a write refreshes them); writes call the
// service and refresh the live answers that show vehicles (liveCache.ts: the lists, the board, dispatch and transfers).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CorrectStayBody, ExpiringPaper, MaintenanceStay, PaperBody, PaperKind, VehicleActiveFilter, VehicleBody, VehicleDetail, VehicleHistoryEntry, VehicleHistoryFilters, VehiclePaper, VehicleRow } from '../api/vehicles';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';
import { totalOf } from '../api/paging';

const loadVehicles = () => import('../api/vehicles');
const limitOf = (n: number) => Math.min(Math.max(1, n), 100);

/** GET /fleet/vehicles: one page, searched on the server. */
export const useVehiclePage = (q: { page: number; limit: number; search: string; active: VehicleActiveFilter; status?: string }) =>
  useSourced<PageOf<VehicleRow>, { items: VehicleRow[]; total: number; capped?: boolean }>({
    route: 'GET /fleet/vehicles',
    key: ['vehicles-page', q.active, q.status ?? '', q.search.trim(), q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listVehicles({ ...q, limit: limitOf(q.limit) }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    adapt: (r) => ({ rows: r.items, total: r.total, capped: r.capped }),
    keepPrevious: true,
  });

export const useVehicle = (id: string | undefined) =>
  useSourced<VehicleDetail, VehicleDetail>({
    route: 'GET /fleet/vehicles/:id',
    key: ['vehicle', id],
    live: (b, signal) => b.getVehicle(id!, signal),
    adapt: (v) => v,
    enabled: !!id,
  });

export const useVehiclePapers = (id: string | undefined) =>
  useSourced<VehiclePaper[], { items: VehiclePaper[] }>({
    route: 'GET /fleet/vehicles/:id/documents',
    key: ['vehicle-papers', id],
    live: (b, signal) => b.listVehiclePapers(id!, signal),
    adapt: (r) => r.items,
    enabled: !!id,
  });

export const useVehicleMaintenance = (id: string | undefined, page: number, limit: number, began: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<PageOf<MaintenanceStay>, { items: MaintenanceStay[]; total: number; capped?: boolean }>({
    route: 'GET /fleet/vehicles/:id/maintenance',
    key: ['vehicle-maintenance', id, began.from, began.to, page, limit],
    live: async (b, signal) => {
      const r = await b.listMaintenance(id!, { page, limit: limitOf(limit), from: began.from, to: began.to }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    adapt: (r) => ({ rows: r.items, total: r.total, capped: r.capped }),
    enabled: !!id,
    keepPrevious: true,
  });

/** Papers in force running out within `withinDays` (and those run out), across the vehicles in service. */
export const useExpiringPapers = (page: number, limit: number, withinDays = 30) =>
  useSourced<PageOf<ExpiringPaper>, { items: ExpiringPaper[]; total: number; capped?: boolean }>({
    route: 'GET /fleet/documents/expiring',
    key: ['expiring-papers', withinDays, page, limit],
    live: async (b, signal) => {
      const r = await b.listExpiringPapers({ page, limit: limitOf(limit), withinDays }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    adapt: (r) => ({ rows: r.items, total: r.total, capped: r.capped }),
    keepPrevious: true,
  });

/** The vehicle writes. Each refreshes the live answers that show vehicles: the list, the page, the board, dispatch, transfers. */
export function useVehicleActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const refresh = () => void invalidateLive(qc, 'vehicles');
    const write = async <T>(run: (v: Awaited<ReturnType<typeof loadVehicles>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadVehicles());
      refresh();
      return result;
    };
    return {
      create: (body: VehicleBody & { yardId: string }) => write((v) => v.createVehicle(body)),
      update: (id: string, body: VehicleBody & { odometerReason?: string }) => write((v) => v.updateVehicle(id, body)),
      retire: (id: string, reason: string) => write((v) => v.retireVehicle(id, reason)),
      reinstate: (id: string, reason: string) => write((v) => v.reinstateVehicle(id, reason)),
      startMaintenance: (id: string, body: { reason: string; expectedBackOn?: string; workshop?: string }) => write((v) => v.startMaintenance(id, body)),
      endMaintenance: (id: string, body: { odometer: number; cost?: number; workshop?: string; note?: string }) => write((v) => v.endMaintenance(id, body)),
      correctMaintenance: (id: string, stayId: string, body: CorrectStayBody) => write((v) => v.correctMaintenance(id, stayId, body)),
      cancelMaintenance: (id: string, stayId: string, reason: string) => write((v) => v.cancelMaintenance(id, stayId, reason)),
      addPaper: (id: string, body: PaperBody & { kind: PaperKind }) => write((v) => v.addVehiclePaper(id, body)),
      updatePaper: (id: string, documentId: string, body: PaperBody) => write((v) => v.updateVehiclePaper(id, documentId, body)),
      removePaper: (id: string, documentId: string, reason: string) => write((v) => v.removeVehiclePaper(id, documentId, reason)),
    };
  }, [qc]);
}

/** Web 0.1.0: GET /fleet/vehicles/:id/history, one page with the section's filters ('vehicle-history' in liveCache's vehicles scope). */
export const useVehicleHistory = (id: string | undefined, f: VehicleHistoryFilters, page: number, limit: number) =>
  useSourced<PageOf<VehicleHistoryEntry>, { items: VehicleHistoryEntry[]; total: number; capped?: boolean }>({
    route: 'GET /fleet/vehicles/:id/history',
    key: ['vehicle-history', id, f.eventType ?? '', f.from ?? '', f.to ?? '', page, limit],
    live: async (_b, signal) => {
      const r = await (await loadVehicles()).listVehicleHistory(id!, f, { page, limit: limitOf(limit) }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    adapt: (r) => ({ rows: r.items, total: r.total, capped: r.capped }),
    enabled: !!id,
    keepPrevious: true,
  });
