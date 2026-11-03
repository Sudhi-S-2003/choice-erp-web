// A2: brand / category filters (and "Show dormant") shared by billing's product search, the stock view and the
// stock ledger. Brands are Tally stock groups; categories are Tally categories ("Not Applicable" is left out).
import { useMemo } from 'react';
import { itemFacets, type ItemFilter } from '../services/itemMaster';
import type { StockItem } from '../types';
import { Badge, cx } from './ui';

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
  if (!facets.brands.length && !facets.categories.length && !(dormantToggle && facets.dormant)) return null;
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      {facets.brands.length > 0 && (
        <select aria-label="Brand" className="input h-9 w-auto min-w-[9rem] max-w-[14rem] py-1 text-sm" value={value.brand ?? ''} onChange={(e) => onChange({ ...value, brand: e.target.value || undefined })}>
          <option value="">All brands</option>
          {facets.brands.map((b) => (
            <option key={b.value} value={b.value}>
              {b.value} ({b.n})
            </option>
          ))}
        </select>
      )}
      {facets.categories.length > 0 && (
        <select aria-label="Category" className="input h-9 w-auto min-w-[9rem] max-w-[14rem] py-1 text-sm" value={value.category ?? ''} onChange={(e) => onChange({ ...value, category: e.target.value || undefined })}>
          <option value="">All categories</option>
          {facets.categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.value} ({c.n})
            </option>
          ))}
        </select>
      )}
      {dormantToggle && facets.dormant > 0 && (
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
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
