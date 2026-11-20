// Activity log (blueprint Module L): the immutable audit trail across every desk, newest first. Live, it is
// analytics-reporting-service's log for the open book (and the entries that belong to no book), one numbered page at a
// time (50 rows by default, at most 100); the book's counts (the total, the area chips) come with every page.
// Read-only by design — there is no edit or delete anywhere; services only ever append entries.
// Filters live in the URL (?q=&user=&area=&from=&to=) so the dashboard can link straight to a view.
import { ArrowRight, Download, History, Lock, Search, X } from 'lucide-react';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { shortName } from '../../lib/format';
import { Badge, Button, DateField, ORDER_STATUS, PageHeader, ResultsRegion, Table, TBody, TD, TH, THead, TR, Tooltip, cx, type Tone, TableScroll } from '../../components/ui';
import type { ActivityRowView } from '../../api/analyticsViews';
import { VirtualList, tableSpacer, type RowMeasure } from '../../components/VirtualList';
import { useAnalyticsActions } from '../../hooks/useAnalyticsActions';
import { useAction, useStaffDirectory, useTrip } from '../../hooks/useApi';
import { useActor } from '../../hooks/useActor';
import { useActivityPage, useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useReceiptOpener } from '../../hooks/usePurchaseLists';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';

import { formatDate } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { AREAS, type ActivityArea } from '../../domain/activity';
import { periodStart } from '../../domain/dashboard';
import { localDate } from '../../domain/orders';
import { toast } from '../../store/toast';
import type { UserRole } from '../../types';
import { ManifestModal } from '../billing/DispatchBoard';
import { OrderDetailModal } from '../billing/OrderDetail';
import { CollectionReceiptModal } from '../billing/shared';

export const AREA_TONE: Record<ActivityArea, Tone> = {
  ORDERS: 'indigo',
  CREDIT: 'violet',
  PICKING: 'blue',
  DAMAGE: 'rose',
  SALES: 'emerald',
  LOADING: 'amber',
  DISPATCH: 'teal',
  DELIVERY: 'teal',
  COLLECTIONS: 'emerald',
  CASH: 'amber',
  PURCHASE: 'indigo',
  STOCKTAKE: 'blue',
  SCAN: 'indigo',
  EMAIL: 'teal',
  STAFF: 'violet',
  SETTINGS: 'slate',
  PRICING: 'violet',
  CREDIT_NOTES: 'rose',
  STOCK_DOCS: 'blue',
  OFFICE_CASH: 'amber',
  TALLY: 'teal',
  OTHER: 'slate',
};

/** Subtle row tint by type (tonal palette): orders, trips & deliveries, problems, cash. */
const AREA_TINT: Partial<Record<ActivityArea, string>> = {
  ORDERS: 'bg-order-50',
  CREDIT: 'bg-order-50',
  PICKING: 'bg-order-50',
  SALES: 'bg-order-50',
  LOADING: 'bg-trip-50',
  DISPATCH: 'bg-trip-50',
  DELIVERY: 'bg-trip-50',
  DAMAGE: 'bg-alert-50',
  COLLECTIONS: 'bg-cash-100',
  CASH: 'bg-cash-100',
  PURCHASE: 'bg-order-50',
  CREDIT_NOTES: 'bg-alert-50',
  STOCK_DOCS: 'bg-alert-50',
  OFFICE_CASH: 'bg-cash-100',
};

// Shorter words for the seeded roles' codes in the activity rows, for reading only (the feed sends a code, not a name);
// any other role shows its code. Nothing here decides access: every check is a permission.
const ROLE_SHORT: Readonly<Record<UserRole, string>> = { BILLING: 'Billing', INVENTORY: 'Godown', DRIVER: 'Driver', ADMIN: 'Supervisor', MANAGEMENT: 'MD', SECURITY: 'Security', PURCHASE: 'Purchase' };
/** The role's short name; a custom role keeps its own code. */
const roleLabel = (r: string | null) => (r ? (ROLE_SHORT[r] ?? r) : null);

/** What a document's page reads: its link shows only to a person who may read that (a kind not listed has no link). */
const DOC_READS: Partial<Record<string, keyof typeof DESK_ACCESS>> = {
  PO: 'poView',
  GRN: 'grnView',
  BILL: 'billsView',
  PAYMENT: 'paymentsView',
  COUNT: 'stocktakeManage',
  SCHEDULE: 'stocktakeManage',
  SCAN_ORDER: 'scanView',
  SCAN_BILL: 'scanView',
  PRODUCT: 'productRequestsView',
  NOTICE: 'noticesView',
  CREDIT_NOTE: 'creditNotesView',
  STOCK_DOC: 'stockDocsView',
  VOUCHER: 'officeCashView',
};

