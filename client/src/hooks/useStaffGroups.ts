// Staff groups' reads and writes (api/staffGroups.ts, a chunk of its own; 0.2.0 part 3). Every read is keyed [LIVE, book, name,
// ...] for liveCache's `staffGroups` scope: the lists a page at a time by cursor.
// Each write marks the groups, their members and the pickers stale, whether it was answered or refused (a refusal may mean
// someone else changed the group).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CursorQuery } from '../api/paging';
import type { ApiStaffGroup, ApiStaffGroupMember, StaffGroupQuery } from '../api/staffGroups';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import { cursorPageOf, type CursorPageOf } from './useServerList';

const load = () => import('../api/staffGroups');
type Api = Awaited<ReturnType<typeof load>>;

/** One page of the groups, by name (the manage screen, and a picker that searches on the server). */
export const useStaffGroupList = (q: StaffGroupQuery, at: CursorQuery, enabled = true) =>
  useSourced<CursorPageOf<ApiStaffGroup>, CursorPageOf<ApiStaffGroup>>({
    route: 'GET /staff/groups',
    key: ['staff-groups', q.q?.trim() ?? '', q.status ?? 'ACTIVE', at.cursor ?? '', at.limit],
    live: async (_b, signal) => cursorPageOf(await (await load()).listStaffGroups(q, at.cursor, at.limit, signal), (r) => r),
    adapt: (p) => p,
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

/** A group's members, one page, newest first (the search sent to the server). */
export const useStaffGroupMembers = (id: string | undefined, q: { q?: string }, at: CursorQuery) =>
  useSourced<CursorPageOf<ApiStaffGroupMember>, CursorPageOf<ApiStaffGroupMember>>({
    route: 'GET /staff/groups/:id/members',
    key: ['staff-group-members', id, q.q?.trim() ?? '', at.cursor ?? '', at.limit],
    live: async (_b, signal) => cursorPageOf(await (await load()).listStaffGroupMembers(id!, q, at.cursor, at.limit, signal), (r) => r),
    adapt: (p) => p,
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
