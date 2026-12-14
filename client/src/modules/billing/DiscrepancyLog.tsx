// Web 0.1.0 (26 Nov 2026): the pick discrepancy log, the second view of Billing > Discrepancies (?view=log). Every line a
// godown checker flagged when verifying a pick (short, damaged, expired, wrong brand, wrong batch), newest first, from GET
// /inventory/discrepancies (inventory:pick_view or inventory:discrepancy_flag). The first view settles the flagged orders;
// this one is the history: which items and godowns go wrong, how often, and why. Read only: a discrepancy has no state of
// its own, the order carries it.
// Filters go to the service and live in the address (?q=&reason=&godown=&from=&to=): the search (order number, SKU or item
// name, sent once typing pauses), the reason, the godown and the date verified (the shared DateRangeField in SearchFilterBar).
// Renders: a keystroke re-renders the bar only until the search settles (350 ms), then this list and the new page's rows;
// rows are memoized on their entry and the godown's name, so a refetch with the same rows redraws none of them.
import { ClipboardX } from 'lucide-react';
import { memo, useCallback, useMemo } from 'react';
import { DISCREPANCY_REASONS, type ApiDiscrepancy } from '../../api/godownLookups';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar, type FilterFacet } from '../../components/SearchFilterBar';
import { Badge, EmptyState, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { batchLabel, DISCREPANCY_LABELS } from '../../domain/inventory';
import { useGodowns } from '../../hooks/useApi';
import { useSettled } from '../../hooks/usePagedLists';
import { id, oneOf, range, text } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import { useDiscrepancyLog } from '../../hooks/useScreens010';
import { countText } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { businessToday, formatInstant } from '../../lib/time';

const REASON_OPTIONS = DISCREPANCY_REASONS.map((r) => ({ value: r, label: DISCREPANCY_LABELS[r] }));
const PAGE_SIZES = [25, 50, 100] as const;
const WIDTHS = [1, 1.3, 2.2, 1, 1.4, 1.6];
/** The address keys as before (?q=&reason=&godown=&from=&to=); any change drops the cursor. One order: by the time checked. */
const LOG_FILTERS = { q: text('q', 100), reason: oneOf(DISCREPANCY_REASONS, 'reason'), godown: id('godown'), verified: range() };
const LOG_SORTS = ['verifiedAt'] as const;

export function DiscrepancyLog() {
  // 0.2.0 step 2a-2: paged by cursor (useServerList: the cursor and size in the address, no page number kept here)
  const list = useServerList({ filters: LOG_FILTERS, sorts: LOG_SORTS, sort: { by: 'verifiedAt', order: 'desc' }, pageSizes: PAGE_SIZES, defaultSize: 25 });
  const { q: typed, reason, godown: godownId, verified } = list.values;
  const search = useSettled(typed.trim(), 350);
  const { from, to } = verified;
  const filters = useMemo(() => ({ reason, godownId, search, from, to }), [reason, godownId, search, from, to]);
  const { data, error, isLoading, isFetching, refetch } = useDiscrepancyLog(filters, list.query);
  const counted = list.count(data);
  const refreshing = isFetching && !isLoading;
  const { data: godowns = [] } = useGodowns();
  const godownName = useMemo(() => new Map(godowns.map((g) => [g.id, shortGodown(g.name)])), [godowns]);

  const setList = list.set;
  const set = useCallback((key: 'q' | 'reason' | 'godown', value: string) => setList(key, value as never), [setList]);
  const setRange = useCallback((r: { from: string; to: string }) => setList('verified', r), [setList]);
  const clear = list.clear;
  const searchBox = useMemo(() => ({ value: typed, onChange: (v: string) => set('q', v), placeholder: 'Order number, SKU or item…', label: 'Search the discrepancy log' }), [typed, set]);
  const facets = useMemo<FilterFacet[]>(
    () => [
      { id: 'reason', label: 'Reason', value: reason, options: REASON_OPTIONS, onChange: (v) => set('reason', v), allLabel: 'Every reason' },
      { id: 'godown', label: 'Godown', value: godownId, options: godowns.map((g) => ({ value: g.id, label: shortGodown(g.name) })), onChange: (v) => set('godown', v), allLabel: 'Every godown' },
    ],
    [reason, godownId, godowns, set],
  );
  const dates = useMemo(() => [{ id: 'verified', label: 'Date checked', value: { from, to }, onChange: setRange, max: businessToday() }], [from, to, setRange]);
  const filtered = !!(typed || reason || godownId || from || to);
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-4">
      <SearchFilterBar onClear={clear} search={searchBox} filters={facets} dates={dates} keysName="Discrepancy log" />
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the discrepancy log" />
        ) : !data ? (
          <SkeletonTable columns={6} rows={8} widths={WIDTHS} label="Loading the discrepancy log…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ClipboardX}
            title={filtered ? 'No discrepancy matches these filters' : 'No discrepancy flagged yet'}
            description={filtered ? 'Try another reason, godown or date range, or clear the filters.' : 'Lines the godown flags while checking a pick show here: short, damaged, expired, wrong brand or wrong batch.'}
            {...(filtered ? { actionLabel: 'Clear the filters', onAction: clear } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest entries" />}
            <div className="card">
              <div className="border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
                {counted.total === null ? <>Flagged lines, newest first</> : <><b className="text-slate-800">{countText(counted.total, counted.capped)}</b> flagged {counted.total === 1 && !counted.capped ? 'line' : 'lines'}, newest first</>}
              </div>
              <TableScroll label="Pick discrepancy log" className="rounded-b-2xl" stickyFirst floatingHeader>
                <Table className="min-w-[980px] tabular-nums">
                  <THead>
                    <TH width="9rem">Checked</TH>
                    <TH width="11rem">Order</TH>
                    <TH>Item</TH>
                    <TH width="9rem">Godown</TH>
                    <TH numeric width="9rem">
                      Wanted · found
                    </TH>
                    <TH width="15rem">Reason</TH>
                  </THead>
                  <TBody>
                    {rows.map((r) => (
                      <DiscrepancyRow key={r.id} row={r} godown={r.godownId ? godownName.get(r.godownId) : undefined} />
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            </div>
            <Pagination {...list.bar(data, refreshing)} noun="lines" />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

const reasonWords = (r: ApiDiscrepancy) => r.reasonLabel ?? DISCREPANCY_LABELS[r.reason as keyof typeof DISCREPANCY_LABELS] ?? r.reason;
const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

const DiscrepancyRow = memo(function DiscrepancyRow({ row, godown }: { row: ApiDiscrepancy; godown: string | undefined }) {
  return (
    <TR hover={false}>
      <TD nowrap className="text-xs text-slate-600">
        {formatInstant(row.verifiedAt)}
      </TD>
      <TD className="break-words">
        <span className="font-mono text-xs font-semibold text-slate-900">{row.orderNo ?? '—'}</span>
        {row.customerName && <span className="block text-xs text-slate-500">{row.customerName}</span>}
      </TD>
      <TD className="min-w-[12rem] break-words">
        <span className="font-medium text-slate-900">{row.itemName ?? row.sku ?? row.itemId}</span>
        <span className="block text-xs text-slate-500">
          {[row.sku, row.batchNumber && `batch ${batchLabel({ batchNumber: row.batchNumber, lot: row.lot })}`, row.pickedBatchNumber && `picked ${batchLabel({ batchNumber: row.pickedBatchNumber, lot: row.pickedLot })}`].filter(Boolean).join(' · ')}
        </span>
      </TD>
      <TD className="break-words text-xs">{godown ?? '—'}</TD>
      <TD numeric nowrap>
        {qty(row.requestedQty)} · <span className={row.verifiedQty < row.requestedQty ? 'font-semibold text-rose-700' : ''}>{qty(row.verifiedQty)}</span>
      </TD>
      <TD className="break-words">
        <Badge tone={row.reason === 'DAMAGED' || row.reason === 'EXPIRED' ? 'rose' : 'amber'}>{reasonWords(row)}</Badge>
        {row.notes && <span className="mt-0.5 block text-xs text-slate-600">{row.notes}</span>}
      </TD>
    </TR>
  );
});
