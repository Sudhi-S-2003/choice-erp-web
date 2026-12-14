// Billing > e-Invoices & e-Way Bills (web 0.1.0, 26 Nov 2026): the statutory registers of compliance-einvoice-service, where
// billing works with the documents a release or a counter sale made. One row of tabs (SectionNav, 29 Nov 2026):
// - e-Invoices: GET /compliance/einvoices (compliance:einvoice_view), newest invoice date first; a B2C tax invoice (no IRN
//   due) only when its status is chosen.
// - e-Way Bills: GET /compliance/eway-bills (compliance:eway_bill_view), with the invoice dates and the validity dates
//   ("Valid until", looking ahead) as ranges.
// - The retry queues, a tab each: GET /compliance/einvoices/queue and /compliance/eway-bills/queue: what waits to register or generate, or
//   failed, with its attempts, next try and last answer, and Try again (compliance:einvoice_irn / compliance:eway_bill).
// A row opens the document (StatutoryDialogs.tsx): PDFs, cancel within the window with a reason, Part B, extension.
//
// Every filter goes to the server; the lists page there (25 a page, past 1,000 rows by cursor, "1,000+" totals: api/paging.ts).
// The view (tab, status, channel, dates and, since 27 Nov 2026, the search as ?q=) is in the address bar, so it survives a
// refresh and Back; the search box asks once the typing pauses (hooks/useDebounce.ts).
//
// Renders: the lists are KeyTable (memoised) with columns made once per tab and stable row callbacks, so a keystroke in the
// search box redraws the strip only; the table redraws when the answer for the paused text arrives. A filter change redraws the
// page, the strip and the one list on screen (its query key changed), not the other tabs (unmounted).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, RefreshCw, Truck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { ApiEInvoicePage, ApiEInvoiceRow, ApiEwayPage, ApiEwayRow, DocFilters } from '../../api/compliance';
import { useSession } from '../../auth/session';
import type { DateRange } from '../../components/DateRangeField';
import { KeyTable, type Column } from '../../components/KeyTable';
import { LoadFailed } from '../../components/messages';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { SearchFilterBar, type DateFacet, type FilterFacet } from '../../components/SearchFilterBar';
import { Badge, Button, EmptyState, MappedBadge, PageHeader, Pagination, ResultsRegion } from '../../components/ui';
import { SectionNav, type Section } from '../../components/SectionNav';
import { CHANNEL_LABEL } from '../../domain/channels';
import {
  CHANNELS,
  EINVOICE_STATUSES,
  EWAY_STATUSES,
  statutoryFiltered,
  statutoryViewOf,
  statutoryWords,
  withStatutoryParam,
  type StatutoryTab,
  type StatutoryView,
} from '../../domain/statutory';
import { STATUTORY_SECTIONS, statutorySectionTo } from '../../domain/statutorySections';
import { LIVE, useAction } from '../../hooks/useApi';
import { invalidateLive } from '../../hooks/liveCache';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { text, useListFilters } from '../../hooks/useListFilters';
import { usePageState } from '../../hooks/usePager';
import { formatINR } from '../../lib/format';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { docTypeLabel, EINVOICE_LOOK, einvoiceLookOf, EWAY_LOOK, EInvoiceDialog, EwayBillDialog, ewayWaitsText, useRouteCan, validityText } from '../documents/StatutoryDialogs';
import { DocNo } from '../../components/DocNo';
import { docNoText } from '../../lib/docNo';
import { seriesChannelText } from '../../domain/channels';
import { OrderDetailModal } from './OrderDetail';

const loadLive = () => import('../../api/billingLive');

/**
 * The register's sections, as tabs in the address: e-Invoices (?tab=einvoices), e-Way Bills (?tab=eway) and each retry queue
 * (?tab=queue&queue=einvoice|eway), each shown to whoever may read its route. The first is the page itself (no query), so the
 * bare address and the old links keep opening it.
 */
