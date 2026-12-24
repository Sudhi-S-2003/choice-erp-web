// Management dashboard (blueprint Module K): the MD's home. Live, every figure comes from analytics-reporting-service for
// the open book (cost and margin only for those who may see cost); every tile drills down to the list behind it.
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
  RefreshCw,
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
import { SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { countOf, countText, LIST_COUNT_CAP, plural, shortName } from '../../lib/format';
import { Badge, Button, CreditStageBadge, KpiTile, ORDER_STATUS, PageHeader, SectionTitle, Segmented, cx, Table, TableScroll, TBody, TD, TH, THead, TR, MetricGrid, Tooltip } from '../../components/ui';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useDashboard, useFleetBoard } from '../../hooks/useApi';
import { useAnalyticsActions } from '../../hooks/useAnalyticsActions';
import type { CardKey } from '../../api/analytics';
import type { DashboardView, MarginRowView, PushTheseView } from '../../api/analyticsViews';
import { useSession } from '../../auth/session';
import { nearExpiryTarget } from '../../desks/nearExpiryRoute';
import { formatINR, formatINRCompact, formatKm, formatMinutes, formatQty } from '../../lib/format';
import { businessToday, dayPart, formatBusinessDate, formatInstant } from '../../lib/time';
import type { UnclosedDay } from '../../domain/counter';
import type { DashboardPeriod } from '../../domain/dashboard';
import type { MarginBy } from '../../domain/pricing';
import { batchLabel, DISCREPANCY_LABELS } from '../../domain/inventory';
import { useDashboardPeriod } from '../../store/dashboardPeriod';
import type { CustomerType, OrderStatus } from '../../types';
import { BUCKET_STYLE, CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { DAMAGE_CATEGORIES } from '../inventory/DamageLogger';
import { HBar, Legend, StackedColumns, type Series } from './charts';
import { lowStockTitle, noExpiryNote, nothingLow, overdueSub } from './dashboardWords';
import { useNotYetInTally } from '../../hooks/useApi';
import { Link } from 'react-router-dom';
import { TallyFreshness } from '../../components/TallyFreshness';
import { DocNo } from '../../components/DocNo';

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

/** What a missing card says in place of its figures; null when they are all there. */
export function missingWords(cards: DashboardView['cards'], ...keys: CardKey[]): string | null {
  const states = keys.map((k) => cards[k]?.state);
  if (states.includes('TOO_LARGE')) return 'Too much to add up for these days. Choose a shorter period.';
  if (states.includes('UNAVAILABLE')) return 'Not available right now. The other figures are not affected; try Refresh in a minute.';
  return null;
}

/** `missing`: why its figures are not there, shown in their place. */
function Card({ title, action, children, className, missing }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string; missing?: string | null }) {
  return (
    <section className={cx('card p-5', className)}>
      <SectionTitle action={action}>{title}</SectionTitle>
      {missing ? <Missing words={missing} /> : children}
    </section>
  );
}

function Missing({ words }: { words: string }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {words}
    </p>
  );
}

/** A tile's drill-down: a button when it opens a page the person may read, else the same content, plain. */
function Drill({ onClick, className, hover, children }: { onClick?: () => void; className?: string; hover?: string; children: ReactNode }) {
  return onClick ? (
    <button type="button" onClick={onClick} className={cx(className, hover)}>
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  );
}

/** "All customers ›": shown only when it opens a page the person may read. */
function DrillLink({ onClick, children }: { onClick?: () => void; children: ReactNode }) {
  if (!onClick) return null;
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-700 hover:text-brand-800 [@media(pointer:coarse)]:min-h-[44px]">
      {children} <ChevronRight className="h-3.5 w-3.5" />
    </button>
  );
}

/** How far the cost figures go: real costs on the lines whose item has one. */
function Estimate({ d }: { d: DashboardView }) {
  // What the chip means is in the shared tooltip (hover, keyboard focus or a tap), not a hover-only title
  return d.costEstimated ? (
    <Tooltip content="Cost is an estimate until Tally purchase rates sync" focusable className="ml-1 align-middle">
      <span className="rounded bg-amber-50 px-1 py-px text-[11px] font-semibold uppercase tracking-wide text-amber-700 ring-1 ring-inset ring-amber-600/20">estimate</span>
    </Tooltip>
  ) : (
    <Tooltip content="Only the lines whose item has a cost count; an item with no cost is left out of the margin" focusable className="ml-1 align-middle">
      <span className="rounded bg-slate-50 px-1 py-px text-[11px] font-semibold uppercase tracking-wide text-slate-600 ring-1 ring-inset ring-slate-300">costed lines</span>
    </Tooltip>
  );
}

/** A5: the small "not yet in Tally" count (tally-sync-service). */
function TallyCount() {
  const { id, can } = useActor();
  const { data } = useNotYetInTally(id, can(DESK_ACCESS.tallyView));
  if (!data) return null;
  return (
    <Link to="/admin/settings/tally" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white px-4 py-2 text-sm ring-1 ring-inset ring-slate-200 hover:bg-slate-50">
      <span className="font-semibold text-slate-800">{countText(data.count, data.atLeast && data.count >= 10_000)} not yet in Tally</span>
      {data.needsPerson > 0 && <span className="font-semibold text-rose-700">{countText(data.needsPerson, data.atLeast && data.needsPerson >= 10_000)} need a person</span>}
      {data.differences > 0 && <span className="font-semibold text-amber-700">{countText(data.differences, data.atLeast && data.differences >= LIST_COUNT_CAP)} differ from Tally</span>}
    </Link>
  );
}

