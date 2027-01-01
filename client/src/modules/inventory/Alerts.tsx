// Godown alerts (phone): batches near expiry, on their last day or expired, and items at or below their reorder level.
// - Near expiry (release 0.1.0, A8): GET /inventory/near-expiry, soonest first, by cursor with no total and no
//   cost (inventory:stock_read, order:create or inventory:pick_verify), its filters in the address bar so a stock note's link
//   opens on its stage and a view survives a refresh and Back: `/inventory/alerts?stage=NEAR_EXPIRY|LAST_DAY|EXPIRED&godown=<id>&item=<id>`
//   (domain/nearExpiry.ts, shared with billing's list). The neutral `/near-expiry?stage=` link resolves here for the godown
//   (desks/nearExpiryRoute.ts).
// - Reorder level: GET /inventory/alerts?type=LOW_STOCK, by cursor with page 1's total, for the open godown.
// Tapping a batch opens the damage logger pre-filled with that batch and the EXPIRED category, for whoever may log damage.
// One list at a time (`?list=low` is the reorder list), so the stage choice stands only over the batches it chooses.
// Touch: every control is a 48 px target (the godown desk). Keys: Tab through the choices and the cards; [ ] PageUp PageDown turn the page.
import { CalendarX2, ChevronRight, PackageMinus, TrendingDown, Truck, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, EmptyState, ResultsRegion, Segmented, cx, type Tone } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useGodownNearExpiry, useLowStockPage } from '../../hooks/useGodownPages';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useOpenGodown } from '../../hooks/useOpenGodown';
import { formatQty, countText } from '../../lib/format';
import { formatBusinessDate } from '../../lib/time';
import { shortGodown } from '../../lib/godown';
import type { NearExpiryRowView } from '../../api/inventoryViews';
import { daysLeftWords } from '../../domain/batchChoice';
import { batchLabel } from '../../domain/inventory';
import { EXPIRY_STAGES, nearExpiryFiltersOf, STAGE_LABEL, withNearExpiryFilter, type ExpiryStage } from '../../domain/nearExpiry';
import { CARDS, GodownPage, ListTabs, PageBar } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';


const STAGE_TONE: Record<ExpiryStage, Tone> = { NEAR_EXPIRY: 'amber', LAST_DAY: 'rose', EXPIRED: 'rose' };
const ALL = 'ALL';

/** What the chosen stage shows, in one line under the choices (the day limits are the service's: near-expiry.ts stageOf). */
export function stageHelp(stage: ExpiryStage | null, windowDays?: number) {
  if (stage === 'NEAR_EXPIRY') return windowDays ? `Expires in 2 to ${windowDays} days: sell these first.` : 'Expires soon: sell these first.';
  if (stage === 'LAST_DAY') return 'Expires tomorrow: today is the last day to sell.';
  if (stage === 'EXPIRED') return 'Past its date: take it off the shelf, it cannot be sold.';
  return windowDays ? `Every batch already expired or expiring within ${windowDays} days.` : 'Every batch expired or expiring soon.';
}

/** Ten cards a page on the phone. */
const PAGE = 10;

