// Management dashboard (blueprint Module K) — the MD's home. Every figure is computed live from
// the same store the desks write to; every tile drills down to the list behind it.
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  CalendarCheck,
  ChevronRight,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  History,
  Gauge,
  HandCoins,
  IndianRupee,
  MapPin,
  PackageX,
  PackageSearch,
  Percent,
  Route,
  ShieldAlert,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, CreditStageBadge, KpiTile, ORDER_STATUS, PageHeader, SectionTitle, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useDashboard, useFleetBoard } from '../../hooks/useApi';
import { formatDate, formatINR, formatINRCompact, formatKm, formatMinutes, formatQty } from '../../lib/format';
import type { DashboardPeriod } from '../../services/dashboard';
import type { MarginBy, MarginRow } from '../../services/pricing';
import { DISCREPANCY_LABELS } from '../../services/inventory';
import { useSession } from '../../store/session';
import type { CustomerType, OrderStatus } from '../../types';
import { BUCKET_STYLE, CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { DAMAGE_CATEGORIES } from '../inventory/DamageLogger';
import { HBar, Legend, StackedColumns, type Series } from './charts';
import { useNotYetInTally } from '../../hooks/useApi';
import { Link } from 'react-router-dom';

// Reference categorical palette, slots 1–4 in their validated order (adjacent CVD ΔE ≥ 9).
const TYPE_SERIES: Series[] = [
  { key: 'HORECA', label: CUSTOMER_TYPE_LABEL.HORECA, color: '#2a78d6' },
  { key: 'SUPERMARKET', label: CUSTOMER_TYPE_LABEL.SUPERMARKET, color: '#eb6834' },
  { key: 'RETAIL', label: CUSTOMER_TYPE_LABEL.RETAIL, color: '#1baf7a' },
  { key: 'WALKIN', label: CUSTOMER_TYPE_LABEL.WALKIN, color: '#eda100' },
];

const FLOW: OrderStatus[] = ['CREDIT_HOLD', 'PRICE_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'RECHECK', 'VERIFIED', 'LOADING', 'LOAD_CHECKED', 'ASSIGNED_TO_VEHICLE', 'OUT_FOR_DELIVERY', 'RETURNED_TO_DEPOT'];

const PERIOD_LABEL: Record<DashboardPeriod, string> = { TODAY: 'today', MTD: 'month to date', L30: 'last 30 days' };

const pct = (n: number | null) => (n == null ? '—' : `${n.toFixed(1)}%`);

function Card({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('card p-5', className)}>
      <SectionTitle action={action}>{title}</SectionTitle>
      {children}
    </section>
  );
}

function DrillLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-700 hover:text-brand-800">
      {children} <ChevronRight className="h-3.5 w-3.5" />
    </button>
  );
}

function Estimate() {
  return (
    <span className="ml-1 rounded bg-amber-50 px-1 py-px align-middle text-[11px] font-semibold uppercase tracking-wide text-amber-700 ring-1 ring-inset ring-amber-600/20" title="Cost uses each item's demo last-purchase rate until Tally purchase rates sync">
      estimate
    </span>
  );
}

/** A5: the small "not yet in Tally" count. Simulated: nothing is sent to Tally. */
function TallyCount() {
  const { id, can } = useActor();
  const { data } = useNotYetInTally(id, can(DEMO_ACCESS.tallyView));
  if (!data) return null;
  return (
    <Link to="/admin/settings/tally" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white px-4 py-2 text-sm ring-1 ring-inset ring-slate-200 hover:bg-slate-50">
      <span className="font-semibold text-slate-800">{data.count} not yet in Tally</span>
      {data.needsPerson > 0 && <span className="font-semibold text-rose-700">{data.needsPerson} need a person</span>}
      {data.differences > 0 && <span className="font-semibold text-amber-700">{data.differences} differ from Tally</span>}
      <span className="text-xs text-slate-500">Simulated: nothing is sent to Tally</span>
    </Link>
  );
}

