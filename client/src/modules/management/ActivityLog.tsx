// Activity log (blueprint Module L): the immutable audit trail across every desk, newest first. Live, it is
// analytics-reporting-service's log for the open book (and the entries that belong to no book), a page at a time by cursor
// (0.2.0 step 2a-2; 50 rows by default, at most 100); the book's counts (the total, the area chips) come with page 1 and are kept.
// Read-only by design — there is no edit or delete anywhere; services only ever append entries.
// Filters live in the URL (?q=&user=&area=&action=&from=&to=) so the dashboard can link straight to a view. Since web 0.1.0 the
// areas and an action filter come from the service's catalogue (GET /activity/areas), the app's list until it answers.
import { ArrowRight, Download, History, Lock } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import type { SelectOption } from '../../components/SearchSelect';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { countText, shortName } from '../../lib/format';
import { Badge, Button, DateTimeText, ORDER_STATUS, PageHeader, ResultsRegion, Table, TBody, TD, TH, THead, TR, Tooltip, cx, type Tone, TableScroll } from '../../components/ui';
import { DATE_PRESET } from '../../components/DateRangeField';
import type { ActivityRowView } from '../../api/analyticsViews';
import { VirtualList, tableSpacer, type RowMeasure } from '../../components/VirtualList';
import { useAnalyticsActions } from '../../hooks/useAnalyticsActions';
import { useAction, useTrip } from '../../hooks/useApi';
import { useServerList } from '../../hooks/useServerList';
import { useStaffOptions } from '../../hooks/useStaffPicker';
import { useNamesById } from '../../hooks/useNames';
import { id as idFilter, range, text } from '../../hooks/useListFilters';
import { useActor } from '../../hooks/useActor';
import { useActivityPage, useFirstPageOf, useSettled } from '../../hooks/usePagedLists';
import { useReceiptOpener } from '../../hooks/usePurchaseLists';
import { DESK_ACCESS } from '../../auth/deskAccess';
import type { Permission } from '../../auth/permissions.generated';
import { LoadFailed } from '../../components/messages';

import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { shortGodown } from '../../lib/godown';
import { AREAS, type ActivityArea } from '../../domain/activity';
import { actionsOf } from '../../api/snapshots';
import { useActivityCatalogue } from '../../hooks/useScreens010';
import { toast } from '../../store/toast';
import type { UserRole } from '../../types';
import { ManifestModal } from '../billing/DispatchBoard';
import { OrderDetailModal } from '../billing/OrderDetail';
import { CollectionReceiptModal } from '../billing/shared';
import { docNoText } from '../../lib/docNo';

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

type AccessKey = keyof typeof DESK_ACCESS;

/**
 * What a document's page reads: its link shows only to a person who may read that (every rule listed; a kind not listed has
 * no link). A page behind a desk names that desk's gate too, so a link never opens on "no access to this desk".
 */
export const DOC_READS: Partial<Record<string, AccessKey | readonly AccessKey[]>> = {
  PO: 'poView',
  GRN: 'grnView',
  BILL: 'billsView',
  PAYMENT: 'paymentsView',
  COUNT: 'stocktakeManage',
  SCHEDULE: 'stocktakeManage',
  SCAN_ORDER: 'scanView',
  SCAN_BILL: 'scanView',
  PRODUCT: 'productRequestsView',
  CREDIT_NOTE: 'creditNotesView',
  STOCK_DOC: 'stockDocsView',
  VOUCHER: 'officeCashView',
  // P8 phase 3 (analytics feed-mappers.ts emailDoc): an e-mail (emailId), its template (templateKey), its layout (layoutKey)
  EMAIL: ['emailOutbox', 'billingDesk'],
  EMAIL_TEMPLATE: ['emailTemplates', 'supervisorDesk'],
  EMAIL_LAYOUT: ['emailTemplates', 'supervisorDesk'],
  NOTICE: ['noticesView', 'billingDesk'],
  // A staff announcement resumed (docKind NOTIFICATION): the notifications page's sent list
  NOTIFICATION: 'notificationAudit',
};