export default function Alerts() {
  const actor = useActor();
  // An alert opens the damage logger: only for those who may log damage (POST /inventory/damage-log)
  const canQuarantine = actor.can(DESK_ACCESS.damageLog);
  const { open, godown, change } = useOpenGodown();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => nearExpiryFiltersOf(params), [params]);
  // A stock message's link names its godown: work there, once (left in the address it would undo the next switch). Not before
  // the godowns are read, or the link would be dropped
  const linked = godown ? filters.godownId : undefined;
  useEffect(() => {
    if (!linked) return;
    setParams((p) => withNearExpiryFilter(p, 'godown', null), { replace: true });
    if (linked !== open) void change(linked);
  }, [linked, open, change, setParams]);
  const stage = filters.stages?.length === 1 ? filters.stages[0] : null;
  const setFilter = (key: 'stage' | 'item', value: string | null) => setParams((p) => withNearExpiryFilter(p, key, value), { replace: true });
  const expiryPages = useKeysetPages(JSON.stringify(filters), PAGE);
  const expiryQ = useGodownNearExpiry({ stages: filters.stages ?? [], itemId: filters.itemId }, expiryPages.cursor, expiryPages.pageSize);
  useLearnNext(expiryPages, expiryQ.data, !expiryQ.isPlaceholderData);
  const lowPages = useKeysetPages('low', PAGE);
  const lowQ = useLowStockPage({ cursor: lowPages.cursor, limit: lowPages.pageSize });
  useLearnNext(lowPages, lowQ.data, !lowQ.isPlaceholderData);
  const expiryProblem = readProblem(expiryQ);
  const lowProblem = readProblem(lowQ);
  const expiring = expiryQ.data?.rows ?? [];
  const lowStock = lowQ.data?.rows ?? [];
  const lowTotal = lowPages.total ?? lowQ.data?.total ?? null;
  const lowCount = lowTotal === null ? null : countText(lowTotal, lowTotal >= 1000);
  const nearExpiryDays = expiryQ.data?.nearExpiryDays ?? lowQ.data?.nearExpiryDays;
  const where = godown ? shortGodown(godown.name) : null;
  const itemName = filters.itemId ? (expiring.find((r) => r.itemId === filters.itemId)?.itemName ?? 'One item') : null;
  const low = params.get('list') === 'low';
  const showList = (v: 'expiry' | 'low') =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v === 'low') next.set('list', 'low');
      else next.delete('list');
      return next;
    }, { replace: true });

  const quarantine = (a: NearExpiryRowView) => {
    // The item and godown come too: the logger reads that item's batches there, not every batch of the book
    const q = new URLSearchParams({ batch: a.batchId, item: a.itemId, godown: a.godownId, category: 'EXPIRED' });
    if (a.daysLeft <= 0 && a.qtyFree > 0) q.set('qty', String(a.qtyFree));
    navigate(`/inventory/damaged?${q}`);
  };

  const expiryCard = (a: NearExpiryRowView) => {
    const tone = a.stage ? STAGE_TONE[a.stage] : 'slate';
    const red = a.daysLeft <= 1;
    const body = (
      <>
        <span className={cx('absolute inset-y-0 left-0 w-1', red ? 'bg-rose-500' : 'bg-amber-400')} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={tone}>{daysLeftWords(a.daysLeft)}</Badge>
            <span className="font-mono text-xs font-semibold text-slate-600">{batchLabel(a)}</span>
            {a.binCode && <span className="font-mono text-xs text-slate-500">{a.binCode}</span>}
          </div>
          <div className="mt-1 text-base font-semibold leading-snug text-slate-900">{a.itemName}</div>
          <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
            Exp {formatBusinessDate(a.expiryDate)} · free <b className="text-slate-800">{formatQty(a.qtyFree, a.precision)} {a.uom}</b>
          </div>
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
    <GodownPage title="Stock alerts">
        <ResultsRegion>
          <ListTabs<'expiry' | 'low'>
            label="Alerts shown"
            value={low ? 'low' : 'expiry'}
            onChange={showList}
            tabs={[
              { value: 'expiry', label: 'Expiry dates' },
              { value: 'low', label: 'Running low', count: lowCount === '0' ? null : lowCount },
            ]}
            help={low ? `Items at or below their reorder level in ${where ?? 'this godown'}, counting only stock free to sell.` : stageHelp(stage, nearExpiryDays)}
          />
          {!low && (
              <section aria-label="Batches by expiry date">
                {/* One stage at a time ("All" takes the filter off); the address may name several, from a link */}
                <div className="mb-3">
                  <Segmented<ExpiryStage | 'ALL'>
                    size="lg"
                    ariaLabel="Batches to show"
                    value={stage ?? ALL}
                    onChange={(v) => setFilter('stage', v === ALL ? null : v)}
                    options={[{ value: ALL, label: 'All' }, ...EXPIRY_STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))]}
                  />
                  {itemName && (
                    <button
                      type="button"
                      onClick={() => setFilter('item', null)}
                      className="mt-2 inline-flex min-h-[48px] max-w-full items-center gap-1.5 rounded-full bg-brand-50 px-4 text-left text-sm font-semibold text-brand-800 ring-1 ring-inset ring-brand-200"
                    >
                      Only {itemName} <X className="h-4 w-4 shrink-0" aria-hidden /> <span className="sr-only">Show every item</span>
                    </button>
                  )}
                </div>
                {expiryProblem === 'loading' ? (
                  <PhoneCardsSkeleton cards={2} label="Loading batches near expiry…" />
                ) : expiryProblem === 'offline' || expiryProblem === 'failed' ? (
                  <PhoneReadProblem problem={expiryProblem} query={expiryQ} what="the batches near expiry" />
                ) : expiring.length === 0 ? (
                  <EmptyState icon={<CalendarX2 className="h-7 w-7" />} title={`No batch ${itemName ? `of ${itemName} ` : ''}is ${stageWords}`} />
                ) : (
                  <div className="relative">
                    <PageLoadingIndicator active={expiryQ.isFetching && !expiryQ.isLoading} />
                    <ul className={CARDS}>
                      {expiring.map((a) => (
                        <li key={a.batchId}>{expiryCard(a)}</li>
                      ))}
                    </ul>
                    <PageBar {...expiryPages.bar(expiryQ.data, expiryQ.isFetching && !expiryQ.isLoading)} noun="batches" />
                  </div>
                )}
              </section>
          )}
          {low && (
              <section aria-label="Items running low">
                {lowProblem === 'loading' ? (
                  <PhoneCardsSkeleton cards={2} label="Loading items under their level…" />
                ) : lowProblem === 'offline' || lowProblem === 'failed' ? (
                  <PhoneReadProblem problem={lowProblem} query={lowQ} what="the items under their reorder level" />
                ) : !lowQ.data ? (
                  <p className="card px-4 py-3 text-sm text-slate-600">The reorder list opens with the stock-reading permission.</p>
                ) : lowStock.length === 0 ? (
                  <EmptyState icon={<TrendingDown className="h-7 w-7" />} title="Nothing is running low" hint="An item shows here once its free stock falls to its reorder level. An item without a level never does." />
                ) : (
                  <div className="relative">
                    <PageLoadingIndicator active={lowQ.isFetching && !lowQ.isLoading} />
                    <ul className={CARDS}>
                      {lowStock.map((l) => {
                        const pct = Math.min(100, (l.available / (l.reorderLevel || 1)) * 100);
                        return (
                          <li key={l.itemId} className="card tint-alert p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-base font-semibold leading-snug text-slate-900">{l.name}</div>
                                <div className="font-mono text-xs text-slate-600">{l.sku}</div>
                              </div>
                              <Badge tone={l.available <= 0 ? 'rose' : 'amber'} className="shrink-0 whitespace-nowrap">{l.shortfall > 0 ? `Short ${formatQty(l.shortfall, l.precision)} ${l.uom}` : 'At reorder level'}</Badge>
                            </div>
                            <div className="mt-3 flex items-baseline justify-between text-sm tabular-nums">
                              <span className="text-slate-600">Free to sell</span>
                              <span>
                                <b className="text-lg text-slate-900">{formatQty(l.available, l.precision)}</b> <span className="text-slate-600">/ {formatQty(l.reorderLevel, l.precision)} {l.uom}</span>
                              </span>
                            </div>
                            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100">
                              <div className={cx('h-full rounded-full', l.available <= 0 ? 'bg-rose-500' : 'bg-amber-400')} style={{ width: `${pct}%` }} />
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
                    <PageBar {...lowPages.bar(lowQ.data, lowQ.isFetching && !lowQ.isLoading)} noun="items under their level" />
                  </div>
                )}
              </section>
          )}
        </ResultsRegion>
    </GodownPage>
  );
}
