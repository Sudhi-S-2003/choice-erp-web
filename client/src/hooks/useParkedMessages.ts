// Supervisor > Parked messages (0.2.0 piece 9d, M1): the reads and the two writes. Each read is the chosen service's own route
// (api/parkedMessages.ts), so it runs only for someone holding that route's permission (useSourced); the writes mark the
// parked-messages reads stale (hooks/liveCache.ts `parkedMessages`), so the list and the open message are read again.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { dismissParked, getParked, listParked, PARKED_PATHS, replayParked, type ApiParkedMessage, type ApiParkedPage } from '../api/parkedMessages';
import type { RouteKey } from '../auth/routes.generated';
import type { ParkedService, ParkedStatus } from '../domain/parkedMessages';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';

/** The backend routes of one service's parked messages, as routes.generated.ts names them (the permission checks read these). */
export function parkedRoutes(service: ParkedService): { list: RouteKey; one: RouteKey; replay: RouteKey; dismiss: RouteKey } {
  const p = PARKED_PATHS[service];
  return { list: `GET ${p.list}` as RouteKey, one: `GET ${p.one}` as RouteKey, replay: `POST ${p.replay}` as RouteKey, dismiss: `POST ${p.dismiss}` as RouteKey };
}

/** A page with the service it came from, so a page of the last service is never shown as this one's while it loads. */
export type ParkedPageView = ApiParkedPage & { service: ParkedService };

const same = <T,>(x: T) => x;

/** GET /<prefix>/failed-events: one page of one status (and topic), newest parked first, by cursor. */
export const useParkedPage = (service: ParkedService, q: { status: ParkedStatus; topic: string }, cursor: string | undefined, limit: number) =>
  useSourced<ParkedPageView, ParkedPageView>({
    route: parkedRoutes(service).list,
    key: ['parked-messages', service, q.status, q.topic, cursor ?? '', limit],
    live: async (_b, signal) => ({ ...(await listParked(service, { status: q.status, topic: q.topic, cursor, limit }, signal)), service }),
    adapt: same,
    keepPrevious: true,
    // A service that is down says so at once, in its own words; the others are not affected
    noRetry: true,
  });

/** GET /<prefix>/failed-events/:id: the message opened, read again after a replay or dismissal. */
export const useParkedMessage = (service: ParkedService, id: string | null) =>
  useSourced<ApiParkedMessage, ApiParkedMessage>({
    route: parkedRoutes(service).one,
    key: ['parked-message', service, id ?? ''],
    live: (_b, signal) => getParked(service, id!, signal),
    adapt: same,
    enabled: !!id,
    noRetry: true,
  });

export interface ParkedTarget {
  service: ParkedService;
  id: string;
}

/** Replay and dismiss. Done or refused (closed by someone else first, failed again), the list on screen is out of date either way. */
export function useParkedActions() {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      replay: async (t: ParkedTarget) => {
        try {
          return await replayParked(t.service, t.id);
        } finally {
          void invalidateLive(qc, 'parkedMessages');
        }
      },
      dismiss: async (t: ParkedTarget & { reason: string }) => {
        try {
          return await dismissParked(t.service, t.id, t.reason);
        } finally {
          void invalidateLive(qc, 'parkedMessages');
        }
      },
    }),
    [qc],
  );
}
