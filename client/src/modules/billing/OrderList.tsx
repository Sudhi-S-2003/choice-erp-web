// Order List & Status Tracker (frontend-ui-spec.md §3 /billing/orders). Dashboard drill-downs add
// ?from=&to= (invoice day), type, by (a billing agent), checkedBy (a godown checker), driver, deliveredFrom=&deliveredTo=
// (delivery days), late=1 or 0 (alone or with the status, the driver or the search; with any other filter only inside placed or
// delivery days, order-sales order-list-plan.ts since 0.2.0 step 5-15), credit and issue filters.
// The register pages on the server with the service's own filters: the status, the search, the invoice days (invoiceFrom /
// invoiceTo) and, since the 19 Nov 2026 update (B2), who checked the pick (checkedBy), the driver (driverId), the delivery days and
// late delivery. A service older than that refuses those: the drill-down then says it comes with the update instead of
// showing a false "no orders". The drill-downs show as pills in the filter bar (29 Nov 2026; a row of badges with its own Clear
// before), each removable, all cleared by the bar's one "Clear filters".
// 0.2.0 step 2a-2: every drill-down is a filter of the service (B4: customer type, credit, issue and the billing agent who raised
// the order), so no window of the newest orders is filtered here any more. The register pages by cursor (useServerList: the
// cursor, sort and size in the address with the filters), newest first; the order number sorts with the search alone
// (order-sales order-list-plan.ts). The people named in the pills are read by id, not from a staff directory.
import { ClipboardList, Store, X } from 'lucide-react';
import { memo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { CreditStatusBadge, EmptyState, ORDER_STATUS, PageHeader, PriorityBadge, ResultsRegion, StatusBadge, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { LoadFailed, Notice } from '../../components/messages';
import { useCounterPickups, useOverview } from '../../hooks/useApi';
import { lateNeedsDates, useOrderPage, type OrderFilters, type OrderSort } from '../../hooks/usePagedLists';
import { useServerList } from '../../hooks/useServerList';
import { useNamesById } from '../../hooks/useNames';
import { formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { id, oneOf, range, text } from '../../hooks/useListFilters';
import { discrepancyLabel } from '../../domain/batchChoice';
import type { CreditStatus, CustomerType, DiscrepancyReason, OrderStatus } from '../../types';
import { CUSTOMER_TYPE_LABEL } from './Customers';
import { ORDER_COLUMNS } from './columns';
import { OrderDetailModal } from './OrderDetail';
import { TallyChip } from '../../components/TallyChip';
import { TALLY_STANDINGS, tallyFacet } from '../../components/tallyFilter';
import { DocNo } from '../../components/DocNo';
import { severalInvoices } from '../../domain/orderInvoices';
import { InvoiceNumbers } from '../documents/OrderInvoices';
import { isInvoiced } from '../../lib/docNo';

/** "Billed by Anu" from "billed by Anu": a pill starts with a capital. */
const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const FILTERS: (OrderStatus | 'ALL')[] = [
  'ALL',
  'DRAFT',
  'CREDIT_HOLD',
  'PRICE_HOLD',
  'PENDING_INVENTORY',
  'DISCREPANCY_FLAGGED',
  'RECHECK',
  'VERIFIED',
  'LOADING',
  'LOAD_CHECKED',
  'ASSIGNED_TO_VEHICLE',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURNED_TO_DEPOT',
  'COMPLETED_COUNTER',
  'CANCELLED',
];
const STATUSES = FILTERS.filter((f): f is OrderStatus => f !== 'ALL');
const CUSTOMER_TYPES = ['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'] as const satisfies readonly CustomerType[];
const CREDIT_STATUSES = ['APPROVED', 'WARNED', 'BLOCKED', 'OVERRIDDEN'] as const satisfies readonly CreditStatus[];
const ISSUES = ['DAMAGED', 'SHORTAGE', 'WRONG_BRAND', 'WRONG_BATCH', 'EXPIRED'] as const satisfies readonly DiscrepancyReason[];
/** The register's sorts (order-sales ORDER_SORT_COLUMNS): the time made, and the order number with the search alone. */
const ORDER_SORTS = ['createdAt', 'orderNo'] as const satisfies readonly OrderSort[];

/** Every filter of the register in the address; the drill-downs keep the dashboard's keys. */
const ORDER_FILTERS = {
  status: oneOf(STATUSES),
  q: text(),
  placed: range('placedFrom', 'placedTo'),
  invoiced: range('from', 'to'),
  delivered: range('deliveredFrom', 'deliveredTo'),
  type: oneOf(CUSTOMER_TYPES),
  by: id(),
  checkedBy: id(),
  driver: id(),
  late: oneOf(['1', '0'] as const),
  credit: oneOf(CREDIT_STATUSES),
  issue: oneOf(ISSUES),
  tally: oneOf(TALLY_STANDINGS),
};
/** The drill-downs with no control of their own: the bar's pills (the days show in their own range fields). */
const DRILL_KEYS = ['type', 'by', 'checkedBy', 'driver', 'late', 'credit', 'issue'] as const;

/** How many waiting pickups show before "Show all": a busy day's would push the orders off the screen. */
const PICKUPS_SHOWN = 4;

/** Verified counter-pickup orders still to be paid, each a button to its order. */
const WaitingPickups = memo(function WaitingPickups({ orders, onOpen }: { orders: NonNullable<ReturnType<typeof useCounterPickups>['data']>; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (orders.length === 0) return null;
  const chip = 'min-w-0 max-w-full truncate rounded-full bg-white px-3 py-1 text-xs font-semibold shadow-sm ring-1 ring-violet-200 hover:bg-violet-100 [@media(pointer:coarse)]:min-h-[44px]';
  return (
    <section className="mb-4 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
      <p className="flex items-start gap-2">
        <Store className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>
          <b>{orders.length}</b> verified counter-pickup order{orders.length > 1 ? 's' : ''} waiting for payment
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {(all ? orders : orders.slice(0, PICKUPS_SHOWN)).map((o) => (
          <button key={o.id} type="button" onClick={() => onOpen(o.id)} className={chip}>
            <span className="font-mono">{o.orderNo}</span> {o.customer.name}
          </button>
        ))}
        {orders.length > PICKUPS_SHOWN && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="px-2 py-1 text-xs font-semibold text-violet-800 underline [@media(pointer:coarse)]:min-h-[44px]">
            {all ? 'Show fewer' : `Show all ${orders.length}`}
          </button>
        )}
      </div>
    </section>
  );
});

export default function OrderList() {
  const [params] = useSearchParams();
  const list = useServerList({ filters: ORDER_FILTERS, sorts: ORDER_SORTS, sort: { by: 'createdAt', order: 'desc' } });
  const v = list.values;
  const filter: OrderStatus | 'ALL' = v.status || 'ALL';
  // The search lives in the address too (27 Nov 2026: it was lost on Back from an order), as the status and the days already did
  const q = v.q;
  const setQ = (s: string) => list.set('q', s);
  // F: ?open=<order id> opens one order (links from scanned documents).
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const status = v.status || undefined;
  const placed = v.placed;
  const dated = isRangeSet(v.placed) || isRangeSet(v.invoiced) || isRangeSet(v.delivered);
  const drilled = DRILL_KEYS.some((k) => !!v[k]);
  const needle = q.trim();
  // The order number sorts with the search alone (any other filter is 400 SORT_NOT_SUPPORTED); otherwise newest first
  const orderNoServed = !status && !dated && !drilled && !v.tally;
  const sortBy: OrderSort = orderNoServed ? list.sort.by : 'createdAt';
  const sortOrder = orderNoServed || list.sort.by === 'createdAt' ? list.sort.order : 'desc';
  // Every filter of the register as the service takes it. Late or on time with a filter that only the order of creation serves and no
  // days is not sent (400 SORT_NOT_SUPPORTED since 0.2.0 step 5-15): the screen asks for the days instead (lateNeedsDates)
  const filters: OrderFilters = {
    status,
    search: needle,
    invoiceFrom: v.invoiced.from || undefined,
    invoiceTo: v.invoiced.to || undefined,
    placedFrom: placed.from || undefined,
    placedTo: placed.to || undefined,
    checkedBy: v.checkedBy || undefined,
    driverId: v.driver || undefined,
    deliveredFrom: v.delivered.from || undefined,
    deliveredTo: v.delivered.to || undefined,
    late: v.late === '1' ? true : v.late === '0' ? false : undefined,
    customerType: v.type || undefined,
    creditStatus: v.credit || undefined,
    issue: v.issue || undefined,
    billingAgentId: v.by || undefined,
    tally: v.tally || undefined,
  };
  const lateBlocked = lateNeedsDates(filters);
  const paged = useOrderPage({ ...list.query, sortBy, sortOrder, ...filters, enabled: !lateBlocked });
  const { data: overview } = useOverview();
  const { data: pickups = [] } = useCounterPickups();
  // The people the pills name, read by id (no staff directory)
  const people = useNamesById('users', [v.by, v.checkedBy, v.driver].filter((x): x is string => !!x));
  const orders = paged.data?.rows ?? [];
  const loading = paged.isLoading;
  const failed = !paged.data && paged.error ? paged.error : null;
  const refreshing = paged.isFetching && !paged.isLoading;
  const counted = list.count(paged.data);
  // The chips count the whole register (the overview's figures); within a drill-down only the status shown has a count
  const byStatus: Partial<Record<OrderStatus, number>> = overview?.byStatus ?? {};
  const narrowedBeyondStatus = drilled || dated || !!needle || !!v.tally;
  const count = (s: OrderStatus): number | undefined => (narrowedBeyondStatus ? (s === filter ? (counted.total ?? undefined) : undefined) : (byStatus[s] ?? 0));
  const allCount = narrowedBeyondStatus ? (filter === 'ALL' ? (counted.total ?? undefined) : undefined) : Object.values(byStatus).reduce((s: number, n) => s + (n ?? 0), 0);
  // Anything the person chose that narrows the list (the status, a day, the search): the empty list then offers Clear filters
  const narrowed = filter !== 'ALL' || dated || !!needle || !!v.tally;
  const personName = (personId: string) => shortName(people.get(personId)?.fullName ?? personId);
  const setFilter = (f: OrderStatus | 'ALL') => list.set('status', f === 'ALL' ? '' : f);
  const clearDrill = () => {
    for (const k of DRILL_KEYS) list.set(k, '');
    list.set('placed', { from: '', to: '' });
    list.set('invoiced', { from: '', to: '' });
    list.set('delivered', { from: '', to: '' });
  };
  // The drill-downs with no control of their own, as the bar's pills: each one's remove button takes its key out of the
  // address, "Clear filters" takes them all
  const pills = DRILL_KEYS.filter((k) => !!v[k]).map((k) => ({
    id: k,
    text: upperFirst(drillWords(k, v[k])),
    onRemove: () => list.set(k, ''),
  }));
  function drillWords(k: (typeof DRILL_KEYS)[number], value: string): string {
    if (k === 'type') return CUSTOMER_TYPE_LABEL[value as CustomerType] ?? value;
    if (k === 'by') return `billed by ${personName(value)}`;
    if (k === 'checkedBy') return `checked by ${personName(value)}`;
    if (k === 'driver') return `driver ${personName(value)}`;
    if (k === 'credit') return value === 'OVERRIDDEN' ? 'credit override approved' : `credit ${value.toLowerCase()}`;
    if (k === 'late') return value === '0' ? 'delivered on time' : 'delivered after wanted-by';
    // The godown's words for the issue (0.1.0, A7: WRONG_BRAND and WRONG_BATCH included); an unknown one as its own words
    return discrepancyLabel(value);
  }

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Orders" subtitle="Every order and where it sits in the lifecycle." />

      {/* One filter bar (27 Nov 2026): the search, the three days and the status chips together, with the count and "Clear
          filters"; before, the search sat in the header, the days in a row of their own and 17 chips on two lines below.
          29 Nov 2026: the dashboard's drill-downs are its pills, so the page has one Clear */}
      <SearchFilterBar
        className="mb-4"
        search={{ value: q, onChange: setQ, placeholder: 'Order, invoice or customer…', label: 'Search orders' }}
        dates={[
          { id: 'placed', label: 'Placed', placeholder: 'Placed any day', value: placed, onChange: (r) => list.set('placed', r), max: businessToday() },
          { id: 'invoiced', label: 'Invoiced', placeholder: 'Invoiced any day', value: v.invoiced, onChange: (r) => list.set('invoiced', r), max: businessToday() },
          { id: 'delivered', label: 'Delivered', placeholder: 'Delivered any day', value: v.delivered, onChange: (r) => list.set('delivered', r), max: businessToday() },
        ]}
        filters={[tallyFacet(v.tally, (t) => list.set('tally', t))]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          allCount: allCount ?? null,
          onChange: (v) => setFilter(v as typeof filter),
          options: FILTERS.filter((f) => f !== 'ALL').map((f) => ({ value: f, label: ORDER_STATUS[f].label, count: count(f) ?? null })),
        }}
        count={{ total: loading ? null : counted.total, capped: counted.capped, noun: ['order', 'orders'] }}
        pills={pills}
        onClear={list.clear}
        keysName="Orders"
      />

      <WaitingPickups orders={pickups} onOpen={setOpenId} />


      {/* The results keep their place under the search and the status chips, whatever a filter brings */}
      <ResultsRegion aria-busy={refreshing || undefined}>
      {lateBlocked ? (
        <div className="space-y-3">
          <Notice>
            {`Orders ${v.late === '0' ? 'delivered on time' : 'delivered after wanted-by'} can be listed with the status, the driver or the search. With the other filters chosen here, choose the delivered or placed days too, or remove those filters.`}
          </Notice>
          <button type="button" onClick={() => list.set('late', '')} className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-brand-700">
            <X className="h-4 w-4" /> Remove the late filter
          </button>
        </div>
      ) : failed ? (
        <LoadFailed error={failed} onRetry={paged.refetch} what="the orders" />
      ) : loading ? (
        <SkeletonTable columns={8} rows={10} widths={[1.6, 2, 1.3, 1.1, 1.1, 1, 1, 1.2]} label="Loading orders…" />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={needle ? 'No orders match the search' : drilled ? 'No orders in this drill-down' : narrowed ? 'No orders match these filters' : 'No orders here yet'}
          description={
            needle
              ? 'Search looks at the order number, the invoice number and the customer name. Check the spelling, or clear the filters.'
              : drilled
                ? `Nothing on the dashboard figure you opened (on that day, or for that person, customer type, credit or issue). Clear the drill-down to see every order.`
                : narrowed
                  ? 'Try another status or day, or clear the filters to see every order.'
                  : 'Orders created at the billing desk appear here with their live status.'
          }
          {...(drilled && !needle ? { actionLabel: 'Clear the drill-down', onAction: clearDrill } : narrowed ? { actionLabel: 'Clear filters', onAction: list.clear } : {})}
        />
      ) : (
        <div className="relative">
        <PageLoadingIndicator active={refreshing} />
        <>
        {/* Below 768 px: one card per order, nothing to scroll sideways */}
        <ul className="space-y-2 md:hidden" aria-label="Orders">
          {orders.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => setOpenId(o.id)} className="card block w-full p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 active:bg-slate-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="whitespace-nowrap font-mono text-sm font-semibold text-slate-900">{o.orderNo}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={o.status} />
                    <CreditStatusBadge status={o.creditStatus} />
                  </span>
                </div>
                <div className="mt-1 break-words font-medium text-slate-900">{o.customer.name}</div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {o.wantedBy ? formatBusinessDate(o.wantedBy) : '—'} · {o.deliveryRequired ? 'Delivery' : 'Counter'} · {o.itemCount ?? o.items.length} line{(o.itemCount ?? o.items.length) > 1 ? 's' : ''}
                    {o.deliveredAt && <span className={o.deliveredLate ? 'font-semibold text-rose-700' : undefined}> · delivered {formatBusinessDate(o.deliveredAt)}{o.deliveredLate ? ', late' : ''}</span>}
                  </span>
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-slate-900">{formatINR(o.grandTotal)}</span>
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {o.paymentMode}
                  {o.amountReceived > 0 && <span className="text-emerald-600"> · paid {formatINR(o.amountReceived)}</span>}
                </div>
              </button>
            </li>
          ))}
        </ul>
        <TableScroll label="Orders" stickyFirst floatingHeader className="card hidden md:block">
          {/* Every column at every width: a narrow window scrolls the table sideways instead of hiding Payment and Updated.
              The columns keep their widths whatever the search or the status brings; the customer takes the rest. */}
          <Table className={ORDER_COLUMNS.min}>
            <THead>
              <TH width={ORDER_COLUMNS.widths.order} sort={orderNoServed ? list.sortOf('orderNo') : undefined} onSort={orderNoServed ? () => list.onSort('orderNo') : undefined}>
                Order
              </TH>
              <TH>Customer</TH>
              {/* The total right after the customer (27 Nov 2026): at a laptop's width the table scrolls, and the figure people
                  look for first was the sixth column, off the screen */}
              <TH numeric width={ORDER_COLUMNS.widths.total}>
                Total
              </TH>
              <TH width={ORDER_COLUMNS.widths.status}>Status</TH>
              <TH width={ORDER_COLUMNS.widths.wantedBy}>Wanted by</TH>
              <TH width={ORDER_COLUMNS.widths.credit}>Credit</TH>
              <TH width={ORDER_COLUMNS.widths.payment}>Payment</TH>
              <TH width={ORDER_COLUMNS.widths.updated}>Updated</TH>
            </THead>
            <TBody>
              {orders.map((o) => (
                <TR key={o.id} onOpen={() => setOpenId(o.id)}>
                  <TD>
                    {/* An urgent order's badge goes under its number when the column has no room beside it */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="whitespace-nowrap font-mono font-semibold text-slate-900">{o.orderNo}</span>
                      <PriorityBadge priority={o.priority} />
                    </div>
                    {/* An invoiced sale whose number Tally has not given yet shows the chip (0.2.0 step 4-5) */}
                    {/* With an invoice for each godown: every number, with its godown and its own place in Tally */}
                    {severalInvoices(o).length > 0 ? (
                      <InvoiceNumbers invoices={severalInvoices(o)} short tallyChip className="mt-0.5 text-xs text-slate-500" />
                    ) : (
                      <>
                        <div className="whitespace-nowrap text-xs text-slate-400">{isInvoiced(o) ? <DocNo no={o.invoiceNo} tally={{ kind: 'SALES', docId: o.id }} short /> : '—'}</div>
                        <TallyChip kind="SALES" docId={o.id} className="mt-0.5" />
                      </>
                    )}
                  </TD>
                  <TD>
                    <div className="break-words font-medium text-slate-900">{o.customer.name}</div>
                    <div className="break-words text-xs text-slate-500">
                      {o.customer.area} · <span className="whitespace-nowrap">{(o.itemCount ?? o.items.length)} line{(o.itemCount ?? o.items.length) > 1 ? 's' : ''}</span>
                    </div>
                  </TD>
                  <TD numeric className="font-semibold">
                    {formatINR(o.grandTotal)}
                    {o.isInterState && <div className="text-[11px] font-medium text-violet-600">IGST</div>}
                  </TD>
                  <TD nowrap>
                    <StatusBadge status={o.status} />
                  </TD>
                  <TD className="text-xs text-slate-600">
                    <span className="whitespace-nowrap">{o.wantedBy ? formatBusinessDate(o.wantedBy) : '—'}</span>
                    <div className="text-slate-400">{o.deliveryRequired ? 'Delivery' : 'Counter'}</div>
                    {o.deliveredAt && (
                      <div className={o.deliveredLate ? 'font-semibold text-rose-700' : 'text-slate-500'}>
                        delivered <span className="whitespace-nowrap">{formatBusinessDate(o.deliveredAt)}</span>
                        {o.deliveredLate ? ' · late' : ''}
                      </div>
                    )}
                  </TD>
                  <TD nowrap>
                    <CreditStatusBadge status={o.creditStatus} />
                  </TD>
                  <TD nowrap className="text-xs">
                    {o.paymentMode}
                    {o.amountReceived > 0 && <div className="text-emerald-600">paid {formatINR(o.amountReceived)}</div>}
                  </TD>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatInstant(o.updatedAt)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
        </>
        <Pagination {...list.bar(paged.data, refreshing)} noun="orders" />
        </div>
      )}
      </ResultsRegion>
      <OrderDetailModal orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
