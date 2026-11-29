// Brands, categories and product groups (release 0.1.0, M6): the master's page (modules/purchase/Taxa.tsx) and the pickers' server
// search, on useSourced (asked only with the route's permission); writes refresh the live answers that show them (liveCache.ts,
// the `taxa` scope). The same list for both books.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { SelectOption } from '../components/SearchSelect';
import type { ApiTaxon, TaxonBody, TaxonKind } from '../api/taxa';
import { totalOf } from '../api/paging';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const loadTaxa = () => import('../api/taxa');
type TaxonPage = Awaited<ReturnType<Awaited<ReturnType<typeof loadTaxa>>['listTaxa']>>;
/** How many matches a picker shows for a term. */
const PICKER_PAGE = 50;
const termOf = (text: string) => text.trim().slice(0, 100);

/** The master: one page of a kind by name, the inactive ones too when asked for. */
export const useTaxonPage = (q: { kind: TaxonKind; page: number; limit: number; search: string; includeInactive: boolean }) =>
  useSourced<PageOf<ApiTaxon>, TaxonPage>({
    route: 'GET /inventory/taxa',
    key: ['taxa', q.kind, 'page', termOf(q.search), q.includeInactive, q.page, q.limit],
    live: async (_b, signal) => (await loadTaxa()).listTaxa({ ...q, search: termOf(q.search), limit: Math.min(Math.max(1, q.limit), 100) }, signal),
    adapt: (r) => ({ rows: r.items, ...totalOf(r.pagination) }),
    keepPrevious: true,
  });

/** The first 50 active names of a kind matching `text`, and how many match in all. */
export const useTaxonSearch = (kind: TaxonKind, text: string, enabled = true) =>
  useSourced<PageOf<ApiTaxon>, TaxonPage>({
    route: 'GET /inventory/taxa',
    key: ['taxa', kind, 'search', termOf(text)],
    live: async (_b, signal) => (await loadTaxa()).listTaxa({ kind, page: 1, limit: PICKER_PAGE, search: termOf(text) }, signal),
    adapt: (r) => ({ rows: r.items, ...totalOf(r.pagination) }),
    enabled,
    keepPrevious: true,
  });

/** The same as a SearchSelect's options. */
export function useTaxonOptions(kind: TaxonKind, text: string, enabled = true) {
  const q = useTaxonSearch(kind, text, enabled);
  const options = useMemo<SelectOption[]>(() => (q.data?.rows ?? []).map((t) => ({ value: t.id, label: t.name })), [q.data]);
  return { options, total: q.data?.total, capped: q.data?.capped, loading: q.isFetching };
}

export function useTaxonActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (t: Awaited<ReturnType<typeof loadTaxa>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadTaxa());
      void invalidateLive(qc, 'taxa');
      return result;
    };
    return {
      create: (kind: TaxonKind, body: TaxonBody) => write((t) => t.createTaxon(kind, body)),
      update: (id: string, body: TaxonBody) => write((t) => t.updateTaxon(id, body)),
      merge: (id: string, intoId: string, reason: string) => write((t) => t.mergeTaxon(id, intoId, reason)),
      deactivate: (id: string, reason: string) => write((t) => t.deactivateTaxon(id, reason)),
      reactivate: (id: string, reason: string) => write((t) => t.reactivateTaxon(id, reason)),
    };
  }, [qc]);
}
