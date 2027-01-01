// Screen I.1: Live Warehouse Picking Queue (prd-requirements.md §3). C1: rechecks and re-picks of
// edited lines join the queue; picked orders can be sent back for a recheck from here.
import { CalendarClock, ChevronRight, ClipboardCheck, Clock, Hand, MapPin, RotateCcw, Store, Truck, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shortName, countOf } from '../../lib/format';
import { Badge, Button, EmptyState, PriorityBadge, ResultsRegion, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useGodowns, usePickingQueueCount } from '../../hooks/useApi';
import { usePickedPage, usePickingQueuePage } from '../../hooks/useGodownPages';
import { SearchBox } from '../../components/SearchFilterBar';
import { useOpenGodown } from '../../hooks/useOpenGodown';
import { SyncChip } from '../../components/Offline';
import { CARDS, GodownPage, ListTabs, PageBar } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { queued, useQueuedAction } from '../../store/outbox';
import type { OrderView } from '../../domain/views';
import { toast } from '../../store/toast';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { DateRangeField, isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range, text as textFilter } from '../../hooks/useListFilters';
import { useLeaveEmptyPage, useServerList } from '../../hooks/useServerList';
import { usableGodowns } from '../../lib/godown';
import { unitsSummary } from '../../lib/units';
import { askNote } from '../../store/noteDialog';

const NO_ORDERS: OrderView[] = [];

const waited = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `${hours} h ${mins % 60} min` : countOf(Math.floor(hours / 24), 'day');
};

/**
 * Picked orders not yet released (GET /inventory/picked, review P5): verified cards still waiting for their invoice,
 * newest pick first, a page at a time by cursor. The godown can still ask for a recheck. The
 * route asks the picking queue's own permission (inventory:pick_view), so the godown needs no order:read.
 */
