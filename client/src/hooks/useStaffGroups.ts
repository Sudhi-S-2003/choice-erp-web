// Staff groups' reads and writes (api/staffGroups.ts, a chunk of its own; 0.2.0 part 3). Every read is keyed [LIVE, book, name,
// ...] for liveCache's `staffGroups` scope: the lists through useLiveInfinite (part by part), one group through useSourced.
// Each write marks the groups, their members and the pickers stale, whether it was answered or refused (a refusal may mean
// someone else changed the group).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiStaffGroup, ApiStaffGroupMember, StaffGroupQuery } from '../api/staffGroups';
import { invalidateLive } from './liveCache';
import { useLiveInfinite } from './useInfiniteKeyset';
import { useSourced } from './useApi';

const load = () => import('../api/staffGroups');
type Api = Awaited<ReturnType<typeof load>>;

/** The groups, part by part, by name (the manage screen, and a picker that searches on the server). */
export const useStaffGroupList = (q: StaffGroupQuery, limit: number, enabled = true) =>
  useLiveInfinite<ApiStaffGroup>({
    route: 'GET /staff/groups',
    key: ['staff-groups', q.q?.trim() ?? '', q.status ?? 'ACTIVE', limit],
    fetch: async (cursor, signal) => (await load()).listStaffGroups(q, cursor, limit, signal),
    enabled,
    keepPrevious: true,
  });

export const useStaffGroup = (id: string | undefined) =>
  useSourced<ApiStaffGroup, ApiStaffGroup>({
    route: 'GET /staff/groups/:id',
    key: ['staff-group', id],
    live: async (_b, signal) => (await load()).getStaffGroup(id!, signal),
    adapt: (g) => g,
    enabled: !!id,
    noRetry: true,
  });

/** A group's members, newest first, part by part (the server's cursor; the search sent to it). */
export const useStaffGroupMembers = (id: string | undefined, q: { q?: string }, limit: number) =>
  useLiveInfinite<ApiStaffGroupMember>({
    route: 'GET /staff/groups/:id/members',
    key: ['staff-group-members', id, q.q?.trim() ?? '', limit],
    fetch: async (cursor, signal) => (await load()).listStaffGroupMembers(id!, q, cursor, limit, signal),
    enabled: !!id,
    keepPrevious: true,
  });

export function useStaffGroupActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'staffGroups');
      }
    };
    return {
      create: (body: { name: string; description: string }) => write((m) => m.createStaffGroup(body)),
      patch: (id: string, version: number, body: { name?: string; description?: string }) => write((m) => m.patchStaffGroup(id, version, body)),
      deactivate: (id: string, version: number) => write((m) => m.deactivateStaffGroup(id, version)),
      reactivate: (id: string, version: number) => write((m) => m.reactivateStaffGroup(id, version)),
      addMembers: (id: string, userIds: readonly string[]) => write((m) => m.addStaffGroupMembers(id, userIds)),
      removeMembers: (id: string, userIds: readonly string[]) => write((m) => m.removeStaffGroupMembers(id, userIds)),
    };
  }, [qc]);
}
