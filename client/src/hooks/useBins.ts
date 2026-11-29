// A godown's bins (modules/admin/GodownBins.tsx) on the live API: reads through useSourced, writes refresh the live answers
// that show bins (liveCache.ts, the `bins` scope).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiBin, BinBody, BinListQuery } from '../api/bins';
import { totalOf } from '../api/paging';
import type { BinRow } from '../domain/bins';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const loadBins = () => import('../api/bins');
type BinPage = Awaited<ReturnType<Awaited<ReturnType<typeof loadBins>>['listBins']>>;
const toRow = (b: ApiBin): BinRow => ({
  id: b.id,
  code: b.code,
  zone: b.zone,
  label: b.label ?? null,
  stockedBatches: b.stockedBatches,
  active: b.active,
  deactivatedAt: b.deactivatedAt ?? null,
  deactivatedByName: b.deactivatedByName ?? null,
  deactivateReason: b.deactivateReason ?? null,
});

/** GET /inventory/godowns/:id/bins: one page of the bins the filters select, by code. */
export const useBinPage = (godownId: string, q: BinListQuery) =>
  useSourced<PageOf<BinRow>, BinPage>({
    route: 'GET /inventory/godowns/:id/bins',
    key: ['godown-bins', godownId, q.zone ?? '', !!q.includeInactive, q.search ?? '', q.page, q.limit],
    live: async (_b, signal) => (await loadBins()).listBins(godownId, q, signal),
    adapt: (r) => ({ rows: r.items.map(toRow), ...totalOf(r.pagination) }),
    keepPrevious: true,
  });

export function useBinActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (b: Awaited<ReturnType<typeof loadBins>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadBins());
      void invalidateLive(qc, 'bins');
      return result;
    };
    return {
      create: (godownId: string, body: BinBody) => write((b) => b.createBin(godownId, body)),
      update: (id: string, body: BinBody) => write((b) => b.updateBin(id, body)),
      deactivate: (id: string, reason: string) => write((b) => b.deactivateBin(id, reason)),
      reactivate: (id: string, reason: string) => write((b) => b.reactivateBin(id, reason)),
    };
  }, [qc]);
}
