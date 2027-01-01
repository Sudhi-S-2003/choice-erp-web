// E: purchase orders — low stock to reorder (grouped by the supplier each item was last bought from),
// then the register (open / awaiting approval / received / all) with a link to raise a new one.
// Stage 8: the register pages on the server (GET /purchase/orders with the filter's statuses and the search), each
// chip's count is that filter's `totalItems`; the rows of the page on screen stay virtualised.
// 27 Nov 2026: the filters live in the address (?q=, ?status=, ?raisedFrom=&raisedTo=, ?expectedFrom=&expectedTo=), so Back
// from a purchase order keeps the view; the status is chips in the one filter bar, with the count under it.
// 0.2.0 step 2a-2: the register pages by cursor (useServerList: the cursor, sort and size in the address too), sorts on the
// server by raised date, expected date or total where the filters serve it, and its rows carry a line count, never the lines.
import { ChevronRight, ClipboardList, FilePlus2, PackagePlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { isRangeSet } from '../../components/DateRangeField';
import { Button, PageHeader, ResultsRegion, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { usePurchaseOrderCount, usePurchaseOrderPage } from '../../hooks/usePagedLists';
import { useReorderCounted } from '../../hooks/usePurchaseLists';
import { useServerList } from '../../hooks/useServerList';
import { servedSort } from '../../hooks/servedSort';
import { PO_SORTS, poSortsServed } from '../../api/procurement';
import { oneOf, range, text } from '../../hooks/useListFilters';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessToday, formatBusinessDate } from '../../lib/time';
import { shortGodown } from '../../lib/godown';
import type { PoRowView } from '../../domain/purchase';
import type { ReorderSuggestion } from '../../domain/reorder';
import type { PoStatus } from '../../types';
import { PO_STATUS_WIDTH, PoStatusBadge } from './shared';

type Filter = 'OPEN' | 'APPROVAL' | 'DONE' | 'ALL';
/** The status in the address: none is Open, the list's usual view. */
const FILTERS = ['OPEN', 'APPROVAL', 'DONE', 'ALL'] as const satisfies readonly Filter[];
const NONE: PoRowView[] = [];
const FILTER: Record<Filter, PoStatus[] | null> = {
  OPEN: ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'SENT', 'PARTLY_RECEIVED'],
  APPROVAL: ['AWAITING_APPROVAL'],
  DONE: ['RECEIVED', 'CLOSED', 'CANCELLED'],
  ALL: null,
};

/** What each filter holds, for the empty state: why nothing shows, and what to do next. */
const EMPTY: Record<Filter, { noun: string; title: string; description: string }> = {
  OPEN: {
    noun: 'open purchase orders',
    title: 'No open purchase orders',
    description: 'Every purchase order is received, closed or cancelled. Raise a new one, or pick All to see the history.',
  },
  APPROVAL: {
    noun: 'purchase orders awaiting approval',
    title: 'Nothing awaiting approval',
    description: 'Purchase orders above the approval limit wait here for the supervisor. None is waiting now.',
  },
  DONE: {
    noun: 'received or closed purchase orders',
    title: 'Nothing received or closed yet',
    description: 'Purchase orders move here once their goods are received, or when they are short-closed or cancelled.',
  },
  ALL: { noun: 'purchase orders', title: 'No purchase orders yet', description: 'Raise the first purchase order, or reorder from the low-stock list above.' },
};

