// Godown alerts (phone): batches near or past expiry and items at or below their reorder level.
// The same answer the MD dashboard reads (GET /inventory/alerts), one page of each list at a time from the server, for
// one godown or every active one. Tapping a batch opens the damage logger pre-filled with that batch and the EXPIRED
// category, for whoever may log damage.
import { BellRing, CalendarX2, ChevronRight, PackageMinus, TrendingDown, Truck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, EmptyState, Pagination, ResultsRegion, Segmented, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useGodowns } from '../../hooks/useApi';
import { useAlertsPage } from '../../hooks/useGodownPages';
import { usePageState } from '../../hooks/usePager';
import { formatDate, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import type { ExpiryAlertRow } from '../../api/inventoryViews';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

function daysText(a: Pick<ExpiryAlertRow, 'daysLeft' | 'expired'>) {
  const d = Math.abs(a.daysLeft);
  const days = `${d} day${d === 1 ? '' : 's'}`;
  if (a.expired) return d === 0 ? 'Expired today' : `Expired ${days} ago`;
  return d === 0 ? 'Expires today' : `${days} left`;
}

const ALL = 'ALL';

export default function Alerts() {
  const actor = useActor();
  // An alert opens the damage logger: only for those who may log damage (POST /inventory/damage-log)
  const canQuarantine = actor.can(DESK_ACCESS.damageLog);
  const { data: allGodowns = [] } = useGodowns();
  const godowns = allGodowns.filter((g) => g.active !== false);
  const navigate = useNavigate();
  const [godown, setGodown] = useState<string>(ALL);
  const godownId = godown === ALL ? undefined : godown;
  // Each list is paged on the server, 10 cards a page, back to page 1 for another godown; its count is the server's total
  const expiryPage = usePageState(godown, 10);
  const lowPage = usePageState(godown, 10);
  const expiryQ = useAlertsPage({ type: 'NEAR_EXPIRY', page: expiryPage.page, limit: expiryPage.pageSize, godownId });
  const lowQ = useAlertsPage({ type: 'LOW_STOCK', page: lowPage.page, limit: lowPage.pageSize, godownId });
  const expiryProblem = readProblem(expiryQ);
  const lowProblem = readProblem(lowQ);
  const expiring = expiryQ.data?.expiring ?? [];
  const lowStock = lowQ.data?.lowStock ?? [];
  const expiryTotal = expiryQ.data?.total ?? 0;
  const lowTotal = lowQ.data?.total ?? 0;
  const nearExpiryDays = expiryQ.data?.nearExpiryDays ?? lowQ.data?.nearExpiryDays;
  const counted = !!expiryQ.data && !!lowQ.data;
  const where = godownId ? shortGodown(godowns.find((g) => g.id === godownId)?.name ?? '') : null;
  const allLabel = godowns.length === 2 ? 'Both godowns' : 'All godowns';

  // Expired batches come first (first expiry first): page 1 counts them exactly unless the whole page is expired and more follow
  const expiredOnPage = expiring.filter((a) => a.expired).length;
  const expiredBadge =
    expiryPage.page === 1 && expiredOnPage > 0 ? `${expiredOnPage}${expiredOnPage === expiring.length && expiryTotal > expiring.length ? '+' : ''} expired` : null;

  const quarantine = (a: ExpiryAlertRow) => {
    const q = new URLSearchParams({ batch: a.batchId, category: 'EXPIRED' });
    if (a.expired && a.available > 0) q.set('qty', String(a.available));
    navigate(`/inventory/damaged?${q}`);
  };

  const header = (
    <MobileHeader
      subtitle="Godown · alerts"
      title="Stock alerts"
      right={
        <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
          <div className="font-display text-2xl font-semibold leading-none">{counted ? (expiryTotal + lowTotal).toLocaleString('en-IN') : '–'}</div>
          <div className="text-[11px] uppercase tracking-wider text-white/70">open</div>
        </div>
      }
    />
  );

  if (expiryProblem === 'loading' && lowProblem === 'loading') {
    return (
      <>
        {header}
        <MobileSheet wide>
          <PhoneCardsSkeleton cards={4} label="Loading stock alerts…" />
        </MobileSheet>
      </>
    );
  }

  const expiryCard = (a: ExpiryAlertRow) => {
    const body = (
      <>
        <span className={cx('absolute inset-y-0 left-0 w-1', a.expired ? 'bg-rose-500' : 'bg-amber-400')} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={a.expired ? 'rose' : 'amber'}>{daysText(a)}</Badge>
            <span className="font-mono text-xs font-semibold text-slate-600">{a.batchNumber}</span>
            <span className="text-xs font-medium text-slate-600">{shortGodown(a.godown)}</span>
          </div>
          <div className="mt-1 text-base font-semibold leading-snug text-slate-900">{a.name}</div>
          <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
            Exp {formatDate(a.expiryDate)} · on shelf <b className="text-slate-800">{formatQty(a.onShelf, a.precision)} {a.uom}</b>
            {a.reserved > 0 && <> · {formatQty(a.reserved, a.precision)} reserved</>}
            {/* The value at cost only when the answer carried it (pricing:cost_view): never a ₹0.00 for the godown */}
            {a.valueAtCost !== null && <> · {formatINR(a.valueAtCost)} at cost</>}
          </div>
          {a.reserved > 0 && <div className="mt-1 text-xs font-medium text-amber-700">Reserved for orders: tell billing before you pick from this batch.</div>}
        </div>
      </>
    );
    const shell = cx('card tint-alert relative flex min-h-[96px] w-full items-center gap-3 overflow-hidden p-4 text-left', a.expired && 'ring-1 ring-rose-200');
    return canQuarantine ? (
      <button type="button" onClick={() => quarantine(a)} className={cx(shell, 'transition active:scale-[0.99]')}>
        {body}
        <span className="flex shrink-0 flex-col items-center gap-0.5 text-[11px] font-semibold text-rose-600">
          <PackageMinus className="h-6 w-6" />
          Quarantine
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
      </button>
    ) : (
      <div className={shell}>{body}</div>
    );
  };

  return (
    <>
      {header}
      <MobileSheet wide>
        {godowns.length > 1 && (
          <div className="mb-3 flex justify-center rounded-2xl bg-white p-2 shadow-card">
            <Segmented<string>
              size="lg"
              ariaLabel="Godown"
              value={godown}
              onChange={setGodown}
              options={[{ value: ALL, label: allLabel }, ...godowns.map((g) => ({ value: g.id, label: shortGodown(g.name) }))]}
            />
          </div>
        )}

        {/* The lists keep their place while another godown is chosen: the godown switch never moves */}
        <ResultsRegion>
          {counted && expiryTotal + lowTotal === 0 ? (
            <EmptyState
              icon={<BellRing className="h-7 w-7" />}
              title="No alerts"
              hint={`Nothing ${where ? `in ${where} ` : ''}is below its reorder level and no batch is close to expiry.`}
            />
          ) : (
            <div className="space-y-5">
              <section>
                <h2 className="mb-2 flex flex-wrap items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                  <CalendarX2 className="h-4 w-4 text-rose-500" /> {nearExpiryDays != null ? `Expiring within ${nearExpiryDays} days` : 'Near expiry'}
                  {expiryQ.data && <span className="text-slate-600">· {expiryTotal.toLocaleString('en-IN')}</span>}
                  {expiredBadge && <Badge tone="rose">{expiredBadge}</Badge>}
                </h2>
                {expiryProblem === 'loading' ? (
                  <PhoneCardsSkeleton cards={2} label="Loading batches near expiry…" />
                ) : expiryProblem === 'offline' || expiryProblem === 'failed' ? (
                  <PhoneReadProblem problem={expiryProblem} query={expiryQ} what="the batches near expiry" />
                ) : expiring.length === 0 ? (
                  <p className="card px-4 py-3 text-sm text-slate-600">
                    No batch {where ? `in ${where} ` : ''}expires within {nearExpiryDays} days.
                  </p>
                ) : (
                  <div className="relative">
                    <PageLoadingIndicator active={expiryQ.isFetching && !expiryQ.isLoading} />
                    <ul className="space-y-3">
                      {expiring.map((a) => (
                        <li key={a.batchId}>{expiryCard(a)}</li>
                      ))}
                    </ul>
                    <Pagination
                      page={expiryPage.page}
                      pageSize={expiryPage.pageSize}
                      total={expiryTotal}
                      onPageChange={expiryPage.setPage}
                      onPageSizeChange={expiryPage.setPageSize}
                      loading={expiryQ.isFetching && !expiryQ.isLoading}
                      noun="batches near expiry"
                      keyboard={false}
                    />
                  </div>
                )}
              </section>

              <section>
                <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                  <TrendingDown className="h-4 w-4 text-amber-500" /> At or below reorder level
                  {lowQ.data && <span className="text-slate-600">· {lowTotal.toLocaleString('en-IN')}</span>}
                </h2>
                {lowProblem === 'loading' ? (
                  <PhoneCardsSkeleton cards={2} label="Loading items under their level…" />
                ) : lowProblem === 'offline' || lowProblem === 'failed' ? (
                  <PhoneReadProblem problem={lowProblem} query={lowQ} what="the items under their reorder level" />
                ) : lowStock.length === 0 ? (
                  <p className="card px-4 py-3 text-sm text-slate-600">Every item {where ? `in ${where} ` : ''}is above its reorder level.</p>
                ) : (
                  <div className="relative">
                    <PageLoadingIndicator active={lowQ.isFetching && !lowQ.isLoading} />
                    <ul className="space-y-3">
                      {lowStock.map((l) => {
                        const pct = Math.min(100, (l.available / (l.reorderLevel || 1)) * 100);
                        return (
                          <li key={l.itemId} className="card tint-alert p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-base font-semibold leading-snug text-slate-900">{l.name}</div>
                                <div className="font-mono text-xs text-slate-600">{l.sku}</div>
                              </div>
                              <Badge tone={l.available <= 0 ? 'rose' : 'amber'}>{l.shortfall > 0 ? `Short ${formatQty(l.shortfall, l.precision)} ${l.uom}` : 'At reorder level'}</Badge>
                            </div>
                            <div className="mt-3 flex items-baseline justify-between text-sm tabular-nums">
                              <span className="text-slate-600">{where ? `Available in ${where}` : 'Available, every godown'}</span>
                              <span>
                                <b className="text-lg text-slate-900">{formatQty(l.available, l.precision)}</b> <span className="text-slate-600">/ {formatQty(l.reorderLevel, l.precision)} {l.uom}</span>
                              </span>
                            </div>
                            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100">
                              <div className={cx('h-full rounded-full', l.available <= 0 ? 'bg-rose-500' : 'bg-amber-400')} style={{ width: `${pct}%` }} />
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-2">
                              {l.byGodown.map((g) => (
                                <div
                                  key={g.godownId}
                                  className={cx('rounded-xl px-3 py-2 ring-1 ring-inset', godown === g.godownId ? 'bg-brand-50 ring-brand-200' : 'bg-slate-50 ring-slate-200')}
                                >
                                  <div className="text-xs text-slate-600">{shortGodown(g.godown)}</div>
                                  <div className={cx('text-base font-semibold tabular-nums', g.available <= 0 ? 'text-rose-600' : 'text-slate-900')}>
                                    {formatQty(g.available, l.precision)} {l.uom}
                                  </div>
                                </div>
                              ))}
                            </div>
                            {l.onOrder > 0 && (
                              <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-sky-800">
                                <Truck className="h-4 w-4" /> On order: {formatQty(l.onOrder, l.precision)} {l.uom} pending on sent purchase orders
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <Pagination
                      page={lowPage.page}
                      pageSize={lowPage.pageSize}
                      total={lowTotal}
                      onPageChange={lowPage.setPage}
                      onPageSizeChange={lowPage.setPageSize}
                      loading={lowQ.isFetching && !lowQ.isLoading}
                      noun="items under their level"
                    />
                  </div>
                )}
                <p className="mt-2 px-1 text-xs text-slate-600">
                  Reorder levels count stock still free to sell: physical − reserved − quarantined, {where ? `in ${where}` : 'across every active godown'}.
                </p>
              </section>
            </div>
          )}
        </ResultsRegion>
      </MobileSheet>
    </>
  );
}
