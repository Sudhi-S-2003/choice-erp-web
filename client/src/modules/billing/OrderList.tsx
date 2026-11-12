// Order List & Status Tracker (frontend-ui-spec.md §3 /billing/orders). Dashboard drill-downs add
// ?from=&to= (invoice day), type, by (billing / checker / driver), credit, late=1 and issue filters.
import { ClipboardList, Search, Store, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, CreditStatusBadge, EmptyState, ORDER_STATUS, PageHeader, PriorityBadge, StatusBadge, cx } from '../../components/ui';
import { useCounterPickups, useOrders, useUsers } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR, localDay } from '../../lib/format';
import { DISCREPANCY_LABELS } from '../../services/inventory';
import type { OrderView } from '../../services/views';
import type { CreditStatus, CustomerType, DiscrepancyReason, OrderStatus } from '../../types';
import { CUSTOMER_TYPE_LABEL } from './Customers';
import { OrderDetailModal } from './OrderDetail';
import { TallyChip } from '../../components/TallyChip';

const DRILL_KEYS = ['from', 'to', 'type', 'by', 'credit', 'late', 'issue'] as const;

/** Applies the dashboard drill-down parameters (everything except the status tab). */
function drillFilter(params: URLSearchParams) {
  const from = params.get('from');
  const to = params.get('to');
  const type = params.get('type') as CustomerType | null;
  const by = params.get('by');
  const credit = params.get('credit') as CreditStatus | null;
  const late = params.get('late') === '1';
  const issue = params.get('issue') as DiscrepancyReason | null;
  return (o: OrderView) => {
    const day = o.invoicedAt ? localDay(o.invoicedAt) : null;
    if ((from || to) && !day) return false;
    if (from && day! < from) return false;
    if (to && day! > to) return false;
    if (type && o.customer.customerType !== type) return false;
    if (by && o.billingAgentId !== by && o.inventoryCheckerId !== by && o.deliveredByDriverId !== by) return false;
    if (credit && o.creditStatus !== credit) return false;
    if (late && !(o.deliveredAt && localDay(o.deliveredAt) > o.wantedBy)) return false;
    if (issue && !o.discrepancyReasons.includes(issue)) return false;
    return true;
  };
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
  const [q, setQ] = useState('');
  // F: ?open=<order id> opens one order (links from scanned documents).
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const { data: everything = [] } = useOrders();
  const { data: pickups = [] } = useCounterPickups();
  const { data: users = [] } = useUsers();
  const needle = q.trim().toLowerCase();
  const all = everything.filter(drillFilter(params));
  const orders = all
    .filter((o) => filter === 'ALL' || o.status === filter)
    .filter((o) => !needle || `${o.orderNo} ${o.invoiceNo ?? ''} ${o.customer.name}`.toLowerCase().includes(needle));
  const count = (s: OrderStatus) => all.filter((o) => o.status === s).length;
  const setFilter = (f: OrderStatus | 'ALL') =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (f === 'ALL') next.delete('status');
      else next.set('status', f);
      return next;
    });
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  const drills = DRILL_KEYS.filter((k) => params.get(k)).map((k) => {
    const v = params.get(k)!;
    if (k === 'from') return params.get('to') === v ? `invoiced ${day(v)}` : `invoiced from ${day(v)}`;
    if (k === 'to') return params.get('from') === v ? null : `invoiced to ${day(v)}`;
    if (k === 'type') return CUSTOMER_TYPE_LABEL[v as CustomerType];
    if (k === 'by') return shortName(users.find((u) => u.id === v)?.fullName ?? v);
    if (k === 'credit') return v === 'OVERRIDDEN' ? 'credit override approved' : `credit ${v.toLowerCase()}`;
    if (k === 'late') return 'delivered after wanted-by';
    return DISCREPANCY_LABELS[v as DiscrepancyReason];
  });

  return (
    <div>
      <PageHeader
        eyebrow="Billing"
        title="Orders"
        subtitle="Every order and where it sits in the lifecycle."
        actions={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input w-64 pl-9" placeholder="Order, invoice or customer…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        }
      />

      {drills.some(Boolean) && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Drill-down:</span>
          {drills.filter(Boolean).map((d) => (
            <Badge key={d} tone="indigo">
              {d}
            </Badge>
          ))}
          <button type="button" onClick={() => setParams(filter === 'ALL' ? {} : { status: filter })} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
      )}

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

      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {FILTERS.map((f) => {
          const n = f === 'ALL' ? all.length : count(f);
          return (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cx(
                'shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition',
                filter === f ? 'bg-slate-900 text-white shadow' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
              )}
            >
              {f === 'ALL' ? 'All' : ORDER_STATUS[f].label} <span className="ml-0.5 opacity-60">{n}</span>
            </button>
          );
        })}
      </div>

      {orders.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-7 w-7" />} title="No orders here yet" hint="Orders created at the billing desk appear here with their live status." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="table-head tint-order">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Wanted by</th>
                <th className="px-3 py-3">Credit</th>
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-3 py-3">Payment</th>
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} onClick={() => setOpenId(o.id)} className="cursor-pointer border-t border-slate-100 transition-colors hover:bg-brand-50/40">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-slate-900">{o.orderNo}</span>
                      <PriorityBadge priority={o.priority} />
                    </div>
                    <div className="font-mono text-xs text-slate-400">{o.invoiceNo ?? '—'}</div>
                    <TallyChip kind="SALES" docId={o.id} className="mt-0.5" />
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-slate-900">{o.customer.name}</div>
                    <div className="text-xs text-slate-500">
                      {o.customer.area} · {o.items.length} line{o.items.length > 1 ? 's' : ''}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">
                    {formatDate(o.wantedBy)}
                    <div className="text-slate-400">{o.deliveryRequired ? 'Delivery' : 'Counter'}</div>
                  </td>
                  <td className="px-3 py-3">
                    <CreditStatusBadge status={o.creditStatus} />
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">
                    {formatINR(o.grandTotal)}
                    {o.isInterState && <div className="text-[11px] font-medium text-violet-600">IGST</div>}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {o.paymentMode}
                    {o.amountReceived > 0 && <div className="text-emerald-600">paid {formatINR(o.amountReceived)}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(o.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <OrderDetailModal orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