/** E: where a purchase / stock-take document opens. A kind not listed here shows its number without a link. */
export const DOC_LINK: Partial<Record<string, (id: string) => string>> = {
  PO: (id) => `/purchase/orders/${id}`,
  GRN: (id) => `/purchase/receiving?grn=${id}`,
  BILL: (id) => `/purchase/bills?bill=${id}`,
  PAYMENT: (id) => `/purchase/payments?pay=${id}`,
  COUNT: () => '/admin/stocktake',
  SCHEDULE: () => '/admin/stocktake',
  // F: scanned documents, new products.
  SCAN_ORDER: (id) => `/billing/scan/${id}`,
  SCAN_BILL: (id) => `/purchase/scan/${id}`,
  PRODUCT: () => '/purchase/new-products',
  // A4.
  CREDIT_NOTE: (id) => `/billing/credit-notes?note=${id}`,
  STOCK_DOC: () => '/admin/cash-stock-approvals',
  VOUCHER: () => '/billing/office-cash',
  // P8 phase 3: the frozen message, the template's editor, the layout's page, the outbox's notices tab
  EMAIL: (id) => `/billing/email/${encodeURIComponent(id)}`,
  EMAIL_TEMPLATE: (key) => `/admin/email/templates/${encodeURIComponent(key)}`,
  EMAIL_LAYOUT: (key) => `/admin/email/layouts/${encodeURIComponent(key)}`,
  NOTICE: () => '/billing/email?tab=notices',
  NOTIFICATION: () => '/notifications',
};

/** Where a document chip opens for this person, or undefined (a plain label) when they may not read its page. */
export function docTarget(kind: string | null | undefined, id: string, can: (rule: readonly Permission[]) => boolean): string | undefined {
  if (!kind) return undefined;
  const reads = DOC_READS[kind];
  const link = DOC_LINK[kind];
  if (!reads || !link) return undefined;
  const rules = (Array.isArray(reads) ? reads : [reads]) as readonly AccessKey[];
  return rules.every((r) => can(DESK_ACCESS[r])) ? link(id) : undefined;
}

/** A document's words on its chip: its number, else what it is (an e-mail's entries carry its id only). */
export const docWords = (kind: string | null | undefined, no: string) => no || (kind === 'EMAIL' ? 'E-mail' : kind === 'NOTIFICATION' ? 'Announcement' : kind === 'NOTICE' ? 'Notice' : 'Document');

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

/** The log's quick ranges, as its own chips were: today, the last 7 days, the month to date (cleared: every entry). */
const ACTIVITY_PRESETS = [DATE_PRESET.today, DATE_PRESET.last7, DATE_PRESET.thisMonth];

const PAGE_SIZES = [25, 50, 100] as const;
/** The log's filters in the address (?q=&user=&area=&action=&from=&to=), as the dashboard links them. */
const ACTIVITY_FILTERS = { q: text('q', 100), user: idFilter('user'), area: idFilter('area'), action: idFilter('action'), dates: range('from', 'to') };
/** GET /activity lists by the time (`at`), newest first unless asked: one sort, its direction on the When header. */
const ACTIVITY_SORTS = ['at'] as const;
/** The table's columns as shares of its width (When, User, Area, Action, Touched), for the skeleton. */
const COLUMN_WIDTHS = [1, 1.2, 1.2, 3, 1.8];

