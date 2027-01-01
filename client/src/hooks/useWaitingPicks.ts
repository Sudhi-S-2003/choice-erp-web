// How many orders wait to be picked in each of some godowns, for the godown switch: work in the other godown is seen without
// mixing the two lists. GET /inventory/queue asked for one row of each, its total read.
import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { allows } from '../auth/can';
import { ROUTES } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { retryRead } from './readPolicy';
import { useReadMeta } from './readScope';
import { LIVE } from './useApi';

/** By godown id; one not read yet, or not allowed, is left out. */
export function useWaitingPicks(godownIds: readonly string[]): ReadonlyMap<string, number> {
  const company = useSession((s) => s.activeCompany);
  const asked = useSession((s) => allows(s.permissions, ROUTES['GET /inventory/queue'].anyOf));
  const meta = useReadMeta();
  const results = useQueries({
    queries: (asked ? godownIds : []).map((godown) => ({
      queryKey: [LIVE, company, 'picking-queue', 'waiting', godown],
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await (await import('../api/inventoryLive')).countPickingQueue({}, signal, godown)).total,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: retryRead,
      networkMode: 'online' as const,
      meta,
    })),
  });
  const totals = results.map((r) => r.data ?? '').join(',');
  return useMemo(
    () => new Map(totals.split(',').flatMap((total, i) => (total === '' ? [] : [[godownIds[i], Number(total)] as const]))),
    [totals, godownIds],
  );
}
