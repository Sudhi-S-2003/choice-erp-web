// Targeted reports (blueprint Module K): pick a report and a business-day range, read it on screen,
// download the same figures as CSV. The supervisor and the MD get them all; billing gets the sales
// register, HSN summary and collections; purchase (E) the PO ledger, purchase register, payables ageing
// and supplier payments. URL: /reports?report=SALES&from=YYYY-MM-DD&to=YYYY-MM-DD (/purchase/reports for purchase).
// A2: the collections register and the receivables ageing take &owner=<id>|UNASSIGNED and show totals by owner.
// A3: the margin report (&by=ITEM|BRAND|CUSTOMER) is for the supervisor, the MD and purchase; the service refuses anyone else.
import { AlertTriangle, BadgePercent, Banknote, Boxes, CalendarRange, ClipboardList, Coins, Download, Eraser, FileCheck2, FileMinus2, FileSpreadsheet, Hourglass, Landmark, PackageX, ReceiptIndianRupee, Scale, Truck, Wallet } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, PageHeader, Segmented, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useOwners, useReceipts, useReport } from '../../hooks/useApi';
import { csvFileName, downloadCsv } from '../../lib/csv';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { periodStart, type DashboardPeriod } from '../../services/dashboard';
import { localDate } from '../../services/orders';
import type { MarginBy } from '../../services/pricing';
import { ownerLabel, UNASSIGNED } from '../../services/owners';
import { reportCsv, reportsFor, type ColumnKind, type Report, type ReportColumn, type ReportId } from '../../services/reports';
import { usePermissions } from '../../store/session';
import { toast } from '../../store/toast';
import { CollectionReceiptModal } from '../billing/shared';
import { OrderDetailModal } from '../billing/OrderDetail';

const ICONS: Record<ReportId, ReactNode> = {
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
  CREDIT_NOTES: <FileMinus2 className="h-4 w-4" />,
  OFFICE_CASH: <Banknote className="h-4 w-4" />,
  PETTY_CASH: <Coins className="h-4 w-4" />,
  STOCK_DOCS: <Eraser className="h-4 w-4" />,
};

type Preset = DashboardPeriod | 'CUSTOM';

