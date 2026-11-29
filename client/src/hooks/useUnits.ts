// The units (release 0.1.0, M7): the master's page (modules/purchase/Units.tsx) and the pickers' server search, on useSourced;
// writes refresh the live answers that show them (liveCache.ts, the `units` scope). The same list for both books.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { SelectOption } from '../components/SearchSelect';
import type { ApiUnit, UnitBody } from '../api/units';
import { totalOf } from '../api/paging';
import { countOf } from '../lib/format';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const loadUnits = () => import('../api/units');
type UnitPage = Awaited<ReturnType<Awaited<ReturnType<typeof loadUnits>>['listUnits']>>;
/** How many matches a picker shows for a term. */
const PICKER_PAGE = 50;
const termOf = (text: string) => text.trim().slice(0, 100);

/** "whole numbers", "1 decimal", "3 decimals". */
export const decimalsWords = (n: number) => (n === 0 ? 'whole numbers' : countOf(n, 'decimal'));

/** The master: one page by code, the inactive ones too when asked for. */
export const useUnitPage = (q: { page: number; limit: number; search: string; includeInactive: boolean }) =>
  useSourced<PageOf<ApiUnit>, UnitPage>({
    route: 'GET /inventory/units',
    key: ['units', 'page', termOf(q.search), q.includeInactive, q.page, q.limit],
    live: async (_b, signal) => (await loadUnits()).listUnits({ ...q, search: termOf(q.search), limit: Math.min(Math.max(1, q.limit), 100) }, signal),
    adapt: (r) => ({ rows: r.items, ...totalOf(r.pagination) }),
    keepPrevious: true,
  });

/** The first 50 active units matching `text` (code or name), as a SearchSelect's options. */
export function useUnitOptions(text: string, enabled = true) {
  const q = useSourced<PageOf<ApiUnit>, UnitPage>({
    route: 'GET /inventory/units',
    key: ['units', 'search', termOf(text)],
    live: async (_b, signal) => (await loadUnits()).listUnits({ page: 1, limit: PICKER_PAGE, search: termOf(text) }, signal),
    adapt: (r) => ({ rows: r.items, ...totalOf(r.pagination) }),
    enabled,
    keepPrevious: true,
  });
  const options = useMemo<SelectOption[]>(() => (q.data?.rows ?? []).map((u) => ({ value: u.id, label: u.code, hint: `${u.name} · ${decimalsWords(u.decimals)}` })), [q.data]);
  return { options, total: q.data?.total, capped: q.data?.capped, loading: q.isFetching };
}

/** The GST unit quantity codes, for the unit form. */
export const useUqcList = () =>
  useSourced<SelectOption[], { code: string; name: string }[]>({
    route: 'GET /inventory/units/uqc',
    key: ['units', 'uqc'],
    live: async (_b, signal) => (await loadUnits()).listUqc(signal),
    adapt: (r) => r.map((u) => ({ value: u.code, label: `${u.code} · ${u.name}` })),
  });

export function useUnitActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (u: Awaited<ReturnType<typeof loadUnits>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadUnits());
      void invalidateLive(qc, 'units');
      return result;
    };
    return {
      create: (code: string, body: UnitBody) => write((u) => u.createUnit(code, body)),
      update: (id: string, body: UnitBody) => write((u) => u.updateUnit(id, body)),
      deactivate: (id: string, reason: string) => write((u) => u.deactivateUnit(id, reason)),
      reactivate: (id: string, reason: string) => write((u) => u.reactivateUnit(id, reason)),
    };
  }, [qc]);
}
