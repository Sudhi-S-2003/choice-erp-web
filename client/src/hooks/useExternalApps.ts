// The external apps' reads and writes (api/externalApps.ts, a chunk of its own), keyed for liveCache's `externalApps` scope. The
// code of a new app stays with the dialog that made it: it is kept in no cache.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiExternalAppDetail, ApiExternalAppPage, ApiExternalApp } from '../api/externalApps';
import { totalOf } from '../api/paging';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const load = () => import('../api/externalApps');
type Api = Awaited<ReturnType<typeof load>>;

/** GET /auth/external-clients, one page; the apps reach every book, so the book on screen is not a filter. */
export const useExternalAppPage = (q: { status?: string; page: number; limit: number }, enabled = true) =>
  useSourced<PageOf<ApiExternalApp>, ApiExternalAppPage>({
    route: 'GET /auth/external-clients',
    key: ['external-apps', q],
    live: async (_b, signal) => (await load()).listExternalApps(q, signal),
    adapt: (p) => ({ rows: p.items, ...totalOf(p.pagination) }),
    enabled,
    keepPrevious: true,
  });

/** GET /auth/external-clients/:id: one app with its keys' names and dates. */
export const useExternalApp = (id: string | null) =>
  useSourced<ApiExternalAppDetail, ApiExternalAppDetail>({
    route: 'GET /auth/external-clients/:id',
    key: ['external-app', id],
    live: async (_b, signal) => (await load()).getExternalApp(id!, signal),
    adapt: (a) => a,
    enabled: !!id,
  });

export function useExternalAppActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'externalApps');
      }
    };
    return {
      create: (body: { type: string; name: string; companies: string[] }) => write((m) => m.createExternalApp(body)),
      disable: (id: string) => write((m) => m.disableExternalApp(id)),
      enable: (id: string) => write((m) => m.enableExternalApp(id)),
      endSignIns: (id: string) => write((m) => m.endExternalAppSignIns(id)),
      retireKey: (id: string, kid: string) => write((m) => m.retireExternalAppKey(id, kid)),
      update: (id: string, body: { name?: string; companies?: string[] }) => write((m) => m.updateExternalApp(id, body)),
    };
  }, [qc]);
}