/** E: where a purchase / stock-take document opens. A kind not listed here shows its number without a link. */
const DOC_LINK: Partial<Record<string, (id: string) => string>> = {
  PO: (id) => `/purchase/orders/${id}`,
  GRN: (id) => `/purchase/receiving?grn=${id}`,
  BILL: (id) => `/purchase/bills?bill=${id}`,
  PAYMENT: (id) => `/purchase/payments?pay=${id}`,
  COUNT: () => '/admin/stocktake',
  SCHEDULE: () => '/admin/stocktake',
  // F: scanned documents, new products, notices.
  SCAN_ORDER: (id) => `/billing/scan/${id}`,
  SCAN_BILL: (id) => `/purchase/scan/${id}`,
  PRODUCT: () => '/purchase/new-products',
  NOTICE: () => '/admin/email/notices',
  // A4.
  CREDIT_NOTE: (id) => `/billing/credit-notes?note=${id}`,
  STOCK_DOC: () => '/admin/cash-stock-approvals',
  VOUCHER: () => '/billing/office-cash',
};

/** A record the entry touched; `title` says where a click goes, in the shared tooltip (hover, keyboard focus). */
function Chip({ onClick, children, title }: { onClick?: () => void; children: ReactNode; title?: string }) {
  const look = 'inline-flex min-h-[28px] items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200';
  if (!onClick)
    return (
      <Tooltip content={title}>
        <span className={look}>{children}</span>
      </Tooltip>
    );
  return (
    <Tooltip content={title}>
      <button type="button" onClick={onClick} className={cx(look, 'cursor-pointer hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-200')}>
        {children}
      </button>
    </Tooltip>
  );
}

const PAGE_SIZES = [25, 50, 100] as const;
/** The table's columns as shares of its width (When, User, Area, Action, Touched), for the skeleton. */
const COLUMN_WIDTHS = [1, 1.2, 1.2, 3, 1.8];

