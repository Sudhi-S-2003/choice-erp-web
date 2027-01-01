// The collection owner master (modules/admin/CollectionOwners.tsx) and the owner pickers, on the live API: one page or one
// search at a time; writes refresh the live answers that show owners (liveCache.ts).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toOwners, type OwnersView } from '../api/adminViews';
import type { OwnerBody, OwnerListQuery } from '../api/owners';
import { UNASSIGNED } from '../domain/owners';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import { cursorPageOf, type CursorPageOf } from './useServerList';

const loadOwners = () => import('../api/owners');
type OwnerPage = Awaited<ReturnType<Awaited<ReturnType<typeof loadOwners>>['listOwnerPage']>>;
export type OwnerRow = OwnersView['owners'][number];
const ownerPage = (r: OwnerPage): CursorPageOf<OwnerRow> => ({ ...cursorPageOf(r, (o) => o), rows: toOwners(r).owners });

/** GET /owners: one page of the owners the filters select, by name, with the customers of no owner. */
export const useOwnerPage = (q: OwnerListQuery, enabled = true) =>
  useSourced<CursorPageOf<OwnerRow> & Pick<OwnersView, 'unassigned'>, OwnerPage>({
    route: 'GET /owners',
    key: ['owners-page', q.search ?? '', !!q.includeInactive, !!q.withDues, q.staffUserId ?? '', q.id ?? '', q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadOwners()).listOwnerPage(q, signal),
    adapt: (r) => ({ ...ownerPage(r), unassigned: r.unassigned }),
    enabled,
    keepPrevious: true,
  });

/** Which owners a picker searches: the ones in use (the default), those a receivables screen shows (withDues), or every one. */
export type OwnerScope = 'active' | 'withDues' | 'all';

/** The owners of `scope` matching `text` (the first 50, by name), for a picker that searches on the server. */
export const useOwnerSearch = (text: string, enabled = true, scope: OwnerScope = 'active') =>
  useSourced<CursorPageOf<OwnerRow>, OwnerPage>({
    route: 'GET /owners',
    key: ['owner-search', text.trim(), scope],
    live: async (_b, signal) => (await loadOwners()).listOwnerPage({ limit: 50, search: text, withDues: scope === 'withDues', includeInactive: scope === 'all' }, signal),
    adapt: ownerPage,
    enabled,
    keepPrevious: true,
  });

/**
 * One owner by its id (GET /owners?id=), active or not, with its totals: the chosen owner of a filter opened from the address, whose
 * name and ageing a page of owners may not hold. null when the book has none; nothing is asked for no id or Unassigned.
 */
export function useOwnerById(id: string | null | undefined) {
  const asked = !!id && id !== UNASSIGNED;
  const q = useOwnerPage({ limit: 1, id: asked ? id : undefined }, asked);
  return { owner: asked ? (q.data?.rows[0] ?? null) : null, loading: asked && q.isLoading };
}

/** The owner linked to this person (GET /owners?staffUserId=, one at most per book), with its totals; null when none. */
export function useMyOwner(staffUserId: string | null | undefined) {
  const q = useOwnerPage({ limit: 1, staffUserId: staffUserId ?? undefined, withDues: true }, !!staffUserId);
  return q.data?.rows[0] ?? null;
}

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
