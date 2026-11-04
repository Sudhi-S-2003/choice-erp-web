// Billing desk overview: live pipeline, today's sales & collections, receivables ageing.
import { ArrowRight, Banknote, CheckCircle2, ClipboardCheck, FilePlus2, IndianRupee, ReceiptText, ShieldAlert, Truck, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Button, KpiTile, ORDER_STATUS, PageHeader, SectionTitle, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useOverview } from '../../hooks/useApi';
import { formatDateTime, formatINR } from '../../lib/format';
import type { OrderStatus, TenderMode } from '../../types';
import { tenderLabel } from './shared';

const PIPELINE: OrderStatus[] = [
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
  'RETURNED_TO_DEPOT',
  'DELIVERED',
  'COMPLETED_COUNTER',
];

const DOT: Record<string, string> = {
  slate: 'bg-slate-400',
  rose: 'bg-rose-500',
  blue: 'bg-sky-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-500',
  violet: 'bg-violet-500',
  indigo: 'bg-brand-500',
  teal: 'bg-teal-500',
};

export default function Overview() {
  const { data } = useOverview();
  const { user } = useActor();
  const navigate = useNavigate();
  if (!data) return null;
  const go = (status: OrderStatus) => navigate(`/billing/orders?status=${status}`);
  const maxCollection = Math.max(1, ...Object.values(data.collections));
  const attention = [
    { n: data.byStatus.CREDIT_HOLD ?? 0, label: 'on credit hold', to: '/admin/overrides', tone: 'rose' },
    { n: data.byStatus.PRICE_HOLD ?? 0, label: 'waiting for price approval', to: '/admin/price-approvals', tone: 'rose' },
    { n: data.byStatus.DISCREPANCY_FLAGGED ?? 0, label: 'flagged by godown', to: '/billing/discrepancies', tone: 'amber' },
    { n: data.byStatus.VERIFIED ?? 0, label: 'verified, awaiting dispatch / pickup', to: '/billing/dispatch', tone: 'emerald' },
  ].filter((a) => a.n > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}${user ? `, ${shortName(user.fullName).split(' ')[0]}` : ''}`}
        subtitle="Every figure below is computed live from the seed data and today's activity."
        actions={
          <Button offline="ok" onClick={() => navigate('/billing/new')}>
            <FilePlus2 className="h-4 w-4" /> New order
          </Button>
        }
      />

      {attention.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {attention.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => navigate(a.to)}
              className={cx(
                'inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ring-1 ring-inset transition hover:shadow-card',
                a.tone === 'rose' ? 'bg-rose-50 text-rose-700 ring-rose-200' : a.tone === 'amber' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200',
              )}
            >
              <b>{a.n}</b> {a.label} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<IndianRupee className="h-5 w-5" />} label="Invoiced today" value={formatINR(data.salesToday)} sub={`${data.invoicesToday} invoice(s) · ${formatINR(data.creditToday)} on credit`} />
        <KpiTile icon={<Wallet className="h-5 w-5" />} accent="emerald" label="Collected today" value={formatINR(data.collectedToday)} sub="Cash, UPI, card, bank & cheque receipts" onClick={() => navigate('/billing/receipts')} />
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Receivables" value={formatINR(data.receivables)} sub="Bill-wise outstanding, all customers" />
        <KpiTile
          icon={<ShieldAlert className="h-5 w-5" />}
          accent="rose"
          label="Overdue"
          value={formatINR(data.overdueAmount)}
          sub={`${data.overdueCustomers} customer(s) past due date`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="card p-5">
          <SectionTitle>Order pipeline</SectionTitle>
          <div className="grid gap-2 sm:grid-cols-3">
            {PIPELINE.map((s) => {
              const n = data.byStatus[s] ?? 0;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => go(s)}
                  className={cx('flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition hover:border-brand-200 hover:bg-brand-50/40', n ? 'border-slate-200' : 'border-slate-100 opacity-60')}
                >
                  <span className="flex items-center gap-2 text-sm text-slate-600">
                    <span className={cx('h-2 w-2 rounded-full', DOT[ORDER_STATUS[s].tone])} />
                    {ORDER_STATUS[s].label}
                  </span>
                  <span className="text-lg font-semibold tabular-nums text-slate-900">{n}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            <div className="flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-teal-800">
              <Truck className="h-4 w-4" /> <b>{data.tripsOnRoad}</b> trip(s) on the road
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-sky-800">
              <ClipboardCheck className="h-4 w-4" /> <b>{data.tripsLoading}</b> loading · <b>{data.tripsStaged}</b> released
            </div>
          </div>
        </section>

        <section className="card p-5">
          <SectionTitle action={<ReceiptText className="h-4 w-4 text-slate-400" />}>Collections today by mode</SectionTitle>
          <div className="space-y-3">
            {(Object.keys(data.collections) as TenderMode[]).map((m) => (
              <div key={m}>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600">{tenderLabel(m)}</span>
                  <span className="font-semibold tabular-nums">{formatINR(data.collections[m])}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand-gradient" style={{ width: `${(data.collections[m] / maxCollection) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">Credit is billed, not collected — it shows under receivables.</p>
        </section>
      </div>

      <section className="card p-5">
        <SectionTitle>Recent activity</SectionTitle>
        {data.recent.length === 0 ? (
          <p className="text-sm text-slate-400">Nothing yet today. Raise an order to get started.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.recent.map((e) => (
              <li key={e.id} className="flex items-start gap-3 py-2.5 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-400" />
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-slate-800">{e.user ? shortName(e.user.fullName) : 'System'}</span>{' '}
                  <span className="text-slate-500">{e.action.replace(/_/g, ' ').toLowerCase()}</span>
                  {e.orderNo && <span className="ml-1 font-mono text-xs text-slate-500">{e.orderNo}</span>}
                  <div className="truncate text-xs text-slate-500">{e.detail}</div>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{formatDateTime(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
        {(data.byStatus.CREDIT_HOLD ?? 0) + (data.byStatus.DISCREPANCY_FLAGGED ?? 0) === 0 && data.recent.length > 0 && (
          <p className="mt-2 flex items-center gap-1 text-xs text-emerald-600">
            <CheckCircle2 className="h-3.5 w-3.5" /> No blockers right now.
          </p>
        )}
      </section>
    </div>
  );
}