function PickedOrderList() {
  const actor = useActor();
  const canRecheck = actor.can(DESK_ACCESS.orderRecheck);
  // The search and the days in the address (27 Nov 2026: lost on refresh and Back before); the godown's own large fields stay
  // 0.2.0 step 2a-2: by cursor with its own keys (?picked.cursor=, ?picked.size=); the route has one order (verified, newest first)
  const f = useServerList({ filters: { q: textFilter('pickedQ'), picked: range('pickedFrom', 'pickedTo') }, sorts: ['verifiedAt'] as const, sort: { by: 'verifiedAt', order: 'desc' }, prefix: 'picked', defaultSize: 10 });
  const search = f.values.q;
  // Ten to a page; the main queue's bar keeps the [ ] keys
  // The day each was verified (picked), asked of the server with the search
  const picked = f.values.picked;
  const pickedQ = usePickedPage({ cursor: f.query.cursor, limit: f.query.limit, search, from: picked.from, to: picked.to });
  const rows = pickedQ.data?.rows ?? [];
  const none = rows.length === 0 && !f.cursor;
  const problem = readProblem(pickedQ);
  // The order whose recheck is on its way: its button turns, the others only wait
  const [asking, setAsking] = useState<string | null>(null);
  const recheck = useQueuedAction((v: { id: string; orderNo: string; reason: string }) => queued('requestRecheck', [v.id, v.reason, actor.id], `Recheck ${v.orderNo}`, [`order:${v.id}`]));
  if (problem === 'loading') return <PhoneCardsSkeleton cards={3} label="Loading the picked orders…" />;
  if (problem === 'offline' || problem === 'failed') return <PhoneReadProblem problem={problem} query={pickedQ} what="the picked orders not yet released" />;
  const ask = async (o: OrderView) => {
    const reason = await askNote({ title: `Recheck ${o.orderNo}?`, message: 'It comes back to your queue to pick again.', label: 'Why does it need a recheck?', confirmLabel: 'Request recheck', tone: 'warning' });
    if (!reason) return;
    setAsking(o.id);
    // Sent: this toast; kept on the phone (offline): the outbox says it is saved and will sync
    recheck.mutate({ id: o.id, orderNo: o.orderNo, reason }, { onSuccess: () => toast.warning(`${o.orderNo} is back in your queue for a recheck.`) });
  };
  const searching = search.trim() !== '' || isRangeSet(picked);
  return (
    <section aria-label="Picked, not yet released">
      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchBox large className="relative lg:flex-1" label="Find a picked order by order number or customer" search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Order number or customer' }} />
        <DateRangeField label="Picked" placeholder="Picked any day" value={picked} onChange={(r) => f.set('picked', r)} max={businessToday()} large />
      </div>
      {/* The results keep their place while the search changes: the search box never moves */}
        <ResultsRegion>
          {none && (
            <div className="card">
              <FilteredEmpty compact filtered={searching} noun="picked orders" onClear={f.clear} empty={{ title: 'No picked order is waiting for release.' }} />
            </div>
          )}
          {!none && (
            <div className="relative">
              <ul className={CARDS}>
                {rows.map(({ order: o, verifiedAt, verifiedByName }) => (
                  <li key={o.id} className="card tint-order flex flex-wrap items-center gap-2 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-slate-600">{o.orderNo}</span>
                        <SyncChip refKey={`order:${o.id}`} />
                        {o.deliveryRequired ? (
                          <Badge tone="blue">Route delivery</Badge>
                        ) : (
                          <Badge tone="rose">
                            <Store className="h-3 w-3" /> Counter pickup
                          </Badge>
                        )}
                      </div>
                      <div className="break-words text-sm font-semibold leading-snug text-slate-900">{o.customer.name}</div>
                      {(verifiedAt || verifiedByName) && (
                        <div className="mt-0.5 text-xs text-slate-600">
                          Picked{verifiedAt ? ` ${formatInstant(verifiedAt)}` : ''}
                          {verifiedByName ? ` by ${shortName(verifiedByName)}` : ''}
                        </div>
                      )}
                    </div>
                    {canRecheck && (
                      <Button size="lg" variant="secondary" className="text-rose-700" onClick={() => ask(o)} busy={recheck.isPending && asking === o.id} busyLabel="Sending…">
                        <RotateCcw className="h-4 w-4" /> Recheck<span className="sr-only"> {o.orderNo}</span>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              <PageBar {...f.bar(pickedQ.data, pickedQ.isFetching)} noun="orders" />
            </div>
          )}
        </ResultsRegion>
    </section>
  );
}

/**
 * The page's lists, one at a time: what is to pick, only those sent back for a recheck (the service's `status`), those whose share here
 * is checked and another godown's is not (its `part`), and the picked ones not yet released.
 */
const SHOW = ['recheck', 'waiting', 'picked'] as const;
type Show = '' | (typeof SHOW)[number];
const HELP: Record<Show, string> = {
  '': 'In the order to pick: customers waiting at the counter, then urgent, then by the day wanted.',
  recheck: 'Sent back to check again. Each card says why.',
  waiting: 'Your part is picked. The order leaves once the other godown has picked its part.',
  picked: 'Picked and waiting to be released. You can still send one back for a recheck.',
};
const NONE: Record<Exclude<Show, 'picked'>, { title: string; description: string }> = {
  '': { title: 'All caught up', description: 'New orders from billing, and rechecks sent back by security, show here as soon as they come in.' },
  recheck: { title: 'No recheck is waiting', description: 'An order sent back to check again shows here.' },
  waiting: { title: 'No order waits for another godown', description: 'An order with goods in two godowns shows here once your part is picked.' },
};
const RECHECK_ONLY = ['RECHECK'] as const;
/** The cards that need attention first: counter pickups (a customer waits), and urgent route deliveries. */
const COUNTER = { deliveryRequired: false } as const;
const URGENT_ROUTE = { deliveryRequired: true, priority: ['URGENT'] } as const;

/** An order of several godowns: what is to pick in the open one, and whom it waits for elsewhere. */
function sharesText(o: OrderView, open: string | null) {
  return (o.shares ?? []).map((s) => `${s.name}: ${s.done ? 'checked' : s.godownId === open ? `${countOf(s.linesToPick, 'line')} to pick` : 'not checked yet'}`).join(' · ');
}

export default function PickingQueue() {
  const actor = useActor();
  const { user } = actor;
  const { open } = useOpenGodown();
  const { data: godowns = [] } = useGodowns();
  const several = usableGodowns(godowns).length > 1;
  const today = businessToday();
  // A page at a time by cursor, in the service's own order, with its search and the choice of cards in the address
  const f = useServerList({ filters: { q: textFilter('q'), show: oneOf(SHOW, 'show') }, sorts: ['priority'] as const, sort: { by: 'priority', order: 'asc' } });
  const search = f.values.q;
  const show: Show = f.values.show;
  const rechecks = show === 'recheck';
  const waiting = show === 'waiting';
  const searching = search.trim() !== '';
  const queueQ = usePickingQueuePage({ cursor: f.query.cursor, limit: f.query.limit, search, status: rechecks ? RECHECK_ONLY : undefined, part: waiting ? 'DONE' : undefined });
  const queue = queueQ.data?.rows ?? NO_ORDERS;
  const isLoading = queueQ.isLoading;
  const problem = readProblem(queueQ);
  // The header counts the whole queue, and "need attention first" the counter pickups and urgent deliveries in it: three
  // counts from the server (one row each), never the queue read whole
  const allQ = usePickingQueueCount();
  const counterQ = usePickingQueueCount(COUNTER);
  const urgentQ = usePickingQueueCount(URGENT_ROUTE);
  const urgent = (counterQ.data ?? 0) + (urgentQ.data ?? 0);
  const firstNo = (f.page - 1) * f.pageSize;
  useLeaveEmptyPage(!!queueQ.data && !queueQ.isPlaceholderData && queue.length === 0, f.page, f.back);

  return (
    <GodownPage title="Picking queue">
        <ListTabs<Show>
          label="Orders shown"
          value={show}
          onChange={(v) => f.set('show', v)}
          tabs={[
            { value: '', label: 'To pick', count: allQ.data ? allQ.data.toLocaleString('en-IN') : null },
            { value: 'recheck', label: 'Rechecks' },
            ...(several || waiting ? [{ value: 'waiting' as const, label: 'Waiting for others' }] : []),
            ...(actor.can(DESK_ACCESS.pickedView) ? [{ value: 'picked' as const, label: 'Picked' }] : []),
          ]}
          help={
            <>
              {HELP[show]} {show === '' && urgent > 0 && <b className="text-rose-600">{urgent === 1 ? '1 needs you first.' : `${urgent} need you first.`}</b>}
            </>
          }
        />
        {show === 'picked' ? <PickedOrderList /> : <>
        {(queue.length > 0 || searching) && (
          <SearchBox large className="relative mb-3" label="Find an order by order number or customer" search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Order number or customer' }} />
        )}
        {isLoading ? (
          <PhoneCardsSkeleton cards={4} label="Loading the picking queue…" />
        ) : problem === 'offline' || problem === 'failed' ? (
          <PhoneReadProblem problem={problem} query={queueQ} what="the picking queue" />
        ) : queue.length === 0 ? (
          searching ? (
            <div className="card">
              <FilteredEmpty compact filtered noun="orders" onClear={() => f.set('q', '')} empty={{ title: 'All caught up' }} />
            </div>
          ) : (
            <EmptyState icon={ClipboardCheck} title={NONE[show].title} description={NONE[show].description} />
          )
        ) : (
          <div className="relative">
          <PageLoadingIndicator active={queueQ.isFetching && !queueQ.isLoading} />
          <ul className={CARDS}>
            {queue.map((o, at) => {
              const i = firstNo + at;
              const first = !o.deliveryRequired || o.priority === 'URGENT';
              const toPick = o.items.filter((l) => l.verifiedQty == null).length;
              return (
                <li key={o.id}>
                  <Link
                    to={`/inventory/verify/${o.id}`}
                    className={cx('card relative flex min-h-[96px] items-center gap-3 overflow-hidden p-4 transition active:scale-[0.99]', o.status === 'RECHECK' ? 'tint-alert' : 'tint-order', first && 'ring-1 ring-rose-200')}
                  >
                    {first && <span className="absolute inset-y-0 left-0 w-1 bg-rose-500" />}
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/80 text-sm font-semibold text-slate-600 ring-1 ring-inset ring-black/5">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-slate-600">{o.orderNo}</span>
                        <PriorityBadge priority={o.priority} />
                        <SyncChip refKey={`order:${o.id}`} />
                        {o.status === 'RECHECK' && (
                          <Badge tone="amber">
                            <RotateCcw className="h-3 w-3" /> Recheck
                          </Badge>
                        )}
                        {o.status === 'PENDING_INVENTORY' && toPick > 0 && toPick < o.items.length && <Badge tone="violet">Re-pick {toPick} of {o.items.length}</Badge>}
                        {o.picker && (
                          <Badge tone={o.picker.id === user?.id ? 'emerald' : 'slate'}>
                            <Hand className="h-3 w-3" /> {o.picker.id === user?.id ? 'You' : shortName(o.picker.fullName)}
                          </Badge>
                        )}
                        {o.onLoadingTruck && (
                          <Badge tone="indigo">
                            <Truck className="h-3 w-3" /> {o.trip?.tripNumber}
                          </Badge>
                        )}
                        {o.deliveryRequired ? (
                          <Badge tone="blue">Route delivery</Badge>
                        ) : (
                          <Badge tone="rose">
                            <Store className="h-3 w-3" /> Customer waiting
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 break-words text-base font-semibold leading-snug text-slate-900">{o.customer.name}</div>
                      {(o.shares?.length ?? 0) > 1 && (
                        <div className="mt-0.5 flex items-start gap-1 text-xs font-medium text-slate-700">
                          <Warehouse className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{sharesText(o, open)}</span>
                        </div>
                      )}
                      {o.status === 'RECHECK' && o.recheckReason && <div className="mt-0.5 break-words text-xs font-medium text-amber-800">{o.recheckReason}</div>}
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
                        {o.customer.area && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" /> {o.customer.area}
                          </span>
                        )}
                        <span>
                          {countOf(o.items.length, 'line')} · {unitsSummary([o])}
                        </span>
                        <span className={cx('inline-flex items-center gap-1', o.wantedBy <= today && 'font-semibold text-rose-600')}>
                          <CalendarClock className="h-3.5 w-3.5" /> {o.wantedBy < today ? `Was due ${formatBusinessDate(o.wantedBy)}` : o.wantedBy === today ? 'Due today' : `By ${formatBusinessDate(o.wantedBy)}`}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" /> {waited(o.updatedAt)}
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="h-6 w-6 shrink-0 text-slate-300" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <PageBar {...f.bar(queueQ.data, queueQ.isFetching && !queueQ.isLoading)} noun="orders" />
          </div>
        )}
        </>}
    </GodownPage>
  );
}
