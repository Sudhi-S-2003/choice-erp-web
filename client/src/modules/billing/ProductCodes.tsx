// C2 point 17: 3-letter product shorthands. Billing staff (and the supervisor) set or clear each
// item's code; Suggest derives an unused one from the name. Codes are A–Z, uppercase and unique, and
// the order-entry search puts an exact code match first.
// Live: PUT /inventory/items/:id/shortcode and GET /inventory/items/:id/suggest-shortcode (product:shortcode_manage).
// The server checks the format and that no other item holds the code (409, naming the item that has it).
// 27 Nov 2026: the search lives in the address (?q=) and sits in the filter bar under the header (it was a w-64 box in the
// header), with the count; an empty search offers Clear filters.
import { useQueryClient } from '@tanstack/react-query';
import { Keyboard, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { SHORT_CODE, setItemShortcode, suggestItemShortcode } from '../../api/inventory';
import type { LiveItem } from '../../api/masters';
import { Button, CodeChip, PageHeader, ResultsRegion, cx, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { text, useListFilters } from '../../hooks/useListFilters';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { useAction } from '../../hooks/useApi';
import { useItemMasterPage } from '../../hooks/useItemMaster';
import { invalidateLive } from '../../hooks/liveCache';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { toast } from '../../store/toast';
import { useActor } from '../../hooks/useActor';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { PRODUCT_CODE_COLUMNS } from './columns';

const NO_ITEMS: LiveItem[] = [];

/** What a code row needs of an item. */
interface CodeItem {
  id: string;
  name: string;
  sku: string;
  shortCode: string | null;
}

function CodeRow({ item, taken, editable }: { item: CodeItem; taken: Map<string, string>; editable: boolean }) {
  const qc = useQueryClient();
  const [code, setCode] = useState(item.shortCode ?? '');
  const save = useAction((next: string | null) => setItemShortcode(item.id, next));
  const suggest = useAction(() => suggestItemShortcode(item.id).then((r) => r.suggestions[0] ?? null));
  const value = code.trim().toUpperCase();
  const clash = value && taken.get(value) !== undefined && taken.get(value) !== item.id;
  const invalid = value !== '' && !SHORT_CODE.test(value);
  const changed = value !== (item.shortCode ?? '');
  const submit = (next: string | null) =>
    save.mutate(next, {
      onSuccess: (r) => {
        toast.success(r.shortCode ? `${item.name} is now ${r.shortCode}.` : `Code cleared for ${item.name}.`);
        // The item lists (this page, order entry's search, the pickers) read the new code
        void invalidateLive(qc, 'items');
      },
    });
  // Without the right to set codes (the MD reads the catalogue): the code as it is, no box or buttons the server refuses
  if (!editable)
    return (
      <TR hover={false}>
        <TD className="break-words">
          <div className="font-medium text-slate-900">{item.name}</div>
          <div className="font-mono text-xs text-slate-400">{item.sku}</div>
        </TD>
        <TD nowrap className="font-mono font-bold tracking-widest">
          {item.shortCode ?? '—'}
        </TD>
        <TD />
      </TR>
    );
  return (
    <TR hover={false}>
      <TD className="break-words">
        <div className="flex items-center gap-1.5 font-medium text-slate-900">
          <CodeChip code={item.shortCode} /> {item.name}
        </div>
        <div className="font-mono text-xs text-slate-400">{item.sku}</div>
      </TD>
      <TD>
        <input
          className={cx('input w-20 text-center font-mono font-bold uppercase tracking-widest', (clash || invalid) && 'border-rose-400')}
          maxLength={3}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && changed && !clash && !invalid && value && submit(value)}
          aria-label={`Shorthand for ${item.name}`}
          placeholder="—"
        />
        {clash && <div className="mt-0.5 text-[11px] text-rose-600">Already used</div>}
        {invalid && <div className="mt-0.5 text-[11px] text-rose-600">3 letters A–Z</div>}
      </TD>
      <TD align="right">
        {/* Wraps rather than running into the code column while a button says "Saving…" */}
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button size="sm" variant="ghost" busy={suggest.isPending} busyLabel="Finding…" onClick={() => suggest.mutate(undefined, { onSuccess: (c) => (c ? setCode(c) : toast.warning('No free code left for this name.')) })}>
            <Sparkles className="h-3.5 w-3.5" /> Suggest
          </Button>
          <Button size="sm" disabled={!changed || !value || !!clash || invalid} busy={save.isPending && save.variables !== null} busyLabel="Saving…" onClick={() => submit(value)}>
            Save
          </Button>
          <Button size="sm" variant="secondary" offline="pause" disabled={!item.shortCode} busy={save.isPending && save.variables === null} busyLabel="Clearing…" onClick={() => {
              setCode('');
              submit(null);
            }}>
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        </div>
      </TD>
    </TR>
  );
}

export default function ProductCodes() {
  // One page of the catalogue at a time, searched on the server (name, SKU, brand, HSN or the code itself)
  const f = useListFilters({ q: text() });
  const search = f.values.q;
  const settled = useSettled(search.trim());
  const pages = usePageState(settled);
  const { data, isLoading, isFetching, error, refetch } = useItemMasterPage({ page: pages.page, limit: pages.pageSize, search: settled, showDormant: false });
  const items = data?.rows ?? NO_ITEMS;
  // Setting a code needs PUT /inventory/items/:id/shortcode; reading the list does not
  const editable = useActor().can(DESK_ACCESS.shortcodes);
  // A clash is caught here when the item holding the code is on this page; the server refuses any other (409, naming it)
  const taken = new Map(items.filter((i) => i.shortCode).map((i) => [i.shortCode!, i.id]));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Sales desk"
        title="Product codes"
        subtitle={`Three-letter shorthands for fast billing: type the code in order entry and the product comes up first.${editable ? '' : ' View only: billing staff set the codes.'}`}
      />
      <SearchFilterBar
        onClear={f.clear}
        className="mb-4"
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Product, SKU or code…', label: 'Search products' }}
        count={{ total: isLoading ? null : data?.total, capped: data?.capped, noun: ['product', 'products'] }}
        keysName="Product codes"
      />
      {/* The results keep their place under the search: a shorter answer never pulls the page up */}
      <ResultsRegion aria-busy={(isFetching && !isLoading) || undefined}>
      {!data && error ? (
        <LoadFailed error={error} onRetry={refetch} what="the products" />
      ) : isLoading ? (
        <SkeletonTable columns={3} rows={10} widths={[3, 1, 1.6]} label="Loading products…" />
      ) : items.length === 0 ? (
        <FilteredEmpty
          filtered={!!settled}
          noun="products"
          onClear={f.clear}
          hint="Search looks at the name, SKU, brand, HSN and code. Check the spelling, or clear the filters."
          empty={{ icon: Keyboard, title: 'No products yet', description: 'Products come from the item master.' }}
        />
      ) : (
        <div className="relative">
          <PageLoadingIndicator active={isFetching && !isLoading} />
          <TableScroll label="Product codes" className="card" floatingHeader>
            {/* The code and its buttons keep their widths whatever the search brings; the product takes the rest */}
            <Table className={PRODUCT_CODE_COLUMNS.min}>
              <THead>
                <TH>
                  <span className="inline-flex items-center gap-1.5">
                    <Keyboard className="h-4 w-4" /> Product
                  </span>
                </TH>
                <TH width={PRODUCT_CODE_COLUMNS.widths.code}>Code</TH>
                {/* The buttons' column only for those who set codes; for the others an empty edge as wide as its padding */}
                <TH width={editable ? PRODUCT_CODE_COLUMNS.widths.actions : '1.75rem'} />
              </THead>
              <TBody>
                {items.map((i) => (
                  <CodeRow key={`${i.id}-${i.shortCode ?? ''}`} item={{ id: i.id, name: i.name, sku: i.sku, shortCode: i.shortCode ?? null }} taken={taken} editable={editable} />
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="products" loading={isFetching && !isLoading} />
        </div>
      )}
      </ResultsRegion>
    </div>
  );
}
