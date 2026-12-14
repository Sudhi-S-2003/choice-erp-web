// Customer groups' reads and writes (api/customerGroups.ts, a chunk of its own; 0.2.0 step 5-11). Every read is keyed [LIVE, book,
// name, ...] for liveCache's `customerGroups` scope: the lists through useLiveInfinite (part by part), one group through
// useSourced. Each write marks the groups, their members and a notice's group preview stale, whether it was answered or refused
// (a refusal may mean someone else changed the group).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiCustomerGroup, ApiCustomerGroupMember, CustomerGroupQuery, FromFiltersTotal, GroupFilters } from '../api/customerGroups';
import { invalidateLive } from './liveCache';
import { useLiveInfinite } from './useInfiniteKeyset';
import { useSourced } from './useApi';

const load = () => import('../api/customerGroups');
type Api = Awaited<ReturnType<typeof load>>;

/** The groups, part by part, by name (the screen, and a notice's group picker that searches on the server). */
export const useCustomerGroupList = (q: CustomerGroupQuery, limit: number, enabled = true) =>
  useLiveInfinite<ApiCustomerGroup>({
    route: 'GET /customers/groups',
    key: ['customer-groups', q.q?.trim() ?? '', q.status ?? 'ACTIVE', limit],
    fetch: async (cursor, signal) => (await load()).listCustomerGroups(q, cursor, limit, signal),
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

/** A group's members, newest first, part by part (the server's cursor; the search sent to it). */
export const useCustomerGroupMembers = (id: string | undefined, q: { q?: string }, limit: number, enabled = true) =>
  useLiveInfinite<ApiCustomerGroupMember>({
    route: 'GET /customers/groups/:id/members',
    key: ['customer-group-members', id, q.q?.trim() ?? '', limit],
    fetch: async (cursor, signal) => (await load()).listCustomerGroupMembers(id!, q, cursor, limit, signal),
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