export default function ActivityLog() {
  const navigate = useNavigate();
  const today = businessToday();
  // 0.2.0 step 2a-2: the filters, the cursor, the order and the size in the address (useServerList); any filter change starts
  // again on page 1. The service lists by the time, newest first unless asked (GET /activity sortOrder, keyset on at and id).
  const list = useServerList({ filters: ACTIVITY_FILTERS, sorts: ACTIVITY_SORTS, sort: { by: 'at', order: 'desc' }, pageSizes: PAGE_SIZES, defaultSize: 50 });
  const typed = list.values.q || undefined;
  // The search box's words, settled for a moment before they are asked (one call per pause, not per key)
  const q = useSettled(typed, 350);
  const query = {
    q,
    userId: list.values.user || undefined,
    area: list.values.area || undefined,
    // Web 0.1.0: one action of the service's catalogue (GET /activity/areas); choosing another area clears it
    action: list.values.action || undefined,
    from: list.values.dates.from || undefined,
    to: list.values.dates.to || undefined,
  };
  const { data, error, isLoading, isFetching, isPlaceholderData, refetch } = useActivityPage(query, list.query);
  const refreshing = isFetching && !isLoading;
  // Page 1 counts the matches and carries the book's counts (the total, the area chips); a page read by cursor carries none, so
  // page 1's are kept
  const firstPage = data && data.matched !== null ? data : undefined;
  const kept = useFirstPageOf(isPlaceholderData ? undefined : firstPage, list.resetKey);
  const head = firstPage ?? kept;
  const counted = list.count(data ? { total: data.matched, capped: data.matchedCapped } : undefined);
  // The person filter: searched on the server as it is typed (no staff directory), the chosen one named by id
  const [userText, setUserText] = useState('');
  const staff = useStaffOptions(userText, { includeInactive: true });
  const chosen = useNamesById('users', query.userId ? [query.userId] : []);
  const chosenName = query.userId ? chosen.get(query.userId)?.fullName : undefined;
  // Web 0.1.0: the areas and actions in the service's own words (GET /activity/areas); the app's list until it answers
  const catalogue = useActivityCatalogue();
  const areaChips = catalogue.data?.areas ?? AREAS;
  // The area chips with the book's counts, made once per answer (the shared row shows the busiest, the rest under More)
  const byArea = (head?.byArea ?? undefined) as Partial<Record<string, number>> | undefined;
  const areaOptions = useMemo(
    () => areaChips.filter((a) => a.key !== 'OTHER' || byArea?.OTHER).map((a) => ({ value: a.key, label: a.label, count: byArea ? (byArea[a.key] ?? 0) : null })),
    [areaChips, byArea],
  );
  const actionOptions = useMemo<SelectOption[]>(() => actionsOf(catalogue.data, query.area).map((a) => ({ value: a.action, label: a.label })), [catalogue.data, query.area]);
  /** An area chip: the area (or every area); an action of another area no longer applies and goes. */
  const chooseArea = (area: string | null) => {
    list.set('area', area ?? '');
    const action = query.action;
    if (area && action && catalogue.data?.actions.find((a) => a.action === action)?.area !== area) list.set('action', '');
  };
  const actor = useActor();
  const analytics = useAnalyticsActions();
  const save = useAction(() => analytics.downloadActivity(query));
  // The table's box: the rows render only while in view, following the page's scroll (VirtualList)
  const box = useRef<HTMLDivElement>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  // A trip opens by its id (GET /dispatch/trips/:id), not by looking for it among the trips on the board
  const [tripId, setTripId] = useState<string | null>(null);
  const { data: trip } = useTrip(tripId ?? undefined);
  // A receipt opens by its id (GET /receivables/receipts/:id)
  const receipts = useReceiptOpener();
  /** A receipt chip: a delivery or counter receipt opens its order where the order can be read, else the receipt itself. */
  const openReceipt = (row: ActivityRowView) => {
    const rec = row.receipt!;
    if (rec.context !== 'COLLECTION' && row.order && actor.can(DESK_ACCESS.ordersView)) setOrderId(row.order.id);
    else receipts.open({ id: rec.id });
  };

  const filtered = Object.values(query).some(Boolean) || !!typed;
  const rows = data?.rows ?? [];

  const download = () =>
    save.mutate(undefined, {
      onSuccess: (r) => toast.success(`${r.fileName} downloaded${r.rows != null ? `: ${r.rows} entr${r.rows === 1 ? 'y' : 'ies'}` : ''}.`),
    });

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
          {head?.total != null && (
            <>
              {' '}
              <b className="text-slate-800">{countText(head.total, head.totalCapped)}</b> entries in total.
            </>
          )}
        </span>
      </div>

      {/* The shared filter bar (27 Nov 2026): it was a row of its own in a card, with "All areas" in one colour when chosen
          and every other area in another. The areas are chips with the book's counts; those at 0 fold under "More" */}
      <SearchFilterBar
        search={{ value: typed ?? '', onChange: (v) => list.set('q', v.slice(0, 100)), placeholder: 'Order, invoice, receipt, trip, batch, customer or detail…', label: 'Search the activity log' }}
        filters={[
          {
            id: 'user',
            label: 'User',
            value: query.userId ?? '',
            onChange: (v) => list.set('user', v),
            allLabel: 'Everyone',
            options: staff.options,
            search: { onSearch: setUserText, loading: staff.loading, total: staff.total, capped: staff.capped, selectedName: chosenName ? shortName(chosenName) : null, placeholder: 'Name or sign-in code' },
          },
          { id: 'action', label: 'Action', value: query.action ?? '', onChange: (v) => list.set('action', v), allLabel: 'Every action', options: actionOptions },
        ]}
        // One range (its quick ranges: today, the last 7 days, the month to date); cleared, it is every entry
        dates={[{ id: 'dates', label: 'Dates', placeholder: 'All dates', value: list.values.dates, max: today, presets: ACTIVITY_PRESETS, onChange: (r) => list.set('dates', r) }]}
        chips={{
          id: 'area',
          label: 'Area',
          value: query.area ?? '',
          onChange: (v) => chooseArea(v || null),
          allLabel: 'All areas',
          options: areaOptions,
        }}
        count={{ total: counted.total, capped: counted.capped, noun: ['entry', 'entries'], loading: !data }}
        onClear={list.clear}
        keysName="Activity log"
      />

      {/* The results keep their place while the filters change: a shorter answer never pulls the filters up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the activity log" />
        ) : !data ? (
          <SkeletonTable columns={5} rows={10} widths={COLUMN_WIDTHS} tableOnly label="Loading the activity log…" />
        ) : rows.length === 0 && list.page === 1 ? (
          <EmptyState
            icon={History}
            title={filtered ? 'No activity matches these filters' : 'No activity yet'}
            description={
              filtered
                ? 'Nothing was recorded for this search, person, area or date range. Try a wider date range, or clear the filters to see every entry.'
                : 'Entries appear here as soon as anyone works on a desk: orders, picking, trips, cash, purchase and settings.'
            }
            {...(filtered ? { actionLabel: 'Clear filters', onAction: list.clear } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest entries" />}
            <div className="card">
              {/* The count is the filter bar's (29 Nov 2026: it was said twice, there and here); newest first is in the subtitle */}
              {/* The page scrolls (one scrollbar) and the header floats under the top bar; the widths keep every column in
                  its place whatever a search or filter brings */}
              <TableScroll label="Activity log" className="rounded-2xl" scrollRef={box}>
                <Table className="min-w-[940px]">
                  <THead>
                    <TH width="8.5rem" sort={list.sortOf('at')} onSort={() => list.onSort('at')}>
                      When
                    </TH>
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
            <Pagination {...list.bar({ rows, total: data.matched, capped: data.matchedCapped, nextCursor: data.nextCursor }, refreshing)} noun="entries" />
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
  const moved = r.statusTo && r.statusFrom !== r.statusTo;
  const role = r.user ? roleLabel(r.user.role) : null;
  // Each chip opens what it names only for a person who may read the route behind it; otherwise it is a plain label
  const { can, displayTimeZone } = useActor();
  const docLink = r.doc ? docTarget(r.doc.kind, r.doc.id, can) : undefined;
  const seeOrders = can(DESK_ACCESS.ordersView);
  const seeTrips = can(DESK_ACCESS.tripsView);
  const seeFleet = can(DESK_ACCESS.fleetBoardView);
  const seeStock = can(DESK_ACCESS.itemsView);
  const receiptOpens = !!r.receipt && (can(DESK_ACCESS.receiptsView) || (r.receipt.context !== 'COLLECTION' && !!r.order && seeOrders));
  return (
    // A tinted row keeps its tint (no hover over it); an untinted one takes the light hover
    <TR {...measure} hover={!AREA_TINT[r.area]} className={cx('align-top', AREA_TINT[r.area])}>
      <TD nowrap className="text-xs tabular-nums text-slate-600">
        {/* The day and the time in the person's display zone, so the two always agree; the title gives the exact moment */}
        <div className="font-medium text-slate-700">{formatInstant(r.at, displayTimeZone, 'date')}</div>
        <DateTimeText value={r.at} style="time" />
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
              {docNoText(r.receipt.receiptNo)}
            </Chip>
          )}
          {r.batch && (
            <Chip onClick={seeStock ? () => onNavigate(r.batch!.godownId ? `/admin/stock?godown=${r.batch!.godownId}` : '/admin/stock') : undefined} title={seeStock ? `${r.batch.itemName}: open the stock ledger` : undefined}>
              {r.batch.batchNumber}
            </Chip>
          )}
          {r.closing && (
            <Chip onClick={can(DESK_ACCESS.counterView) ? () => onNavigate('/billing/counter') : undefined} title={can(DESK_ACCESS.counterView) ? 'Open counter closing' : undefined}>
              {r.closing.opening ? 'Opening' : 'Closing'} {r.closing.date ? formatBusinessDate(r.closing.date) : ''}
            </Chip>
          )}
          {r.supplier && (
            <Chip onClick={can(DESK_ACCESS.supplierLedgerView) ? () => onNavigate(`/purchase/suppliers/${r.supplier!.id}`) : undefined} title={can(DESK_ACCESS.supplierLedgerView) ? 'Open supplier ledger' : undefined}>
              <span className="min-w-0 max-w-[13rem] break-words text-left font-sans">{r.supplier.name}</span>
            </Chip>
          )}
          {r.doc && (
            <Chip onClick={docLink ? () => onNavigate(docLink) : undefined} title={docLink ? 'Open document' : undefined}>
              {r.doc.kind === 'SCHEDULE' || !r.doc.no ? <span className="font-sans">{docWords(r.doc.kind, r.doc.no)}</span> : r.doc.no}
            </Chip>
          )}
          {r.action === 'SETTINGS_CHANGED' && (
            <Chip onClick={() => onNavigate('/admin/settings')} title="Open rules & settings">
              <span className="font-sans">Rules & settings</span>
            </Chip>
          )}
          {(r.action === 'EMAIL_SETTINGS_CHANGED' || r.action === 'EMAIL_SENDING_PAUSED' || r.action === 'EMAIL_SENDING_RESUMED') && can(DESK_ACCESS.emailSettings) && can(DESK_ACCESS.supervisorDesk) && (
            <Chip onClick={() => onNavigate('/admin/email/settings')} title="Open the e-mail settings">
              <span className="font-sans">E-mail settings</span>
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
