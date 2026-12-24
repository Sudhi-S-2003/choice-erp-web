// Billing desk overview: live pipeline, today's sales & collections, receivables ageing.
import { ArrowRight, Banknote, CheckCircle2, ClipboardCheck, FilePlus2, IndianRupee, ReceiptText, ShieldAlert, Truck, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { countOf, listCount, lowerFirst, plural, shortName } from '../../lib/format';
import { Button, KpiTile, MetricGrid, ORDER_STATUS, PageHeader, SectionTitle, SkeletonMetricGrid, SkeletonTable, cx } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { orderActionWords } from '../../components/HistoryPanel';
import { LoadFailed } from '../../components/messages';
import { useActor } from '../../hooks/useActor';
import { useOverview } from '../../hooks/useApi';
import { formatINR } from '../../lib/format';
import { businessToday, dayPart, formatBusinessDate, formatInstant } from '../../lib/time';
import type { OrderStatus, TenderMode } from '../../types';
import { overdueSub } from '../management/dashboardWords';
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
  const { data, error, refetch } = useOverview();
  const actor = useActor();
  const { user } = actor;
  const navigate = useNavigate();
  if (!data && error) return <LoadFailed error={error} onRetry={refetch} what="today's figures" />;
  if (!data)
    return (
      <div className="space-y-6" role="status" aria-busy="true">
        <SkeletonMetricGrid />
        <SkeletonMetricGrid />
        <SkeletonTable columns={4} rows={6} tableOnly label="Loading today's figures…" />
      </div>
    );
  const go = (status: OrderStatus) => navigate(`/billing/orders?status=${status}`);
  const maxCollection = Math.max(1, ...Object.values(data.collections));
  // A hold opens the supervisor's page that decides it for those who may use it; for everyone else, the orders it holds
  const supervises = actor.can(DESK_ACCESS.supervisorDesk);
  const attention = [
    { n: data.byStatus.CREDIT_HOLD ?? 0, label: 'on credit hold', to: supervises && actor.can(DESK_ACCESS.creditOverridesView) ? '/admin/overrides' : '/billing/orders?status=CREDIT_HOLD', tone: 'rose' },
    { n: data.byStatus.PRICE_HOLD ?? 0, label: 'waiting for price approval', to: supervises && actor.can(DESK_ACCESS.priceDecide) ? '/admin/price-approvals' : '/billing/orders?status=PRICE_HOLD', tone: 'rose' },
    { n: data.byStatus.DISCREPANCY_FLAGGED ?? 0, label: 'flagged by godown', to: '/billing/discrepancies', tone: 'amber' },
    { n: data.byStatus.VERIFIED ?? 0, label: 'verified, awaiting dispatch / pickup', to: '/billing/dispatch', tone: 'emerald' },
  ].filter((a) => a.n > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={formatBusinessDate(businessToday(), 'long')}
        title={`Good ${dayPart(actor.displayTimeZone)}${user ? `, ${shortName(user.fullName).split(' ')[0]}` : ''}`}
        subtitle="Today's orders, sales and collections, as they stand now."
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
                'inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ring-1 ring-inset transition hover:shadow-card [@media(pointer:coarse)]:min-h-[44px]',
                a.tone === 'rose' ? 'bg-rose-50 text-rose-700 ring-rose-200' : a.tone === 'amber' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200',
              )}
            >
              <b>{listCount(a.n)}</b> {a.label} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      )}

      <MetricGrid columns={4}>
        <KpiTile icon={<IndianRupee className="h-5 w-5" />} label="Invoiced today" value={formatINR(data.salesToday)} sub={`${countOf(data.invoicesToday, 'invoice')} · ${formatINR(data.creditToday)} on credit`} />
        <KpiTile icon={<Wallet className="h-5 w-5" />} accent="emerald" label="Collected today" value={formatINR(data.collectedToday)} sub="Cash, UPI, card, bank & cheque receipts" onClick={() => navigate('/billing/receipts')} />
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Receivables" value={formatINR(data.receivables)} sub="Bill-wise outstanding, all customers" />
        <KpiTile
          icon={<ShieldAlert className="h-5 w-5" />}
          accent="rose"
          label="Overdue"
          value={formatINR(data.overdueAmount)}
          sub={overdueSub({ overdue: data.overdueAmount, receivables: data.receivables, overdueCustomers: data.overdueCustomers })}
        />
      </MetricGrid>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="card p-5">
          <SectionTitle>Order pipeline</SectionTitle>
          {/* As many stages to a row as fit at 11 rem each: no label squeezed onto two lines beside its count */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-2">
            {PIPELINE.map((s) => {
              const n = data.byStatus[s] ?? 0;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => go(s)}
                  aria-label={`${ORDER_STATUS[s].label}: ${listCount(n)}`}
                  className={cx(
                    'flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition hover:border-brand-200 hover:bg-brand-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                    n ? 'border-slate-200 bg-white' : 'border-slate-100 bg-slate-50/60',
                  )}
                >
                  <span className={cx('flex min-w-0 items-center gap-2 text-sm leading-tight', n ? 'text-slate-700' : 'text-slate-500')}>
                    <span className={cx('h-2 w-2 shrink-0 rounded-full', DOT[ORDER_STATUS[s].tone])} aria-hidden="true" />
                    <span className="min-w-0">{ORDER_STATUS[s].label}</span>
                  </span>
                  <span className={cx('shrink-0 text-lg font-semibold tabular-nums', n ? 'text-slate-900' : 'text-slate-500')}>{listCount(n)}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className="flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-teal-800">
              <Truck className="h-4 w-4" /> <b>{data.tripsOnRoad}</b> {plural(data.tripsOnRoad, 'trip')} on the road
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
                  <span className="text-slate-500">{lowerFirst(orderActionWords(e.action))}</span>
                  {e.orderNo && <span className="ml-1 whitespace-nowrap font-mono text-xs text-slate-500">{e.orderNo}</span>}
                  {e.detail && <div className="break-words text-xs text-slate-500">{e.detail}</div>}
                </div>
                <span className="shrink-0 whitespace-nowrap text-xs text-slate-400">{formatInstant(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
        {/* Held for credit or price, or flagged by the godown: the same orders the buttons at the top name */}
        {attention.every((a) => a.tone === 'emerald') && data.recent.length > 0 && (
          <p className="mt-2 flex items-center gap-1 text-xs text-emerald-600">
            <CheckCircle2 className="h-3.5 w-3.5" /> No blockers right now.
          </p>
        )}
      </section>
    </div>
  );
}