export default function PurchaseOrders() {
  const navigate = useNavigate();
  const actor = useActor();
  const canRaise = actor.heldCan(DESK_ACCESS.poWork);
  const list = useServerList({
    filters: { q: text(), status: oneOf(FILTERS), raised: range('raisedFrom', 'raisedTo'), expected: range('expectedFrom', 'expectedTo') },
    sorts: PO_SORTS,
    sort: { by: 'createdAt', order: 'desc' },
  });
  const filter: Filter = list.values.status || 'OPEN';
  const setFilter = (v: Filter) => list.set('status', v === 'OPEN' ? '' : v);
  const search = list.values.q;
  const { raised, expected } = list.values;
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  // Another filter, search, sort or size opens on page 1 (no cursor)
  const settled = search.trim();
  // Raised and expected delivery ranges go to the server (expected dates order the list there); they count in every chip
  const dates = { from: raised.from, to: raised.to, expectedFrom: expected.from, expectedTo: expected.to };
  const dated = isRangeSet(raised) || isRangeSet(expected);
  // A status or a date range narrows the sorts the route serves (poSortsServed): the sort sent is one of them
  const sort = servedSort(list, poSortsServed({ statuses: FILTER[filter] !== null, raised: isRangeSet(raised), expected: isRangeSet(expected) }));
  const { data, isLoading, isFetching, error, refetch } = usePurchaseOrderPage({ ...list.query, sortBy: sort.sortBy, sortOrder: sort.sortOrder, statuses: FILTER[filter], search: settled, ...dates });
  const pos = data?.rows ?? NONE;
  const refreshing = isFetching && !isLoading;
  const counted = list.count(data);
  // Each chip's count: one row asked for under that filter (and the search), its `totalItems` read
  const openCount = usePurchaseOrderCount(FILTER.OPEN, settled, dates).data;
  const approvalCount = usePurchaseOrderCount(FILTER.APPROVAL, settled, dates).data;
  const doneCount = usePurchaseOrderCount(FILTER.DONE, settled, dates).data;
  const allCount = usePurchaseOrderCount(FILTER.ALL, settled, dates).data;
  const open = (p: PoRowView) => navigate(`/purchase/orders/${p.id}`);
  const raise = () => navigate('/purchase/orders/new');

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Purchase orders"
        subtitle="Raise a PO, get it approved when it is above the limit, mark it sent and receive against it."
        actions={
          canRaise && (
            <Button offline="ok" onClick={raise}>
              <FilePlus2 className="h-4 w-4" /> New purchase order
            </Button>
          )
        }
      />
      <ReorderPanel canRaise={canRaise} />
      <SearchFilterBar onClear={list.clear} search={{ value: search, onChange: (v) => list.set('q', v), placeholder: 'PO number or supplier', label: 'Search purchase orders' }}
        dates={[
          { id: 'raised', label: 'Raised', placeholder: 'Raised any day', value: raised, onChange: (r) => list.set('raised', r), max: businessToday() },
          { id: 'expected', label: 'Expected', placeholder: 'Expected any day', value: expected, onChange: (r) => list.set('expected', r), lookAhead: true },
        ]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          defaultValue: 'OPEN',
          allCount: allCount ?? null,
          onChange: (v) => setFilter(v as Filter),
          options: [
            { value: 'OPEN', label: 'Open', count: openCount ?? null },
            { value: 'APPROVAL', label: 'Awaiting approval', count: approvalCount ?? null },
            { value: 'DONE', label: 'Received / closed', count: doneCount ?? null },
          ],
        }}
        count={{ total: isLoading ? null : counted.total, capped: counted.capped, noun: ['purchase order', 'purchase orders'] }}
        keysName="Purchase orders"
      />
      {/* The results keep their place while the search or the filter changes: the filter bar never moves */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the purchase orders" />
        ) : isLoading ? (
          <SkeletonTable columns={8} rows={8} widths={[1.4, 2, 1.2, 1.1, 1.1, 1, 1.2, 0.3]} label="Loading purchase orders…" />
        ) : pos.length === 0 ? (
          // A search or a date narrows it: say so and offer Clear filters; the status alone keeps its own words
          <FilteredEmpty
            filtered={dated || !!settled}
            noun={EMPTY[filter].noun}
            onClear={list.clear}
            hint={
              dated
                ? 'Raised is the day the PO was made; expected is the delivery day it gives. Choose other dates, or clear the filters.'
                : "Search looks at the PO number and the supplier's name and code. Check the spelling, or clear the filters."
            }
            empty={{
              icon: ClipboardList,
              title: EMPTY[filter].title,
              description: EMPTY[filter].description,
              ...(canRaise && (filter === 'OPEN' || filter === 'ALL') ? { actionLabel: 'New purchase order', onAction: raise } : {}),
            }}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest purchase orders" />}
            {/* Phone and small tablet: one card per PO */}
            <div ref={cardBox} className="md:hidden">
              <ul className="space-y-2" aria-label="Purchase orders">
                <VirtualList rows={pos} scrollRef={cardBox} estimate={132} getKey={(p) => p.id} spacer={blockSpacer}>
                  {(p, measure) => (
                    <li {...measure} className="pb-2">
                      <button type="button" onClick={() => open(p)} className="card block min-h-[48px] w-full p-4 text-left hover:bg-brand-50/40">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[13px] font-semibold text-slate-900">{p.poNo}</span>
                          <PoStatusBadge status={p.status} />
                        </div>
                        <div className="mt-1 break-words font-medium text-slate-900">{p.supplier.name}</div>
                        <div className="mt-0.5 break-words text-xs text-slate-600">
                          {shortGodown(p.godown.name)} · expected {formatBusinessDate(p.expectedDate)} · {countOf(p.lineCount, 'line')}
                        </div>
                        <div className="mt-2 flex items-baseline justify-between gap-2">
                          <span className="text-xs text-slate-600">{p.pendingQty > 0 ? `Pending ${p.pendingQty.toLocaleString('en-IN')}` : 'Nothing pending'}</span>
                          <span className="font-semibold tabular-nums text-slate-900">{formatINR(p.grandTotal)}</span>
                        </div>
                      </button>
                    </li>
                  )}
                </VirtualList>
              </ul>
            </div>
            {/* From 768 px: the register */}
            {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding Godown and Pending qty.
                Fixed column widths: a search or a filter changes the rows, never where the columns are */}
            <TableScroll label="Purchase orders" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
              <Table className="min-w-[940px]">
                <THead>
                  <TH width="8rem" {...sort.th('createdAt')}>
                    PO
                  </TH>
                  <TH>Supplier</TH>
                  <TH width="7.5rem">Godown</TH>
                  <TH width="7rem" {...sort.th('expectedDate')}>
                    Expected
                  </TH>
                  <TH numeric width="8rem" {...sort.th('grandTotal')}>
                    Total
                  </TH>
                  <TH numeric width="7rem">
                    Pending qty
                  </TH>
                  <TH width={PO_STATUS_WIDTH}>Status</TH>
                  <TH width="2.75rem">
                    <span className="sr-only">Open</span>
                  </TH>
                </THead>
                <TBody>
                  <VirtualList rows={pos} scrollRef={tableBox} estimate={61} getKey={(p) => p.id} spacer={tableSpacer(8)}>
                    {(p, measure) => (
                      <TR {...measure} onOpen={() => open(p)}>
                        <TD nowrap>
                          <div className="font-mono text-[13px] font-semibold text-slate-900">{p.poNo}</div>
                          <div className="text-xs text-slate-600">{formatBusinessDate(p.createdAt)}</div>
                        </TD>
                        <TD>
                          <div className="break-words font-medium text-slate-900">{p.supplier.name}</div>
                          <div className="whitespace-nowrap text-xs text-slate-600">{countOf(p.lineCount, 'line')}</div>
                        </TD>
                        <TD className="break-words text-slate-600">{shortGodown(p.godown.name)}</TD>
                        <TD nowrap className="text-slate-600">
                          {formatBusinessDate(p.expectedDate)}
                        </TD>
                        <TD numeric className="font-semibold">
                          {formatINR(p.grandTotal)}
                        </TD>
                        <TD numeric className={p.pendingQty > 0 ? 'text-slate-900' : 'text-slate-600'}>
                          {p.pendingQty > 0 ? p.pendingQty.toLocaleString('en-IN') : '—'}
                        </TD>
                        <TD nowrap>
                          <PoStatusBadge status={p.status} />
                        </TD>
                        <TD data-arrow className="text-slate-600">
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </TD>
                      </TR>
                    )}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...list.bar(data, refreshing)} noun="purchase orders" />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

