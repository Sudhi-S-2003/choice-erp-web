// The yard master (modules/admin/Yards.tsx) and the dispatch board's staging bays, on the live API: reads through useSourced, writes
// refresh the live answers that show yards (liveCache.ts, the `yards` scope).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { YardBody, YardListQuery, ApiYardMaster } from '../api/yards';
import type { YardMasterRow } from '../domain/yards';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import { cursorPageOf, type CursorPageOf } from './useServerList';

const loadYards = () => import('../api/yards');
type YardPage = Awaited<ReturnType<Awaited<ReturnType<typeof loadYards>>['listYardPage']>>;
const toRow = (y: ApiYardMaster): YardMasterRow => ({ id: y.id, name: y.name, kind: y.kind, active: y.active, deactivatedAt: y.deactivatedAt ?? null, deactivateReason: y.deactivateReason ?? null, vehiclesParked: y.vehiclesParked ?? 0 });

/** GET /fleet/yards: one page of the yards and bays the filters select, by name. */
export const useYardPage = (q: YardListQuery) =>
  useSourced<CursorPageOf<YardMasterRow>, YardPage>({
    route: 'GET /fleet/yards',
    key: ['yards-page', q.kind ?? '', q.active ?? 'true', q.search ?? '', q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadYards()).listYardPage(q, signal),
    adapt: (r) => cursorPageOf(r, toRow),
    keepPrevious: true,
  });

/** The staging bays in use matching `text` (the first 50), for the trip form. */
export const useStagingBays = (text: string, enabled = true) =>
  useSourced<CursorPageOf<YardMasterRow>, YardPage>({
    route: 'GET /fleet/yards',
    key: ['staging-bays', text.trim()],
    live: async (_b, signal) => (await loadYards()).listYardPage({ kind: 'STAGING_BAY', search: text, limit: 50 }, signal),
    adapt: (r) => cursorPageOf(r, toRow),
    enabled,
    keepPrevious: true,
  });

export function useYardActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (y: Awaited<ReturnType<typeof loadYards>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadYards());
      void invalidateLive(qc, 'yards');
      return result;
    };
    return {
      create: (body: YardBody) => write((y) => y.createYard(body)),
      update: (id: string, body: YardBody) => write((y) => y.updateYard(id, body)),
      deactivate: (id: string, reason: string) => write((y) => y.deactivateYard(id, reason)),
      reinstate: (id: string, reason: string) => write((y) => y.reinstateYard(id, reason)),
    };
  }, [qc]);
}