export function statutorySections(pathname: string, tabs: readonly StatutoryTab[], einvoiceQueue: boolean, ewayQueue: boolean): Section[] {
  const out: Section[] = [];
  // The labels and addresses: domain/statutorySections.ts, which the screen search reads too
  const icon = { einvoices: FileCheck2, eway: Truck, queue: RefreshCw } as const;
  for (const t of tabs)
    for (const s of STATUTORY_SECTIONS)
      if (s.tab === t && (!s.queue || (s.queue === 'einvoice' ? einvoiceQueue : ewayQueue))) out.push({ to: statutorySectionTo(pathname, s), label: s.label, icon: icon[s.tab] });
  if (out[0]) out[0] = { ...out[0], to: pathname };
  return out;
}

/** The address with the queue named (the other filters kept: only the queue's own word is added). */
const withQueue = (p: URLSearchParams, queue: 'einvoice' | 'eway') => {
  const next = new URLSearchParams(p);
  next.set('queue', queue);
  return next;
};
const PAGE_SIZES = [25, 50, 100] as const;

const statusOptions = (list: readonly string[], look: Record<string, { label: string }>) => list.map((s) => ({ value: s, label: look[s]?.label ?? s }));
const EINVOICE_STATUS_OPTIONS = statusOptions(EINVOICE_STATUSES, EINVOICE_LOOK);
const EWAY_STATUS_OPTIONS = statusOptions(EWAY_STATUSES, EWAY_LOOK);
const QUEUE_STATUS_OPTIONS = [
  { value: 'PENDING_RETRY', label: 'Waiting to try again' },
  { value: 'DEAD_LETTER', label: 'Failed: needs a person' },
];
const CHANNEL_OPTIONS = CHANNELS.map((c) => ({ value: c, label: (CHANNEL_LABEL as Record<string, string>)[c] ?? c }));