export default function Dashboard() {
  const period = useDashboardPeriod((s) => s.period);
  const setPeriod = useDashboardPeriod((s) => s.setPeriod);
  const { data: d, error, isFetching, refetch } = useDashboard(period);
  const actor = useActor();
  const { user } = actor;
  const canRaisePo = actor.heldCan(DESK_ACCESS.poWork);
  const navigate = useNavigate();
  const analytics = useAnalyticsActions();
  const refresh = useAction(() => analytics.refreshDashboard());
  if (!d) {
    return error ? (
      <div className="mx-auto mt-10 max-w-lg">
        <LoadFailed error={error} onRetry={refetch} what="the dashboard" />
      </div>
    ) : (
      <div className="space-y-5">
        <PageHeader eyebrow={formatBusinessDate(businessToday(), 'long')} title="Dashboard" subtitle="Reading the figures from every desk…" />
        <SkeletonMetricGrid count={8} />
        <div className="grid gap-5 lg:grid-cols-2">
          <SkeletonTable columns={4} rows={5} tableOnly label="Loading the dashboard…" />
          <SkeletonTable columns={4} rows={5} tableOnly label="Loading the dashboard…" />
        </div>
      </div>
    );
  }

  const monthStart = `${d.today.slice(0, 8)}01`;
  // Every drill-down opens a page only for a person who may read the route that fills it; otherwise the figure stays plain
  // (the MD reads invoices and customers, not the orders register, the counter or the dispatch board)
  const may = actor.can;
  const go = (rule: Parameters<typeof may>[0], to: string) => (may(rule) ? () => navigate(to) : undefined);
  const orders = (q: Record<string, string>) => go(DESK_ACCESS.ordersView, `/billing/orders?${new URLSearchParams(q)}`);
  const k = d.kpis;
  // A card whose service did not answer shows why in its place; its blank figures never show
  const off = (...keys: CardKey[]) => missingWords(d.cards, ...keys);
  const fig = (key: CardKey, shown: string) => (off(key) ? '—' : shown);
  const subOf = (key: CardKey, shown: string) => (off(key) ? 'Not available right now' : shown);
  const noExpiry = noExpiryNote(d.godowns.reduce((sum, g) => sum + g.noExpiryBatches, 0));
  const salesAsOf = d.cards.sales?.state === 'OK' && d.cards.sales.cached ? d.cards.sales.asOf : null;
  const typeMax = Math.max(...d.typeSplit.map((t) => t.total));
  const ageMax = Math.max(...d.ageing.map((a) => a.amount));
  const part = dayPart(actor.displayTimeZone);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={formatBusinessDate(businessToday(), 'long')}
        title={`Good ${part}${user && actor.heldByName(DESK_BY_NAME.mdOwn) ? `, ${shortName(user.fullName).split(' ')[0]}` : ''}`}
        subtitle={`Live from every desk, for the book in use.${salesAsOf ? ` Sales figures as at ${formatInstant(salesAsOf)}.` : ''}`}
        actions={
          <>
            <Button variant="secondary" offline="pause" disabled={isFetching} busy={refresh.isPending} busyLabel="Refreshing…" onClick={() => refresh.mutate(undefined)} aria-label="Refresh the figures">
              <RefreshCw className={cx('h-4 w-4', isFetching && 'animate-spin')} /> Refresh
            </Button>
            <Button variant="secondary" onClick={() => navigate(`/reports?report=SALES&from=${d.from}&to=${d.today}`)}>
              <FileSpreadsheet className="h-4 w-4" /> Reports
            </Button>
            {may(DESK_ACCESS.activityView) && (
              <Button variant="secondary" onClick={() => navigate(`/admin/activity?from=${d.from}`)}>
                <History className="h-4 w-4" /> Activity log
              </Button>
            )}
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
      <TallyFreshness className="mb-4" />

      {/* KPI row: today and month to date regardless of the period switch */}
      <MetricGrid columns={4}>
        <KpiTile icon={<IndianRupee className="h-5 w-5" />} label="Net sales today" value={fig('sales', formatINR(k.salesToday))} sub={subOf('sales', `${countOf(k.invoicesToday, 'invoice')} · incl. GST${k.returnsToday > 0 ? ` · returns ${formatINR(k.returnsToday)}` : ''}`)} onClick={orders({ from: d.today })} />
        <KpiTile icon={<BarChart3 className="h-5 w-5" />} label="Net sales month to date" value={fig('sales', formatINR(k.salesMtd))} sub={subOf('sales', `${k.invoicesMtd} invoices since ${formatBusinessDate(monthStart)}${k.returnsMtd > 0 ? ` · gross ${formatINR(k.grossMtd)} − returns ${formatINR(k.returnsMtd)}` : ''}`)} onClick={orders({ from: monthStart })} />
        {d.costShown && off('margin') && <KpiTile icon={<Percent className="h-5 w-5" />} accent="emerald" label="Gross margin MTD" value="—" sub="Not available right now" />}
        {k.marginMtd && (
          <KpiTile
            icon={<Percent className="h-5 w-5" />}
            accent="emerald"
            label="Gross margin MTD"
            value={
              <>
                {pct(k.marginMtd.pct)}
                <Estimate d={d} />
              </>
            }
            sub={`${formatINR(k.marginMtd.margin)} on ${formatINR(k.marginMtd.revenue)} taxable${k.marginToday ? ` · today ${pct(k.marginToday.pct)}` : ''}`}
            onClick={orders({ from: monthStart })}
          />
        )}
        <KpiTile icon={<Wallet className="h-5 w-5" />} accent="emerald" label="Collected today" value={fig('collections', formatINR(k.collectionsToday))} sub={subOf('collections', `${countOf(k.receiptsToday, 'receipt')} · all modes`)} onClick={go(DESK_ACCESS.receiptsView, `/billing/receipts?from=${d.today}`)} />
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="emerald" label="Collected month to date" value={fig('collections', formatINR(k.collectionsMtd))} sub={subOf('collections', 'Counter, delivery & old-bill receipts')} onClick={go(DESK_ACCESS.receiptsView, `/billing/receipts?from=${monthStart}`)} />
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Receivables" value={fig('receivables', formatINR(k.receivables))} sub={subOf('receivables', 'Bill-wise outstanding, all customers')} onClick={go(DESK_ACCESS.receivablesView, '/billing/customers')} />
        <KpiTile icon={<ShieldAlert className="h-5 w-5" />} accent="rose" label="Overdue" value={fig('receivables', formatINR(k.overdue))} sub={subOf('receivables', overdueSub(k))} onClick={go(DESK_ACCESS.receivablesView, '/billing/customers?overdue=1')} />
        <KpiTile
          icon={<Truck className="h-5 w-5" />}
          accent="teal"
          label="Cash with drivers"
          value={fig('custody', formatINR(d.fleet.cashWithDrivers))}
          sub={subOf('custody', d.fleet.cashWithCollectors > 0 ? `+ ${formatINR(d.fleet.cashWithCollectors)} with collectors, not yet at billing` : 'Collected on delivery, not yet handed over')}
          onClick={go(DESK_ACCESS.counterView, '/billing/counter#handover')}
        />
      </MetricGrid>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card missing={off('sales')} title="Sales — last 14 days" action={<Legend series={TYPE_SERIES} />}>
          <StackedColumns
            series={TYPE_SERIES}
            data={d.trend.map((t) => ({
              key: t.date,
              total: t.total,
              values: t.byType,
              tooltip: (
                <>
                  <div className="mb-1.5 flex justify-between font-semibold text-slate-900">
                    <span>{formatBusinessDate(t.date, 'weekdayDayMonth')}</span>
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
                  <div className="mt-1.5 text-slate-400">
                    {countOf(t.invoices, 'invoice')}
                    {may(DESK_ACCESS.ordersView) ? ' · Enter or click opens the list' : ''}
                  </div>
                </>
              ),
            }))}
            xLabel={(date, i) => (i % 2 === 1 || i === 13 ? formatBusinessDate(date, 'dayMonth') : '')}
            onSelect={may(DESK_ACCESS.ordersView) ? (date) => orders({ from: date, to: date })?.() : undefined}
          />
          <p className="mt-1 text-xs text-slate-400">Invoiced value incl. GST by day; Sundays are closed. Hover a day for the split{may(DESK_ACCESS.ordersView) ? ', click it for the invoices' : ''}.</p>
        </Card>

        <Card missing={off('sales')} title={`By customer type · ${PERIOD_LABEL[period]}`}>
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
                  onClick={orders({ from: d.from, type: t.type })}
                />
                {t.margin && <div className="mt-0.5 text-right text-[11px] text-slate-600">margin {pct(t.margin.pct)}</div>}
              </div>
            ))}
          </div>
          {d.costShown && (
            <p className="mt-3 text-xs text-slate-600">
              Margin on taxable value {d.costEstimated ? 'at estimated cost' : 'against cost'} <Estimate d={d} />
            </p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card missing={off('receivables')} title="Receivables ageing" action={<DrillLink onClick={go(DESK_ACCESS.receivablesView, '/billing/customers')}>All customers</DrillLink>}>
          <div className="space-y-3">
            {d.ageing.map((a) => (
              <Drill key={a.key} onClick={go(DESK_ACCESS.receivablesView, `/billing/customers?bucket=${a.key}`)} className="group block w-full text-left [@media(pointer:coarse)]:min-h-[44px]">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-slate-600 group-hover:text-brand-700">
                    {a.key === 'CURRENT' ? a.label : `${a.label} past due`} · {countOf(a.bills, 'bill')}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900">{formatINR(a.amount)}</span>
                </div>
                <div className="mt-1 h-2.5 rounded-full bg-slate-100">
                  <div className={cx('h-full rounded-full', BUCKET_STYLE[a.key].bar)} style={{ width: `${ageMax ? Math.max(a.amount > 0 ? 1.5 : 0, (a.amount / ageMax) * 100) : 0}%` }} />
                </div>
              </Drill>
            ))}
          </div>
        </Card>

        <Card missing={off('receivables')} title="Top 5 overdue risk" action={<span className="text-xs text-slate-400">ranked by ₹ overdue × days</span>}>
          {d.topRisk.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing overdue.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.topRisk.map((r) => (
                <li key={r.customer.id}>
                  <Drill onClick={go(DESK_ACCESS.customerLedgerView, `/billing/customers/${r.customer.id}`)} className="flex w-full items-center gap-3 py-2.5 text-left" hover="hover:bg-brand-50/40">
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-medium text-slate-900">{r.customer.name}</div>
                      <div className="text-xs text-slate-500">
                        oldest {countOf(r.oldestOverdueDays, 'day')} past due · outstanding {formatINR(r.customer.currentOutstanding)}
                        {r.customer.creditLimit > 0 && ` of ${formatINRCompact(r.customer.creditLimit)}`}
                      </div>
                    </div>
                    {r.stage && <CreditStageBadge stage={r.stage} />}
                    <span className="min-w-[7rem] shrink-0 whitespace-nowrap text-right text-sm font-semibold tabular-nums text-slate-900">{formatINR(r.overdueAmount)}</span>
                    {may(DESK_ACCESS.customerLedgerView) && <ChevronRight className="h-4 w-4 text-slate-300" />}
                  </Drill>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* A3: margin by item, brand or customer for the period (lowest first), and the after-tax discounts given. */}
      {d.costShown && off('margin') && (
        <Card title={`Margin · ${PERIOD_LABEL[period]}`} missing={off('margin')}>
          {null}
        </Card>
      )}
      {d.marginViews && (
        <MarginCard views={d.marginViews} live={!d.costEstimated} discounts={off('sales') ? null : d.discountsGiven} periodLabel={PERIOD_LABEL[period]} onReport={go(DESK_ACCESS.reportMargin, `/reports?report=MARGIN&from=${d.from}&to=${d.today}`)} />
      )}

      {/* A2: receivables and overdue per collection owner (Tally Sundry Debtors sub-group). */}
      <Card missing={off('receivables')} title="Receivables by collection owner" action={<DrillLink onClick={go(DESK_ACCESS.receivablesView, '/billing/customers')}>Customers & dues</DrillLink>}>
        {d.byOwner.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing outstanding.</p>
        ) : (
          <TableScroll label="Receivables by collection owner">
            <Table density="compact" className="min-w-[420px]">
              <THead>
                <TH>Owner</TH>
                <TH numeric>Customers</TH>
                <TH numeric>Outstanding</TH>
                <TH numeric>Overdue</TH>
                <TH numeric>30+ days</TH>
              </THead>
              <TBody>
                {d.byOwner.map((o) => (
                  <TR key={o.ownerId ?? 'none'} onOpen={may(DESK_ACCESS.receivablesView) ? () => navigate(`/billing/customers?owner=${o.ownerId ?? 'UNASSIGNED'}`) : undefined}>
                    <TD className={cx('min-w-[10rem] break-words font-medium', o.ownerId ? 'text-slate-900' : 'text-slate-500')}>{o.name}</TD>
                    <TD numeric>{o.customers}</TD>
                    <TD numeric className="font-semibold">{formatINR(o.outstanding)}</TD>
                    <TD numeric className={o.overdue > 0 ? 'text-rose-700' : 'text-slate-400'}>{formatINR(o.overdue)}</TD>
                    <TD numeric className="text-slate-600">{formatINR(o.buckets[4])}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </Card>

      <Card missing={off('flow')} title={`Order flow · stage times ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={go(DESK_ACCESS.ordersView, '/billing/orders')}>All orders</DrillLink>}>
        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-9">
          {FLOW.map((s) => (
            <Drill key={s} onClick={orders({ status: s })} className="rounded-xl border border-slate-200 px-3 py-2 text-left transition" hover="hover:border-brand-200 hover:bg-brand-50/40">
              <span className="block text-xs text-slate-500">{ORDER_STATUS[s].label}</span>
              <span className="text-xl font-semibold tabular-nums text-slate-900">{countText(d.flow.byStatus[s] ?? 0, d.flow.byStatusCapped.has(s))}</span>
            </Drill>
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
                  <div className="text-[11px] text-slate-400">avg of {countOf(s.orders, 'order')}</div>
                </div>
              </div>
            ))}
          </div>
          {/* B2: the late deliveries of the period, on the order list's late and delivered-days filters */}
          <Drill
            onClick={d.flow.onTime.late > 0 ? orders({ late: '1', deliveredFrom: d.from, deliveredTo: d.today }) : undefined}
            className="w-full rounded-xl bg-emerald-50 px-4 py-3 text-left ring-1 ring-inset ring-emerald-100"
            hover="hover:ring-emerald-300"
          >
            <div className="text-xs font-medium text-emerald-800">On-time delivery (vs wanted-by)</div>
            <div className="font-display text-3xl font-semibold tracking-tight text-emerald-900">{pct(d.flow.onTime.pct)}</div>
            <div className="text-xs text-emerald-800">
              {d.flow.onTime.onTime} of {d.flow.onTime.delivered} delivered on time · <b>{d.flow.onTime.late} late</b>
            </div>
          </Drill>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card
          missing={off('stock')}
          title={
            <span>
              Godown health {d.costShown && <Estimate d={d} />}
            </span>
          }
          action={<DrillLink onClick={go(DESK_ACCESS.itemsView, '/admin/stock')}>Stock ledger</DrillLink>}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {d.godowns.map((g) => (
              <Drill key={g.godown.id} onClick={go(DESK_ACCESS.itemsView, `/admin/stock?godown=${g.godown.id}`)} className="rounded-xl border border-slate-200 p-3 text-left transition" hover="cursor-pointer hover:border-brand-200">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Warehouse className="h-4 w-4 text-slate-500" aria-hidden="true" /> {g.godown.name}
                </div>
                {g.stockValue != null ? (
                  <>
                    <div className="mt-2 text-xl font-semibold tabular-nums">{formatINR(g.stockValue)}</div>
                    <div className="text-[11px] text-slate-600">stock at cost (physical)</div>
                  </>
                ) : (
                  <>
                    <div className="mt-2 text-xl font-semibold tabular-nums">{g.nearExpiryBatches}</div>
                    <div className="text-[11px] text-slate-600">{plural(g.nearExpiryBatches, 'batch', 'batches')} near expiry</div>
                  </>
                )}
                {g.quarantinedValue != null && g.nearExpiryValue != null && (
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-slate-600">Quarantined</div>
                      <div className={cx('font-semibold tabular-nums', g.quarantinedValue > 0 ? 'text-rose-700' : 'text-slate-900')}>{formatINR(g.quarantinedValue)}</div>
                    </div>
                    <div>
                      <div className="text-slate-600">Near expiry · {countOf(g.nearExpiryBatches, 'batch', 'batches')}</div>
                      <div className={cx('font-semibold tabular-nums', g.nearExpiryValue > 0 ? 'text-amber-700' : 'text-slate-900')}>{formatINR(g.nearExpiryValue)}</div>
                    </div>
                  </div>
                )}
              </Drill>
            ))}
          </div>
          {noExpiry && <p className="mt-3 text-xs text-slate-600">{noExpiry}</p>}
        </Card>

        <Card missing={off('lowStock')} title={off('lowStock') ? 'Low stock' : lowStockTitle(d.lowStock.length, d.lowStockCapped)} action={<DrillLink onClick={go(DESK_ACCESS.itemsView, '/admin/stock?filter=low')}>Reorder list</DrillLink>}>
          {d.lowStock.length === 0 ? (
            <p className="text-sm text-slate-500">{nothingLow(d.reorderLevelsSet)}</p>
          ) : (
            <ul className="space-y-3">
              {d.lowStock.map((i) => (
                <li key={i.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                    <Drill onClick={go(DESK_ACCESS.itemsView, `/admin/stock?filter=low&item=${encodeURIComponent(i.id)}`)} className="min-w-0 break-words text-left text-slate-700" hover="hover:text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
                      <span className="font-mono text-slate-400">{i.sku}</span> {i.name}
                    </Drill>
                    <span className="ml-auto tabular-nums">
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

      {/* 0.1.0 (A8): batches to push before they expire; the full list is the near-expiry page of the person's own desk */}
      {d.pushThese && <PushTheseCard push={d.pushThese} note={noExpiry} />}

      {/* A4: returns, write-offs and adjustments, and where the cash is. The MD views; every manual stock document is listed. */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card missing={off('sales')} title={`Sales, returns & net · ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={go(DESK_ACCESS.reportCreditNotes, `/reports?report=CREDIT_NOTES&from=${d.from}&to=${d.today}`)}>Credit notes</DrillLink>}>
          <div className="grid grid-cols-1 gap-2 text-center min-[420px]:grid-cols-3">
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
            {!off('creditNotes') && d.returns.awaitingApproval > 0 && <Badge tone="amber">{d.returns.awaitingApproval} waiting for approval · {formatINR(d.returns.awaitingApprovalValue)}</Badge>}
            {!off('returnsInspection') && d.returns.withGodown > 0 && <Badge tone="blue">{countOf(d.returns.withGodown, 'return')} with the godown</Badge>}
            {!off('returnsInspection') && d.returns.notReceivedOpen > 0 && <Badge tone="rose">{countText(d.returns.notReceivedOpen, d.returns.notReceivedOpenCapped)} with goods not received</Badge>}
            {off('creditNotes', 'returnsInspection') && <Badge tone="amber">Some figures are not available right now</Badge>}
            {!off('creditNotes') && d.returns.onAccount > 0 && <Badge tone="violet">{formatINR(d.returns.onAccount)} credit on account</Badge>}
          </div>
        </Card>
        <Card title="Cash position" action={<DrillLink onClick={go(DESK_ACCESS.reportOfficeCash, `/reports?report=OFFICE_CASH&from=${d.from}&to=${d.today}`)}>Office cash book</DrillLink>}>
          <div className="grid grid-cols-1 gap-2 text-center min-[400px]:grid-cols-2 sm:grid-cols-4">
            {[
              ['Office cash', off('officeCash') ? null : d.cash.officeBalance],
              ['In the drawer', off('drawer') ? null : d.cash.inDrawer],
              ['With drivers', off('custody') ? null : d.cash.withDrivers],
              ['With collectors', off('custody') ? null : d.cash.withCollectors],
            ].map(([label, v]) => (
              <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="font-display text-base font-semibold tabular-nums">{v === null ? '—' : formatINR(v as number)}</div>
              </div>
            ))}
          </div>
          {!off('drawer') && <UnclosedCash days={d.cash.unclosedDays} open={(date) => go(DESK_ACCESS.counterView, `/billing/counter?date=${date}`)} />}
          {off('officeCash') && <Missing words={off('officeCash')!} />}
          {!off('officeCash') && (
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
          )}
          <p className="mt-2 text-xs text-slate-500">{PERIOD_LABEL[period].charAt(0).toUpperCase() + PERIOD_LABEL[period].slice(1)}, except the balances above, which are as of now. The change float stays outside the books.</p>
        </Card>
      </div>
      <Card missing={off('stockDocs')} title={`Stock adjustments & write-offs · ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={go(DESK_ACCESS.reportStockDocs, `/reports?report=STOCK_DOCS&from=${d.from}&to=${d.today}`)}>Report</DrillLink>}>
        <div className="grid gap-2 text-center sm:grid-cols-4">
          {[
            ['Written off', d.stockDocs.writeOffs.value, `${countOf(d.stockDocs.writeOffs.count, 'document')}`],
            ['Adjustments', d.stockDocs.adjustments.value, `${d.stockDocs.adjustments.count} (${d.stockDocs.adjustments.auto} automatic)`],
            ['Released', d.stockDocs.releases.value, `${countOf(d.stockDocs.releases.count, 'document')}`],
            ['Waiting for the supervisor', null, `${countOf(d.stockDocs.waiting, 'document')}`],
          ].map(([label, v, sub]) => (
            <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
              <div className="text-xs text-slate-500">{label}</div>
              {v != null && <div className="font-display text-lg font-semibold tabular-nums">{formatINR(v as number)}</div>}
              <div className="text-xs text-slate-500">{sub}</div>
            </div>
          ))}
        </div>
        {d.stockDocs.manual.length > 0 && (
          <TableScroll label="Manual stock documents" className="mt-3">
            <Table density="compact" className="min-w-[620px] tabular-nums">
              <THead>
                <TH>Document</TH>
                <TH>Kind</TH>
                <TH>Lines</TH>
                <TH>Reason</TH>
                <TH>Status</TH>
                {d.costShown && <TH numeric>At cost</TH>}
              </THead>
              <TBody>
                {d.stockDocs.manual.map((x) => (
                  <TR key={x.id} className="align-top">
                    <TD nowrap className="text-xs font-semibold"><DocNo no={x.docNo} short /></TD>
                    <TD className="text-xs">{x.kind}</TD>
                    <TD className="text-xs text-slate-600">{x.lines}</TD>
                    <TD className="min-w-[14rem] max-w-[28rem] break-words text-xs text-slate-600">{x.reason}</TD>
                    <TD nowrap>
                      <Badge tone={x.status === 'POSTED' ? 'emerald' : x.status === 'REJECTED' ? 'rose' : 'amber'}>{x.statusLabel}</Badge>
                    </TD>
                    {d.costShown && <TD numeric>{x.value != null ? formatINR(x.value) : '—'}</TD>}
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
        {d.stockDocs.manualCapped && <p className="mt-2 text-xs text-slate-600">The newest {d.stockDocs.manual.length} of the period; the rest are in the report.</p>}
      </Card>

      {/* E: purchase & payables (live). The tiles above are unchanged. */}
      <Card title="Purchase & payables" action={<DrillLink onClick={go(DESK_ACCESS.purchaseDesk, '/purchase/suppliers')}>Suppliers</DrillLink>}>
        <MetricGrid columns={4}>
          <KpiTile
            icon={<Wallet className="h-5 w-5" />}
            accent="violet"
            label="Payables"
            value={fig('payables', formatINR(d.purchase.payables))}
            sub={subOf('payables', 'Open supplier bills, opening balances included')}
            onClick={go(DESK_ACCESS.reportPurchase, '/purchase/reports?report=PAYABLES')}
          />
          <KpiTile
            icon={<ShieldAlert className="h-5 w-5" />}
            accent="rose"
            label="Payables overdue"
            value={fig('payables', formatINR(d.purchase.payablesOverdue))}
            sub={subOf('payables', `${countOf(d.purchase.overdueSuppliers, 'supplier')} past due date`)}
            onClick={go(DESK_ACCESS.reportPurchase, '/purchase/reports?report=PAYABLES')}
          />
          <KpiTile
            icon={<ClipboardList className="h-5 w-5" />}
            accent="amber"
            label="POs awaiting approval"
            value={fig('purchaseQueue', String(d.purchase.posAwaitingApproval))}
            sub={subOf('purchaseQueue', !d.purchase.posAwaitingApproval
                ? 'Nothing waiting for the supervisor'
                : d.purchase.posAwaitingApprovalValue != null
                  ? `${formatINR(d.purchase.posAwaitingApprovalValue)} above the limit`
                  : 'Above the approval limit')}
            onClick={go(DESK_ACCESS.poView, '/admin/purchase-approvals')}
          />
          <KpiTile
            icon={<PackageSearch className="h-5 w-5" />}
            accent="teal"
            label="Receiving notes to inspect"
            value={fig('purchaseQueue', String(d.purchase.grnsAwaitingInspection))}
            sub={subOf('purchaseQueue', `${countOf(d.purchase.billsAwaitingAcceptance, 'bill difference')} · ${off('countsWaiting') ? 'stock counts not available' : `${countOf(d.purchase.countsAwaitingApproval, 'stock count')} to approve`}`)}
            onClick={go(DESK_ACCESS.grnView, '/purchase/receiving')}
          />
        </MetricGrid>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <CalendarCheck className="h-3.5 w-3.5" /> Payables by days past due:
          {off('payables') && 'not available right now'}
          {d.purchase.payablesAgeing.map((b) => (
            <span key={b.key} className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 ring-1 ring-inset ring-slate-200">
              <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[b.key].bar)} /> {b.label} <b className="tabular-nums text-slate-800">{formatINR(b.amount)}</b>
            </span>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card missing={off('fleet') && off('custody') ? off('fleet') : null} title="Fleet today" action={<DrillLink onClick={go(DESK_ACCESS.tripsView, '/billing/dispatch')}>Dispatch</DrillLink>}>
          <div className="grid grid-cols-1 gap-2 text-center min-[400px]:grid-cols-2 sm:grid-cols-4">
            {[
              ['On the road', fig('fleet', String(d.fleet.tripsOnRoad)), subOf('fleet', `of ${d.fleet.vehicles} vehicles`)],
              ['Loading', fig('fleet', String(d.fleet.tripsLoading)), 'security check / release'],
              ['Released', fig('fleet', String(d.fleet.tripsStaged)), 'waiting to start'],
              ['Km today', fig('fleet', formatKm(d.fleet.kmToday)), subOf('fleet', `${countOf(d.fleet.tripsClosedToday, 'trip')} closed`)],
            ].map(([label, v, sub]) => (
              <div key={label as string} className="rounded-xl bg-slate-50 px-2 py-3">
                <div className="text-xl font-semibold tabular-nums">{v}</div>
                <div className="text-xs text-slate-600">{label}</div>
                <div className="text-[11px] text-slate-400">{sub}</div>
              </div>
            ))}
          </div>
          <Drill onClick={go(DESK_ACCESS.counterView, '/billing/counter#handover')} className="mt-3 w-full rounded-xl bg-yellow-50 px-3 py-2.5 text-left ring-1 ring-inset ring-yellow-200" hover="hover:ring-yellow-400">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 text-yellow-900">
                <Banknote className="h-4 w-4" /> Cash held, not yet with billing
              </span>
              <b className="tabular-nums text-yellow-950">{fig('custody', formatINR(d.fleet.cashWithDrivers + d.fleet.cashWithCollectors))}</b>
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
          </Drill>
        </Card>

        <Card missing={off('staff')} title={`Staff · ${PERIOD_LABEL[period]}`} action={<Users className="h-4 w-4 text-slate-400" />}>
          <div className="grid gap-4 lg:grid-cols-3">
            <StaffTable
              head={['Billing', 'Orders', 'Invoiced']}
              rows={d.staff.billing.map((s) => ({ id: s.user.id, name: s.user.fullName, cells: [s.orders, formatINRCompact(s.value)] }))}
              onRow={may(DESK_ACCESS.ordersView) ? (id) => orders({ by: id, from: d.from })?.() : undefined}
            />
            {/* B2: a godown row opens the orders that person checked, a driver row the period's deliveries */}
            <StaffTable
              head={['Godown', 'Picks', 'Flagged']}
              rows={d.staff.checkers.map((s) => ({ id: s.user.id, name: s.user.fullName, cells: [s.picks, `${s.flagged} (${pct(s.ratePct)})`] }))}
              onRow={may(DESK_ACCESS.ordersView) ? (id) => orders({ checkedBy: id })?.() : undefined}
            />
            <StaffTable
              head={['Driver', 'Drops', 'On time']}
              rows={d.staff.drivers.map((s) => ({ id: s.user.id, name: s.user.fullName, cells: [s.deliveries, pct(s.onTimePct)], sub: `${countOf(s.trips, 'trip')} · ${formatKm(s.km)} km` }))}
              onRow={may(DESK_ACCESS.ordersView) ? (id) => orders({ driver: id, deliveredFrom: d.from, deliveredTo: d.today })?.() : undefined}
            />
          </div>
          {d.staff.capped && <p className="mt-2 text-xs text-slate-600">More people do these jobs than are listed here.</p>}
        </Card>
      </div>

      <FleetYardsCard mismatches={off('tripExceptions') ? null : d.exceptions.locationMismatches.count} periodLabel={PERIOD_LABEL[period]} onOpen={go(DESK_ACCESS.fleetBoardView, '/admin/fleet')} />

      <Card title={`Exceptions · ${PERIOD_LABEL[period]}`} action={<DrillLink onClick={go(DESK_ACCESS.activityView, `/admin/activity?from=${d.from}`)}>Activity log</DrillLink>}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <ExceptionBlock missing={off('creditExceptions')} title="Credit overrides granted" icon={<ShieldAlert className="h-4 w-4" />} onClick={orders({ credit: 'OVERRIDDEN', from: d.from })}>
            <div className="font-display text-2xl font-semibold tabular-nums">{d.exceptions.creditOverrides.count}</div>
            <div className="text-xs text-slate-500">worth {formatINR(d.exceptions.creditOverrides.value)}</div>
            {!off('flow') && d.exceptions.creditHolds > 0 && (
              <Badge tone="rose" className="mt-2">
                {d.exceptions.creditHolds} waiting on hold now
              </Badge>
            )}
          </ExceptionBlock>
          <AllowancePassedBlock missing={off('creditExceptions')} figure={d.exceptions.passedUnderAllowance} onOpen={go(DESK_ACCESS.creditAllowancesView, '/admin/credit-allowances')} />
          <ExceptionBlock missing={off('stockExceptions')} title="Pick discrepancies" icon={<AlertTriangle className="h-4 w-4" />}>
            <ul className="space-y-1 text-xs">
              {d.exceptions.discrepancies.map((x) => (
                <li key={x.reason}>
                  <Drill onClick={x.count ? orders({ issue: x.reason, from: d.from }) : undefined} className={cx('flex w-full justify-between gap-2 text-left', !x.count && 'text-slate-400')} hover="hover:text-brand-700">
                    <span className="min-w-0 break-words">{DISCREPANCY_LABELS[x.reason]}</span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums">
                      <b>{x.count}</b>
                      {x.value != null && ` · ${formatINRCompact(x.value)}`}
                    </span>
                  </Drill>
                </li>
              ))}
            </ul>
          </ExceptionBlock>
          <ExceptionBlock missing={off('stockExceptions')} title="Damage logged" icon={<PackageX className="h-4 w-4" />} onClick={go(DESK_ACCESS.itemsView, `/admin/stock?view=damage&from=${d.from}`)}>
            <ul className="space-y-1 text-xs">
              {d.exceptions.damage.map((x) => (
                <li key={x.category} className={cx('flex justify-between gap-2', !x.count && 'text-slate-400')}>
                  <span className="min-w-0 break-words">{DAMAGE_CATEGORIES.find((c) => c.value === x.category)?.label}</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    <b>{x.count}</b>
                    {x.value != null && ` · ${formatINRCompact(x.value)}`}
                  </span>
                </li>
              ))}
            </ul>
          </ExceptionBlock>
          <ExceptionBlock missing={off('cashVariance')} title="Counter cash variance" icon={<Gauge className="h-4 w-4" />} onClick={go(DESK_ACCESS.counterView, '/billing/counter')}>
            <div className="font-display text-2xl font-semibold tabular-nums">
              {d.exceptions.cashVariance.withVariance}
              <span className="text-sm font-normal text-slate-500"> of {d.exceptions.cashVariance.closings} closings</span>
            </div>
            <div className="text-xs text-slate-500">
              short {formatINR(-d.exceptions.cashVariance.shortage)} · excess {formatINR(d.exceptions.cashVariance.excess)}
            </div>
          </ExceptionBlock>
          {/* D: supervisor changes to trips on the road, and vehicles taken from a yard other than the recorded one. */}
          <ExceptionBlock missing={off('tripExceptions')} title="Trip overrides" icon={<Route className="h-4 w-4" />} onClick={go(DESK_ACCESS.activityView, `/admin/activity?from=${d.from}&area=DISPATCH&q=override`)}>
            <div className="font-display text-2xl font-semibold tabular-nums">{d.exceptions.tripOverrides.count}</div>
            <div className="text-xs text-slate-500">
              {d.exceptions.tripOverrides.added} added · {d.exceptions.tripOverrides.removed} returned to depot · {d.exceptions.tripOverrides.moved} moved
            </div>
          </ExceptionBlock>
          <ExceptionBlock missing={off('tripExceptions')} title="Location mismatches" icon={<MapPin className="h-4 w-4" />} onClick={go(DESK_ACCESS.fleetBoardView, '/admin/fleet')}>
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

/** Cash that came in on days the counter was never closed: in none of the balances beside it, so it is said here until it is counted. */
function UnclosedCash({ days, open }: { days: UnclosedDay[]; open: (date: string) => (() => void) | undefined }) {
  if (days.length === 0) return null;
  return (
    <div role="note" className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
      <p className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <b className="tabular-nums">{formatINR(days.reduce((sum, x) => sum + x.cash, 0))}</b> from {countOf(days.length, 'day')} the counter was not closed. It is in none of these balances until billing closes {days.length === 1 ? 'that day' : 'those days'}.
        </span>
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-6 text-xs tabular-nums">
        {days.map((x) => (
          <li key={x.date}>
            <Drill onClick={open(x.date)} className="text-left" hover="font-semibold hover:underline [@media(pointer:coarse)]:min-h-[44px]">
              {formatBusinessDate(x.date)} · {formatINR(x.cash)}
            </Drill>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** D: the fleet board in brief — each yard's vehicles, what is on the road, mismatches. */
function FleetYardsCard({ mismatches, periodLabel, onOpen }: { mismatches: number | null; periodLabel: string; onOpen?: () => void }) {
  const { data: board } = useFleetBoard();
  if (!board) return null;
  return (
    <Card title="Fleet & yards" action={<DrillLink onClick={onOpen}>Fleet board</DrillLink>}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {board.yards.map((y) => (
          <Drill key={y.id} onClick={onOpen} className="rounded-xl bg-trip-50 px-3 py-2.5 text-left ring-1 ring-inset ring-trip-200" hover="hover:ring-trip-200/0 hover:shadow-card">
            <div className="flex items-start gap-1 text-xs font-semibold text-slate-700">
              <MapPin className="mt-px h-3.5 w-3.5 shrink-0 text-teal-600" /> <span className="min-w-0 break-words">{y.name}</span>
            </div>
            <div className="mt-0.5 font-display text-xl font-semibold tabular-nums">{y.vehicles.length}</div>
            <div className="break-words text-[11px] text-slate-500">{y.vehicles.map((v) => `${v.regNumber.slice(-4)} ${v.stateLabel.toLowerCase()}`).join(' · ') || 'empty'}</div>
          </Drill>
        ))}
        <Drill onClick={onOpen} className="rounded-xl bg-slate-50 px-3 py-2.5 text-left ring-1 ring-inset ring-slate-200">
          <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
            <Truck className="h-3.5 w-3.5 text-teal-600" /> On the road
          </div>
          <div className="mt-0.5 font-display text-xl font-semibold tabular-nums">{board.onRoad.length}</div>
          <div className="break-words text-[11px] text-slate-500">{board.onRoad.map((v) => `${v.regNumber.slice(-4)} ${v.trip?.tripNumber ?? v.transfer?.challanNo ?? ''}`).join(' · ') || 'none'}</div>
        </Drill>
      </div>
      <div className={cx('mt-3 flex items-center gap-1.5 text-xs', mismatches ? 'font-semibold text-rose-700' : 'text-slate-500')}>
        <AlertTriangle className="h-3.5 w-3.5" /> {mismatches === null ? 'Location mismatches not available right now' : `${countOf(mismatches, 'location mismatch', 'location mismatches')} · ${periodLabel}`}
      </div>
    </Card>
  );
}

function MarginCard({
  views, live, discounts, periodLabel, onReport,
}: {
  views: Record<MarginBy, MarginRowView[]>;
  /** Live: real costs; a row whose item has no cost carries a note and no margin. */
  live: boolean;
  /** Null when the sales figures are not there. */
  discounts: { total: number; invoices: number } | null;
  periodLabel: string;
  onReport?: () => void;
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
          {discounts && `Discounts after tax ${formatINR(discounts.total)} on ${countOf(discounts.invoices, 'invoice')}`}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No invoices in the period.</p>
      ) : (
        <TableScroll label="Discounts by invoice">
          <Table density="compact" className="min-w-[520px] tabular-nums">
            <THead>
              <TH>{by === 'ITEM' ? 'Item' : by === 'BRAND' ? 'Brand' : 'Customer'}</TH>
              <TH numeric>Taxable</TH>
              <TH numeric>Cost</TH>
              <TH numeric>Margin</TH>
              <TH numeric>%</TH>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.key}>
                  <TD className="min-w-[12rem] max-w-[24rem] break-words text-slate-800">
                    <span>{r.label}</span>
                    {r.belowCost > 0 && <Badge tone="rose" className="ml-1.5">{r.belowCost} below cost</Badge>}
                    {r.costNote && <Badge tone="slate" className="ml-1.5">{r.costNote}</Badge>}
                  </TD>
                  <TD numeric>{formatINR(r.revenue)}</TD>
                  <TD numeric className="text-slate-500">{formatINR(r.cost)}</TD>
                  <TD numeric className={cx('font-semibold', r.margin < 0 ? 'text-rose-700' : 'text-slate-900')}>{formatINR(r.margin)}</TD>
                  <TD numeric className={(r.pct ?? 0) < 3 ? 'text-amber-700' : 'text-slate-600'}>{r.pct == null ? '—' : `${r.pct}%`}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
      )}
      <p className="mt-2 text-xs text-slate-600">
        Lowest margin first{live ? '; rows whose item has no cost come last, with no margin' : ''}. Cost = each sold batch&apos;s own rate (from its receipt, until the supplier&apos;s bill sets it); GST, freight and the after-tax discount are left out. Only the
        supervisor, the MD and purchase see this.
      </p>
    </Card>
  );
}

function StaffTable({ head, rows, onRow }: { head: string[]; rows: { id: string; name: string; cells: ReactNode[]; sub?: string }[]; onRow?: (id: string) => void }) {
  return (
    <TableScroll label="Staff figures">
      <Table density="compact" className="min-w-[420px]">
        <THead>
          {head.map((h, i) => (
            <TH key={h} numeric={i > 0}>
              {h}
            </TH>
          ))}
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.id} onOpen={onRow ? () => onRow(r.id) : undefined}>
              <TD>
                <div className="font-medium text-slate-900">{shortName(r.name)}</div>
                {r.sub && <div className="text-[11px] text-slate-400">{r.sub}</div>}
              </TD>
              {r.cells.map((c, i) => (
                <TD key={i} numeric>
                  {c}
                </TD>
              ))}
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

/**
 * Release 0.1.0 (S2): the bills passed under the supervisor's allowance in the period (analytics' `passedUnderAllowance`),
 * counted apart from the credit overrides (D-C6), and the credit they took. `onOpen` lists the allowances, for those who may.
 */
export function AllowancePassedBlock({ figure, onOpen, missing }: { figure: { count: number; value: number }; onOpen?: () => void; missing?: string | null }) {
  return (
    <ExceptionBlock missing={missing} title="Bills passed under an allowance" icon={<HandCoins className="h-4 w-4" />} onClick={onOpen}>
      <div className="font-display text-2xl font-semibold tabular-nums">{figure.count.toLocaleString('en-IN')}</div>
      <div className="text-xs text-slate-500">
        {formatINR(figure.value)} of credit passed without a new approval
      </div>
    </ExceptionBlock>
  );
}

function ExceptionBlock({ title, icon, children, onClick, missing }: { title: string; icon: ReactNode; children: ReactNode; onClick?: () => void; missing?: string | null }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
        <span className="flex items-center gap-1.5">
          <span className="text-slate-400">{icon}</span> {title}
        </span>
        {onClick && <DrillLink onClick={onClick}>List<span className="sr-only">: {title}</span></DrillLink>}
      </div>
      {missing ? <p className="text-xs text-amber-900">{missing}</p> : children}
    </div>
  );
}

/** How many rows of "Push these" the card shows; the service sends its own first rows and the count of all of them. */
const PUSH_ROWS = 8;
/** The neutral link of the card (contract S3 7.7: analytics returns no link). */
export const NEAR_EXPIRY_LINK = '/near-expiry?stage=NEAR_EXPIRY';

/**
 * "Push these" (S3 A8): unexpired batches with free stock within the near-expiry window, soonest first, with how many there
 * are in all. The value at batch cost shows only when the answer carries it (pricing:cost_view: the service decides). The link
 * is the neutral `/near-expiry?stage=NEAR_EXPIRY`, which opens billing's or the godown's list by the person's permissions
 * (desks/nearExpiryRoute.ts); it shows only when one of them is theirs.
 */
export function PushTheseCard({ push, note }: { push: PushTheseView; note?: string }) {
  const navigate = useNavigate();
  const held = useSession((s) => s.permissions);
  const listed = nearExpiryTarget(held, 'NEAR_EXPIRY') !== null;
  const rows = push.rows.slice(0, PUSH_ROWS);
  const left = push.total - rows.length;
  return (
    <Card
      title={push.total === 0 ? 'Push these · nothing near expiry' : `Push these · ${countOf(push.total, 'batch', 'batches')} within ${countOf(push.nearExpiryDays, 'day')}`}
      action={listed ? <DrillLink onClick={() => navigate(NEAR_EXPIRY_LINK)}>Near-expiry list</DrillLink> : undefined}
    >
      {push.total === 0 ? (
        <p className="text-sm text-slate-500">No batch with free stock expires within {countOf(push.nearExpiryDays, 'day')}. {note}</p>
      ) : (
        <>
          {push.value != null && (
            <p className="mb-2 text-sm text-slate-700">
              Worth <b className="tabular-nums text-amber-800">{formatINR(push.value)}</b> at batch cost.
            </p>
          )}
          <ul className="divide-y divide-slate-100">
            {rows.map((b) => (
              <li key={b.batchId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-xs">
                <span className="min-w-0 break-words text-slate-800">
                  <span className="font-medium">{b.itemName}</span> <span className="font-mono text-slate-500">{batchLabel(b)}</span> · {b.godownName}
                </span>
                <span className="ml-auto whitespace-nowrap tabular-nums text-slate-700">
                  <Badge tone={b.daysLeft <= 1 ? 'rose' : 'amber'}>{b.daysLeft === 1 ? 'Last day' : `${b.daysLeft} days`}</Badge> {formatQty(b.qtyFree, b.precision)} {b.uom} free
                  {b.value != null && <span className="text-slate-600"> · {formatINR(b.value)}</span>}
                </span>
              </li>
            ))}
          </ul>
          {left > 0 && <p className="mt-2 text-xs text-slate-600">{countOf(left, 'more batch', 'more batches')} in the near-expiry list.</p>}
        </>
      )}
    </Card>
  );
}