const num = (n: number, digits = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

type Row = Record<string, unknown>;

function cell(kind: ColumnKind | undefined, v: unknown, row: Row) {
  if (v == null || v === '') return <span className="text-slate-300">—</span>;
  switch (kind) {
    case 'money':
      return <span className={cx(Number(v) < 0 && 'text-rose-600')}>{num(Number(v))}</span>;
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

const numeric = (k?: ColumnKind) => k === 'money' || k === 'qty' || k === 'int' || k === 'pct';

const EXPIRY_TONE = { Expired: 'rose', 'Near expiry': 'amber', OK: 'emerald' } as const;

/** Free-text columns may wrap; numbers, dates and document numbers stay on one line. */
const WRAPS = new Set(['customer', 'item', 'description', 'reference', 'against', 'godown', 'supplier', 'narration', 'head', 'reason', 'goods']);

export default function Reports() {
  const { id: actorId } = useActor();
  const available = reportsFor(usePermissions());
  const [params, setParams] = useSearchParams();
  const today = localDate();
  const asked = params.get('report') as ReportId | null;
  const id = available.some((r) => r.id === asked) ? asked! : available[0].id;
  const from = params.get('from') ?? periodStart('MTD');
  const to = params.get('to') ?? today;
  const preset: Preset = to !== today ? 'CUSTOM' : from === periodStart('TODAY') ? 'TODAY' : from === periodStart('MTD') ? 'MTD' : from === periodStart('L30') ? 'L30' : 'CUSTOM';
  const byOwnerReport = id === 'AGEING' || id === 'COLLECTIONS';
  const owner = byOwnerReport ? params.get('owner') ?? '' : '';
  const { data: ownerData } = useOwners();
  const owners = ownerData?.owners ?? [];
  const marginBy = (params.get('by') as MarginBy | null) ?? 'ITEM';
  const { data: report, error, isFetching } = useReport({ report: id, from, to, ...(owner && { owner }), ...(id === 'MARGIN' && { marginBy, actorId }), ...(id === 'STOCK_DOCS' && { actorId }) });
  const meta = available.find((r) => r.id === id)!;

  const set = (next: Record<string, string>) =>
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        Object.entries(next).forEach(([k, v]) => q.set(k, v));
        return q;
      },
      { replace: true },
    );
  const choosePreset = (p: Preset) => p !== 'CUSTOM' && set({ from: periodStart(p), to: today });

  const download = () => {
    if (!report) return;
    const name = report.snapshot ? csvFileName(report.title, today) : csvFileName(report.title, report.from, report.to);
    downloadCsv(name, reportCsv(report));
    toast.success(`${name} downloaded: ${report.rows.length} row(s).`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Reports · Module K"
        title="Reports"
        subtitle="Live from the same books as the desks and the MD dashboard. Every report downloads as a CSV that opens in Excel."
        actions={
          <Button offline="ok" onClick={download} disabled={!report || !!error}>
            <Download className="h-4 w-4" /> Download CSV
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2">
        {available.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => set({ report: r.id })}
            className={cx(
              'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold ring-1 ring-inset transition',
              r.id === id ? 'bg-brand-600 text-white ring-brand-600 shadow-sm' : 'bg-white text-slate-600 ring-slate-200 hover:text-slate-900 hover:ring-slate-300',
            )}
          >
            {ICONS[r.id]} {r.title}
          </button>
        ))}
      </div>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">{meta.title}</h2>
          <p className="text-sm text-slate-500">{meta.description}</p>
        </div>
        {byOwnerReport && owners.length > 0 && (
          <select
            aria-label="Collection owner"
            className="input h-8 w-auto py-0 text-sm"
            value={owner}
            onChange={(e) =>
              setParams(
                (p) => {
                  const q = new URLSearchParams(p);
                  if (e.target.value) q.set('owner', e.target.value);
                  else q.delete('owner');
                  return q;
                },
                { replace: true },
              )
            }
          >
            <option value="">All collection owners</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {ownerLabel(o)}
              </option>
            ))}
            <option value={UNASSIGNED}>Unassigned</option>
          </select>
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
            <CalendarRange className="h-3 w-3" /> As of {formatDateTime(new Date().toISOString())} · live position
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
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              From
              <input type="date" className="input h-8 w-[9.5rem] py-0 text-sm" value={from} max={today} onChange={(e) => e.target.value && set({ from: e.target.value })} />
            </label>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              To
              <input type="date" className="input h-8 w-[9.5rem] py-0 text-sm" value={to} max={today} onChange={(e) => e.target.value && set({ to: e.target.value })} />
            </label>
          </div>
        )}
      </section>

      {error ? (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle className="h-4 w-4" /> {(error as Error).message}
        </div>
      ) : report ? (
        <div className={cx('space-y-4 transition-opacity', isFetching && 'opacity-60')}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {report.summary.map((s) => (
              <div key={s.label} className="card p-4">
                <div className="text-xs font-medium text-slate-500">{s.label}</div>
                <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 tabular-nums">{s.kind === 'money' ? formatINR(s.value) : s.value.toLocaleString('en-IN')}</div>
                {s.hint && <div className="mt-0.5 text-xs text-slate-500">{s.hint}</div>}
              </div>
            ))}
          </div>
          <ReportTable report={report} />
          {report.byOwner && (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-2">Totals by collection owner</th>
                    <th className="px-3 py-2 text-right">{report.byOwner.labels[0]}</th>
                    <th className="px-3 py-2 text-right">{report.byOwner.labels[1]}</th>
                    {report.byOwner.labels[2] && <th className="px-3 py-2 text-right">{report.byOwner.labels[2]}</th>}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {report.byOwner.rows.map((o) => (
                    <tr key={o.owner} className="border-t border-slate-100">
                      <td className="px-4 py-2 font-medium text-slate-900">{o.owner}</td>
                      <td className="px-3 py-2 text-right">{o.count}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatINR(o.amount)}</td>
                      {report.byOwner!.labels[2] && <td className={cx('px-3 py-2 text-right', (o.overdue ?? 0) > 0 && 'text-rose-700')}>{formatINR(o.overdue ?? 0)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {report.notes.length > 0 && (
            <ul className="space-y-1 px-1 text-xs text-slate-500">
              {report.notes.map((n) => (
                <li key={n}>· {n}</li>
              ))}
              <li>· The CSV also carries {report.columns.filter((c) => c.csvOnly).map((c) => c.label.toLowerCase()).join(', ') || 'the same columns'}, and a totals row{report.byOwner ? ', then the totals by collection owner' : ''}.</li>
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function ReportTable({ report }: { report: Report }) {
  const navigate = useNavigate();
  const { data: receipts = [] } = useReceipts();
  const [orderId, setOrderId] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const columns = report.columns.filter((c) => !c.csvOnly) as ReportColumn<Row>[];
  const totals = report.totals as Record<string, number | undefined>;

  /** Which cells open the record behind them. */
  const linkFor = (key: string, r: Row): (() => void) | null => {
    const customer = r.customerId ? () => navigate(`/billing/customers/${r.customerId}`) : null;
    switch (report.id) {
      case 'SALES':
        if (key === 'invoiceNo') return r.creditNoteId ? () => navigate(`/billing/credit-notes?note=${r.creditNoteId}`) : () => setOrderId(String(r.orderId));
        return key === 'customer' ? customer : null;
      case 'CREDIT_NOTES':
        return key === 'cnNo' ? () => navigate(`/billing/credit-notes?note=${r.creditNoteId}`) : key === 'customer' ? customer : key === 'against' && r.orderId ? () => setOrderId(String(r.orderId)) : null;
      case 'COLLECTIONS':
        if (key === 'receiptNo') return r.orderId ? () => setOrderId(String(r.orderId)) : () => setReceiptId(String(r.receiptId));
        if (key === 'customer') return customer;
        return key === 'against' && r.orderId ? () => setOrderId(String(r.orderId)) : null;
      case 'AGEING':
        return key === 'customer' ? customer : null;
      case 'STOCK':
        return key === 'item' ? () => navigate(`/admin/stock?godown=${r.godownId}`) : null;
      case 'DAMAGE':
        return key === 'reference' && r.orderId ? () => setOrderId(String(r.orderId)) : null;
      // E: purchase reports open the supplier ledger and the document behind a row.
      case 'PO_LEDGER':
        return key === 'poNo' ? () => navigate(`/purchase/orders/${r.poId}`) : key === 'supplier' ? () => navigate(`/purchase/suppliers/${r.supplierId}`) : null;
      case 'PURCHASES':
        return key === 'billRef' ? () => navigate(`/purchase/bills?bill=${r.billId}`) : key === 'supplier' ? () => navigate(`/purchase/suppliers/${r.supplierId}`) : null;
      case 'PAYABLES':
        return key === 'supplier' ? () => navigate(`/purchase/suppliers/${r.supplierId}`) : null;
      case 'SUPPLIER_PAYMENTS':
        return key === 'voucherNo' ? () => navigate(`/purchase/payments?pay=${r.paymentId}`) : key === 'supplier' ? () => navigate(`/purchase/suppliers/${r.supplierId}`) : null;
      case 'STOCK_VARIANCE':
        return key === 'countNo' ? () => navigate('/admin/stocktake') : null;
      default:
        return null;
    }
  };

  if (report.rows.length === 0) {
    return (
      <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
        <FileSpreadsheet className="h-8 w-8 text-slate-300" />
        <p className="font-semibold text-slate-700">Nothing in this range</p>
        <p className="text-sm text-slate-500">Widen the dates, or pick another report.</p>
      </div>
    );
  }

  return (
    <>
      <div className="card max-h-[70vh] overflow-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="table-head sticky top-0 z-10">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={cx('whitespace-nowrap px-3 py-3 first:pl-4 last:pr-4', numeric(c.kind) && 'text-right')}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {(report.rows as Row[]).map((r, i) => (
              <tr key={i} className="border-t border-slate-100 hover:bg-slate-50/70">
                {columns.map((c) => {
                  const go = linkFor(c.key, r);
                  const v = r[c.key];
                  const content = c.key === 'expiryState' ? <Badge tone={EXPIRY_TONE[v as keyof typeof EXPIRY_TONE]}>{String(v)}</Badge> : cell(c.kind, v, r);
                  return (
                    <td
                      key={c.key}
                      className={cx(
                        'px-3 py-2 first:pl-4 last:pr-4',
                        numeric(c.kind) && 'text-right',
                        WRAPS.has(c.key) ? 'min-w-[11rem]' : 'whitespace-nowrap',
                        c.key === 'description' && 'max-w-[18rem] text-xs text-slate-600',
                      )}
                    >
                      {go && v ? (
                        <button type="button" onClick={go} className="text-left font-medium text-brand-700 hover:underline">
                          {content}
                        </button>
                      ) : (
                        content
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {Object.keys(totals).length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 font-semibold tabular-nums text-slate-900 shadow-[0_-1px_0_rgb(226_232_240)]">
              <tr>
                {columns.map((c, i) => (
                  <td key={c.key} className={cx('px-3 py-2.5 first:pl-4 last:pr-4', numeric(c.kind) && 'text-right')}>
                    {i === 0 ? `Total · ${report.rows.length} row(s)` : c.total ? cell(c.kind, totals[c.key] ?? 0, {}) : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
      <CollectionReceiptModal receipt={receipts.find((r) => r.id === receiptId) ?? null} onClose={() => setReceiptId(null)} />
    </>
  );
}