export default function StatutoryRegister() {
  const can = useRouteCan();
  const tabs = useMemo(
    () =>
      (['einvoices', 'eway', 'queue'] as const).filter((t) =>
        t === 'einvoices' ? can('GET /compliance/einvoices') : t === 'eway' ? can('GET /compliance/eway-bills') : can('GET /compliance/einvoices/queue') || can('GET /compliance/eway-bills/queue'),
      ),
    [can],
  );
  const [params, setParams] = useSearchParams();
  const view = statutoryViewOf(params, tabs[0] ?? 'einvoices');
  const tab: StatutoryTab = tabs.includes(view.tab) ? view.tab : (tabs[0] ?? 'einvoices');
  const queueKind = view.queue === 'eway' && can('GET /compliance/eway-bills/queue') ? 'eway' : can('GET /compliance/einvoices/queue') ? 'einvoice' : 'eway';
  const { pathname } = useLocation();
  const sections = useMemo(() => statutorySections(pathname, tabs, can('GET /compliance/einvoices/queue'), can('GET /compliance/eway-bills/queue')), [pathname, tabs, can]);
  // An older link to the queue names no queue (?tab=queue): the address is made to say the one shown, so its tab is marked
  const queueParam = params.get('queue');
  useEffect(() => {
    if (tab === 'queue' && queueParam !== queueKind) setParams((p) => withQueue(p, queueKind), { replace: true });
  }, [tab, queueParam, queueKind, setParams]);
  // The search in the address too (?q=; 27 Nov 2026): it was the one filter lost on a refresh or Back
  const searchFilter = useListFilters({ q: text() });
  const searchText = searchFilter.values.q;
  const setSearch = searchFilter.set;
  const search = useDebouncedValue(searchText);
  const set = useCallback((key: Parameters<typeof withStatutoryParam>[1], value: string) => setParams((p) => withStatutoryParam(p, key, value), { replace: key !== 'tab' }), [setParams]);
  // One write: only the tab and the queue stay, so the search goes with the rest
  const clear = useCallback(() => {
    setParams((p) => {
      const next = new URLSearchParams();
      for (const k of ['tab', 'queue']) if (p.get(k)) next.set(k, p.get(k)!);
      return next;
    }, { replace: true });
  }, [setParams]);

  // The documents open over the list; one at a time (the e-Invoice's e-Way Bill replaces it), the order over both
  const [einvoiceId, setEinvoiceId] = useState<string | null>(null);
  const [ewayId, setEwayId] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const openEInvoice = useCallback((r: { id: string }) => setEinvoiceId(r.id), []);
  const openEway = useCallback((r: { id: string }) => setEwayId(r.id), []);
  const openOrder = useCallback((id: string) => {
    setEinvoiceId(null);
    setEwayId(null);
    setOrderId(id);
  }, []);

  if (tabs.length === 0) return <p className="card p-6 text-center text-sm text-slate-600">Your role does not show e-Invoices or e-Way Bills.</p>;
  const v: StatutoryView = { ...view, tab, queue: queueKind };
  const filtered = statutoryFiltered(v, searchText);

  // The status is the chips (one dimension, one control); the channel and the days stay in the strip
  const filters: FilterFacet[] = [{ id: 'channel', label: 'Channel', value: v.channel, options: CHANNEL_OPTIONS, inline: true, onChange: (c) => set('channel', c) }];
  const dates: DateFacet[] = [
    { id: 'invoice', label: 'Invoice date', value: { from: v.from, to: v.to }, onChange: (r: DateRange) => setParams((p) => withStatutoryParam(withStatutoryParam(p, 'from', r.from), 'to', r.to), { replace: true }) },
    ...(tab === 'eway'
      ? [{ id: 'valid', label: 'Valid until', lookAhead: true, value: { from: v.validFrom, to: v.validTo }, onChange: (r: DateRange) => setParams((p) => withStatutoryParam(withStatutoryParam(p, 'vfrom', r.from), 'vto', r.to), { replace: true }) }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Billing" title="e-Invoices & e-Way Bills" subtitle="Made when a trip is released or a counter sale is paid. Open one for its PDF, to cancel it within the window, to change the vehicle or to extend it." />

      {/* One row of tabs for the registers and the two retry queues (29 Nov 2026: three hand-made tabs and, on the queue, a
          second switch under them), each a link in the address (?tab=, ?queue=) so Back and a refresh keep it */}
      <SectionNav label="Registers" sections={sections} className="" />

      <SearchFilterBar
        onClear={clear}
        search={{
          value: searchText,
          onChange: (s) => setSearch('q', s),
          placeholder: tab === 'einvoices' ? 'Invoice number, IRN or buyer' : tab === 'eway' ? 'e-Way Bill no, invoice, buyer or vehicle' : queueKind === 'eway' ? 'Invoice, buyer or vehicle' : 'Invoice number or buyer',
        }}
        filters={filters}
        dates={dates}
        chips={{
          id: 'status',
          label: 'Status',
          value: v.status,
          options: tab === 'einvoices' ? EINVOICE_STATUS_OPTIONS : tab === 'eway' ? EWAY_STATUS_OPTIONS : QUEUE_STATUS_OPTIONS,
          onChange: (s) => set('status', s),
          allLabel: tab === 'einvoices' ? 'All but B2C' : tab === 'queue' ? 'Waiting and failed' : undefined,
        }}
      />

      {tab === 'einvoices' ? (
        <EInvoiceList key="einvoices" view={v} search={search} filtered={filtered} onClear={clear} onOpen={openEInvoice} />
      ) : tab === 'eway' ? (
        <EwayList key="eway" view={v} search={search} filtered={filtered} onClear={clear} onOpen={openEway} />
      ) : queueKind === 'einvoice' ? (
        <EInvoiceList key="einvoice-queue" queue view={v} search={search} filtered={filtered} onClear={clear} onOpen={openEInvoice} />
      ) : (
        <EwayList key="eway-queue" queue view={v} search={search} filtered={filtered} onClear={clear} onOpen={openEway} />
      )}

      <EInvoiceDialog
        id={einvoiceId}
        onClose={() => setEinvoiceId(null)}
        onOpenEway={(id) => {
          setEinvoiceId(null);
          setEwayId(id);
        }}
        onOpenOrder={openOrder}
      />
      <EwayBillDialog id={ewayId} onClose={() => setEwayId(null)} onOpenOrder={openOrder} />
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
    </div>
  );
}

interface ListProps<R> {
  view: StatutoryView;
  search: string;
  filtered: boolean;
  queue?: boolean;
  onClear: () => void;
  onOpen: (row: R) => void;
}

const filtersOf = (v: StatutoryView, search: string): DocFilters => ({ search, status: v.status, channel: v.channel, from: v.from, to: v.to });

/** The page's own answer to empty and failed reads, and its page bar: shared by both lists. */
function ListFrame<R>({ label, noun, data, rows, error, refetch, loading, refreshing, filtered, onClear, page, columns, rowKey, onOpen, minWidth, emptyTitle, emptyText }: {
  label: string;
  noun: string;
  data: { pagination: { totalItems: number; totalCapped?: boolean } } | undefined;
  rows: readonly R[] | undefined;
  error: Error | null;
  refetch: () => unknown;
  loading: boolean;
  refreshing: boolean;
  filtered: boolean;
  onClear: () => void;
  page: ReturnType<typeof usePageState>;
  columns: readonly Column<R>[];
  rowKey: (r: R) => string;
  onOpen: (r: R) => void;
  minWidth: string;
  emptyTitle: string;
  emptyText: string;
}) {
  return (
    <ResultsRegion aria-busy={refreshing || undefined}>
      {error && !data ? (
        <LoadFailed error={new Error(statutoryWords(error) ?? error.message)} onRetry={refetch} what={`the ${noun}`} />
      ) : (
        <div className="relative space-y-0">
          <PageLoadingIndicator active={refreshing} />
          <KeyTable
            label={label}
            rows={rows}
            columns={columns}
            rowKey={rowKey}
            onOpen={onOpen}
            loading={loading}
            minWidth={minWidth}
            empty={
              <EmptyState
                icon={FileCheck2}
                title={filtered ? `No ${noun} match these filters` : emptyTitle}
                description={filtered ? 'Clear the filters to see every one.' : emptyText}
                {...(filtered ? { actionLabel: 'Clear the filters', onAction: onClear } : {})}
              />
            }
          />
          {data && (rows?.length ?? 0) > 0 && (
            <Pagination
              page={page.page}
              pageSize={page.pageSize}
              total={data.pagination.totalItems}
              more={data.pagination.totalCapped}
              onPageChange={page.setPage}
              onPageSizeChange={page.setPageSize}
              pageSizeOptions={PAGE_SIZES}
              noun={noun}
              loading={refreshing}
            />
          )}
        </div>
      )}
    </ResultsRegion>
  );
}

const idOf = (r: { id: string }) => r.id;

/** Try again from a queue row, without opening the row (the click and the keys stop here). */
function RetryCell({ label, busy, onRetry }: { label: string; busy: boolean; onRetry: () => void }) {
  const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();
  return (
    <span onClick={stop} onKeyDown={stop}>
      <Button size="sm" variant="secondary" offline="pause" busy={busy} busyLabel="Queuing…" onClick={onRetry} aria-label={label}>
        <RefreshCw className="h-4 w-4" /> Try again
      </Button>
    </span>
  );
}

function EInvoiceList({ view, search, filtered, queue = false, onClear, onOpen }: ListProps<ApiEInvoiceRow>) {
  const company = useSession((s) => s.activeCompany);
  const qc = useQueryClient();
  const can = useRouteCan();
  const f = filtersOf(view, search);
  const page = usePageState(JSON.stringify([queue, f]));
  const { data, isLoading, isFetching, error, refetch } = useQuery<ApiEInvoicePage, Error>({
    queryKey: [LIVE, company, 'statutory-list', queue ? 'einvoice-queue' : 'einvoices', f, page.page, page.pageSize],
    queryFn: async ({ signal }) => {
      const api = await loadLive();
      return (queue ? api.listEInvoiceQueue : api.listEInvoices)(f, { page: page.page, limit: page.pageSize }, signal);
    },
    enabled: !!company,
    placeholderData: (p) => p,
    // The queue moves by itself (the worker's next tries): read again while it is on screen
    refetchInterval: queue ? 30_000 : false,
  });
  const retry = useAction(async (id: string) => (await loadLive()).retryEInvoice(id), statutoryWords);
  const retryId = retry.isPending ? retry.variables : null;
  const mayRetry = can('POST /compliance/einvoices/:id/retry');
  const doRetry = retry.mutate;
  const columns = useMemo<Column<ApiEInvoiceRow>[]>(() => {
    const docCol: Column<ApiEInvoiceRow> = {
      key: 'doc',
      header: 'Document',
      width: '11rem',
      mobile: 'title',
      cell: (r) => (
        <div>
          <div className="font-semibold"><DocNo no={r.docNo} origin={r.origin} short /></div>
          {/* 0.2.0 step 4-1: the series says retail or not, never the number (the invoice may still wait for it) */}
          {seriesChannelText(r.seriesChannel) && <div className="text-xs text-slate-500">{seriesChannelText(r.seriesChannel)}</div>}
          {(r.docType !== 'INV' || r.billOfSupply) && <div className="text-xs text-violet-700">{docTypeLabel(r)}</div>}
        </div>
      ),
    };
    const dateCol: Column<ApiEInvoiceRow> = { key: 'date', header: 'Invoice date', width: '7.5rem', cell: (r) => <span className="whitespace-nowrap">{formatBusinessDate(r.invoiceDate)}</span> };
    const buyerCol: Column<ApiEInvoiceRow> = {
      key: 'buyer',
      header: 'Buyer',
      cell: (r) => (
        <div className="md:min-w-[12rem]">
          <div className="break-words font-medium text-slate-900">{r.buyerName ?? '—'}</div>
          <div className="font-mono text-xs text-slate-500">{r.buyerGstin ?? 'Unregistered'}</div>
        </div>
      ),
    };
    const statusCol: Column<ApiEInvoiceRow> = { key: 'status', header: 'Status', width: '12rem', cell: (r) => <MappedBadge map={einvoiceLookOf(r)} value={r.status} /> };
    if (queue)
      return [
        docCol,
        dateCol,
        buyerCol,
        statusCol,
        { key: 'attempts', header: 'Attempts', numeric: true, width: '6rem', cell: (r) => r.attempts },
        { key: 'next', header: 'Next try', width: '10rem', cell: (r) => <span className="whitespace-nowrap">{r.status === 'PENDING_RETRY' ? (r.nextAttemptAt ? formatInstant(r.nextAttemptAt) : 'Soon') : 'Needs a person'}</span> },
        { key: 'error', header: 'Last answer', width: '16rem', cell: (r) => <span className="block break-words text-xs text-rose-700 [overflow-wrap:anywhere]">{r.lastError ?? '—'}</span> },
        ...(mayRetry ? [{ key: 'retry', header: <span className="sr-only">Try again</span>, width: '8.5rem', cell: (r: ApiEInvoiceRow) => <RetryCell label={`Try registering ${docNoText(r.docNo)} again`} busy={retryId === r.id} onRetry={() => doRetry(r.id, { onSuccess: () => (toast.info(`e-Invoice for ${docNoText(r.docNo)} queued to register again.`), void invalidateLive(qc, 'statutory')) })} /> }] : []),
      ];
    return [
      docCol,
      dateCol,
      buyerCol,
      { key: 'value', header: 'Value', numeric: true, width: '8.5rem', cell: (r) => <span className="whitespace-nowrap font-semibold">{formatINR(r.invoiceValue)}</span> },
      {
        key: 'ack',
        header: 'Ack',
        width: '12rem',
        cell: (r) =>
          r.ackNo ? (
            <div>
              <div className="whitespace-nowrap font-mono text-xs">{r.ackNo}</div>
              <div className="whitespace-nowrap text-xs text-slate-500">{r.ackDate ? formatInstant(r.ackDate) : ''}</div>
            </div>
          ) : (
            <span className="text-slate-400">—</span>
          ),
      },
      statusCol,
    ];
  }, [queue, mayRetry, retryId, doRetry, qc]);

  return (
    <>
      {data?.items.some((r) => r.isSandbox) && <SandboxNote />}
      <ListFrame
        label={queue ? 'e-Invoices waiting to register' : 'e-Invoices'}
        noun="e-Invoices"
        data={data}
        rows={data?.items}
        error={error}
        refetch={refetch}
        loading={isLoading}
        refreshing={isFetching && !isLoading}
        filtered={filtered}
        onClear={onClear}
        page={page}
        columns={columns}
        rowKey={idOf}
        onOpen={onOpen}
        minWidth={queue ? '72rem' : '58rem'}
        emptyTitle={queue ? 'Nothing waiting' : 'No e-Invoices yet'}
        emptyText={queue ? 'Every e-Invoice is registered: none waits for the portal or for a person.' : 'An e-Invoice is made when a trip is released or a counter sale to a registered buyer is paid.'}
      />
    </>
  );
}

function EwayList({ view, search, filtered, queue = false, onClear, onOpen }: ListProps<ApiEwayRow>) {
  const company = useSession((s) => s.activeCompany);
  const qc = useQueryClient();
  const can = useRouteCan();
  const f = { ...filtersOf(view, search), ...(queue ? {} : { validFrom: view.validFrom, validTo: view.validTo }) };
  const page = usePageState(JSON.stringify([queue, f]));
  const { data, isLoading, isFetching, error, refetch } = useQuery<ApiEwayPage, Error>({
    queryKey: [LIVE, company, 'statutory-list', queue ? 'eway-queue' : 'eway-bills', f, page.page, page.pageSize],
    queryFn: async ({ signal }) => {
      const api = await loadLive();
      return queue ? api.listEwayQueue(f, { page: page.page, limit: page.pageSize }, signal) : api.listEwayBills(f, { page: page.page, limit: page.pageSize }, signal);
    },
    enabled: !!company,
    placeholderData: (p) => p,
    refetchInterval: queue ? 30_000 : false,
  });
  const retry = useAction(async (id: string) => (await loadLive()).retryEwayBill(id), statutoryWords);
  const retryId = retry.isPending ? retry.variables : null;
  const mayRetry = can('POST /compliance/eway-bills/:id/retry');
  const doRetry = retry.mutate;
  const columns = useMemo<Column<ApiEwayRow>[]>(() => {
    const ewbCol: Column<ApiEwayRow> = {
      key: 'ewb',
      header: queue ? 'Invoice' : 'e-Way Bill',
      width: '11rem',
      mobile: 'title',
      cell: (r) => (queue || !r.ewbNo ? <span className="font-semibold"><DocNo no={r.docNo} short /></span> : <span className="whitespace-nowrap font-mono font-semibold">{r.ewbNo}</span>),
    };
    const invoiceCol: Column<ApiEwayRow> = {
      key: 'invoice',
      header: queue ? 'Invoice date' : 'Invoice',
      width: '10rem',
      cell: (r) => (
        <div>
          {!queue && <div className="text-xs"><DocNo no={r.docNo} short /></div>}
          <div className="whitespace-nowrap text-xs text-slate-600">{formatBusinessDate(r.invoiceDate)}</div>
        </div>
      ),
    };
    const buyerCol: Column<ApiEwayRow> = {
      key: 'buyer',
      header: 'Buyer',
      cell: (r) => (
        <div className="md:min-w-[12rem]">
          <div className="break-words font-medium text-slate-900">{r.partA?.buyerName ?? '—'}</div>
          {r.partA?.toPincode && <div className="text-xs text-slate-500">To {r.partA.toPincode}{r.partA.distanceKm != null ? `, ${r.partA.distanceKm.toLocaleString('en-IN')} km` : ''}</div>}
        </div>
      ),
    };
    const vehicleCol: Column<ApiEwayRow> = { key: 'vehicle', header: 'Vehicle', width: '9rem', cell: (r) => <span className="whitespace-nowrap font-mono text-xs">{r.partB?.vehicleNo ?? '—'}</span> };
    const statusCol: Column<ApiEwayRow> = {
      key: 'status',
      header: 'Status',
      width: '13rem',
      cell: (r) => (
        <div>
          <MappedBadge map={EWAY_LOOK} value={r.status} />
          {/* 0.2.0 step 4-1: waiting for the invoice's number from Tally, or (B2B) its IRN, before it is generated */}
          {r.waitingFor && <div className="mt-0.5 text-xs text-amber-800">{ewayWaitsText(r.waitingFor)}</div>}
        </div>
      ),
    };
    if (queue)
      return [
        ewbCol,
        invoiceCol,
        buyerCol,
        vehicleCol,
        statusCol,
        { key: 'attempts', header: 'Attempts', numeric: true, width: '6rem', cell: (r) => r.attempts },
        { key: 'next', header: 'Next try', width: '10rem', cell: (r) => <span className="whitespace-nowrap">{r.status === 'PENDING_RETRY' ? (r.nextAttemptAt ? formatInstant(r.nextAttemptAt) : 'Soon') : 'Needs a person'}</span> },
        { key: 'error', header: 'Last answer', width: '16rem', cell: (r) => <span className="block break-words text-xs text-rose-700 [overflow-wrap:anywhere]">{r.lastError ?? '—'}</span> },
        ...(mayRetry ? [{ key: 'retry', header: <span className="sr-only">Try again</span>, width: '8.5rem', cell: (r: ApiEwayRow) => <RetryCell label={`Try generating the e-Way Bill for ${docNoText(r.docNo)} again`} busy={retryId === r.id} onRetry={() => doRetry(r.id, { onSuccess: () => (toast.info(`e-Way Bill for ${docNoText(r.docNo)} queued to generate again.`), void invalidateLive(qc, 'statutory')) })} /> }] : []),
      ];
    return [ewbCol, invoiceCol, buyerCol, vehicleCol, { key: 'validity', header: 'Validity', width: '13rem', cell: (r) => <span className="text-xs">{validityText(r)}</span> }, statusCol];
  }, [queue, mayRetry, retryId, doRetry, qc]);

  return (
    <>
      {data?.items.some((r) => r.isSandbox) && <SandboxNote />}
      <ListFrame
        label={queue ? 'e-Way Bills waiting to generate' : 'e-Way Bills'}
        noun="e-Way Bills"
        data={data}
        rows={data?.items}
        error={error}
        refetch={refetch}
        loading={isLoading}
        refreshing={isFetching && !isLoading}
        filtered={filtered}
        onClear={onClear}
        page={page}
        columns={columns}
        rowKey={idOf}
        onOpen={onOpen}
        minWidth={queue ? '78rem' : '62rem'}
        emptyTitle={queue ? 'Nothing waiting' : 'No e-Way Bills yet'}
        emptyText={queue ? 'Every e-Way Bill is generated: none waits for the portal or for a person.' : 'An e-Way Bill is made at release for an invoice above the book’s threshold.'}
      />
    </>
  );
}

function SandboxNote() {
  return (
    <p className="text-xs">
      <Badge tone="amber">Sandbox</Badge> <span className="text-slate-600">These come from the IRP sandbox: their IRNs and numbers are stand-ins, not valid tax documents.</span>
    </p>
  );
}