export default function ActivityLog() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const today = localDate();
  const typed = params.get('q') ?? undefined;
  // The search box's words, settled for a moment before they are asked (one call per pause, not per key)
  const q = useSettled(typed, 350);
  const query = {
    q,
    userId: params.get('user') ?? undefined,
    area: params.get('area') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
  };
  // Another filter or search: back to page 1
  const pager = usePageState(JSON.stringify(query), 50);
  const { data, error, isLoading, isFetching, refetch } = useActivityPage(query, pager.page, pager.pageSize);
  const refreshing = isFetching && !isLoading;
  const users = useStaffDirectory();
  // "Everyone" first, then each person with their roles under the name (searched too)
  const userOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'Everyone' }, ...users.map((u) => ({ value: u.id, label: shortName(u.fullName), hint: u.roles.map((r) => roleLabel(r)).join(' + ') || undefined }))],
    [users],
  );
  const actor = useActor();
  const analytics = useAnalyticsActions();
  const save = useAction(() => analytics.downloadActivity(query));
  // The table's box: the rows render only while in view, following the page's scroll (VirtualList)
  const box = useRef<HTMLDivElement>(null);
  const fieldId = useId();
  const [orderId, setOrderId] = useState<string | null>(null);
  // A trip opens by its id (GET /dispatch/trips/:id), not by looking for it among the trips on the board
  const [tripId, setTripId] = useState<string | null>(null);
  const { data: trip } = useTrip(tripId ?? undefined);
  // A receipt opens by its id, found by its customer and day (not only among the newest receipts)
  const receipts = useReceiptOpener();
  /** A receipt chip: a delivery or counter receipt opens its order where the order can be read, else the receipt itself. */
  const openReceipt = (row: ActivityRowView) => {
    const rec = row.receipt!;
    if (rec.context !== 'COLLECTION' && row.order && actor.can(DESK_ACCESS.ordersView)) setOrderId(row.order.id);
    else receipts.open({ id: rec.id, customerId: row.customer?.id ?? null, at: row.at });
  };

  const set = (key: string, value: string | null) => {
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        if (value) q.set(key, value);
        else q.delete(key);
        return q;
      },
      { replace: true },
    );
  };
  const range = (from: string | null) => {
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        q.delete('to');
        if (from) q.set('from', from);
        else q.delete('from');
        return q;
      },
      { replace: true },
    );
  };
  const filtered = Object.values(query).some(Boolean) || !!typed;
  const rows = data?.rows ?? [];

  const download = () =>
    save.mutate(undefined, {
      onSuccess: (r) => toast.success(`${r.fileName} downloaded${r.rows != null ? `: ${r.rows} entr${r.rows === 1 ? 'y' : 'ies'}` : ''}.`),
    });

  const presets = [
    { label: 'Today', from: periodStart('TODAY') },
    { label: '7 days', from: localDate(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)) },
    { label: 'Month to date', from: periodStart('MTD') },
    { label: 'All', from: null },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Audit trail"
        title="Activity log"
        subtitle="Every action on every desk: who did it, when, and what it touched. Newest first."
        actions={
          <Button variant="secondary" offline="pause" onClick={download} disabled={!rows.length} busy={save.isPending} busyLabel="Downloading…">
            <Download className="h-4 w-4" /> Download CSV
          </Button>
        }
      />

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <span>
          Read-only. Entries are written automatically by billing, godown, drivers, the counter and the supervisor, and cannot be edited or deleted by anyone.
          {data && (
            <>
              {' '}
              <b className="text-slate-800">{data.total.toLocaleString('en-IN')}</b> entries in total.
            </>
          )}
        </span>
      </div>

      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              className="input pl-9"
              type="search"
              aria-label="Search the activity log"
              placeholder="Order, invoice, receipt, trip, batch, customer or detail…"
              maxLength={100}
              value={typed ?? ''}
              onChange={(e) => set('q', e.target.value || null)}
            />
          </div>
          <SearchSelect className="w-full sm:w-56" value={query.userId ?? ''} onChange={(v) => set('user', v || null)} options={userOptions} ariaLabel="User" />
          {/* Each label beside its field (the shared date field reads 22 Nov 2026 on every PC), not round it */}
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <label htmlFor={`${fieldId}-from`}>From</label>
            <DateField id={`${fieldId}-from`} className="h-10 w-[9.5rem] py-0 text-sm" value={query.from ?? ''} max={today} onChange={(d) => set('from', d || null)} />
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <label htmlFor={`${fieldId}-to`}>To</label>
            <DateField id={`${fieldId}-to`} className="h-10 w-[9.5rem] py-0 text-sm" value={query.to ?? ''} max={today} onChange={(d) => set('to', d || null)} />
          </div>
          <div className="flex flex-wrap gap-1">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                aria-pressed={(query.from ?? null) === p.from && !query.to}
                onClick={() => range(p.from)}
                className={cx(
                  'min-h-[36px] cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold [@media(pointer:coarse)]:min-h-[44px]',
                  (query.from ?? null) === p.from && !query.to ? 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200' : 'text-slate-600 hover:bg-slate-100',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={!query.area}
            onClick={() => set('area', null)}
            className={cx(
              'min-h-[32px] cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset [@media(pointer:coarse)]:min-h-[44px]',
              !query.area ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200 hover:ring-slate-300',
            )}
          >
            All areas
          </button>
          {AREAS.filter((a) => a.key !== 'OTHER' || data?.byArea.OTHER).map((a) => (
            <button
              key={a.key}
              type="button"
              aria-pressed={query.area === a.key}
              onClick={() => set('area', query.area === a.key ? null : a.key)}
              className={cx(
                'min-h-[32px] cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset [@media(pointer:coarse)]:min-h-[44px]',
                query.area === a.key ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:ring-slate-300',
              )}
            >
              {a.label} <span className={cx('tabular-nums', query.area === a.key ? 'text-white/80' : 'text-slate-500')}>{data?.byArea[a.key] ?? 0}</span>
            </button>
          ))}
          {filtered && (
            <button type="button" onClick={() => setParams({}, { replace: true })} className="ml-auto inline-flex min-h-[32px] cursor-pointer items-center gap-1 text-xs font-semibold text-brand-700">
              <X className="h-3.5 w-3.5" /> Clear filters
            </button>
          )}
        </div>
      </section>

      {/* The results keep their place while the filters change: a shorter answer never pulls the filters up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the activity log" />
        ) : !data ? (
          <SkeletonTable columns={5} rows={10} widths={COLUMN_WIDTHS} tableOnly label="Loading the activity log…" />
        ) : data.matched === 0 ? (
          <EmptyState
            icon={History}
            title={filtered ? 'No activity matches these filters' : 'No activity yet'}
            description={
              filtered
                ? 'Nothing was recorded for this search, person, area or date range. Try a wider date range, or clear the filters to see every entry.'
                : 'Entries appear here as soon as anyone works on a desk: orders, picking, trips, cash, purchase and settings.'
            }
            {...(filtered ? { actionLabel: 'Clear the filters', onAction: () => setParams({}, { replace: true }) } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest entries" />}
            <div className="card">
              <div className="border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
                <b className="text-slate-800">{data.matched.toLocaleString('en-IN')}</b> matching entr{data.matched === 1 ? 'y' : 'ies'}, newest first
              </div>
              {/* The page scrolls (one scrollbar) and the header floats under the top bar; the widths keep every column in
                  its place whatever a search or filter brings */}
              <TableScroll label="Activity log" className="rounded-b-2xl" scrollRef={box}>
                <Table className="min-w-[940px]">
                  <THead>
                    <TH width="8.5rem">When</TH>
                    <TH width="10rem">User</TH>
                    <TH width="10rem">Area</TH>
                    <TH>Action</TH>
                    <TH width="15rem">Touched</TH>
                  </THead>
                  <TBody>
                    <VirtualList rows={rows} scrollRef={box} estimate={64} getKey={(r) => r.id} spacer={tableSpacer(5)}>
                      {(r, measure) => (
                        <ActivityTableRow
                          measure={measure}
                          row={r}
                          onOrder={setOrderId}
                          onTrip={setTripId}
                          onReceipt={openReceipt}
                          onNavigate={navigate}
                        />
                      )}
                    </VirtualList>
                  </TBody>
                </Table>
              </TableScroll>
            </div>
            <Pagination
              page={pager.page}
              pageSize={pager.pageSize}
              total={data.matched}
              onPageChange={pager.setPage}
              onPageSizeChange={pager.setPageSize}
              pageSizeOptions={PAGE_SIZES}
              noun="entries"
              loading={refreshing}
            />
          </div>
        )}
      </ResultsRegion>

      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
      <ManifestModal trip={tripId && trip?.id === tripId ? trip : null} onClose={() => setTripId(null)} />
      <CollectionReceiptModal receipt={receipts.receipt} onClose={receipts.close} />
    </div>
  );
}

