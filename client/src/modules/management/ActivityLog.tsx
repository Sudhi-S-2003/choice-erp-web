// Activity log (blueprint Module L): the immutable audit trail across every desk, newest first.
// Read-only by design — there is no edit or delete anywhere; services only ever append entries.
// Filters live in the URL (?q=&user=&area=&from=&to=) so the dashboard can link straight to a view.
import { ArrowRight, Download, History, Lock, Search, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, ORDER_STATUS, PageHeader, cx, type Tone } from '../../components/ui';
import { useActivity, useReceipts, useTrips, useUsers } from '../../hooks/useApi';
import { csvFileName, downloadCsv } from '../../lib/csv';
import { formatDate } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { AREAS, activityCsv, type ActivityArea, type ActivityRow } from '../../services/activity';
import { periodStart } from '../../services/dashboard';
import { localDate } from '../../services/orders';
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

const ROLE_SHORT: Record<UserRole, string> = { BILLING: 'Billing', INVENTORY: 'Godown', DRIVER: 'Driver', ADMIN: 'Supervisor', MANAGEMENT: 'MD', SECURITY: 'Security', PURCHASE: 'Purchase' };

/** E: where a purchase / stock-take document opens. */
const DOC_LINK: Record<NonNullable<ActivityRow['doc']>['kind'], (id: string) => string> = {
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

const PAGE = 100;

function Chip({ onClick, children, title }: { onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-200"
    >
      {children}
    </button>
  );
}

export default function ActivityLog() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const today = localDate();
  const query = {
    q: params.get('q') ?? undefined,
    userId: params.get('user') ?? undefined,
    area: params.get('area') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
  };
  const { data, error } = useActivity(query);
  const { data: users = [] } = useUsers();
  const { data: trips = [] } = useTrips();
  const { data: receipts = [] } = useReceipts();
  const [shown, setShown] = useState(PAGE);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [tripId, setTripId] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);

  const set = (key: string, value: string | null) => {
    setShown(PAGE);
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
    setShown(PAGE);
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
  const filtered = Object.values(query).some(Boolean);
  const rows = data?.rows ?? [];

  const download = () => {
    const name = csvFileName('Activity log', query.from ?? rows[rows.length - 1]?.at.slice(0, 10), query.to ?? today);
    downloadCsv(name, activityCsv(rows));
    toast.success(`${name} downloaded: ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}.`);
  };

  const presets = [
    { label: 'Today', from: periodStart('TODAY') },
    { label: '7 days', from: localDate(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)) },
    { label: 'Month to date', from: periodStart('MTD') },
    { label: 'All', from: null },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Audit trail · Module L"
        title="Activity log"
        subtitle="Every action on every desk: who did it, when, and what it touched. Newest first."
        actions={
          <Button variant="secondary" onClick={download} disabled={!rows.length}>
            <Download className="h-4 w-4" /> Download CSV
          </Button>
        }
      />

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span>
          Read-only. Entries are written automatically by billing, godown, drivers, the counter and the supervisor, and cannot be edited or deleted by anyone.
          {data && (
            <>
              {' '}
              <b className="text-slate-800">{data.total.toLocaleString('en-IN')}</b> entries in total, including the 30 days of demo history.
            </>
          )}
        </span>
      </div>

      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[16rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              placeholder="Order, invoice, receipt, trip, batch, customer or detail…"
              value={query.q ?? ''}
              onChange={(e) => set('q', e.target.value || null)}
            />
          </div>
          <select className="input w-auto" value={query.userId ?? ''} onChange={(e) => set('user', e.target.value || null)} aria-label="User">
            <option value="">Everyone</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {shortName(u.fullName)} · {u.roles.map((r) => ROLE_SHORT[r]).join(' + ')}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            From
            <input type="date" className="input h-9 w-[9.5rem] py-0 text-sm" value={query.from ?? ''} max={today} onChange={(e) => set('from', e.target.value || null)} />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            To
            <input type="date" className="input h-9 w-[9.5rem] py-0 text-sm" value={query.to ?? ''} max={today} onChange={(e) => set('to', e.target.value || null)} />
          </label>
          <div className="flex gap-1">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => range(p.from)}
                className={cx(
                  'rounded-lg px-2.5 py-1.5 text-xs font-semibold',
                  (query.from ?? null) === p.from && !query.to ? 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200' : 'text-slate-500 hover:bg-slate-100',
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
            onClick={() => set('area', null)}
            className={cx('rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset', !query.area ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300')}
          >
            All areas
          </button>
          {AREAS.filter((a) => a.key !== 'OTHER' || data?.byArea.OTHER).map((a) => (
            <button
              key={a.key}
              type="button"
              onClick={() => set('area', query.area === a.key ? null : a.key)}
              className={cx(
                'rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset',
                query.area === a.key ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300',
              )}
            >
              {a.label} <span className={cx('tabular-nums', query.area === a.key ? 'text-white/80' : 'text-slate-400')}>{data?.byArea[a.key] ?? 0}</span>
            </button>
          ))}
          {filtered && (
            <button type="button" onClick={() => setParams({}, { replace: true })} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
              <X className="h-3.5 w-3.5" /> Clear filters
            </button>
          )}
        </div>
      </section>

      {error ? (
        <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{(error as Error).message}</p>
      ) : !data ? (
        <p className="card px-4 py-10 text-center text-sm text-slate-400">Loading the activity log…</p>
      ) : rows.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
          <History className="h-8 w-8 text-slate-300" />
          <p className="font-semibold text-slate-700">No activity matches</p>
          <p className="text-sm text-slate-500">Try a wider date range or clear the filters.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <div className="border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
            Showing <b className="text-slate-800">{Math.min(shown, rows.length).toLocaleString('en-IN')}</b> of {rows.length.toLocaleString('en-IN')} matching entr{rows.length === 1 ? 'y' : 'ies'}
          </div>
          <table className="w-full min-w-[980px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="w-[8.5rem] px-4 py-3">When</th>
                <th className="w-[10rem] px-3 py-3">User</th>
                <th className="w-[10rem] px-3 py-3">Area</th>
                <th className="px-3 py-3">Action</th>
                <th className="w-[15rem] px-4 py-3">Touched</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => (
                <ActivityTableRow
                  key={r.id}
                  row={r}
                  onOrder={setOrderId}
                  onTrip={setTripId}
                  onReceipt={(id, context) => (context === 'COLLECTION' ? setReceiptId(id) : r.order && setOrderId(r.order.id))}
                  onNavigate={navigate}
                />
              ))}
            </tbody>
          </table>
          {shown < rows.length && (
            <div className="border-t border-slate-100 p-3 text-center">
              <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                Show {Math.min(PAGE, rows.length - shown)} more
              </Button>
            </div>
          )}
        </div>
      )}

      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
      <ManifestModal trip={trips.find((t) => t.id === tripId) ?? null} onClose={() => setTripId(null)} />
      <CollectionReceiptModal receipt={receipts.find((r) => r.id === receiptId) ?? null} onClose={() => setReceiptId(null)} />
    </div>
  );
}

