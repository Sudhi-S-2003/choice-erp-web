// Godown alerts (phone): batches near expiry, on their last day or expired, and items at or below their reorder level.
// - Near expiry (release 0.1.0, A8): GET /inventory/near-expiry, soonest first, a keyset page at a time with no total and no
//   cost (inventory:stock_read, order:create or inventory:pick_verify), its filters in the address bar so a stock note's link
//   opens on its stage and a view survives a refresh and Back: `/inventory/alerts?stage=NEAR_EXPIRY|LAST_DAY|EXPIRED&godown=<id>&item=<id>`
//   (domain/nearExpiry.ts, shared with billing's list). The neutral `/near-expiry?stage=` link resolves here for the godown
//   (desks/nearExpiryRoute.ts).
// - Reorder level: GET /inventory/alerts?type=LOW_STOCK, offset pages with the server's total, for the godown chosen.
// Tapping a batch opens the damage logger pre-filled with that batch and the EXPIRED category, for whoever may log damage.
// Touch: every control is a 48 px target (the godown desk). Keys: Tab through the stage choices, the godown picker and the cards;
// [ ] PageUp PageDown turn the reorder list's page.
import { BellRing, CalendarX2, ChevronRight, PackageMinus, TrendingDown, Truck, X } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, HeroStat, EmptyState, Pagination, ResultsRegion, Segmented, Select, cx, type Tone } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useGodowns } from '../../hooks/useApi';
import { useAlertsPage, useGodownNearExpiry } from '../../hooks/useGodownPages';
import { keysetBar, useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { usePageState } from '../../hooks/usePager';
import { formatQty, countText } from '../../lib/format';
import { formatBusinessDate } from '../../lib/time';
import { shortGodown } from '../../lib/godown';
import type { NearExpiryRowView } from '../../api/inventoryViews';
import { batchLabel } from '../../domain/inventory';
import { EXPIRY_STAGES, nearExpiryFiltersOf, STAGE_LABEL, withNearExpiryFilter, type ExpiryStage } from '../../domain/nearExpiry';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

/** "3 days left", "Last day: expires tomorrow", "Expired 2 days ago": a batch's days in words (expired from its expiry day). */
export function daysText(daysLeft: number) {
  const d = Math.abs(daysLeft);
  const days = `${d} day${d === 1 ? '' : 's'}`;
  if (daysLeft <= 0) return d === 0 ? 'Expired today' : `Expired ${days} ago`;
  return daysLeft === 1 ? 'Last day: expires tomorrow' : `${days} left`;
}

const STAGE_TONE: Record<ExpiryStage, Tone> = { NEAR_EXPIRY: 'amber', LAST_DAY: 'rose', EXPIRED: 'rose' };
const ALL = 'ALL';
/** Ten cards a page on the phone. */
const PAGE = 10;

export default function Alerts() {
  const actor = useActor();
  // An alert opens the damage logger: only for those who may log damage (POST /inventory/damage-log)
  const canQuarantine = actor.can(DESK_ACCESS.damageLog);
  const { data: allGodowns = [] } = useGodowns();
  const godowns = useMemo(() => allGodowns.filter((g) => g.active !== false), [allGodowns]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => nearExpiryFiltersOf(params), [params]);
  const godownId = filters.godownId;
  const stage = filters.stages?.length === 1 ? filters.stages[0] : null;
  const setFilter = (key: 'stage' | 'godown' | 'item', value: string | null) => setParams((p) => withNearExpiryFilter(p, key, value), { replace: true });
  // The near-expiry list by keyset (no total); the reorder list by page with the server's total; back to page 1 on a change
  const filterKey = JSON.stringify(filters);
  const expiryPages = useKeysetPages(filterKey, PAGE);
  const expiryQ = useGodownNearExpiry({ stages: filters.stages ?? [], godownId, itemId: filters.itemId }, expiryPages.cursor, expiryPages.pageSize);
  useLearnNext(expiryPages, expiryQ.data, !expiryQ.isPlaceholderData);
  const lowPage = usePageState(godownId ?? ALL, PAGE);
  const lowQ = useAlertsPage({ type: 'LOW_STOCK', page: lowPage.page, limit: lowPage.pageSize, godownId });
  const expiryProblem = readProblem(expiryQ);
  const lowProblem = readProblem(lowQ);
  const expiring = expiryQ.data?.rows ?? [];
  const lowStock = lowQ.data?.lowStock ?? [];
  const lowTotal = lowQ.data?.total ?? 0;
  const nearExpiryDays = expiryQ.data?.nearExpiryDays ?? lowQ.data?.nearExpiryDays;
  const where = godownId ? shortGodown(godowns.find((g) => g.id === godownId)?.name ?? '') : null;
  const allLabel = godowns.length === 2 ? 'Both godowns' : 'All godowns';
  const godownOptions = useMemo(() => [{ value: '', label: allLabel }, ...godowns.map((g) => ({ value: g.id, label: shortGodown(g.name) }))], [godowns, allLabel]);
  const itemName = filters.itemId ? (expiring.find((r) => r.itemId === filters.itemId)?.itemName ?? 'One item') : null;
  const bar = keysetBar(expiryPages.page, expiryPages.pageSize, expiring.length, expiryQ.data?.nextCursor);
  const nothing = !!expiryQ.data && !!lowQ.data && expiring.length === 0 && expiryPages.page === 1 && lowTotal === 0 && !filters.stages && !filters.itemId;

  const quarantine = (a: NearExpiryRowView) => {
    // The item and godown come too: the logger reads that item's batches there, not every batch of the book
    const q = new URLSearchParams({ batch: a.batchId, item: a.itemId, godown: a.godownId, category: 'EXPIRED' });
    if (a.daysLeft <= 0 && a.qtyFree > 0) q.set('qty', String(a.qtyFree));
    navigate(`/inventory/damaged?${q}`);
  };

  const header = (
    <MobileHeader
      subtitle="Godown · alerts"
      title="Stock alerts"
      right={
        <HeroStat label="to reorder" value={lowQ.data ? countText(lowTotal, lowQ.data?.capped) : '–'} />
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

  const expiryCard = (a: NearExpiryRowView) => {
    const tone = a.stage ? STAGE_TONE[a.stage] : 'slate';
    const red = a.daysLeft <= 1;
    const body = (
      <>
        <span className={cx('absolute inset-y-0 left-0 w-1', red ? 'bg-rose-500' : 'bg-amber-400')} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={tone}>{daysText(a.daysLeft)}</Badge>
            <span className="font-mono text-xs font-semibold text-slate-600">{batchLabel(a)}</span>
            <span className="text-xs font-medium text-slate-600">{shortGodown(a.godownName)}</span>
            {a.binCode && <span className="font-mono text-xs text-slate-500">{a.binCode}</span>}
          </div>
          <div className="mt-1 text-base font-semibold leading-snug text-slate-900">{a.itemName}</div>
          <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
            Exp {formatBusinessDate(a.expiryDate)} · free <b className="text-slate-800">{formatQty(a.qtyFree, a.precision)} {a.uom}</b>
          </div>
          {a.daysLeft <= 0 && <div className="mt-1 text-xs font-medium text-rose-700">Expired: take it off the shelf. It can no longer be sold.</div>}
        </div>
      </>
    );
    const shell = cx('card tint-alert relative flex min-h-[96px] w-full items-center gap-3 overflow-hidden p-4 text-left', red && 'ring-1 ring-rose-200');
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

  const stageWords = stage === 'EXPIRED' ? 'expired with free stock' : stage === 'LAST_DAY' ? 'on their last day' : stage === 'NEAR_EXPIRY' ? `expiring within ${nearExpiryDays ?? 'the window of'} days` : 'near expiry or expired';

  return (
    <>
      {header}
      <MobileSheet wide>
        <div className="mb-3 space-y-2 rounded-2xl bg-white p-2 shadow-card">
          {/* One stage at a time on the phone ("All" takes the filter off); the address may name several, from a link */}
          <div className="flex justify-center overflow-x-auto">
            <Segmented<ExpiryStage | 'ALL'>
              size="lg"
              ariaLabel="Expiry stage"
              value={stage ?? ALL}
              onChange={(v) => setFilter('stage', v === ALL ? null : v)}
              options={[{ value: ALL, label: 'All' }, ...EXPIRY_STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))]}
            />
          </div>
          {/* The godown as one large picker (29 Nov 2026: a switch listing every godown before, which outgrew the phone as
              godowns were added); "All godowns" until one is chosen, as before */}
          {godowns.length > 1 && <Select large ariaLabel="Godown" className="font-semibold" value={godownId ?? ''} onChange={(v) => setFilter('godown', v || null)} options={godownOptions} />}
          {itemName && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setFilter('item', null)}
                className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-brand-50 px-4 text-sm font-semibold text-brand-800 ring-1 ring-inset ring-brand-200"
              >
                Only {itemName} <X className="h-4 w-4" aria-hidden /> <span className="sr-only">Show every item</span>
              </button>
            </div>
          )}
        </div>

        {/* The lists keep their place while another stage or godown is chosen: the choices never move */}
        <ResultsRegion>
          {nothing ? (
            <EmptyState
              icon={<BellRing className="h-7 w-7" />}
              title="No alerts"
              hint={`Nothing ${where ? `in ${where} ` : ''}is below its reorder level and no batch is close to expiry.`}
            />
          ) : (
            <div className="space-y-5">
              <section>
                <h2 className="mb-2 flex flex-wrap items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                  <CalendarX2 className="h-4 w-4 text-rose-500" /> {stage ? `${STAGE_LABEL[stage]}` : nearExpiryDays != null ? `Expiring within ${nearExpiryDays} days, and expired` : 'Near expiry'}
                </h2>
                {expiryProblem === 'loading' ? (
                  <PhoneCardsSkeleton cards={2} label="Loading batches near expiry…" />
                ) : expiryProblem === 'offline' || expiryProblem === 'failed' ? (
                  <PhoneReadProblem problem={expiryProblem} query={expiryQ} what="the batches near expiry" />
                ) : expiring.length === 0 ? (
                  <p className="card px-4 py-3 text-sm text-slate-600">
                    No batch {where ? `in ${where} ` : ''}
                    {itemName ? `of ${itemName} ` : ''}is {stageWords}.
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
                      page={expiryPages.page}
                      pageSize={expiryPages.pageSize}
                      total={bar.total}
                      more={bar.more}
                      onPageChange={expiryPages.setPage}
                      onPageSizeChange={expiryPages.setPageSize}
                      loading={expiryQ.isFetching && !expiryQ.isLoading}
                      noun="batches"
                      keyboard={false}
                    />
                  </div>
                )}
              </section>

              <section>
                <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                  <TrendingDown className="h-4 w-4 text-amber-500" /> At or below reorder level
                  {lowQ.data && <span className="text-slate-600">· {countText(lowTotal, lowQ.data?.capped)}</span>}
                </h2>
                {lowProblem === 'loading' ? (
                  <PhoneCardsSkeleton cards={2} label="Loading items under their level…" />
                ) : lowProblem === 'offline' || lowProblem === 'failed' ? (
                  <PhoneReadProblem problem={lowProblem} query={lowQ} what="the items under their reorder level" />
                ) : !lowQ.data ? (
                  <p className="card px-4 py-3 text-sm text-slate-600">The reorder list opens with the stock-reading permission.</p>
                ) : lowStock.length === 0 ? (
                  <p className="card px-4 py-3 text-sm text-slate-600">No item {where ? `in ${where} ` : ''}is at or below a reorder level. An item without a level never shows here.</p>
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
                                  className={cx('rounded-xl px-3 py-2 ring-1 ring-inset', godownId === g.godownId ? 'bg-brand-50 ring-brand-200' : 'bg-slate-50 ring-slate-200')}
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
                      more={lowQ.data?.capped}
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
