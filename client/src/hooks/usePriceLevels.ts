// The book's price levels (api/priceLevels.ts, a chunk of its own): the master's screen, every picker and column, and the name of a
// code. Kept 30 seconds like every live read; a change refreshes the lists made from them (liveCache, scope `priceLevels`).
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { ApiPriceLevel, PriceLevelBody } from '../api/priceLevels';
import { levelWords } from '../domain/priceLevels';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';

const load = () => import('../api/priceLevels');
type Api = Awaited<ReturnType<typeof load>>;

/** GET /inventory/price-levels: every level of the book in its order, the inactive ones too. */
export const usePriceLevels = (enabled = true) =>
  useSourced<ApiPriceLevel[], Awaited<ReturnType<Api['listPriceLevels']>>>({
    route: 'GET /inventory/price-levels',
    key: ['price-levels'],
    live: async (_b, signal) => (await load()).listPriceLevels(signal),
    adapt: (p) => p.items,
    enabled,
  });

/** A level's name by its code; its code in words while the levels are not read, or may not be. */
export function useLevelName(): (code: string | null | undefined) => string {
  const { data } = usePriceLevels();
  const names = useMemo(() => new Map((data ?? []).map((l) => [l.code, l.name])), [data]);
  return useCallback((code) => (code ? (names.get(code) ?? levelWords(code)) : '—'), [names]);
}

export function usePriceLevelActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      const result = await run(await load());
      void invalidateLive(qc, 'priceLevels');
      return result;
    };
    return {
      create: (code: string, body: PriceLevelBody) => write((m) => m.createPriceLevel(code, body)),
      update: (id: string, body: PriceLevelBody) => write((m) => m.updatePriceLevel(id, body)),
      deactivate: (id: string, reason: string) => write((m) => m.deactivatePriceLevel(id, reason)),
      reactivate: (id: string, reason: string) => write((m) => m.reactivatePriceLevel(id, reason)),
    };
  }, [qc]);
}