function ActivityTableRow({
  row: r,
  onOrder,
  onTrip,
  onReceipt,
  onNavigate,
}: {
  row: ActivityRow;
  onOrder: (id: string) => void;
  onTrip: (id: string) => void;
  onReceipt: (id: string, context: string) => void;
  onNavigate: (to: string) => void;
}) {
  const at = new Date(r.at);
  const moved = r.statusTo && r.statusFrom !== r.statusTo;
  return (
    <tr className={cx('border-t border-black/5 align-top', AREA_TINT[r.area] ?? 'hover:bg-slate-50/70')}>
      <td className="px-4 py-2.5 text-xs tabular-nums text-slate-500">
        <div className="font-medium text-slate-700">{formatDate(r.at)}</div>
        {at.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
      </td>
      <td className="px-3 py-2.5">
        <div className="font-medium text-slate-800">{r.user?.name ?? '—'}</div>
        {r.user && <div className="text-xs text-slate-500">as {ROLE_SHORT[r.user.role]}</div>}
      </td>
      <td className="px-3 py-2.5">
        <Badge tone={AREA_TONE[r.area]}>{AREAS.find((a) => a.key === r.area)!.label}</Badge>
      </td>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-900">{r.label}</span>
          {moved && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              {r.statusFrom ? <Badge tone={ORDER_STATUS[r.statusFrom].tone}>{ORDER_STATUS[r.statusFrom].label}</Badge> : <Badge>New</Badge>}
              <ArrowRight className="h-3 w-3" />
              <Badge tone={ORDER_STATUS[r.statusTo!].tone} dot>
                {ORDER_STATUS[r.statusTo!].label}
              </Badge>
            </span>
          )}
        </div>
        <div className="mt-0.5 text-xs text-slate-600">{r.detail}</div>
      </td>
      <td className="px-4 py-2.5">
        <div className="flex flex-wrap gap-1">
          {r.order && (
            <Chip onClick={() => onOrder(r.order!.id)} title="Open order">
              {r.order.invoiceNo ?? r.order.orderNo}
            </Chip>
          )}
          {r.customer && (
            <Chip onClick={() => onNavigate(`/billing/customers/${r.customer!.id}`)} title="Open customer ledger">
              <span className="max-w-[11rem] truncate font-sans">{r.customer.name}</span>
            </Chip>
          )}
          {r.fromTrip && (
            <Chip onClick={() => onTrip(r.fromTrip!.id)} title="Open the trip it came from">
              {r.fromTrip.tripNumber} →
            </Chip>
          )}
          {r.trip && (
            <Chip onClick={() => onTrip(r.trip!.id)} title="Open trip manifest">
              {r.trip.tripNumber}
            </Chip>
          )}
          {r.vehicle && (
            <Chip onClick={() => onNavigate(`/admin/fleet?vehicle=${r.vehicle!.id}`)} title="Open the fleet board">
              {r.vehicle.regNumber}
            </Chip>
          )}
          {(r.action.startsWith('YARD_') || r.action === 'VEHICLE_YARD_SET') && !r.vehicle && (
            <Chip onClick={() => onNavigate('/admin/fleet')} title="Open the fleet board">
              <span className="font-sans">Fleet board</span>
            </Chip>
          )}
          {r.receipt && (
            <Chip onClick={() => onReceipt(r.receipt!.id, r.receipt!.context)} title="Open receipt">
              {r.receipt.receiptNo}
            </Chip>
          )}
          {r.batch && (
            <Chip onClick={() => onNavigate(`/admin/stock?godown=${r.batch!.godownId}`)} title={`${r.batch.itemName} — open stock ledger`}>
              {r.batch.batchNumber}
            </Chip>
          )}
          {r.closing && (
            <Chip onClick={() => onNavigate('/billing/counter')} title="Open counter closing">
              {r.closing.opening ? 'Opening' : 'Closing'} {r.closing.date}
            </Chip>
          )}
          {r.supplier && (
            <Chip onClick={() => onNavigate(`/purchase/suppliers/${r.supplier!.id}`)} title="Open supplier ledger">
              <span className="max-w-[11rem] truncate font-sans">{r.supplier.name}</span>
            </Chip>
          )}
          {r.doc && (
            <Chip onClick={() => onNavigate(DOC_LINK[r.doc!.kind](r.doc!.id))} title="Open document">
              {r.doc.kind === 'SCHEDULE' ? <span className="font-sans">{r.doc.no}</span> : r.doc.no}
            </Chip>
          )}
          {r.action === 'SETTINGS_CHANGED' && (
            <Chip onClick={() => onNavigate('/admin/settings')} title="Open rules & settings">
              <span className="font-sans">Rules & settings</span>
            </Chip>
          )}
          {(r.action === 'ROLES_CHANGED' || r.action.startsWith('HANDOVER_')) && (
            <Chip onClick={() => onNavigate(r.action === 'ROLES_CHANGED' ? '/admin/staff' : '/admin/staff#handovers')} title="Open staff & roles">
              <span className="font-sans">Staff & roles</span>
            </Chip>
          )}
          {r.action === 'SHORTCODE_SET' && (
            <Chip onClick={() => onNavigate('/billing/codes')} title="Open product codes">
              <span className="font-sans">Product codes</span>
            </Chip>
          )}
          {r.batch && <span className="w-full text-[11px] text-slate-500">{r.batch.itemName} · {shortGodown(r.batch.godown)}</span>}
        </div>
      </td>
    </tr>
  );
}
