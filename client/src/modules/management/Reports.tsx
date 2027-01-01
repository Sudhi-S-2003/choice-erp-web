// Targeted reports (blueprint Module K): pick a report and a business-day range, read it on screen, download the same
// figures as CSV. Live, the list is the reports analytics-reporting-service lets this person run (GET /reports), each
// report answers a page at a time (50 rows by default, at most 100; by cursor since 0.2.0 step 2a-2, with the column sorts of its
// catalogue entry) with totals, cards and the reconciliation over every row on page 1 (kept for the later pages),
// and the CSV is the service's own file (every row). Another report, range or filter opens on page 1.
// URL: /reports?report=SALES&from=YYYY-MM-DD&to=YYYY-MM-DD (/purchase/reports for purchase).
// A2: the collections register and the receivables ageing take &owner=<id>|UNASSIGNED and show totals by owner.
// A3: the margin report (&by=ITEM|BRAND|CUSTOMER) is for the supervisor, the MD and purchase; the service refuses anyone else.
import { AlertTriangle, CalendarRange, CheckCircle2, Download, FileSpreadsheet } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ReportColumnView, ReportView } from '../../api/analyticsViews';
import { PageLoadingIndicator, SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, EmptyState, PageHeader, ResultsRegion, Segmented, cx, Table, TableScroll, TBody, TD, TFoot, TH, THead, TR } from '../../components/ui';
import { VirtualList, tableSpacer } from '../../components/VirtualList';
import { useAnalyticsActions } from '../../hooks/useAnalyticsActions';
import { useAction, useReportCatalog } from '../../hooks/useApi';
import { useOwnerById, useOwnerSearch } from '../../hooks/useOwners';
import { useFirstPageOf, useReportPage } from '../../hooks/usePagedLists';
import { useServerList } from '../../hooks/useServerList';
import { id as idFilter, oneOf, range } from '../../hooks/useListFilters';
import type { SortDirection } from '../../components/Table';
import { useReceiptOpener } from '../../hooks/usePurchaseLists';
import { ErrorRef, LoadFailed } from '../../components/messages';
import { countOf, formatINR, formatQty, countText } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant, nowIso } from '../../lib/time';
import { periodStart } from '../../domain/dashboard';
import { DATE_PRESET, DateRangeField } from '../../components/DateRangeField';
import type { MarginBy } from '../../domain/pricing';
import { ownerHistoryLabel, UNASSIGNED } from '../../domain/owners';
import type { ColumnKind } from '../../domain/reports';
import { toast } from '../../store/toast';
import { CollectionReceiptModal } from '../billing/shared';
import { OrderDetailModal } from '../billing/OrderDetail';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { GstReturns } from './GstReturns';
import ClaimsReport from './ClaimsReport';

/** Possible claims (0.1.0, A10): listed by GET /reports for reports:claims_view, read from its own route. */
const CLAIMS_REPORT_ID = 'CLAIMS';
import { isNumericKind, reportCellLayout, reportColumnWidth } from './reportColumns';
import { formatRateBare } from '../../lib/rate';

// The report picker's groups (27 Nov 2026, owner's review: 21 report buttons filled half of the first screen). One picker with
// the reports by area and a search replaces the wall of buttons; a report the list does not know goes under "Other".
const GROUP_OF: Record<string, string> = {
  SALES: 'Sales and tax',
  HSN: 'Sales and tax',
  CREDIT_NOTES: 'Sales and tax',
  MARGIN: 'Sales and tax',
  GST: 'Sales and tax',
  COLLECTIONS: 'Money in and out',
  AGEING: 'Money in and out',
  PAYABLES: 'Money in and out',
  SUPPLIER_PAYMENTS: 'Money in and out',
  OFFICE_CASH: 'Money in and out',
  PETTY_CASH: 'Money in and out',
  STOCK: 'Stock',
  DAMAGE: 'Stock',
  STOCK_VARIANCE: 'Stock',
  STOCK_DOCS: 'Stock',
  PO_LEDGER: 'Purchase',
  PURCHASES: 'Purchase',
  INTERCOMPANY: 'Purchase',
  CLAIMS: 'Checks',
};
const GROUP_ORDER = ['Sales and tax', 'Money in and out', 'Stock', 'Purchase', 'Checks', 'Other'];
export const reportGroupOf = (id: string) => GROUP_OF[id] ?? 'Other';