export default function Dashboard() {
  const period = useSession((s) => s.dashboardPeriod) ?? 'MTD';
  const setPeriod = useSession((s) => s.setDashboardPeriod);
  const { data: d } = useDashboard(period);
  const actor = useActor();
  const { user } = actor;
  const canRaisePo = actor.heldCan(DEMO_ACCESS.poWork);
  const navigate = useNavigate();
  if (!d) return null;

  const monthStart = `${d.today.slice(0, 8)}01`;
  const orders = (q: Record<string, string>) => navigate(`/billing/orders?${new URLSearchParams(q)}`);
  const k = d.kpis;
  const typeMax = Math.max(...d.typeSplit.map((t) => t.total));
  const ageMax = Math.max(...d.ageing.map((a) => a.amount));
  const hour = new Date().getHours();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${user && actor.heldByName(DEMO_BY_NAME.mdOwn) ? `, ${shortName(user.fullName).split(' ')[0]}` : ''}`}
        subtitle="Choice Trade Links & Food Solutions — live from every desk. Includes 30 days of demo history."
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate(`/reports?report=SALES&from=${d.from}&to=${d.today}`)}>
              <FileSpreadsheet className="h-4 w-4" /> Reports
            </Button>
            <Button variant="secondary" onClick={() => navigate(`/admin/activity?from=${d.from}`)}>
              <History className="h-4 w-4" /> Activity log
            </Button>
            <Segmented<DashboardPeriod>
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'TODAY', label: 'Today' },
                { value: 'MTD', label: 'Month to date' },
                { value: 'L30', label: 'Last 30 days' },
              ]}
            />
          </>
        }
      />
      <TallyCount />

      {/* KPI row: today and month to date regardless of the period switch */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<IndianRupee className="h-5 w-5" />} label="Net sales today" value={formatINR(k.salesToday)} sub={`${k.invoicesToday} invoice(s) · incl. GST${k.returnsToday > 0 ? ` · returns ${formatINR(k.returnsToday)}` : ''}`} onClick={() => orders({ from: d.today })} />
        <KpiTile icon={<BarChart3 className="h-5 w-5" />} label="Net sales month to date" value={formatINR(k.salesMtd)} sub={`${k.invoicesMtd} invoices since ${formatDate(monthStart)}${k.returnsMtd > 0 ? ` · gross ${formatINR(k.grossMtd)} − returns ${formatINR(k.returnsMtd)}` : ''}`} onClick={() => orders({ from: monthStart })} />
        <KpiTile
          icon={<Percent className="h-5 w-5" />}
          accent="emerald"
          label="Gross margin MTD"
          value={
            <>
              {pct(k.marginMtd.pct)}
              <Estimate />
            </>
          }
          sub={`${formatINR(k.marginMtd.margin)} on ${formatINR(k.marginMtd.revenue)} taxable · today ${pct(k.marginToday.pct)}`}
          onClick={() => orders({ from: monthStart })}
        />
        <KpiTile icon={<Wallet className="h-5 w-5" />} accent="emerald" label="Collected today" value={formatINR(k.collectionsToday)} sub={`${k.receiptsToday} receipt(s) · all modes`} onClick={() => navigate(`/billing/receipts?from=${d.today}`)} />
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="emerald" label="Collected month to date" value={formatINR(k.collectionsMtd)} sub="Counter, delivery & old-bill receipts" onClick={() => navigate(`/billing/receipts?from=${monthStart}`)} />
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Receivables" value={formatINR(k.receivables)} sub="Bill-wise outstanding, all customers" onClick={() => navigate('/billing/customers')} />
        <KpiTile icon={<ShieldAlert className="h-5 w-5" />} accent="rose" label="Overdue" value={formatINR(k.overdue)} sub={`${k.overdueCustomers} customer(s) past due date`} onClick={() => navigate('/billing/customers?overdue=1')} />
        <KpiTile
          icon={<Truck className="h-5 w-5" />}
          accent="teal"
          label="Cash with drivers"
          value={formatINR(d.fleet.cashWithDrivers)}
          sub={d.fleet.cashWithCollectors > 0 ? `+ ${formatINR(d.fleet.cashWithCollectors)} with collectors, not yet at billing` : 'Collected on delivery, not yet handed over'}
          onClick={() => navigate('/billing/counter#handover')}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card title="Sales — last 14 days" action={<Legend series={TYPE_SERIES} />}>
          <StackedColumns
            series={TYPE_SERIES}
            data={d.trend.map((t) => ({
              key: t.date,
              total: t.total,
              values: t.byType,
              tooltip: (
                <>
                  <div className="mb-1.5 flex justify-between font-semibold text-slate-900">
                    <span>{new Date(t.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                    <span className="tabular-nums">{formatINR(t.total)}</span>
                  </div>
                  {TYPE_SERIES.map((s) => (
                    <div key={s.key} className="flex items-center justify-between gap-2 text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                        {s.label}
                      </span>
                      <span className="tabular-nums text-slate-900">{formatINR(t.byType[s.key as CustomerType])}</span>
                    </div>
                  ))}
                  <div className="mt-1.5 text-slate-400">{t.invoices} invoice(s) · click for the list</div>
                </>
              ),
            }))}
            xLabel={(date, i) => (i % 2 === 1 || i === 13 ? new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '')}
            onSelect={(date) => orders({ from: date, to: date })}
          />
          <p className="mt-1 text-xs text-slate-400">Invoiced value incl. GST by day; Sundays are closed. Hover a day for the split, click it for the invoices.</p>
        </Card>

        <Card title={`By customer type · ${PERIOD_LABEL[period]}`}>
          <div className="space-y-3">
            {d.typeSplit.map((t, i) => (
              <div key={t.type}>
                <HBar
                  value={t.total}
                  max={typeMax}
                  color={TYPE_SERIES[i].color}
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm" style={{ background: TYPE_SERIES[i].color }} />
                      {CUSTOMER_TYPE_LABEL[t.type]} · {t.invoices} inv.
                    </span>
                  }
                  onClick={() => orders({ from: d.from, type: t.type })}
                />
                <div className="mt-0.5 text-right text-[11px] text-slate-400">margin {pct(t.margin.pct)}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Margin on taxable value at estimated cost <Estimate />
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card title="Receivables ageing" action={<DrillLink onClick={() => navigate('/billing/customers')}>All customers</DrillLink>}>
          <div className="space-y-3">
            {d.ageing.map((a) => (
              <button key={a.key} type="button" onClick={() => navigate(`/billing/customers?bucket=${a.key}`)} className="group block w-full text-left">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-slate-600 group-hover:text-brand-700">
                    {a.key === 'CURRENT' ? a.label : `${a.label} past due`} · {a.bills} bill(s)
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900">{formatINR(a.amount)}</span>
                </div>
                <div className="mt-1 h-2.5 rounded-full bg-slate-100">
                  <div className={cx('h-full rounded-full', BUCKET_STYLE[a.key].bar)} style={{ width: `${ageMax ? Math.max(a.amount > 0 ? 1.5 : 0, (a.amount / ageMax) * 100) : 0}%` }} />
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Top 5 overdue risk" action={<span className="text-xs text-slate-400">ranked by ₹ overdue × days</span>}>
          {d.topRisk.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing overdue.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.topRisk.map((r) => (
                <li key={r.customer.id}>
                  <button type="button" onClick={() => navigate(`/billing/customers/${r.customer.id}`)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-brand-50/40">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-900">{r.customer.name}</div>
                      <div className="text-xs text-slate-500">
                        oldest {r.oldestOverdueDays} days past due · outstanding {formatINR(r.customer.currentOutstanding)}
                        {r.customer.creditLimit > 0 && ` of ${formatINRCompact(r.customer.creditLimit)}`}
                      </div>
                    </div>
                    <CreditStageBadge stage={r.customer.standing.stage} />
                    <span className="w-28 text-right text-sm font-semibold tabular-nums text-slate-900">{formatINR(r.overdueAmount)}</span>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* A3: margin by item, brand or customer for the period (lowest first), and the after-tax discounts given. */}
      <MarginCard views={d.marginViews} discounts={d.discountsGiven} periodLabel={PERIOD_LABEL[period]} onReport={() => navigate(`/reports?report=MARGIN&from=${d.from}&to=${d.today}`)} />

      {/* A2: receivables and overdue per collection owner (Tally Sundry Debtors sub-group). */}
      <Card title="Receivables by collection owner" action={<DrillLink onClick={() => navigate('/billing/customers')}>Customers & dues</DrillLink>}>
        {d.byOwner.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing outstanding.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-3 py-2">Owner</th>
                  <th className="px-3 py-2 text-right">Customers</th>
                  <th className="px-3 py-2 text-right">Outstanding</th>
                  <th className="px-3 py-2 text-right">Overdue</th>
                  <th className="px-3 py-2 text-right">30+ days</th>
                </tr>
              </thead>
              <tbody>
                {d.byOwner.map((o) => (
                  <tr key={o.ownerId ?? 'none'} onClick={() => navigate(`/billing/customers?owner=${o.ownerId ?? 'UNASSIGNED'}`)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                    <td className={cx('px-3 py-2 font-medium', o.ownerId ? 'text-slate-900' : 'text-slate-500')}>{o.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{o.customers}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatINR(o.outstanding)}</td>
                    <td className={cx('px-3 py-2 text-right tabular-nums', o.overdue > 0 ? 'text-rose-700' : 'text-slate-400')}>{formatINR(o.overdue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{formatINR(o.buckets[4])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Order flow · stage times ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={() => navigate('/billing/orders')}>All orders</DrillLink>}>
        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-9">
          {FLOW.map((s) => (
            <button key={s} type="button" onClick={() => orders({ status: s })} className="rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-brand-200 hover:bg-brand-50/40">
              <span className="block text-xs text-slate-500">{ORDER_STATUS[s].label}</span>
              <span className="text-xl font-semibold tabular-nums text-slate-900">{d.flow.byStatus[s] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex flex-wrap items-stretch gap-2">
            {(
              [
                ['Billed → verified', d.flow.stageTimes.billedToVerified],
                ['Verified → dispatched', d.flow.stageTimes.verifiedToDispatched],
                ['Dispatched → delivered', d.flow.stageTimes.dispatchedToDelivered],
              ] as const
            ).map(([label, s], i) => (
              <div key={label} className="flex flex-1 items-center gap-2">
                {i > 0 && <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-300 sm:block" />}
                <div className="flex-1 rounded-xl bg-slate-50 px-3 py-2.5">
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <Clock className="h-3.5 w-3.5" /> {label}
                  </div>
                  <div className="text-lg font-semibold tabular-nums text-slate-900">{formatMinutes(s.minutes)}</div>
                  <div className="text-[11px] text-slate-400">avg of {s.orders} order(s)</div>
                </div>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => orders({ status: 'DELIVERED', from: d.from, late: '1' })} className="rounded-xl bg-emerald-50 px-4 py-3 text-left ring-1 ring-inset ring-emerald-100 transition hover:ring-emerald-300">
            <div className="text-xs font-medium text-emerald-800">On-time delivery (vs wanted-by)</div>
            <div className="font-display text-3xl font-semibold tracking-tight text-emerald-900">{pct(d.flow.onTime.pct)}</div>
            <div className="text-xs text-emerald-800">
              {d.flow.onTime.onTime} of {d.flow.onTime.delivered} delivered on time · <b>{d.flow.onTime.late} late</b> — see late orders
            </div>
          </button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card
          title={
            <span>
              Godown health <Estimate />
            </span>
          }
          action={<DrillLink onClick={() => navigate('/admin/stock')}>Stock ledger</DrillLink>}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {d.godowns.map((g) => (
              <button key={g.godown.id} type="button" onClick={() => navigate(`/admin/stock?godown=${g.godown.id}`)} className="rounded-xl border border-slate-200 p-3 text-left transition hover:border-brand-200">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Warehouse className="h-4 w-4 text-slate-400" /> {g.godown.name}
                </div>
                <div className="mt-2 text-xl font-semibold tabular-nums">{formatINR(g.stockValue)}</div>
                <div className="text-[11px] text-slate-400">stock at cost (physical)</div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <div className="text-slate-500">Quarantined</div>
                    <div className={cx('font-semibold tabular-nums', g.quarantinedValue > 0 ? 'text-rose-700' : 'text-slate-900')}>{formatINR(g.quarantinedValue)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Near expiry</div>
                    <div className={cx('font-semibold tabular-nums', g.nearExpiryValue > 0 ? 'text-amber-700' : 'text-slate-900')}>{formatINR(g.nearExpiryValue)}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card title={`Low stock · ${d.lowStock.length} item(s) at or below reorder level`} action={<DrillLink onClick={() => navigate('/admin/stock?filter=low')}>Reorder list</DrillLink>}>
          {d.lowStock.length === 0 ? (
            <p className="text-sm text-slate-500">Every item is above its reorder level.</p>
          ) : (
            <ul className="space-y-3">
              {d.lowStock.map((i) => (
                <li key={i.id}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate text-slate-700">
                      <span className="font-mono text-slate-400">{i.sku}</span> {i.name}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <b className="text-rose-700">{formatQty(i.available, i.precision)}</b> / {formatQty(i.reorderLevel, i.precision)} {i.uom}
                      {i.onOrder > 0 && <span className="text-sky-700"> · {formatQty(i.onOrder, i.precision)} on order</span>}
                      {canRaisePo && (
                        <button type="button" onClick={() => navigate(`/purchase/orders/new?items=${i.id}`)} className="ml-2 font-semibold text-brand-700 hover:underline">
                          Raise PO
                        </button>
                      )}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-rose-100">
                    <div className="h-full rounded-full bg-rose-500" style={{ width: `${Math.min(100, (i.available / (i.reorderLevel || 1)) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* A4: returns, write-offs and adjustments, and where the cash is. The MD views; every manual stock document is listed. */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card title={`Sales, returns & net · ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={() => navigate(`/reports?report=CREDIT_NOTES&from=${d.from}&to=${d.today}`)}>Credit notes</DrillLink>}>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Gross', d.returns.gross],
              ['Returns', d.returns.returns],
              ['Net', d.returns.net],
            ].map(([label, v]) => (
              <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="font-display text-base font-semibold tabular-nums">{formatINR(v as number)}</div>
              </div>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {d.returns.byKind.map((x) => (
              <li key={x.kind} className={cx('flex justify-between gap-2 py-1.5', !x.count && 'text-slate-400')}>
                <span>{x.label}</span>
                <span className="tabular-nums">
                  <b>{x.count}</b> · {formatINR(x.value)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {d.returns.pct != null && <Badge>{d.returns.pct}% of gross</Badge>}
            {d.returns.awaitingApproval > 0 && <Badge tone="amber">{d.returns.awaitingApproval} waiting for approval · {formatINR(d.returns.awaitingApprovalValue)}</Badge>}
            {d.returns.withGodown > 0 && <Badge tone="blue">{d.returns.withGodown} return(s) with the godown</Badge>}
            {d.returns.notReceivedOpen > 0 && <Badge tone="rose">{d.returns.notReceivedOpen} with goods not received</Badge>}
            {d.returns.onAccount > 0 && <Badge tone="violet">{formatINR(d.returns.onAccount)} credit on account</Badge>}
          </div>
        </Card>
        <Card title="Cash position" action={<DrillLink onClick={() => navigate(`/reports?report=OFFICE_CASH&from=${d.from}&to=${d.today}`)}>Office cash book</DrillLink>}>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {[
              ['Office cash', d.cash.officeBalance],
              ['In the drawer', d.cash.inDrawer],
              ['With drivers', d.cash.withDrivers],
              ['With collectors', d.cash.withCollectors],
            ].map(([label, v]) => (
              <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="font-display text-base font-semibold tabular-nums">{formatINR(v as number)}</div>
              </div>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-slate-100 text-sm tabular-nums">
            {[
              ['Counter closings in', d.cash.fromClosings],
              [`Cash to the MD (${d.cash.toMdVouchers} voucher${d.cash.toMdVouchers === 1 ? '' : 's'})`, d.cash.toMd],
              ['Deposited to bank', d.cash.deposited],
              ['Withdrawn from bank', d.cash.withdrawn],
              ['Petty cash paid', d.cash.petty],
              ['Credit note refunds', d.cash.refunds],
            ].map(([label, v]) => (
              <li key={label as string} className={cx('flex justify-between gap-2 py-1.5', !v && 'text-slate-400')}>
                <span>{label}</span>
                <span>{formatINR(v as number)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">{PERIOD_LABEL[period].charAt(0).toUpperCase() + PERIOD_LABEL[period].slice(1)}, except the four balances above, which are as of now. The change float stays outside the books.</p>
        </Card>
      </div>
      <Card title={`Stock adjustments & write-offs · ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={() => navigate(`/reports?report=STOCK_DOCS&from=${d.from}&to=${d.today}`)}>Report</DrillLink>}>
        <div className="grid gap-2 text-center sm:grid-cols-4">
          {[
            ['Written off', d.stockDocs.writeOffs.value, `${d.stockDocs.writeOffs.count} document(s)`],
            ['Adjustments', d.stockDocs.adjustments.value, `${d.stockDocs.adjustments.count} (${d.stockDocs.adjustments.auto} automatic)`],
            ['Released', d.stockDocs.releases.value, `${d.stockDocs.releases.count} document(s)`],
            ['Waiting for the supervisor', null, `${d.stockDocs.waiting} document(s)`],
          ].map(([label, v, sub]) => (
            <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
              <div className="text-xs text-slate-500">{label}</div>
              {v != null && <div className="font-display text-lg font-semibold tabular-nums">{formatINR(v as number)}</div>}
              <div className="text-xs text-slate-500">{sub}</div>
            </div>
          ))}
        </div>
        {d.stockDocs.manual.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm tabular-nums">
              <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-1">Document</th>
                  <th>Kind</th>
                  <th>Lines</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th className="text-right">At cost</th>
                </tr>
              </thead>
              <tbody>
                {d.stockDocs.manual.map((x) => (
                  <tr key={x.id} className="border-t border-slate-100 align-top">
                    <td className="whitespace-nowrap py-1.5 pr-2 font-mono text-xs font-semibold">{x.docNo}</td>
                    <td className="pr-2 text-xs">{x.kind}</td>
                    <td className="pr-2 text-xs text-slate-600">{x.lines}</td>
                    <td className="pr-2 text-xs text-slate-600">{x.reason}</td>
                    <td className="pr-2">
                      <Badge tone={x.status === 'POSTED' ? 'emerald' : x.status === 'REJECTED' ? 'rose' : 'amber'}>{x.statusLabel}</Badge>
                    </td>
                    <td className="text-right">{x.value != null ? formatINR(x.value) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* E: purchase & payables (live). The tiles above are unchanged. */}
      <Card title="Purchase & payables" action={<DrillLink onClick={() => navigate('/purchase/suppliers')}>Suppliers</DrillLink>}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            icon={<Wallet className="h-5 w-5" />}
            accent="violet"
            label="Payables"
            value={formatINR(d.purchase.payables)}
            sub="Open supplier bills, opening balances included"
            onClick={() => navigate('/purchase/reports?report=PAYABLES')}
          />
          <KpiTile
            icon={<ShieldAlert className="h-5 w-5" />}
            accent="rose"
            label="Payables overdue"
            value={formatINR(d.purchase.payablesOverdue)}
            sub={`${d.purchase.overdueSuppliers} supplier(s) past due date`}
            onClick={() => navigate('/purchase/reports?report=PAYABLES')}
          />
          <KpiTile
            icon={<ClipboardList className="h-5 w-5" />}
            accent="amber"
            label="POs awaiting approval"
            value={d.purchase.posAwaitingApproval}
            sub={d.purchase.posAwaitingApproval ? `${formatINR(d.purchase.posAwaitingApprovalValue)} above the limit` : 'Nothing waiting for the supervisor'}
            onClick={() => navigate('/admin/purchase-approvals')}
          />
          <KpiTile
            icon={<PackageSearch className="h-5 w-5" />}
            accent="teal"
            label="Receiving notes to inspect"
            value={d.purchase.grnsAwaitingInspection}
            sub={`${d.purchase.billsAwaitingAcceptance} bill difference(s) · ${d.purchase.countsAwaitingApproval} stock count(s) to approve`}
            onClick={() => navigate('/purchase/receiving')}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <CalendarCheck className="h-3.5 w-3.5" /> Payables by days past due:
          {d.purchase.payablesAgeing.map((b) => (
            <span key={b.key} className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 ring-1 ring-inset ring-slate-200">
              <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[b.key].bar)} /> {b.label} <b className="tabular-nums text-slate-800">{formatINR(b.amount)}</b>
            </span>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title="Fleet today" action={<DrillLink onClick={() => navigate('/billing/dispatch')}>Dispatch</DrillLink>}>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {[
              ['On the road', d.fleet.tripsOnRoad, `of ${d.fleet.vehicles} vehicles`],
              ['Loading', d.fleet.tripsLoading, 'security check / release'],
              ['Released', d.fleet.tripsStaged, 'waiting to start'],
              ['Km today', formatKm(d.fleet.kmToday), `${d.fleet.tripsClosedToday} trip(s) closed`],
            ].map(([label, v, sub]) => (
              <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
                <div className="text-xl font-semibold tabular-nums">{v}</div>
                <div className="text-xs text-slate-600">{label}</div>
                <div className="text-[11px] text-slate-400">{sub}</div>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => navigate('/billing/counter#handover')} className="mt-3 w-full rounded-xl bg-yellow-50 px-3 py-2.5 text-left ring-1 ring-inset ring-yellow-200 hover:ring-yellow-400">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 text-yellow-900">
                <Banknote className="h-4 w-4" /> Cash held, not yet with billing
              </span>
              <b className="tabular-nums text-yellow-950">{formatINR(d.fleet.cashWithDrivers + d.fleet.cashWithCollectors)}</b>
            </div>
            {d.fleet.custody.map((c) => (
              <div key={`${c.kind}-${c.userId}`} className="mt-1 flex justify-between gap-2 text-xs text-yellow-900">
                <span>
                  {shortName(c.name)} <span className="font-semibold">{c.kind === 'DRIVER' ? '· driver' : '· collector'}</span> ·{' '}
                  {c.trips.map((t) => `${t.tripNumber}${c.kind === 'DRIVER' ? (t.status === 'OUT_FOR_DELIVERY' ? ' (on road)' : ' (back, not handed over)') : ' (to hand to billing)'}`).join(', ')}
                </span>
                <span className="tabular-nums">{formatINR(c.amount)}</span>
              </div>
            ))}
          </button>
        </Card>

        <Card title={`Staff · ${PERIOD_LABEL[period]}`} action={<Users className="h-4 w-4 text-slate-400" />}>
          <div className="grid gap-4 lg:grid-cols-3">
            <StaffTable
              head={['Billing', 'Orders', 'Invoiced']}
              rows={d.staff.billing.map((s) => ({ id: s.user.id, name: s.user.fullName, cells: [s.orders, formatINRCompact(s.value)] }))}
              onRow={(id) => orders({ by: id, from: d.from })}
            />
            <StaffTable
              head={['Godown', 'Picks', 'Flagged']}
              rows={d.staff.checkers.map((s) => ({ id: s.user.id, name: s.user.fullName, cells: [s.picks, `${s.flagged} (${pct(s.ratePct)})`] }))}
              onRow={(id) => orders({ by: id, from: d.from })}
            />
            <StaffTable
              head={['Driver', 'Drops', 'On time']}
              rows={d.staff.drivers.map((s) => ({ id: s.user.id, name: s.user.fullName, cells: [s.deliveries, pct(s.onTimePct)], sub: `${s.trips} trip(s) · ${formatKm(s.km)} km` }))}
              onRow={(id) => orders({ by: id, from: d.from, status: 'DELIVERED' })}
            />
          </div>
        </Card>
      </div>

      <FleetYardsCard mismatches={d.exceptions.locationMismatches.count} periodLabel={PERIOD_LABEL[period]} onOpen={() => navigate('/admin/fleet')} />

      <Card title={`Exceptions · ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={() => navigate(`/admin/activity?from=${d.from}`)}>Activity log</DrillLink>}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <ExceptionBlock title="Credit overrides granted" icon={<ShieldAlert className="h-4 w-4" />} onClick={() => orders({ credit: 'OVERRIDDEN', from: d.from })}>
            <div className="font-display text-2xl font-semibold tabular-nums">{d.exceptions.creditOverrides.count}</div>
            <div className="text-xs text-slate-500">worth {formatINR(d.exceptions.creditOverrides.value)}</div>
            {d.exceptions.creditHolds > 0 && (
              <Badge tone="rose" className="mt-2">
                {d.exceptions.creditHolds} waiting on hold now
              </Badge>
            )}
          </ExceptionBlock>
          <ExceptionBlock title="Pick discrepancies" icon={<AlertTriangle className="h-4 w-4" />}>
            <ul className="space-y-1 text-xs">
              {d.exceptions.discrepancies.map((x) => (
                <li key={x.reason}>
                  <button type="button" disabled={!x.count} onClick={() => orders({ issue: x.reason, from: d.from })} className="flex w-full justify-between gap-2 text-left enabled:hover:text-brand-700 disabled:text-slate-400">
                    <span className="truncate">{DISCREPANCY_LABELS[x.reason]}</span>
                    <span className="shrink-0 tabular-nums">
                      <b>{x.count}</b> · {formatINRCompact(x.value)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </ExceptionBlock>
          <ExceptionBlock title="Damage logged" icon={<PackageX className="h-4 w-4" />} onClick={() => navigate(`/admin/stock?view=damage&from=${d.from}`)}>
            <ul className="space-y-1 text-xs">
              {d.exceptions.damage.map((x) => (
                <li key={x.category} className={cx('flex justify-between gap-2', !x.count && 'text-slate-400')}>
                  <span>{DAMAGE_CATEGORIES.find((c) => c.value === x.category)?.label}</span>
                  <span className="tabular-nums">
                    <b>{x.count}</b> · {formatINRCompact(x.value)}
                  </span>
                </li>
              ))}
            </ul>
          </ExceptionBlock>
          <ExceptionBlock title="Counter cash variance" icon={<Gauge className="h-4 w-4" />} onClick={() => navigate('/billing/counter')}>
            <div className="font-display text-2xl font-semibold tabular-nums">
              {d.exceptions.cashVariance.withVariance}
              <span className="text-sm font-normal text-slate-500"> of {d.exceptions.cashVariance.closings} closings</span>
            </div>
            <div className="text-xs text-slate-500">
              short {formatINR(-d.exceptions.cashVariance.shortage)} · excess {formatINR(d.exceptions.cashVariance.excess)}
            </div>
          </ExceptionBlock>
          {/* D: supervisor changes to trips on the road, and vehicles taken from a yard other than the recorded one. */}
          <ExceptionBlock title="Trip overrides" icon={<Route className="h-4 w-4" />} onClick={() => navigate(`/admin/activity?from=${d.from}&area=DISPATCH&q=override`)}>
            <div className="font-display text-2xl font-semibold tabular-nums">{d.exceptions.tripOverrides.count}</div>
            <div className="text-xs text-slate-500">
              {d.exceptions.tripOverrides.added} added · {d.exceptions.tripOverrides.removed} returned to depot · {d.exceptions.tripOverrides.moved} moved
            </div>
          </ExceptionBlock>
          <ExceptionBlock title="Location mismatches" icon={<MapPin className="h-4 w-4" />} onClick={() => navigate('/admin/fleet')}>
            <div className="font-display text-2xl font-semibold tabular-nums">{d.exceptions.locationMismatches.count}</div>
            <ul className="space-y-0.5 text-xs text-slate-500">
              {d.exceptions.locationMismatches.latest.length === 0 ? <li>Every vehicle was taken from the yard on record.</li> : d.exceptions.locationMismatches.latest.map((m) => <li key={m}>{m}</li>)}
            </ul>
          </ExceptionBlock>
        </div>
      </Card>
    </div>
  );
}

/** D: the fleet board in brief — each yard's vehicles, what is on the road, mismatches. */
function FleetYardsCard({ mismatches, periodLabel, onOpen }: { mismatches: number; periodLabel: string; onOpen: () => void }) {
  const { data: board } = useFleetBoard();
  if (!board) return null;
  return (
    <Card title="Fleet & yards" action={<DrillLink onClick={onOpen}>Fleet board</DrillLink>}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {board.yards.map((y) => (
          <button key={y.id} type="button" onClick={onOpen} className="rounded-xl bg-trip-50 px-3 py-2.5 text-left ring-1 ring-inset ring-trip-200 hover:ring-trip-200/0 hover:shadow-card">
            <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-teal-600" /> <span className="truncate">{y.name}</span>
            </div>
            <div className="mt-0.5 font-display text-xl font-semibold tabular-nums">{y.vehicles.length}</div>
            <div className="truncate text-[11px] text-slate-500">{y.vehicles.map((v) => `${v.regNumber.slice(-4)} ${v.stateLabel.toLowerCase()}`).join(' · ') || 'empty'}</div>
          </button>
        ))}
        <button type="button" onClick={onOpen} className="rounded-xl bg-slate-50 px-3 py-2.5 text-left ring-1 ring-inset ring-slate-200">
          <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
            <Truck className="h-3.5 w-3.5 text-teal-600" /> On the road
          </div>
          <div className="mt-0.5 font-display text-xl font-semibold tabular-nums">{board.onRoad.length}</div>
          <div className="truncate text-[11px] text-slate-500">{board.onRoad.map((v) => `${v.regNumber.slice(-4)} ${v.trip?.tripNumber ?? v.transfer?.challanNo ?? ''}`).join(' · ') || 'none'}</div>
        </button>
      </div>
      <div className={cx('mt-3 flex items-center gap-1.5 text-xs', mismatches ? 'font-semibold text-rose-700' : 'text-slate-500')}>
        <AlertTriangle className="h-3.5 w-3.5" /> {mismatches} location mismatch(es) · {periodLabel}
      </div>
    </Card>
  );
}

function MarginCard({
  views, discounts, periodLabel, onReport,
}: {
  views: Record<MarginBy, MarginRow[]>;
  discounts: { total: number; invoices: number };
  periodLabel: string;
  onReport: () => void;
}) {
  const [by, setBy] = useState<MarginBy>('ITEM');
  const rows = views[by].slice(0, 8);
  return (
    <Card title={`Margin by ${by === 'ITEM' ? 'item' : by === 'BRAND' ? 'brand' : 'customer'} · ${periodLabel}`} action={<DrillLink onClick={onReport}>Margin report</DrillLink>}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented<MarginBy>
          value={by}
          onChange={setBy}
          options={[
            { value: 'ITEM', label: 'Item' },
            { value: 'BRAND', label: 'Brand' },
            { value: 'CUSTOMER', label: 'Customer' },
          ]}
        />
        <span className="text-xs text-slate-500">
          Discounts after tax {formatINR(discounts.total)} on {discounts.invoices} invoice(s)
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No invoices in the period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm tabular-nums">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-1.5">{by === 'ITEM' ? 'Item' : by === 'BRAND' ? 'Brand' : 'Customer'}</th>
                <th className="text-right">Taxable</th>
                <th className="text-right">Cost</th>
                <th className="text-right">Margin</th>
                <th className="text-right">%</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100">
                  <td className="max-w-[16rem] truncate py-1.5 pr-2 text-slate-800">
                    {r.label}
                    {r.belowCost > 0 && <Badge tone="rose" className="ml-1.5">{r.belowCost} below cost</Badge>}
                  </td>
                  <td className="text-right">{formatINR(r.revenue)}</td>
                  <td className="text-right text-slate-500">{formatINR(r.cost)}</td>
                  <td className={cx('text-right font-semibold', r.margin < 0 ? 'text-rose-700' : 'text-slate-900')}>{formatINR(r.margin)}</td>
                  <td className={cx('text-right', (r.pct ?? 0) < 3 ? 'text-amber-700' : 'text-slate-600')}>{r.pct == null ? '—' : `${r.pct}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-400">Lowest margin first. Cost = the last purchase rate in the book; GST, freight and the after-tax discount are left out. Only the supervisor, the MD and purchase see this.</p>
    </Card>
  );
}

function StaffTable({ head, rows, onRow }: { head: string[]; rows: { id: string; name: string; cells: ReactNode[]; sub?: string }[]; onRow: (id: string) => void }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
        <tr>
          {head.map((h, i) => (
            <th key={h} className={cx('pb-1.5 font-semibold', i > 0 && 'text-right')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} onClick={() => onRow(r.id)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
            <td className="py-1.5">
              <div className="font-medium text-slate-900">{shortName(r.name)}</div>
              {r.sub && <div className="text-[11px] text-slate-400">{r.sub}</div>}
            </td>
            {r.cells.map((c, i) => (
              <td key={i} className="py-1.5 text-right tabular-nums">
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ExceptionBlock({ title, icon, children, onClick }: { title: string; icon: ReactNode; children: ReactNode; onClick?: () => void }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
        <span className="flex items-center gap-1.5">
          <span className="text-slate-400">{icon}</span> {title}
        </span>
        {onClick && <DrillLink onClick={onClick}>List</DrillLink>}
      </div>
      {children}
    </div>
  );
}
