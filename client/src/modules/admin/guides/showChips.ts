// The blog's tags and the staff groups: which to show (active, inactive or all), as the filter bar's chips (29 Nov 2026: a
// three-button switch before the search, styled like a sub-page switch). In the address as `?show=inactive|all`; none is
// active, the list's first view, so being on it is not a filter and "Clear filters" comes back to it. Pure.
import type { ChipFacet } from '../../../components/SearchFilterBar';
import { withParam } from '../../../domain/listParams';

export type Shown = 'active' | 'inactive' | 'all';

const OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
] as const;

/** The chips: All (every row), Active (the opening view), Inactive. */
export function showChips(shown: Shown, onShow: (show: string) => void): ChipFacet {
  return { id: 'show', label: 'Show', value: shown, allValue: 'all', defaultValue: 'active', options: OPTIONS, onChange: (v) => onShow(v === 'active' ? '' : v) };
}

/** The address with the search and the show choice taken off in one write (the bar's "Clear filters"). */
export const clearShowAndSearch = (p: URLSearchParams) => withParam(withParam(p, 'q', ''), 'show', '');