/** Items shown per supplier before "Show all": the orders below are what the page is for. */
const REORDER_SHOWN = 3;

/** Low-stock items grouped by the supplier they were last bought from; one PO per supplier, pre-filled. */
function ReorderPanel({ canRaise }: { canRaise: boolean }) {
  const { data: reorder, error, refetch } = useReorderCounted();
  const navigate = useNavigate();
  const [all, setAll] = useState(false);
  const list = reorder?.rows ?? [];
  if (error && !reorder) return <LoadFailed error={error} onRetry={refetch} what="the low-stock list" />;
  if (list.length === 0) return null;
  // The service's own count of items at or below their reorder level; the panel shows the first 500 of them
  const total = Math.max(reorder?.total ?? 0, list.length);
  const groups = new Map<string, { supplierId: string; supplierName: string; items: ReorderSuggestion[] }>();
  for (const r of list) {
    const key = r.supplierId ?? '';
    if (!groups.has(key)) groups.set(key, { supplierId: key, supplierName: r.supplierName ?? 'Not bought before', items: [] });
    groups.get(key)!.items.push(r);
  }
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold text-slate-900">
          Low stock to reorder · {total.toLocaleString('en-IN')}
          {total > list.length && <span className="ml-1 text-xs font-normal text-slate-600">(the first {list.length.toLocaleString('en-IN')} shown)</span>}
        </h2>
        <span className="text-xs text-slate-500">Suggested: enough to reach twice the reorder level, after what is available and on order. Change it on the PO.</span>
      </div>
      <div className="divide-y divide-slate-100">
        {[...groups.values()].map((g) => {
          const toOrder = g.items.filter((r) => r.suggestedQty > 0);
          const raise = () => navigate(`/purchase/orders/new?items=${toOrder.map((r) => r.itemId).join(',')}${g.supplierId ? `&supplier=${g.supplierId}` : ''}`);
          return (
            <div key={g.supplierId || 'none'} className="px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">{g.supplierName}</span>
                {canRaise && toOrder.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={raise}>
                    <PackagePlus className="h-4 w-4" /> Raise PO · {countOf(toOrder.length, 'item')}
                  </Button>
                )}
              </div>
              <TableScroll label="Order lines">
                <Table density="compact" className="min-w-[520px] tabular-nums">
                  <THead>
                    <TH>Item</TH>
                    <TH numeric>Available / reorder at</TH>
                    <TH numeric>On order</TH>
                    <TH numeric>Suggested</TH>
                  </THead>
                  <TBody>
                    {(all ? g.items : g.items.slice(0, REORDER_SHOWN)).map((r) => (
                      <TR key={r.itemId}>
                        <TD className="min-w-[12rem]">
                          <span className="font-mono text-xs text-slate-600">{r.sku}</span> {r.name}
                        </TD>
                        <TD numeric>
                          <b className="text-rose-700">{formatQty(r.available, r.precision)}</b> / {r.reorderLevel > 0 ? formatQty(r.reorderLevel, r.precision) : 'no level'} {r.uom}
                        </TD>
                        <TD numeric className="text-sky-700">
                          {r.onOrder > 0 ? formatQty(r.onOrder, r.precision) : '—'}
                        </TD>
                        <TD numeric className="font-semibold">
                          {r.suggestedQty > 0 ? `${formatQty(r.suggestedQty, r.precision)} ${r.uom} at ${formatRate(r.rate)}` : <span className="font-normal text-slate-600">covered by open POs</span>}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            </div>
          );
        })}
      </div>
      {[...groups.values()].some((g) => g.items.length > REORDER_SHOWN) && (
        <div className="border-t border-slate-100 px-2 py-1 text-center">
          <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${list.length.toLocaleString('en-IN')} items`}
          </Button>
        </div>
      )}
    </section>
  );
}
