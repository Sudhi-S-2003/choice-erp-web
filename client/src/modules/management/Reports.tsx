// Targeted reports (blueprint Module K): pick a report and a business-day range, read it on screen, download the same
// figures as CSV. Live, the list is the reports analytics-reporting-service lets this person run (GET /reports), each
// report answers one numbered page (50 rows by default, at most 100) with totals, cards and the reconciliation over every
// row, and the CSV is the service's own file (every row). Another report, range or filter opens on page 1.
// URL: /reports?report=SALES&from=YYYY-MM-DD&to=YYYY-MM-DD (/purchase/reports for purchase).
// A2: the collections register and the receivables ageing take &owner=<id>|UNASSIGNED and show totals by owner.
// A3: the margin report (&by=ITEM|BRAND|CUSTOMER) is for the supervisor, the MD and purchase; the service refuses anyone else.
import { arrowFocus } from '../../components/arrowFocus';
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgePercent,
  Banknote,
  Boxes,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Coins,
  Download,
  Eraser,
  FileCheck2,
  FileMinus2,
  FileSpreadsheet,
  Hourglass,
  Landmark,
  PackageX,
  ReceiptIndianRupee,
  Scale,
  Truck,
  Wallet,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ReportColumnView, ReportView } from '../../api/analyticsViews';
import { PageLoadingIndicator, SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, DateField, EmptyState, PageHeader, ResultsRegion, Segmented, cx, Table, TableScroll, TBody, TD, TFoot, TH, THead, TR } from '../../components/ui';
import { VirtualList, tableSpacer } from '../../components/VirtualList';
import { useAnalyticsActions } from '../../hooks/useAnalyticsActions';
import { useAction, useOwners, useReportCatalog } from '../../hooks/useApi';
import { useReportPage } from '../../hooks/usePagedLists';
import { useReceiptOpener } from '../../hooks/usePurchaseLists';
import { LoadFailed } from '../../components/messages';
import { usePageState } from '../../hooks/usePager';
import { countOf, formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { periodStart, type DashboardPeriod } from '../../domain/dashboard';
import { localDate } from '../../domain/orders';
import type { MarginBy } from '../../domain/pricing';
import { ownerLabel, UNASSIGNED } from '../../domain/owners';
import type { ColumnKind } from '../../domain/reports';
import { toast } from '../../store/toast';
import { CollectionReceiptModal } from '../billing/shared';
import { OrderDetailModal } from '../billing/OrderDetail';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { GstReturns } from './GstReturns';
import { isNumericKind, reportCellLayout, reportColumnWidth } from './reportColumns';

const ICONS: Record<string, ReactNode> = {
  SALES: <ReceiptIndianRupee className="h-4 w-4" />,
  HSN: <Landmark className="h-4 w-4" />,
  COLLECTIONS: <Wallet className="h-4 w-4" />,
  AGEING: <Hourglass className="h-4 w-4" />,
  STOCK: <Boxes className="h-4 w-4" />,
  DAMAGE: <PackageX className="h-4 w-4" />,
  PO_LEDGER: <ClipboardList className="h-4 w-4" />,
  PURCHASES: <FileCheck2 className="h-4 w-4" />,
  PAYABLES: <Truck className="h-4 w-4" />,
  SUPPLIER_PAYMENTS: <Wallet className="h-4 w-4" />,
  STOCK_VARIANCE: <Scale className="h-4 w-4" />,
  MARGIN: <BadgePercent className="h-4 w-4" />,
  INTERCOMPANY: <ArrowLeftRight className="h-4 w-4" />,
  CREDIT_NOTES: <FileMinus2 className="h-4 w-4" />,
  OFFICE_CASH: <Banknote className="h-4 w-4" />,
  PETTY_CASH: <Coins className="h-4 w-4" />,
  STOCK_DOCS: <Eraser className="h-4 w-4" />,
};

type Preset = DashboardPeriod | 'CUSTOM';

const num = (n: number, digits = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

type Row = Record<string, unknown>;

function cell(kind: ColumnKind | undefined, v: unknown, row: Row) {
  if (v == null || v === '') return <span className="text-slate-400">—</span>;
  switch (kind) {
    case 'money':
      return <span className={cx(Number(v) < 0 && 'text-rose-700')}>{num(Number(v))}</span>;
    case 'qty':
      return typeof row.precision === 'number' ? formatQty(Number(v), row.precision) : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 });
    case 'int':
      return Number(v).toLocaleString('en-IN');
    case 'pct':
      return `${v}%`;
    case 'date':
      return <span className="whitespace-nowrap">{formatDate(String(v))}</span>;
    default:
      return String(v);
  }
}

