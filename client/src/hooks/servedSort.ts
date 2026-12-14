// A register whose route serves fewer sorts under some filters (procurement's assertSortServed: a status or a date range
// narrows the sorts, anything else is a 400 SORT_NOT_SUPPORTED). useServerList keeps the route's whole allow-list (its
// `sorts` stay fixed); this works out the sort the page sends under the filters set, and which headers may sort.
import type { SortDirection } from '../components/Table';
import type { ListSort, SortOrder } from './useServerList';

/**
 * The sort to send: the one asked for while the filters serve it, else the first served (the route's default under them,
 * newest first). `th(col)` is spread onto a column's TH: an arrow and a button where that column sorts under these filters.
 */
export function servedSort<S extends string>(list: { sort: ListSort<S>; onSort: (by: S) => void }, served: readonly S[], defaultOrder: SortOrder = 'desc') {
  const asked = served.includes(list.sort.by);
  const sortBy: S = asked ? list.sort.by : served[0];
  const sortOrder: SortOrder = asked ? list.sort.order : defaultOrder;
  const th = (col: S): { sort?: SortDirection; onSort?: () => void } =>
    served.length > 1 && served.includes(col) ? { sort: col === sortBy ? sortOrder : 'none', onSort: () => list.onSort(col) } : {};
  return { sortBy, sortOrder, th };
}