function ActivityTableRow({
  row: r,
  measure,
  onOrder,
  onTrip,
  onReceipt,
  onNavigate,
}: {
  row: ActivityRowView;
  measure: RowMeasure;
  onOrder: (id: string) => void;
  onTrip: (id: string) => void;
  onReceipt: (row: ActivityRowView) => void;
  onNavigate: (to: string) => void;
}) {
  const at = new Date(r.at);
  const moved = r.statusTo && r.statusFrom !== r.statusTo;
  const role = r.user ? roleLabel(r.user.role) : null;
  // Each chip opens what it names only for a person who may read the route behind it; otherwise it is a plain label
  const { can } = useActor();
  const docRule = r.doc?.kind ? DOC_READS[r.doc.kind] : undefined;
  const docLink = r.doc?.kind && docRule && can(DESK_ACCESS[docRule]) ? DOC_LINK[r.doc.kind] : undefined;
  const seeOrders = can(DESK_ACCESS.ordersView);
  const seeTrips = can(DESK_ACCESS.tripsView);
  const seeFleet = can(DESK_ACCESS.fleetBoardView);
  const seeStock = can(DESK_ACCESS.itemsView);
  const receiptOpens = !!r.receipt && (can(DESK_ACCESS.receiptsView) || (r.receipt.context !== 'COLLECTION' && !!r.order && seeOrders));
  return (
    // A tinted row keeps its tint (no hover over it); an untinted one takes the light hover
    <TR {...measure} hover={!AREA_TINT[r.area]} className={cx('align-top', AREA_TINT[r.area])}>
      <TD nowrap className="text-xs tabular-nums text-slate-600">
        <div className="font-medium text-slate-700">{formatDate(r.at)}</div>
        {at.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
      </TD>
      <TD>
        <div className="break-words font-medium text-slate-800">{r.user?.name ?? '—'}</div>
        {role && <div className="break-words text-xs text-slate-600">as {role}</div>}
      </TD>
      <TD>
        <Badge tone={AREA_TONE[r.area]}>{AREAS.find((a) => a.key === r.area)?.label ?? r.area}</Badge>
      </TD>
      <TD>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-900">{r.label}</span>
          {moved && r.statusTo && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">
              {r.statusFrom ? <Badge tone={ORDER_STATUS[r.statusFrom].tone}>{ORDER_STATUS[r.statusFrom].label}</Badge> : <Badge>New</Badge>}
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
              <Badge tone={ORDER_STATUS[r.statusTo].tone} dot>
                {ORDER_STATUS[r.statusTo].label}
              </Badge>
            </span>
          )}
        </div>
        <div className="mt-0.5 break-words text-xs text-slate-700">{r.detail}</div>
      </TD>
      <TD>
        <div className="flex flex-wrap gap-1">
          {r.order && (
            <Chip onClick={seeOrders ? () => onOrder(r.order!.id) : undefined} title={seeOrders ? 'Open order' : undefined}>
              {r.order.invoiceNo ?? r.order.orderNo ?? 'Order'}
            </Chip>
          )}
          {r.customer && (
            <Chip onClick={can(DESK_ACCESS.customerLedgerView) ? () => onNavigate(`/billing/customers/${r.customer!.id}`) : undefined} title={can(DESK_ACCESS.customerLedgerView) ? 'Open customer ledger' : undefined}>
              <span className="min-w-0 max-w-[13rem] break-words text-left font-sans">{r.customer.name}</span>
            </Chip>
          )}
          {r.fromTrip && (
            <Chip onClick={seeTrips ? () => onTrip(r.fromTrip!.id) : undefined} title={seeTrips ? 'Open the trip it came from' : undefined}>
              {r.fromTrip.tripNumber} →
            </Chip>
          )}
          {r.trip && (
            <Chip onClick={seeTrips ? () => onTrip(r.trip!.id) : undefined} title={seeTrips ? 'Open trip manifest' : undefined}>
              {r.trip.tripNumber}
            </Chip>
          )}
          {r.vehicle && (
            <Chip onClick={seeFleet ? () => onNavigate(`/admin/fleet?vehicle=${r.vehicle!.id}`) : undefined} title={seeFleet ? 'Open the fleet board' : undefined}>
              {r.vehicle.regNumber}
            </Chip>
          )}
          {(r.action.startsWith('YARD_') || r.action === 'VEHICLE_YARD_SET') && !r.vehicle && seeFleet && (
            <Chip onClick={() => onNavigate('/admin/fleet')} title="Open the fleet board">
              <span className="font-sans">Fleet board</span>
            </Chip>
          )}
          {r.receipt && (
            <Chip onClick={receiptOpens ? () => onReceipt(r) : undefined} title={receiptOpens ? 'Open receipt' : undefined}>
              {r.receipt.receiptNo}
            </Chip>
          )}
          {r.batch && (
            <Chip onClick={seeStock ? () => onNavigate(r.batch!.godownId ? `/admin/stock?godown=${r.batch!.godownId}` : '/admin/stock') : undefined} title={seeStock ? `${r.batch.itemName}: open the stock ledger` : undefined}>
              {r.batch.batchNumber}
            </Chip>
          )}
          {r.closing && (
            <Chip onClick={can(DESK_ACCESS.counterView) ? () => onNavigate('/billing/counter') : undefined} title={can(DESK_ACCESS.counterView) ? 'Open counter closing' : undefined}>
              {r.closing.opening ? 'Opening' : 'Closing'} {r.closing.date ? formatDate(r.closing.date) : ''}
            </Chip>
          )}
          {r.supplier && (
            <Chip onClick={can(DESK_ACCESS.supplierLedgerView) ? () => onNavigate(`/purchase/suppliers/${r.supplier!.id}`) : undefined} title={can(DESK_ACCESS.supplierLedgerView) ? 'Open supplier ledger' : undefined}>
              <span className="min-w-0 max-w-[13rem] break-words text-left font-sans">{r.supplier.name}</span>
            </Chip>
          )}
          {r.doc && (
            <Chip onClick={docLink ? () => onNavigate(docLink(r.doc!.id)) : undefined} title={docLink ? 'Open document' : undefined}>
              {r.doc.kind === 'SCHEDULE' ? <span className="font-sans">{r.doc.no}</span> : r.doc.no}
            </Chip>
          )}
          {r.action === 'SETTINGS_CHANGED' && (
            <Chip onClick={() => onNavigate('/admin/settings')} title="Open rules & settings">
              <span className="font-sans">Rules & settings</span>
            </Chip>
          )}
          {r.action === 'SHORTCODE_SET' && seeStock && (
            <Chip onClick={() => onNavigate('/billing/codes')} title="Open product codes">
              <span className="font-sans">Product codes</span>
            </Chip>
          )}
          {r.batch && (
            <span className="w-full text-[11px] text-slate-600">
              {r.batch.itemName} · {shortGodown(r.batch.godown)}
            </span>
          )}
        </div>
      </TD>
    </TR>
  );
}
