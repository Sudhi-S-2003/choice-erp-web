// A2: brand and category filters shared by the stock view, the stock ledger and the price lists. Both lists grow with the item
// master, so each field searches inventory's own list on the server (GET /inventory/taxa) and the filter goes by id (M6).
import type { ItemFilter } from '../domain/itemMaster';
import { TaxonPicker } from './MasterPicker';
import { Badge, cx } from './ui';

const FIELD = 'h-9 w-auto min-w-[9rem] max-w-[14rem] py-1 text-sm [@media(pointer:coarse)]:h-12';

export function ItemFilters({ value, onChange, className }: { value: ItemFilter; onChange: (next: ItemFilter) => void; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      <TaxonPicker kind="BRAND" ariaLabel="Brand" className={FIELD} value={value.brandId ?? ''} none="All brands" onChange={(id) => onChange({ ...value, brandId: id || undefined })} />
      <TaxonPicker kind="CATEGORY" ariaLabel="Category" className={FIELD} value={value.categoryId ?? ''} none="All categories" onChange={(id) => onChange({ ...value, categoryId: id || undefined })} />
      {(value.brandId || value.categoryId) && (
        <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => onChange({ showDormant: value.showDormant })}>
          Clear filters
        </button>
      )}
    </div>
  );
}

export const DormantBadge = () => <Badge tone="slate">Dormant</Badge>;
