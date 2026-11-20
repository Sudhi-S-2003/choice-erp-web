// A2: brand / category filters (and "Show dormant") shared by billing's product search, the stock view and the
// stock ledger. Brands are Tally stock groups; categories are Tally categories ("Not Applicable" is left out).
// Both lists grow with the item master, so they are searchable dropdowns; each value's item count is its second line.
import { useMemo } from 'react';
import { itemFacets, type ItemFilter } from '../domain/itemMaster';
import type { StockItem } from '../types';
import { SearchSelect, type SelectOption } from './SearchSelect';
import { Badge, cx } from './ui';

const FIELD = 'h-9 w-auto min-w-[9rem] max-w-[14rem] py-1 text-sm [@media(pointer:coarse)]:h-12';
const itemCount = (n: number) => `${n.toLocaleString('en-IN')} item${n === 1 ? '' : 's'}`;
const facetOptions = (all: string, facets: readonly { value: string; n: number }[]): SelectOption[] => [
  { value: '', label: all },
  ...facets.map((f) => ({ value: f.value, label: f.value, hint: itemCount(f.n) })),
];

export function ItemFilters({
  items,
  value,
  onChange,
  dormantToggle,
  className,
}: {
  items: readonly Pick<StockItem, 'brand' | 'category' | 'dormant'>[];
  value: ItemFilter;
  onChange: (next: ItemFilter) => void;
  /** Billing search: a "Show dormant" tick box (dormant items are hidden until ticked). */
  dormantToggle?: boolean;
  className?: string;
}) {
  const facets = useMemo(() => itemFacets(items), [items]);
  const brandOptions = useMemo(() => facetOptions('All brands', facets.brands), [facets]);
  const categoryOptions = useMemo(() => facetOptions('All categories', facets.categories), [facets]);
  if (!facets.brands.length && !facets.categories.length && !(dormantToggle && facets.dormant)) return null;
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      {facets.brands.length > 0 && <SearchSelect ariaLabel="Brand" className={FIELD} value={value.brand ?? ''} options={brandOptions} onChange={(v) => onChange({ ...value, brand: v || undefined })} />}
      {facets.categories.length > 0 && (
        <SearchSelect ariaLabel="Category" className={FIELD} value={value.category ?? ''} options={categoryOptions} onChange={(v) => onChange({ ...value, category: v || undefined })} />
      )}
      {dormantToggle && facets.dormant > 0 && (
        <label className="flex items-center gap-1.5 text-xs text-slate-600 [@media(pointer:coarse)]:min-h-[48px]">
          <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={!!value.showDormant} onChange={(e) => onChange({ ...value, showDormant: e.target.checked })} />
          Show dormant ({facets.dormant})
        </label>
      )}
      {(value.brand || value.category) && (
        <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => onChange({ showDormant: value.showDormant })}>
          Clear filters
        </button>
      )}
    </div>
  );
}

export const DormantBadge = () => <Badge tone="slate">Dormant</Badge>;
