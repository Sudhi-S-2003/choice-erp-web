// Customer groups' reads and writes (api/customerGroups.ts, a chunk of its own; 0.2.0 step 5-11). Every read is keyed [LIVE, book,
// name, ...] for liveCache's `customerGroups` scope: the lists a page at a time by cursor. Each write marks the groups, their members and a notice's group preview stale, whether it was answered or refused
// (a refusal may mean someone else changed the group).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CursorQuery } from '../api/paging';
import type { ApiCustomerGroup, ApiCustomerGroupMember, CustomerGroupQuery, FromFiltersTotal, GroupFilters } from '../api/customerGroups';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import { cursorPageOf, type CursorPageOf } from './useServerList';

const load = () => import('../api/customerGroups');
type Api = Awaited<ReturnType<typeof load>>;

/** One page of the groups, by name (the screen, and a notice's group picker that searches on the server). */
export const useCustomerGroupList = (q: CustomerGroupQuery, at: CursorQuery, enabled = true) =>
  useSourced<CursorPageOf<ApiCustomerGroup>, CursorPageOf<ApiCustomerGroup>>({
    route: 'GET /customers/groups',
    key: ['customer-groups', q.q?.trim() ?? '', q.status ?? 'ACTIVE', at.cursor ?? '', at.limit],
    live: async (_b, signal) => cursorPageOf(await (await load()).listCustomerGroups(q, at.cursor, at.limit, signal), (r) => r),
    adapt: (p) => p,
    enabled,
    keepPrevious: true,
  });

export const useCustomerGroup = (id: string | undefined) =>
  useSourced<ApiCustomerGroup, ApiCustomerGroup>({
    route: 'GET /customers/groups/:id',
    key: ['customer-group', id],
    live: async (_b, signal) => (await load()).getCustomerGroup(id!, signal),
    adapt: (g) => g,
    enabled: !!id,
    noRetry: true,
  });

/** A group's members, one page, newest first (the search sent to the server). */
export const useCustomerGroupMembers = (id: string | undefined, q: { q?: string }, at: CursorQuery, enabled = true) =>
  useSourced<CursorPageOf<ApiCustomerGroupMember>, CursorPageOf<ApiCustomerGroupMember>>({
    route: 'GET /customers/groups/:id/members',
    key: ['customer-group-members', id, q.q?.trim() ?? '', at.cursor ?? '', at.limit],
    live: async (_b, signal) => cursorPageOf(await (await load()).listCustomerGroupMembers(id!, q, at.cursor, at.limit, signal), (r) => r),
    adapt: (p) => p,
    enabled: enabled && !!id,
    keepPrevious: true,
  });

export function useCustomerGroupActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'customerGroups');
      }
    };
    return {
      create: (body: { name: string; description: string }) => write((m) => m.createCustomerGroup(body)),
      patch: (id: string, version: number, body: { name?: string; description?: string }) => write((m) => m.patchCustomerGroup(id, version, body)),
      deactivate: (id: string, version: number) => write((m) => m.deactivateCustomerGroup(id, version)),
      reactivate: (id: string, version: number) => write((m) => m.reactivateCustomerGroup(id, version)),
      addMembers: (id: string, customerIds: readonly string[]) => write((m) => m.addCustomerGroupMembers(id, customerIds)),
      removeMembers: (id: string, customerIds: readonly string[]) => write((m) => m.removeCustomerGroupMembers(id, customerIds)),
      addFromFilters: (id: string, filters: GroupFilters, onPage?: (t: FromFiltersTotal) => void, stop?: () => boolean) => write((m) => m.addCustomerGroupMembersFromFilters(id, filters, onPage, stop)),
    };
  }, [qc]);
}
