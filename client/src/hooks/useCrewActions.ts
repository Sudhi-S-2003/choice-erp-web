// The duty writes on the live API (auth-staff-service): claim a pick or a load check, ask a colleague to take a duty over,
// accept, decline or force a handover. Screens call these, never api/staff itself (review 19 Nov 2026: U15). A duty moves
// on its document's own service (the order, the trip, the load check), so after each write every live query of the book
// reads again, as the older facades do.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { HandoverBody } from '../api/staff';
import { LIVE } from './useApi';

const loadLive = () => import('../api/billingLive');
type Live = Awaited<ReturnType<typeof loadLive>>;

export function useCrewActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    /** Runs a live write, then refreshes every live query. */
    const write = async <T>(run: (b: Live) => Promise<T>): Promise<T> => {
      const result = await run(await loadLive());
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE });
      return result;
    };
    return {
      /** POST /staff/duty/claim: a pick (the order's id) or a load check (the trip's id). */
      claim: (kind: 'PICK' | 'LOAD_CHECK', id: string) => write((b) => b.crewApi.claim(kind, id)),
      /** POST /staff/handovers: ask a colleague to take a duty over; the sender stays responsible until they accept. */
      createHandover: (body: HandoverBody) => write((b) => b.crewApi.createHandover(body)),
      /** POST /staff/handovers/:id/accept: only the named receiver. */
      acceptHandover: (id: string) => write((b) => b.crewApi.acceptHandover(id)),
      /** POST /staff/handovers/:id/decline, with an optional reason. */
      declineHandover: (id: string, note?: string) => write((b) => b.crewApi.declineHandover(id, note)),
      /** POST /staff/handovers/:id/force (staff:handover_force): applied now, without the receiver. */
      forceHandover: (id: string, note?: string) => write((b) => b.crewApi.forceHandover(id, note)),
    };
  }, [qc]);
}
