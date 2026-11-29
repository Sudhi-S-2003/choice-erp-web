// Order List & Status Tracker (frontend-ui-spec.md §3 /billing/orders). Dashboard drill-downs add
// ?from=&to= (invoice day), type, by (a billing agent), checkedBy (a godown checker), driver, deliveredFrom=&deliveredTo=
// (delivery days), late=1 (with the delivery days), credit and issue filters.
// The register pages on the server with the service's own filters: the status, the search, the invoice days (invoiceFrom /
// invoiceTo) and, since the 19 Nov 2026 update (B2), who checked the pick (checkedBy), the driver (driverId), the delivery days and
// late delivery. A service older than that refuses those: the drill-down then says it comes with the update instead of
// showing a false "no orders". Customer type, credit and a godown's issue are on the rows only, so those drill-downs filter
// the newest 500 orders of the period and say so. A billing agent (`by`) has no filter on the service: that drill-down says
// it is not available. The drill-downs show as pills in the filter bar (29 Nov 2026; a row of badges with its own Clear
// before), each removable, all cleared by the bar's one "Clear filters".
import { ClipboardList, Store, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { countOf, shortName } from '../../lib/format';
import { CreditStatusBadge, EmptyState, ORDER_STATUS, PageHeader, PriorityBadge, ResultsRegion, StatusBadge, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { LoadFailed, Notice } from '../../components/messages';
import { useCounterPickups, useOverview, useUsers } from '../../hooks/useApi';
import { ORDER_WINDOW, useOrderPage, useOrderWindow, useSettled } from '../../hooks/usePagedLists';
import { usePageState, usePager } from '../../hooks/usePager';
import { formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import type { DateRange } from '../../components/DateRangeField';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { text, useListFilters } from '../../hooks/useListFilters';
import { rangeParam, withRange } from '../../domain/listParams';
import { discrepancyLabel } from '../../domain/batchChoice';
import type { OrderView } from '../../domain/views';
import type { CreditStatus, CustomerType, DiscrepancyReason, OrderStatus } from '../../types';
import { CUSTOMER_TYPE_LABEL } from './Customers';
import { ORDER_COLUMNS } from './columns';
import { OrderDetailModal } from './OrderDetail';
import { TallyChip } from '../../components/TallyChip';

const DRILL_KEYS = ['from', 'to', 'type', 'by', 'checkedBy', 'driver', 'deliveredFrom', 'deliveredTo', 'late', 'credit', 'issue'] as const;
/** The drill-down keys that are days: shown in the range fields. */
const DATE_KEYS: readonly string[] = ['from', 'to', 'deliveredFrom', 'deliveredTo'];
/** Drill-downs on what only the rows carry: applied over the newest ORDER_WINDOW orders of the period. */
const ROW_KEYS = ['type', 'credit', 'issue'] as const;
/** Drill-downs the service cannot answer (no billing-agent filter on GET /orders). */
const UNAVAILABLE_KEYS = ['by'] as const;

/** "Billed by Anu" from "billed by Anu": a pill starts with a capital. */
const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The row-only drill-downs (customer type, credit, issue) as one test. */
function rowFilter(params: URLSearchParams) {
  const type = params.get('type') as CustomerType | null;
  const credit = params.get('credit') as CreditStatus | null;
  const issue = params.get('issue') as DiscrepancyReason | null;
  return (o: OrderView) => (!type || o.customer.customerType === type) && (!credit || o.creditStatus === credit) && (!issue || o.discrepancyReasons.includes(issue));
}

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

export default function OrderList() {
  const [params, setParams] = useSearchParams();
  const filter = (params.get('status') as OrderStatus | null) ?? 'ALL';
  // The search lives in the address too (27 Nov 2026: it was lost on Back from an order), as the status and the days already did
  const listFilters = useListFilters({ q: text() });
  const q = listFilters.values.q;
  const setQ = (v: string) => listFilters.set('q', v);
  // F: ?open=<order id> opens one order (links from scanned documents).
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const status = filter === 'ALL' ? undefined : filter;
  // The invoice days go to the service; the row-only drill-downs read the period's newest orders and filter those here
  const invoiceFrom = params.get('from') ?? undefined;
  const invoiceTo = params.get('to') ?? undefined;
  // The 19 Nov 2026 update's filters on who checked or delivered an order and on late delivery, sent to the service
  const people = {
    checkedBy: params.get('checkedBy') ?? undefined,
    driverId: params.get('driver') ?? undefined,
    deliveredFrom: params.get('deliveredFrom') ?? undefined,
    deliveredTo: params.get('deliveredTo') ?? undefined,
    late: params.get('late') === '1' ? true : params.get('late') === '0' ? false : undefined,
  };
  // Placed (created) days, ?placedFrom=&placedTo=, the service's from/to; invoice and delivery days as above
  const placed = rangeParam(params, 'placedFrom', 'placedTo');
  const setRange = (r: DateRange, fromKey: string, toKey: string) => setParams((p) => withRange(p, r, fromKey, toKey), { replace: true });
  const unavailable = UNAVAILABLE_KEYS.some((k) => params.get(k));
  const rowDrill = !unavailable && ROW_KEYS.some((k) => params.get(k));
  const dated = !!(invoiceFrom || invoiceTo || people.deliveredFrom || people.deliveredTo || placed.from || placed.to);
  const needle = q.trim().toLowerCase();
  const settled = useSettled(q.trim());
  const server = usePageState(`${filter}|${settled}|${params.toString()}`);
  const paged = useOrderPage({ page: server.page, limit: server.pageSize, status, search: settled, invoiceFrom, invoiceTo, ...people, placedFrom: placed.from, placedTo: placed.to, enabled: !rowDrill && !unavailable });
  const { data: overview } = useOverview();
  const windowed = useOrderWindow({ status, invoiceFrom, invoiceTo, ...people, placedFrom: placed.from, placedTo: placed.to, enabled: rowDrill });
  // An older order service does not know the people and late filters yet
  const unsupported = !rowDrill && paged.data?.unsupported === true;
  const { data: pickups = [] } = useCounterPickups();
  const { data: users = [] } = useUsers();
  const windowRows = rowDrill ? (windowed.data?.rows ?? []).filter(rowFilter(params)).filter((o) => !needle || `${o.orderNo} ${o.invoiceNo ?? ''} ${o.customer.name}`.toLowerCase().includes(needle)) : [];
  const local = usePager(windowRows, `${filter}|${needle}|${params.toString()}`);
  const orders = rowDrill ? local.rows : (paged.data?.rows ?? []);
  const active = rowDrill ? windowed : paged;
  const loading = !unavailable && active.isLoading;
  const failed = !unavailable && !active.data && active.error ? active.error : null;
  const refreshing = !rowDrill && paged.isFetching && !paged.isLoading;
  // The chips count the whole register (the overview's figures); within a drill-down only the status shown has a count
  const byStatus: Partial<Record<OrderStatus, number>> = overview?.byStatus ?? {};
  const shownTotal = rowDrill ? windowRows.length : paged.data?.total;
  const count = (s: OrderStatus): number | undefined => (rowDrill || dated ? (s === filter ? shownTotal : undefined) : (byStatus[s] ?? 0));
  const allCount = rowDrill || dated ? (filter === 'ALL' ? shownTotal : undefined) : Object.values(byStatus).reduce((s: number, n) => s + (n ?? 0), 0);
  const bar = rowDrill
    ? local.bar
    : { page: server.page, pageSize: server.pageSize, total: paged.data?.total ?? 0, more: paged.data?.capped, onPageChange: server.setPage, onPageSizeChange: server.setPageSize };
  const drilled = DRILL_KEYS.some((k) => params.get(k));
  // Anything the person chose that narrows the list (the status, a day, the search): the empty list then offers Clear filters
  const narrowed = filter !== 'ALL' || dated || !!needle;
  // A person's name: the staff list, else the name the rows carry
  const personName = (id: string, fromRows: (o: OrderView) => string | undefined) =>
    shortName(users.find((u) => u.id === id)?.fullName ?? orders.map(fromRows).find((n) => n && n !== id) ?? id);
  const setFilter = (f: OrderStatus | 'ALL') =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (f === 'ALL') next.delete('status');
      else next.set('status', f);
      return next;
    });
  // The drill-downs with no control of their own, as the bar's pills (the days show in their own range fields): each one's
  // remove button takes its key out of the address, "Clear filters" takes them all
  const pills = DRILL_KEYS.filter((k) => params.get(k) && !DATE_KEYS.includes(k)).map((k) => ({
    id: k,
    text: upperFirst(drillWords(k, params.get(k)!)),
    onRemove: () =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete(k);
          return next;
        },
        { replace: true },
      ),
  }));
  function drillWords(k: (typeof DRILL_KEYS)[number], v: string): string {
    if (k === 'type') return CUSTOMER_TYPE_LABEL[v as CustomerType] ?? v;
    if (k === 'by') return `billed by ${shortName(users.find((u) => u.id === v)?.fullName ?? v)}`;
    if (k === 'checkedBy') return `checked by ${personName(v, (o) => (o.inventoryChecker?.id === v ? o.inventoryChecker.fullName : undefined))}`;
    if (k === 'driver') return `driver ${personName(v, (o) => (o.deliveredBy?.id === v ? o.deliveredBy.fullName : undefined))}`;
    if (k === 'credit') return v === 'OVERRIDDEN' ? 'credit override approved' : `credit ${v.toLowerCase()}`;
    if (k === 'late') return v === '0' ? 'delivered on time' : 'delivered after wanted-by';
    // The godown's words for the issue (0.1.0, A7: WRONG_BRAND and WRONG_BATCH included); an unknown one as its own words
    return discrepancyLabel(v);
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
          { id: 'placed', label: 'Placed', placeholder: 'Placed any day', value: placed, onChange: (r) => setRange(r, 'placedFrom', 'placedTo'), max: businessToday() },
          { id: 'invoiced', label: 'Invoiced', placeholder: 'Invoiced any day', value: { from: invoiceFrom ?? '', to: invoiceTo ?? '' }, onChange: (r) => setRange(r, 'from', 'to'), max: businessToday() },
          { id: 'delivered', label: 'Delivered', placeholder: 'Delivered any day', value: { from: people.deliveredFrom ?? '', to: people.deliveredTo ?? '' }, onChange: (r) => setRange(r, 'deliveredFrom', 'deliveredTo'), max: businessToday() },
        ]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          allCount: allCount ?? null,
          onChange: (v) => setFilter(v as typeof filter),
          options: FILTERS.filter((f) => f !== 'ALL').map((f) => ({ value: f, label: ORDER_STATUS[f].label, count: count(f) ?? null })),
        }}
        count={{ total: loading ? null : shownTotal, capped: !rowDrill && !!paged.data?.capped, noun: ['order', 'orders'] }}
        pills={pills}
        onClear={() => setParams({}, { replace: true })}
        keysName="Orders"
      />

      {pickups.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <Store className="h-4 w-4" />
          <span>
            <b>{pickups.length}</b> verified counter-pickup order{pickups.length > 1 ? 's' : ''} waiting for payment:
          </span>
          {pickups.map((o) => (
            <button key={o.id} type="button" onClick={() => setOpenId(o.id)} className="rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-semibold shadow-sm ring-1 ring-violet-200 hover:bg-violet-100">
              {o.orderNo} · {o.customer.name}
            </button>
          ))}
        </div>
      )}


      {/* The results keep their place under the search and the status chips, whatever a filter brings */}
      <ResultsRegion aria-busy={refreshing || undefined}>
      {unavailable || unsupported ? (
        <div className="space-y-3">
          <Notice>
            {unavailable
              ? 'This drill-down is not available yet: the order list cannot pick out orders by the billing agent who raised them. Clear it to see the orders.'
              : 'This drill-down comes with the next update of the order service: until then the order list cannot pick out orders by who checked or delivered them, or by late delivery. Clear it to see the orders.'}
          </Notice>
          <button type="button" onClick={() => setParams(filter === 'ALL' ? {} : { status: filter })} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
            <X className="h-4 w-4" /> Clear the drill-down
          </button>
        </div>
      ) : failed ? (
        <LoadFailed error={failed} onRetry={active.refetch} what="the orders" />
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
                ? `Nothing on the dashboard figure you opened (on that day, or for that person, customer type, credit or issue)${rowDrill && windowed.data?.more ? ` among the newest ${countOf(ORDER_WINDOW, 'order')} of the period` : ''}. Clear the drill-down to see every order.`
                : narrowed
                  ? 'Try another status or day, or clear the filters to see every order.'
                  : 'Orders created at the billing desk appear here with their live status.'
          }
          {...(drilled && !needle ? { actionLabel: 'Clear the drill-down', onAction: () => setParams(filter === 'ALL' ? {} : { status: filter }) } : narrowed ? { actionLabel: 'Clear filters', onAction: () => setParams({}, { replace: true }) } : {})}
        />
      ) : (
        <div className="relative">
        <PageLoadingIndicator active={refreshing} />
        {rowDrill && windowed.data?.more && (
          <p className="mb-2 text-xs text-slate-500">
            Matches among the newest {countOf(ORDER_WINDOW, 'order')}{dated ? ' invoiced in the period' : ''}: older ones are not shown. Choose a shorter period on the dashboard to see them all.
          </p>
        )}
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
            <THead tint="order">
              <TH width={ORDER_COLUMNS.widths.order}>Order</TH>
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
                    <div className="whitespace-nowrap font-mono text-xs text-slate-400">{o.invoiceNo ?? '—'}</div>
                    <TallyChip kind="SALES" docId={o.id} className="mt-0.5" />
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
        <Pagination {...bar} noun="orders" loading={refreshing} />
        </div>
      )}
      </ResultsRegion>
      <OrderDetailModal orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