/** The reports as the picker lists them: by area in GROUP_ORDER, the catalogue's own order kept inside each area. */
export function reportOptions(available: readonly { id: string; title: string }[], gst: boolean): SelectOption[] {
  const all = [...available.map((r) => ({ value: r.id, label: r.title, group: reportGroupOf(r.id) })), ...(gst ? [{ value: 'GST', label: 'GST returns', group: reportGroupOf('GST') }] : [])];
  return all
    .map((o, i) => ({ o, i }))
    .sort((a, b) => GROUP_ORDER.indexOf(a.o.group) - GROUP_ORDER.indexOf(b.o.group) || a.i - b.i)
    .map(({ o }) => o);
}

/**
 * The top of the page: the eyebrow, the report picker as the title, the report's one line, and on the right the report's own
 * controls (dates, owner, grouping) and Download CSV. One header instead of a page title, a wall of buttons and a filter card.
 */
function ReportHeader({ picker, description, children }: { picker: ReactNode; description?: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-[20rem] space-y-1.5">
        <h1 className="text-label-md font-semibold uppercase tracking-wider text-brand-600">Reports</h1>
        {picker}
        {description && <p className="max-w-[75ch] text-sm text-slate-600">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** The report's quick ranges, as its own buttons were: today, the month to date, the last 30 days. */
const REPORT_PRESETS = [DATE_PRESET.today, DATE_PRESET.thisMonth, DATE_PRESET.last30];

const num = (n: number, digits = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

type Row = Record<string, unknown>;

function cell(kind: ColumnKind | undefined, v: unknown, row: Row) {
  if (v == null || v === '') return <span className="text-slate-400">—</span>;
  switch (kind) {
    case 'money':
      return <span className={cx(Number(v) < 0 && 'text-rose-700')}>{num(Number(v))}</span>;
    case 'rate':
      return <span className={cx(Number(v) < 0 && 'text-rose-700')}>{formatRateBare(Number(v))}</span>;
    case 'qty':
      return typeof row.precision === 'number' ? formatQty(Number(v), row.precision) : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 });
    case 'int':
      return Number(v).toLocaleString('en-IN');
    case 'pct':
      return `${v}%`;
    case 'date':
      return <span className="whitespace-nowrap">{formatBusinessDate(String(v))}</span>;
    default:
      return String(v);
  }
}

const numeric = isNumericKind;

const EXPIRY_TONE = { Expired: 'rose', 'Near expiry': 'amber', OK: 'emerald' } as const;
const expiryTone = (v: unknown) => (v === 'Expired' || v === 'Near expiry' || v === 'OK' ? EXPIRY_TONE[v] : 'slate');

const PAGE_SIZES = [25, 50, 100] as const;
const NO_FIGURES: ReportView['summary'] = [];
const NO_NOTES: string[] = [];
const NO_TOTALS: ReportView['totals'] = {};
const NO_SORTS: string[] = [];
/** The report's own filters in the address (the report itself is `?report=`): a change starts it again on page 1. */
const REPORT_FILTERS = { dates: range('from', 'to'), owner: idFilter('owner'), by: oneOf(['ITEM', 'BRAND', 'CUSTOMER'] as const, 'by') };
/** Figures shown before "Show all": six fit one row at a laptop's width. */
const FIGURES_SHOWN = 6;
/** …and on a phone, where two fit a row. */
const FIGURES_PHONE = 2;
const HEADER = { eyebrow: 'Reports', title: 'Reports' };

/** A report's cards and table while its first page is on the way. */
function ReportSkeleton({ title }: { title: string }) {
  return (
    <div className="space-y-4">
      <SkeletonMetricGrid count={5} className="grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] xl:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]" />
      <SkeletonTable columns={7} rows={10} widths={[1.2, 1.4, 2.2, 1, 1, 1, 1]} tableOnly label={`Loading ${title.toLowerCase()}…`} />
    </div>
  );
}

export default function Reports() {
  const analytics = useAnalyticsActions();
  const { data: available = [], isLoading: listLoading, error: listError, refetch: refetchList } = useReportCatalog();
  const [params, setParams] = useSearchParams();
  const today = businessToday();
  const asked = params.get('report');
  // Stage 7: the GST returns (compliance-einvoice-service), a tab of their own for whoever holds reports:statutory_tax
  const actor = useActor();
  const gstAllowed = actor.can(DESK_ACCESS.gstReturns);
  const meta = available.find((r) => r.id === asked) ?? available[0];
  const showGst = gstAllowed && (asked === 'GST' || (!meta && !listLoading && !listError));
  const id = showGst ? '' : (meta?.id ?? '');
  // The range, the owner and the grouping are the list's filters: a change starts the report again on page 1
  const reportSorts = useMemo(() => ['', ...(meta?.sortBy ?? [])], [meta]);
  // 0.2.0 step 2a-2: a page at a time by cursor (useServerList: the cursor, sort and size in the address, under the report's own
  // keys so another report starts on its page 1); the column sorts are the catalogue's `sortBy`, '' the report's own order
  const list = useServerList({ filters: REPORT_FILTERS, sorts: reportSorts, sort: { by: '', order: 'desc' }, prefix: id || undefined, pageSizes: PAGE_SIZES, defaultSize: 50 });
  const from = list.values.dates.from || periodStart('MTD');
  const to = list.values.dates.to || today;
  const byOwnerReport = id === 'AGEING' || id === 'COLLECTIONS';
  const owner = byOwnerReport ? list.values.owner : '';
  // History: deactivated owners too, marked. 0.2.0 9d: searched on the server (the first 50 matching what is typed), never every
  // owner into the browser; the chosen one is named from its own read (GET /owners?id=)
  const [ownerText, setOwnerText] = useState('');
  const ownerSearch = useOwnerSearch(ownerText, byOwnerReport, 'all');
  const chosenOwner = useOwnerById(owner || null).owner;
  // "All collection owners" first, each owner of the answer, then "Unassigned" last, as before
  const ownerOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'All collection owners' }, ...(ownerSearch.data?.rows ?? []).map((o) => ({ value: o.id, label: ownerHistoryLabel(o) })), { value: UNASSIGNED, label: 'Unassigned' }],
    [ownerSearch.data],
  );
  const ownerName = owner === UNASSIGNED ? 'Unassigned' : chosenOwner ? ownerHistoryLabel(chosenOwner) : undefined;
  const marginBy: MarginBy = list.values.by || 'ITEM';
  // 0.1.0 (A10): Possible claims is its own route and screen (ClaimsReport), so the registry's page is not asked for it
  const claims = id === CLAIMS_REPORT_ID;
  const query = useMemo(
    () => ({ report: claims ? '' : id, from, to, ...(owner && { owner }), ...(id === 'MARGIN' && { marginBy }) }),
    [claims, id, from, to, owner, marginBy],
  );
  // Another report, range, owner or grouping: back to page 1
  const queryKey = JSON.stringify(query);
  const { data: loaded, error, isFetching, isPlaceholderData } = useReportPage(query, list.query);
  // A report from another choice lingers on screen while the new one loads: only this one's rows are shown
  const report = loaded?.id === id ? loaded : undefined;
  // Page 1's totals, cards, notes, owners and reconciliation cover every row; a page read by cursor carries none, so page 1's are kept
  const kept = useFirstPageOf(report?.headIncluded && !isPlaceholderData ? report : undefined, `${queryKey}|${list.resetKey}`);
  const head = report?.headIncluded ? report : kept;
  const summary = head?.summary ?? NO_FIGURES;
  const reconciliation = head?.reconciliation ?? null;
  const byOwner = head?.byOwner ?? null;
  const notes = head?.notes ?? NO_NOTES;
  // Page 1's count, said by page 1 or kept from it (a page read by cursor counts nothing)
  const totalRows = head?.totalRows ?? null;
  const refreshing = !!report && isFetching;
  // The cards and totals belong to the range and filters they were read for: while another range loads they dim (a page
  // turn keeps them, they cover every row)
  const [readFor, setReadFor] = useState(queryKey);
  useEffect(() => {
    if (loaded && !isPlaceholderData) setReadFor(queryKey);
  }, [loaded, isPlaceholderData, queryKey]);
  const stale = refreshing && readFor !== queryKey;
  // A report with a figure per godown or per head (stock position: a dozen) shows the first six; the rest on asking, so the
  // table still starts near the top. Back to six for another report.
  const [allFigures, setAllFigures] = useState(false);
  useEffect(() => setAllFigures(false), [id]);
  const save = useAction(() => analytics.downloadReport(query, meta?.title ?? 'Report'));
  const fieldId = useId();
  const options = useMemo(() => reportOptions(available, gstAllowed), [available, gstAllowed]);
  // The report picker is the page's title: the report's name, a click (or a letter) opens every report by area, with a search
  const picker = (
    <SearchSelect
      id={`${fieldId}-report`}
      ariaLabel="Report"
      value={showGst ? 'GST' : id}
      options={options}
      search
      searchPlaceholder="Find a report…"
      onChange={(v) => set({ report: v })}
      className="h-auto min-h-[44px] w-full max-w-[28rem] rounded-xl border-slate-200 bg-white py-1.5 pl-3 pr-2.5 font-display text-title-lg font-bold text-slate-900 shadow-sm hover:border-slate-300"
    />
  );

  const set = (next: Record<string, string>) => {
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        // Another report: the one left keeps no page, sort or size in the address (its own keys, `<report>.cursor` …)
        if (next.report !== undefined && next.report !== id) for (const k of [...q.keys()]) if (id && k.startsWith(`${id}.`)) q.delete(k);
        Object.entries(next).forEach(([k, v]) => q.set(k, v));
        return q;
      },
      { replace: true },
    );
  };

  const download = () =>
    save.mutate(undefined, {
      onSuccess: (r) => toast.success(`${r.fileName} downloaded${r.rows != null ? `: ${countOf(r.rows, 'row')}` : ''}.`),
    });

  if (showGst) {
    return (
      <div className="space-y-5">
        <ReportHeader picker={picker} description="GSTR-1 and GSTR-3B from the e-invoices, credit notes and purchase bills of the period." />
        <GstReturns />
      </div>
    );
  }

  if (claims) {
    return (
      <div className="space-y-5">
        <ReportHeader picker={picker} description={meta?.description} />
        <ClaimsReport />
      </div>
    );
  }

  if (!meta) {
    return listLoading ? (
      <div className="space-y-5">
        <PageHeader {...HEADER} subtitle="Live from the same books as the desks and the MD dashboard." />
        <div role="status" aria-busy="true">
          <span className="sr-only">Loading the reports…</span>
          <span aria-hidden className="block h-11 w-full max-w-[28rem] animate-pulse rounded-xl bg-slate-200/80 motion-reduce:animate-none" />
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
      <ReportHeader picker={picker} description={meta.description}>
        {byOwnerReport && (
          <SearchSelect
            ariaLabel="Collection owner"
            className="h-10 w-auto min-w-[12rem] max-w-[18rem] py-0 text-sm"
            value={owner}
            options={ownerOptions}
            search
            searchPlaceholder="Owner name or Tally group"
            onSearch={setOwnerText}
            loading={ownerSearch.isFetching}
            more={moreMatches(ownerOptions.length - 2, ownerSearch.data?.total, ownerSearch.data?.capped)}
            selectedLabel={ownerName}
            onChange={(v) => list.set('owner', v)}
          />
        )}
        {id === 'MARGIN' && (
          <Segmented<MarginBy>
            value={marginBy}
            onChange={(v) => list.set('by', v)}
            options={[
              { value: 'ITEM', label: 'By item' },
              { value: 'BRAND', label: 'By brand' },
              { value: 'CUSTOMER', label: 'By customer' },
            ]}
          />
        )}
        {meta.snapshot ? (
          <Badge tone="indigo">
            <CalendarRange className="h-3 w-3" /> As of {formatInstant(report?.asOf ?? nowIso())} · live position
          </Badge>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {/* One range field with the report's quick ranges (today, month to date, the last 30 days). A report always has a
                range: it cannot be cleared, and a side left empty keeps the day it had, as before */}
            <label htmlFor={`${fieldId}-dates`} className="text-xs font-medium text-slate-600">
              Dates
            </label>
            <DateRangeField
              id={`${fieldId}-dates`}
              label="Report dates"
              value={{ from, to }}
              max={today}
              presets={REPORT_PRESETS}
              clearable={false}
              className="h-10 w-full text-sm sm:w-[15.5rem]"
              onChange={(r) => list.set('dates', { from: r.from || from, to: r.to || to })}
            />
          </div>
        )}
        <Button offline="pause" onClick={download} disabled={!report || !!error} busy={save.isPending} busyLabel="Downloading…">
          <Download className="h-4 w-4" /> Download CSV
        </Button>
      </ReportHeader>

      {/* The report keeps its place while another range, owner or grouping loads: a shorter answer never pulls the page up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error ? (
          <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="min-w-0">
              {error.message}
              <ErrorRef error={error} />
            </span>
          </div>
        ) : report ? (
          <div className={cx('space-y-4 transition-opacity', stale && 'opacity-60')}>
            {/* The figures in one row where they fit (four to six at a laptop's width), two a row on a phone: the table starts on
                the first screen */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
              {(allFigures ? summary : summary.slice(0, FIGURES_SHOWN)).map((s, n) => (
                // On a phone the first two only until "Show all" (29 Nov 2026: six tiles in three rows put the rows below the fold)
                <div key={s.label} className={cx('card px-4 py-3', !allFigures && n >= FIGURES_PHONE && 'max-sm:hidden')}>
                  <div className="text-xs font-medium text-slate-600">{s.label}</div>
                  <div className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 tabular-nums">{s.kind === 'money' ? formatINR(s.value) : s.value.toLocaleString('en-IN')}</div>
                  {/* Two lines at most, so one long hint does not make the whole row of figures tall; the whole text is its title */}
                  {s.hint && (
                    <div className="mt-0.5 line-clamp-2 text-xs text-slate-600" title={s.hint}>
                      {s.hint}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {/* "Show all": on a phone past two figures, from 640 px past six */}
            {summary.length > FIGURES_PHONE && (
              <button
                type="button"
                onClick={() => setAllFigures((v) => !v)}
                aria-expanded={allFigures}
                className={cx(
                  '-mt-1 inline-flex min-h-[36px] items-center px-1 text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]',
                  !allFigures && summary.length <= FIGURES_SHOWN && 'sm:hidden',
                )}
              >
                {allFigures ? 'Show fewer figures' : `Show all ${summary.length} figures`}
              </button>
            )}
            {reconciliation && (
              <p className={cx('flex items-center gap-1.5 text-xs', reconciliation.ok ? 'text-emerald-700' : 'font-semibold text-rose-700')}>
                {reconciliation.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                {reconciliation.label}: {reconciliation.ok ? 'adds up' : `off by ${formatINR(reconciliation.difference)}`}
              </p>
            )}
            <div className="relative">
              <PageLoadingIndicator active={refreshing} />
              {totalRows !== null && totalRows > list.pageSize && (
                <p className="mb-2 px-1 text-xs text-slate-600">
                  {countText(totalRows, head?.capped)} rows, a page at a time; the cards, the totals row and the CSV cover all of them.
                </p>
              )}
              <ReportTable
                report={report}
                page={list.page}
                snapshot={!!meta.snapshot}
                totals={head?.totals ?? NO_TOTALS}
                totalRows={totalRows}
                empty={list.page === 1 && report.rows.length === 0}
                sorts={meta.sortBy ?? NO_SORTS}
                sortOf={list.sortOf}
                onSort={list.onSort}
              />
              <Pagination {...list.bar({ rows: report.rows, total: report.totalRows, capped: report.capped, nextCursor: report.nextCursor }, refreshing)} noun="rows" />
            </div>
            {byOwner?.capped && <p className="px-1 text-xs text-slate-600">More collection owners than these: their totals are not listed.</p>}
            {byOwner && (
              <TableScroll label="Report rows" className="card">
                <Table className="min-w-[600px]">
                  <THead>
                    <TH>Totals by collection owner</TH>
                    <TH align="right" width="7rem">{byOwner.labels[0]}</TH>
                    <TH align="right" width="9.5rem">{byOwner.labels[1]}</TH>
                    {byOwner.labels[2] && (
                      <TH align="right" width="9.5rem">
                        {byOwner.labels[2]}
                      </TH>
                    )}
                  </THead>
                  <TBody className="tabular-nums">
                    {byOwner.rows.map((o) => (
                      <TR key={o.owner}>
                        <TD className="break-words font-medium text-slate-900">{o.owner}</TD>
                        <TD numeric>{o.count}</TD>
                        <TD numeric className="font-semibold">{formatINR(o.amount)}</TD>
                        {byOwner!.labels[2] && <TD numeric className={cx((o.overdue ?? 0) > 0 && 'text-rose-700')}>{formatINR(o.overdue ?? 0)}</TD>}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            )}
            {notes.length > 0 && (
              <ul className="space-y-1 px-1 text-xs text-slate-600">
                {notes.map((n) => (
                  <li key={n}>· {n}</li>
                ))}
                <li>
                  · The CSV also carries {report.columns.filter((c) => c.csvOnly).map((c) => c.label.toLowerCase()).join(', ') || 'the same columns'}, and a totals row
                  {byOwner ? ', then the totals by collection owner' : ''}.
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

function ReportTable({
  report,
  page,
  snapshot,
  totals,
  totalRows,
  empty,
  sorts,
  sortOf,
  onSort,
}: {
  report: ReportView;
  page: number;
  snapshot: boolean;
  /** Page 1's totals over every row (kept on the pages read by cursor). */
  totals: ReportView['totals'];
  totalRows: number | null;
  /** Page 1 with no row. */
  empty: boolean;
  /** The column keys the report sorts by. */
  sorts: readonly string[];
  sortOf: (key: string) => SortDirection;
  onSort: (key: string) => void;
}) {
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
          return r.receiptId && may(DESK_ACCESS.receiptsView) ? () => receipts.open({ id: String(r.receiptId) }) : null;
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

  if (empty) {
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
        <Table widths={columns.map(reportColumnWidth)}>
          <THead>
            {columns.map((c) => (
              <TH key={c.key} align={numeric(c.kind) ? 'right' : undefined} {...(sorts.includes(c.key) && { sort: sortOf(c.key), onSort: () => onSort(c.key) })}>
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
                      <TD key={c.key} data-blank={v == null || v === '' ? '' : undefined} numeric={numeric(c.kind)} className={reportCellLayout(c)}>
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
          {Object.keys(totals).length > 0 && (
            <TFoot className="tabular-nums">
              {columns.map((c, i) => (
                <TD key={c.key} numeric={numeric(c.kind)}>
                  {i === 0 ? (totalRows === null ? 'Total' : `Total · ${countOf(totalRows, 'row')}`) : c.total ? cell(c.kind, totals[c.key] ?? 0, {}) : ''}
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