const numeric = isNumericKind;

const EXPIRY_TONE = { Expired: 'rose', 'Near expiry': 'amber', OK: 'emerald' } as const;
const expiryTone = (v: unknown) => (v === 'Expired' || v === 'Near expiry' || v === 'OK' ? EXPIRY_TONE[v] : 'slate');

const PAGE_SIZES = [25, 50, 100] as const;
const HEADER = { eyebrow: 'Reports', title: 'Reports' };

/** A report's cards and table while its first page is on the way. */
function ReportSkeleton({ title }: { title: string }) {
  return (
    <div className="space-y-4">
      <SkeletonMetricGrid count={4} />
      <SkeletonTable columns={7} rows={10} widths={[1.2, 1.4, 2.2, 1, 1, 1, 1]} tableOnly label={`Loading ${title.toLowerCase()}…`} />
    </div>
  );
}

export default function Reports() {
  const analytics = useAnalyticsActions();
  const { data: available = [], isLoading: listLoading, error: listError, refetch: refetchList } = useReportCatalog();
  const [params, setParams] = useSearchParams();
  const today = localDate();
  const asked = params.get('report');
  // Stage 7: the GST returns (compliance-einvoice-service), a tab of their own for whoever holds reports:statutory_tax
  const actor = useActor();
  const gstAllowed = actor.can(DESK_ACCESS.gstReturns);
  const meta = available.find((r) => r.id === asked) ?? available[0];
  const showGst = gstAllowed && (asked === 'GST' || (!meta && !listLoading && !listError));
  const id = showGst ? '' : (meta?.id ?? '');
  const from = params.get('from') ?? periodStart('MTD');
  const to = params.get('to') ?? today;
  const preset: Preset = to !== today ? 'CUSTOM' : from === periodStart('TODAY') ? 'TODAY' : from === periodStart('MTD') ? 'MTD' : from === periodStart('L30') ? 'L30' : 'CUSTOM';
  const byOwnerReport = id === 'AGEING' || id === 'COLLECTIONS';
  const owner = byOwnerReport ? (params.get('owner') ?? '') : '';
  const { data: ownerData } = useOwners();
  const owners = ownerData?.owners ?? [];
  // "All collection owners" first, each owner, then "Unassigned" last, as before
  const ownerOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'All collection owners' }, ...(ownerData?.owners ?? []).map((o) => ({ value: o.id, label: ownerLabel(o) })), { value: UNASSIGNED, label: 'Unassigned' }],
    [ownerData],
  );
  const asBy = params.get('by');
  const marginBy: MarginBy = asBy === 'BRAND' || asBy === 'CUSTOMER' ? asBy : 'ITEM';
  const query = useMemo(
    () => ({ report: id, from, to, ...(owner && { owner }), ...(id === 'MARGIN' && { marginBy }) }),
    [id, from, to, owner, marginBy],
  );
  // Another report, range, owner or grouping: back to page 1
  const queryKey = JSON.stringify(query);
  const pager = usePageState(queryKey, 50);
  const { data: loaded, error, isFetching, isPlaceholderData } = useReportPage(query, pager.page, pager.pageSize);
  // A report from another choice lingers on screen while the new one loads: only this one's rows are shown
  const report = loaded?.id === id ? loaded : undefined;
  const refreshing = !!report && isFetching;
  // The cards and totals belong to the range and filters they were read for: while another range loads they dim (a page
  // turn keeps them, they cover every row)
  const [readFor, setReadFor] = useState(queryKey);
  useEffect(() => {
    if (loaded && !isPlaceholderData) setReadFor(queryKey);
  }, [loaded, isPlaceholderData, queryKey]);
  const stale = refreshing && readFor !== queryKey;
  const save = useAction(() => analytics.downloadReport(query, meta?.title ?? 'Report'));
  const fieldId = useId();

  const set = (next: Record<string, string>) => {
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        Object.entries(next).forEach(([k, v]) => q.set(k, v));
        return q;
      },
      { replace: true },
    );
  };
  const choosePreset = (p: Preset) => p !== 'CUSTOM' && set({ from: periodStart(p), to: today });

  const download = () =>
    save.mutate(undefined, {
      onSuccess: (r) => toast.success(`${r.fileName} downloaded${r.rows != null ? `: ${countOf(r.rows, 'row')}` : ''}.`),
    });

  const tabs = (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Reports" onKeyDown={(e) => arrowFocus(e)}>
      {available.map((r) => (
        <button
          key={r.id}
          type="button"
          role="tab"
          aria-selected={r.id === id}
          onClick={() => set({ report: r.id })}
          className={cx(
            'inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold ring-1 ring-inset transition [@media(pointer:coarse)]:min-h-[48px]',
            r.id === id ? 'bg-brand-600 text-white shadow-sm ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:text-slate-900 hover:ring-slate-300',
          )}
        >
          {ICONS[r.id] ?? <FileSpreadsheet className="h-4 w-4" />} {r.title}
        </button>
      ))}
      {gstAllowed && (
        <button
          type="button"
          role="tab"
          aria-selected={showGst}
          onClick={() => set({ report: 'GST' })}
          className={cx(
            'inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold ring-1 ring-inset transition [@media(pointer:coarse)]:min-h-[48px]',
            showGst ? 'bg-brand-600 text-white shadow-sm ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:text-slate-900 hover:ring-slate-300',
          )}
        >
          <Landmark className="h-4 w-4" /> GST returns
        </button>
      )}
    </div>
  );

  if (showGst) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Reports" title="Reports" subtitle="Live from the same books as the desks and the MD dashboard." />
        {tabs}
        <GstReturns />
      </div>
    );
  }

  if (!meta) {
    return listLoading ? (
      <div className="space-y-5">
        <PageHeader {...HEADER} subtitle="Live from the same books as the desks and the MD dashboard." />
        <div className="flex flex-wrap gap-2" role="status" aria-busy="true">
          <span className="sr-only">Loading the reports…</span>
          {[7, 9, 6, 8, 7].map((w, i) => (
            <span key={i} aria-hidden className="block h-10 animate-pulse rounded-xl bg-slate-200/80 motion-reduce:animate-none" style={{ width: `${w}rem` }} />
          ))}
        </div>
        <ReportSkeleton title="the report" />
      </div>
    ) : listError ? (
      <div className="space-y-5">
        <PageHeader {...HEADER} />
        <LoadFailed error={listError} onRetry={refetchList} what="the reports you may run" />
      </div>
    ) : (
      <div className="space-y-5">
        <PageHeader {...HEADER} />
        <EmptyState
          icon={FileSpreadsheet}
          title="No reports for your role"
          description="Reports open with the sales, purchase, tax, cash or management permissions. Ask the supervisor if you need one of them."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        {...HEADER}
        subtitle="Live from the same books as the desks and the MD dashboard. Every report downloads as a CSV that opens in Excel."
        actions={
          <Button offline="pause" onClick={download} disabled={!report || !!error} busy={save.isPending} busyLabel="Downloading…">
            <Download className="h-4 w-4" /> Download CSV
          </Button>
        }
      />

      {tabs}

      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">{meta.title}</h2>
          <p className="text-sm text-slate-600">{meta.description}</p>
        </div>
        {byOwnerReport && owners.length > 0 && (
          <SearchSelect
            ariaLabel="Collection owner"
            className="h-10 w-auto min-w-[12rem] max-w-[18rem] py-0 text-sm"
            value={owner}
            options={ownerOptions}
            onChange={(v) => {
              setParams(
                (p) => {
                  const q = new URLSearchParams(p);
                  if (v) q.set('owner', v);
                  else q.delete('owner');
                  return q;
                },
                { replace: true },
              );
            }}
          />
        )}
        {id === 'MARGIN' && (
          <Segmented<MarginBy>
            value={marginBy}
            onChange={(v) => set({ by: v })}
            options={[
              { value: 'ITEM', label: 'By item' },
              { value: 'BRAND', label: 'By brand' },
              { value: 'CUSTOMER', label: 'By customer' },
            ]}
          />
        )}
        {meta.snapshot ? (
          <Badge tone="indigo">
            <CalendarRange className="h-3 w-3" /> As of {formatDateTime(report?.asOf ?? new Date().toISOString())} · live position
          </Badge>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented<Preset>
              value={preset}
              onChange={choosePreset}
              options={[
                { value: 'TODAY', label: 'Today' },
                { value: 'MTD', label: 'Month to date' },
                { value: 'L30', label: 'Last 30 days' },
                { value: 'CUSTOM', label: 'Custom' },
              ]}
            />
            {/* Each label beside its field (the shared date field reads 22 Nov 2026 on every PC); a cleared field keeps
                the day it had, as before */}
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <label htmlFor={`${fieldId}-from`}>From</label>
              <DateField id={`${fieldId}-from`} className="h-10 w-[9.5rem] py-0 text-sm" value={from} max={today} onChange={(d) => d && set({ from: d })} />
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <label htmlFor={`${fieldId}-to`}>To</label>
              <DateField id={`${fieldId}-to`} className="h-10 w-[9.5rem] py-0 text-sm" value={to} max={today} onChange={(d) => d && set({ to: d })} />
            </div>
          </div>
        )}
      </section>

      {/* The report keeps its place while another range, owner or grouping loads: a shorter answer never pulls the page up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error ? (
          <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {error.message}
          </div>
        ) : report ? (
          <div className={cx('space-y-4 transition-opacity', stale && 'opacity-60')}>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {report.summary.map((s) => (
                <div key={s.label} className="card p-4">
                  <div className="text-xs font-medium text-slate-600">{s.label}</div>
                  <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 tabular-nums">{s.kind === 'money' ? formatINR(s.value) : s.value.toLocaleString('en-IN')}</div>
                  {s.hint && <div className="mt-0.5 text-xs text-slate-600">{s.hint}</div>}
                </div>
              ))}
            </div>
            {report.reconciliation && (
              <p className={cx('flex items-center gap-1.5 text-xs', report.reconciliation.ok ? 'text-emerald-700' : 'font-semibold text-rose-700')}>
                {report.reconciliation.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                {report.reconciliation.label}: {report.reconciliation.ok ? 'adds up' : `off by ${formatINR(report.reconciliation.difference)}`}
              </p>
            )}
            <div className="relative">
              <PageLoadingIndicator active={refreshing} />
              {report.totalRows > pager.pageSize && (
                <p className="mb-2 px-1 text-xs text-slate-600">
                  {report.totalRows.toLocaleString('en-IN')} rows, a page at a time; the cards, the totals row and the CSV cover all of them.
                </p>
              )}
              <ReportTable report={report} page={pager.page} snapshot={!!meta.snapshot} />
              <Pagination
                page={pager.page}
                pageSize={pager.pageSize}
                total={report.totalRows}
                onPageChange={pager.setPage}
                onPageSizeChange={pager.setPageSize}
                pageSizeOptions={PAGE_SIZES}
                noun="rows"
                loading={refreshing}
              />
            </div>
            {report.byOwner && (
              <TableScroll label="Report rows" className="card">
                <Table className="min-w-[600px]">
                  <THead>
                    <TH>Totals by collection owner</TH>
                    <TH align="right" width="7rem">{report.byOwner.labels[0]}</TH>
                    <TH align="right" width="9.5rem">{report.byOwner.labels[1]}</TH>
                    {report.byOwner.labels[2] && (
                      <TH align="right" width="9.5rem">
                        {report.byOwner.labels[2]}
                      </TH>
                    )}
                  </THead>
                  <TBody className="tabular-nums">
                    {report.byOwner.rows.map((o) => (
                      <TR key={o.owner}>
                        <TD className="break-words font-medium text-slate-900">{o.owner}</TD>
                        <TD numeric>{o.count}</TD>
                        <TD numeric className="font-semibold">{formatINR(o.amount)}</TD>
                        {report.byOwner!.labels[2] && <TD numeric className={cx((o.overdue ?? 0) > 0 && 'text-rose-700')}>{formatINR(o.overdue ?? 0)}</TD>}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            )}
            {report.notes.length > 0 && (
              <ul className="space-y-1 px-1 text-xs text-slate-600">
                {report.notes.map((n) => (
                  <li key={n}>· {n}</li>
                ))}
                <li>
                  · The CSV also carries {report.columns.filter((c) => c.csvOnly).map((c) => c.label.toLowerCase()).join(', ') || 'the same columns'}, and a totals row
                  {report.byOwner ? ', then the totals by collection owner' : ''}.
                </li>
              </ul>
            )}
          </div>
        ) : (
          <ReportSkeleton title={meta.title} />
        )}
      </ResultsRegion>
    </div>
  );
}

function ReportTable({ report, page, snapshot }: { report: ReportView; page: number; snapshot: boolean }) {
  const navigate = useNavigate();
  const actor = useActor();
  const [orderId, setOrderId] = useState<string | null>(null);
  // A receipt opens by its id, found by its customer and day (not only among the newest receipts)
  const receipts = useReceiptOpener();
  // The table's box: no height of its own, so the page scrolls and the rows in view follow the window (VirtualList); a
  // new page is brought to its top by the page bar
  const box = useRef<HTMLDivElement>(null);
  const columns: ReportColumnView[] = report.columns.filter((c) => !c.csvOnly);
  // Keyed by the row's place in the whole report, so a page's rows never share keys with the page before
  const keyed = useMemo(() => report.rows.map((r, i) => ({ r, k: `${page}:${i}` })), [report.rows, page]);

  /**
   * Which cells open the record behind them: only where the person may read the route that fills it (the MD reads the
   * invoices but not the orders register, so an order's detail never opens for them).
   */
  const linkFor = (key: string, r: Row): (() => void) | null => {
    const may = actor.can;
    const to = (rule: Parameters<typeof may>[0], path: string) => (may(rule) ? () => navigate(path) : null);
    const order = r.orderId && may(DESK_ACCESS.ordersView) ? () => setOrderId(String(r.orderId)) : null;
    const customer = r.customerId ? to(DESK_ACCESS.customerLedgerView, `/billing/customers/${r.customerId}`) : null;
    const supplier = r.supplierId ? to(DESK_ACCESS.supplierLedgerView, `/purchase/suppliers/${r.supplierId}`) : null;
    const creditNote = r.creditNoteId ? to(DESK_ACCESS.creditNotesView, `/billing/credit-notes?note=${r.creditNoteId}`) : null;
    switch (report.id) {
      case 'SALES':
        if (key === 'invoiceNo') return r.creditNoteId ? creditNote : order;
        return key === 'customer' ? customer : null;
      case 'CREDIT_NOTES':
        return key === 'cnNo' ? creditNote : key === 'customer' ? customer : key === 'against' ? order : null;
      case 'COLLECTIONS':
        if (key === 'receiptNo') {
          if (r.orderId) return order;
          return r.receiptId && may(DESK_ACCESS.receiptsView) ? () => receipts.open({ id: String(r.receiptId), customerId: r.customerId ? String(r.customerId) : null, at: r.date ? String(r.date) : null }) : null;
        }
        if (key === 'customer') return customer;
        return key === 'against' ? order : null;
      case 'AGEING':
        return key === 'customer' ? customer : null;
      case 'STOCK':
        return key === 'item' && r.godownId ? to(DESK_ACCESS.itemsView, `/admin/stock?godown=${r.godownId}`) : null;
      case 'DAMAGE':
        return key === 'reference' ? order : null;
      // E: purchase reports open the supplier ledger and the document behind a row.
      case 'PO_LEDGER':
        return key === 'poNo' ? to(DESK_ACCESS.poView, `/purchase/orders/${r.poId}`) : key === 'supplier' ? supplier : null;
      case 'PURCHASES':
        return key === 'billRef' ? to(DESK_ACCESS.billsView, `/purchase/bills?bill=${r.billId}`) : key === 'supplier' ? supplier : null;
      case 'PAYABLES':
        return key === 'supplier' ? supplier : null;
      case 'SUPPLIER_PAYMENTS':
        return key === 'voucherNo' ? to(DESK_ACCESS.paymentsView, `/purchase/payments?pay=${r.paymentId}`) : key === 'supplier' ? supplier : null;
      case 'STOCK_VARIANCE':
        return key === 'countNo' ? to(DESK_ACCESS.stocktakeManage, '/admin/stocktake') : null;
      default:
        return null;
    }
  };

  if (report.totalRows === 0) {
    return (
      <EmptyState
        icon={FileSpreadsheet}
        title={snapshot ? 'Nothing to report right now' : 'Nothing in this range'}
        description={
          snapshot
            ? 'This report shows the position as of now, and nothing is open in it. Pick another report, or come back once there is activity.'
            : 'No entries fall between these dates for this report. Widen the dates, try Last 30 days, or pick another report.'
        }
      />
    );
  }

  return (
    <>
      {/* No box of its own (20 Nov 2026): the page scrolls, the header floats under the top bar, and the rows in view
          follow the window. Every column has its width (reportColumns.ts), so another range never reshuffles them; a
          header that does not fit its column wraps rather than running into the next one. */}
      <TableScroll label="Report rows" className="card" scrollRef={box}>
        <Table className="min-w-[960px]" widths={columns.map(reportColumnWidth)}>
          <THead>
            {columns.map((c) => (
              <TH key={c.key} align={numeric(c.kind) ? 'right' : undefined}>
                {c.label}
              </TH>
            ))}
          </THead>
          <TBody className="tabular-nums">
            <VirtualList rows={keyed} scrollRef={box} estimate={41} getKey={(x) => x.k} spacer={tableSpacer(columns.length)}>
              {({ r }, measure) => (
                <TR {...measure}>
                  {columns.map((c) => {
                    const go = linkFor(c.key, r);
                    const v = r[c.key];
                    const content = c.key === 'expiryState' ? <Badge tone={expiryTone(v)}>{String(v)}</Badge> : cell(c.kind, v, r);
                    return (
                      <TD key={c.key} numeric={numeric(c.kind)} className={reportCellLayout(c)}>
                        {go && v ? (
                          <button type="button" onClick={go} className="cursor-pointer text-left font-medium text-brand-700 hover:underline">
                            {content}
                          </button>
                        ) : (
                          content
                        )}
                      </TD>
                    );
                  })}
                </TR>
              )}
            </VirtualList>
          </TBody>
          {Object.keys(report.totals).length > 0 && (
            <TFoot className="tabular-nums">
              {columns.map((c, i) => (
                <TD key={c.key} numeric={numeric(c.kind)}>
                  {i === 0 ? `Total · ${countOf(report.totalRows, 'row')}` : c.total ? cell(c.kind, report.totals[c.key] ?? 0, {}) : ''}
                </TD>
              ))}
            </TFoot>
          )}
        </Table>
      </TableScroll>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
      <CollectionReceiptModal receipt={receipts.receipt} onClose={receipts.close} />
    </>
  );
}
