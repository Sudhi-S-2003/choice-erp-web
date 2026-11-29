// Billing > Near expiry (release 0.1.0 A8; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.1, 7.5 and 7.7): every batch
// with free stock that is near expiry, on its last day to sell or expired, soonest first, from GET /inventory/near-expiry. The
// full set behind each stock note: the notes carry the first rows, this list holds them all. No cost.
//
// - Paged on the server by keyset (expiry date, then batch): at most 100 rows a page, no total, so the page bar reads "of 75+"
//   while more pages follow. Each page is read with the cursor the page before gave, exactly as it came; the pages already
//   seen can be opened again. A page of 60 rows or more renders only the rows in view (TanStack Virtual).
// - Filters in the address bar, `?stage=LAST_DAY&godown=<id>&item=<id>`, so a view survives a refresh and Back,
//   and the stock notes' neutral `/near-expiry?stage=<STAGE>` link (resolved per person to this page for billing) opens on its
//   stage. A value the list does not know is dropped. Another filter, or another page size, starts at page 1. The shared filter
//   bar (29 Nov 2026; a card of its own before): the stage as single-choice chips (several stages come only from a link, shown
//   as a pill), the godown as a dropdown, the item as a filter searched on the server (a picker on the right with a pill of its
//   own until 29 Nov 2026), shown as a pill and cleared with the rest.
// - Readable with inventory:stock_read, order:create or inventory:pick_verify (the route's own permissions; the menu item and
//   the page's access check read them from it).
//
// Keys: Tab through the stage chips (Enter or Space chooses one), the godown and item fields (Enter, Space or Down opens;
// typing searches), Clear filters and the table; [ and ] or PageUp and PageDown turn the page (keys.ts `pageMove`).
import { CalendarX2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ApiNearExpiryRow } from '../../api/billingStock';
import { LoadFailed } from '../../components/messages';
import { type SelectOption } from '../../components/SearchSelect';
import { SearchFilterBar, type FilterFacet } from '../../components/SearchFilterBar';
import { VirtualList, tableSpacer, type RowMeasure } from '../../components/VirtualList';
import {
  EmptyState,
  MappedBadge,
  PageHeader,
  PageLoadingIndicator,
  Pagination,
  ResultsRegion,
  SkeletonTable,
  Table,
  TableScroll,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cx,
  type StatusLook,
} from '../../components/ui';
import { daysLeftWords } from '../../domain/batchChoice';
import { batchLabel } from '../../domain/inventory';
import {
  EXPIRY_STAGES,
  nearExpiryFiltered,
  nearExpiryFiltersOf,
  STAGE_LABEL,
  STAGE_MEANING,
  withNearExpiryFilter,
  type ExpiryStage,
  type NearExpiryFilterKey,
} from '../../domain/nearExpiry';
import { useGodowns, useItemSearch, useItemViews } from '../../hooks/useApi';
import { useKeysetPager, useNearExpiryPage } from '../../hooks/useBillingReads';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { andList, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { formatBusinessDate } from '../../lib/time';

/** A stage's badge; a stage the screen does not know shows as its own words in grey. */
export const STAGE_LOOK: Record<ExpiryStage, StatusLook> = {
  NEAR_EXPIRY: { label: STAGE_LABEL.NEAR_EXPIRY, tone: 'amber' },
  LAST_DAY: { label: STAGE_LABEL.LAST_DAY, tone: 'rose' },
  EXPIRED: { label: STAGE_LABEL.EXPIRED, tone: 'slate' },
};

/** The columns' widths (the item takes the rest), so a filter or a page never moves them; the table's least width. */
const WIDTHS = { batch: '10rem', godown: '11rem', expires: '8rem', left: '13rem', free: '8rem' };
// The other columns take 50rem (800 px); the item, which takes the rest, needs 12rem of its own plus its padding: below that a
// fixed-layout table squeezed it to ~140 px and long names painted over the batch column (owner's screenshot, 27 Nov 2026)
const MIN_WIDTH = 'min-w-[1024px]';
const COLUMNS = 6;
const PAGE_SIZES = [25, 50, 100] as const;

export default function NearExpiry() {
  const [params, setParams] = useSearchParams();
  const filters = nearExpiryFiltersOf(params);
  const filterKey = JSON.stringify(filters);
  const pager = useKeysetPager(filterKey);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useNearExpiryPage(filters, pager.cursor, pager.pageSize);
  // This page's own answer (not the last page's, kept on screen while it loads) says where the next one starts
  const remember = pager.remember;
  const page = pager.page;
  const nextCursor = data?.nextCursor ?? null;
  const own = !!data && !isPlaceholderData;
  useEffect(() => {
    if (own) remember(page, nextCursor);
  }, [own, page, nextCursor, remember]);
  const rows = data?.items ?? [];
  const refreshing = isFetching && !isLoading;
  const filtered = nearExpiryFiltered(filters);
  const setFilter = (key: NearExpiryFilterKey, value: string | null) => setParams((p) => withNearExpiryFilter(p, key, value), { replace: true });
  const clearFilters = () => setParams({}, { replace: true });

  // The item filter searches the server as you type (one page of matches per pause), never the whole catalogue
  const [itemText, setItemText] = useState('');
  const itemSearch = useItemSearch(useDebouncedValue(itemText));
  const items = itemSearch.data?.rows;
  const itemOptions = useMemo<SelectOption[]>(() => (items ?? []).map((i) => ({ value: i.id, label: i.name, hint: i.sku })), [items]);
  // The chosen item's name when the matches are for other text: the rows, the matches, else the item read by id
  const named = filters.itemId ? (rows.find((r) => r.itemId === filters.itemId)?.itemName ?? items?.find((i) => i.id === filters.itemId)?.name) : undefined;
  const byId = useItemViews(filters.itemId && !named && data ? [filters.itemId] : []);
  const itemName = named ?? (filters.itemId ? (byId.items.get(filters.itemId)?.name ?? 'one item') : undefined);

  // Godowns are a handful: every one of the book, inactive ones too (their stock may still be there). The item, searched on
  // the server, is a filter of the bar like the godown (29 Nov 2026: a picker on the right with a pill of its own before)
  const { data: godowns = [] } = useGodowns();
  const godownId = filters.godownId ?? '';
  const itemId = filters.itemId ?? '';
  const facets = useMemo<FilterFacet[]>(
    () => [
      {
        id: 'godown',
        label: 'Godown',
        value: godownId,
        allLabel: 'All godowns',
        inline: true,
        options: godowns.map((g) => ({ value: g.id, label: `${shortGodown(g.name)}${g.active ? '' : ' (inactive)'}` })),
        onChange: (v: string) => setParams((p) => withNearExpiryFilter(p, 'godown', v || null), { replace: true }),
      },
      {
        id: 'item',
        label: 'Item',
        value: itemId,
        allLabel: 'All items',
        options: itemOptions,
        onChange: (v: string) => setParams((p) => withNearExpiryFilter(p, 'item', v || null), { replace: true }),
        search: { placeholder: 'SKU, name, barcode or shortcode', onSearch: setItemText, loading: itemSearch.isFetching, total: itemSearch.data?.total, capped: itemSearch.data?.capped, selectedName: itemName },
      },
    ],
    [godowns, godownId, itemId, itemOptions, itemSearch.isFetching, itemSearch.data, itemName, setParams],
  );
  // In force without a control of the bar's own: several stages (only from a link)
  const pills = severalStagesText(filters.stages) ? [{ id: 'stages', text: severalStagesText(filters.stages)!, onRemove: () => setFilter('stage', null) }] : [];

  const box = useRef<HTMLDivElement>(null);
  const seen = (page - 1) * pager.pageSize + rows.length;
  const stageWords = filters.stages ? andList(filters.stages.map((s) => STAGE_MEANING[s])) : 'near expiry, on their last day or expired';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Billing"
        title="Near expiry"
        subtitle={`Batches with free stock, soonest expiry first${data ? `, counted from ${formatBusinessDate(data.businessDate)}; the near-expiry window is ${data.nearExpiryDays} days` : ''}. Offer these first; expired stock cannot be sold.`}
      />

      <SearchFilterBar
        filters={facets}
        chips={{ id: 'stage', label: 'Stage', value: stageChipValue(filters.stages), options: STAGE_CHIPS, onChange: (v) => setFilter('stage', v || null) }}
        pills={pills}
        onClear={clearFilters}
        keysName="Near expiry"
      />

      {/* The results keep their place while the filters change: a shorter answer never pulls the filters up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the batches near expiry" />
        ) : !data ? (
          <SkeletonTable columns={COLUMNS} rows={8} widths={[2.4, 1.2, 1.2, 1, 1.4, 1]} label="Loading the batches near expiry…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CalendarX2}
            title={page > 1 ? 'No more batches' : filtered ? 'No batches match these filters' : 'Nothing near expiry'}
            description={
              page > 1
                ? 'Every batch is on the pages before.'
                : filtered
                  ? `No batch with free stock ${stageWords}${filters.godownId ? ' in that godown' : ''}${filters.itemId ? ' for that item' : ''}. Clear the filters to see every batch.`
                  : 'No batch with free stock is near expiry, on its last day or expired.'
            }
            {...(filtered && page === 1 ? { actionLabel: 'Clear the filters', onAction: clearFilters } : page > 1 ? { actionLabel: 'Back to the first page', onAction: () => pager.setPage(1) } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <TableScroll label="Batches near expiry" stickyFirst floatingHeader className="card" scrollRef={box}>
              <Table className={MIN_WIDTH}>
                <THead>
                  <TH>Item</TH>
                  <TH width={WIDTHS.batch}>Batch</TH>
                  <TH width={WIDTHS.godown}>Godown</TH>
                  <TH width={WIDTHS.expires}>Expires</TH>
                  <TH width={WIDTHS.left}>Stage</TH>
                  <TH numeric width={WIDTHS.free}>
                    Free
                  </TH>
                </THead>
                <TBody>
                  <VirtualList rows={rows} scrollRef={box} estimate={56} getKey={(r) => r.batchId} spacer={tableSpacer(COLUMNS)}>
                    {(r, measure) => <NearExpiryRow key={r.batchId} row={r} measure={measure} />}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination
              page={page}
              pageSize={pager.pageSize}
              total={seen}
              more={!!nextCursor}
              onPageChange={(p) => pager.setPage(p)}
              onPageSizeChange={pager.setPageSize}
              pageSizeOptions={PAGE_SIZES}
              noun="batches"
              loading={refreshing}
            />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

/** One batch: its item, batch and lot, godown and bin, expiry, stage with the days left, and the free quantity. */
export function NearExpiryRow({ row: r, measure = {} }: { row: ApiNearExpiryRow; measure?: RowMeasure }) {
  const expired = r.daysLeft <= 0;
  return (
    <TR {...measure} className="align-top" muted={expired} hover={false}>
      <TD>
        <div className="break-words font-medium text-slate-900">{r.itemName}</div>
        <div className="whitespace-nowrap font-mono text-xs text-slate-500">{r.sku}</div>
      </TD>
      <TD nowrap className="font-mono">
        {batchLabel(r)}
      </TD>
      <TD>
        <div className="break-words">{shortGodown(r.godownName)}</div>
        {r.binCode && <div className="whitespace-nowrap text-xs text-slate-500">Bin {r.binCode}</div>}
      </TD>
      <TD nowrap>{formatBusinessDate(r.expiryDate)}</TD>
      <TD>
        <MappedBadge map={STAGE_LOOK} value={r.stage} />
        <div className={cx('mt-0.5 text-xs', r.daysLeft === 1 ? 'font-semibold text-rose-700' : 'text-slate-600')}>{daysLeftWords(r.daysLeft)}</div>
      </TD>
      <TD numeric nowrap>
        {formatQty(r.qtyFree, r.uomPrecision)} {r.uom}
      </TD>
    </TR>
  );
}

/** The stage chips: All, then each stage (no counts: the list pages by keyset and has no totals). One at a time. */
export const STAGE_CHIPS = EXPIRY_STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }));

/** The chips' value: '' for every stage, the one stage chosen, or the stages of a link joined (then no chip shows pressed). */
export const stageChipValue = (stages: readonly ExpiryStage[] | undefined) => (stages ?? []).join(',');

/** Several stages from a link, as the pill that says so ("Stages: Last day or Expired"); null for none or one. */
export function severalStagesText(stages: readonly ExpiryStage[] | undefined): string | null {
  if (!stages || stages.length < 2) return null;
  return `Stages: ${stages.map((s) => STAGE_LABEL[s]).join(' or ')}`;
}
