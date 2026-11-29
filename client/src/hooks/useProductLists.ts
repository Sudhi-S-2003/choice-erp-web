// The new-product form's pickers on document-scan-service (release 0.1.0, M6 and M7): inventory's groups and units in use, for whoever
// asks for a product from a scanned line or approves one (who may hold none of inventory's own permissions). Server search.
import { useMemo } from 'react';
import type { SelectOption } from '../components/SearchSelect';
import { useSourced } from './useApi';
import { decimalsWords } from './useUnits';

const loadScan = () => import('../api/scan');
type Scan = Awaited<ReturnType<typeof loadScan>>;
/** How many matches a picker shows for a term. */
const PICKER_PAGE = 50;
const termOf = (text: string) => text.trim().slice(0, 100);

/** GET /products/groups: the first groups in use matching `text`. */
export function useProductGroupOptions(text: string, enabled = true) {
  type Page = Awaited<ReturnType<Scan['searchProductGroups']>>;
  const q = useSourced<Page, Page>({
    route: 'GET /products/groups',
    key: ['product-groups', termOf(text)],
    live: async (_b, signal) => (await loadScan()).searchProductGroups(termOf(text), PICKER_PAGE, signal),
    adapt: (r) => r,
    enabled,
    keepPrevious: true,
  });
  const options = useMemo<SelectOption[]>(() => (q.data?.items ?? []).map((g) => ({ value: g.id, label: g.name })), [q.data]);
  return { options, total: q.data?.total, capped: q.data?.capped, loading: q.isFetching };
}

/** GET /products/units: the first units in use matching `text`, with the decimals each allows. */
export function useProductUnitOptions(text: string, enabled = true) {
  type Page = Awaited<ReturnType<Scan['searchProductUnits']>>;
  const q = useSourced<Page, Page>({
    route: 'GET /products/units',
    key: ['product-units', termOf(text)],
    live: async (_b, signal) => (await loadScan()).searchProductUnits(termOf(text), PICKER_PAGE, signal),
    adapt: (r) => r,
    enabled,
    keepPrevious: true,
  });
  const options = useMemo<SelectOption[]>(() => (q.data?.items ?? []).map((u) => ({ value: u.id, label: u.code, hint: `${u.name} · ${decimalsWords(u.decimals)}` })), [q.data]);
  return { options, total: q.data?.total, capped: q.data?.capped, loading: q.isFetching };
}
