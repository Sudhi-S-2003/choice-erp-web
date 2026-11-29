// The collection owner master (modules/admin/CollectionOwners.tsx) and the owner pickers, on the live API: one page or one
// search at a time; writes refresh the live answers that show owners (liveCache.ts).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toOwners, type OwnersView } from '../api/adminViews';
import type { OwnerBody, OwnerListQuery } from '../api/owners';
import { totalOf } from '../api/paging';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const loadOwners = () => import('../api/owners');
type OwnerPage = Awaited<ReturnType<Awaited<ReturnType<typeof loadOwners>>['listOwnerPage']>>;
export type OwnerRow = OwnersView['owners'][number];

/** GET /owners: one page of the owners the filters select, by name, with the customers of no owner. */
export const useOwnerPage = (q: OwnerListQuery) =>
  useSourced<PageOf<OwnerRow> & Pick<OwnersView, 'unassigned'>, OwnerPage>({
    route: 'GET /owners',
    key: ['owners-page', q.search ?? '', !!q.includeInactive, q.page, q.limit],
    live: async (_b, signal) => (await loadOwners()).listOwnerPage(q, signal),
    adapt: (r) => ({ rows: toOwners(r).owners, unassigned: r.unassigned, ...totalOf(r.pagination) }),
    keepPrevious: true,
  });

/** The owners in use matching `text` (the first 50), for a picker. */
export const useOwnerSearch = (text: string, enabled = true) =>
  useSourced<PageOf<OwnerRow>, OwnerPage>({
    route: 'GET /owners',
    key: ['owner-search', text.trim()],
    live: async (_b, signal) => (await loadOwners()).listOwnerPage({ page: 1, limit: 50, search: text }, signal),
    adapt: (r) => ({ rows: toOwners(r).owners, ...totalOf(r.pagination) }),
    enabled,
    keepPrevious: true,
  });

export function useOwnerActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    // An owner's name, title and group show on its customers too
    const write = async <T>(run: (o: Awaited<ReturnType<typeof loadOwners>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadOwners());
      void invalidateLive(qc, 'owners', 'customers');
      return result;
    };
    return {
      create: (body: OwnerBody) => write((o) => o.createOwner(body)),
      update: (id: string, body: Partial<OwnerBody>) => write((o) => o.updateOwner(id, body)),
      deactivate: (id: string, reason: string) => write((o) => o.deactivateOwner(id, reason)),
      reactivate: (id: string, reason: string) => write((o) => o.reactivateOwner(id, reason)),
    };
  }, [qc]);
}
