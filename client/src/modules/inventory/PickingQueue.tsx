// Screen I.1: Live Warehouse Picking Queue (prd-requirements.md §3). C1: rechecks and re-picks of
// edited lines join the queue; picked orders can be sent back for a recheck from here.
import { CalendarClock, ChevronDown, ChevronRight, ClipboardCheck, Clock, Hand, MapPin, RotateCcw, Search, Store, Truck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { Badge, Button, EmptyState, Notice, PriorityBadge, ResultsRegion, cx } from '../../components/ui';
import { Pagination } from '../../components/Pagination';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { isMissingRoute } from '../../api/errors';
import { useActor } from '../../hooks/useActor';
import { usePickingQueue } from '../../hooks/useApi';
import { usePager, usePageState } from '../../hooks/usePager';
import { usePickedPage } from '../../hooks/useGodownPages';
import { useSettled } from '../../hooks/usePagedLists';
import { SyncChip } from '../../components/Offline';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { queued, useQueuedAction } from '../../store/outbox';
import type { OrderView } from '../../domain/views';
import { toast } from '../../store/toast';
import { formatDate, formatDateTime } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { MyDesk } from '../staff/MyDesk';
import { askNote } from '../../store/noteDialog';

const NO_ORDERS: OrderView[] = [];

const waited = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
};

/**
 * Picked orders not yet released (GET /inventory/picked, review P5): verified cards still waiting for their invoice,
 * newest pick first, read a page at a time from the server with its count. The godown can still ask for a recheck. The
 * route asks the picking queue's own permission (inventory:pick_view), so the godown needs no order:read. A godown
 * service from before 19 Nov 2026 has no such route: the section says the list comes with the next update instead of failing.
 */
function PickedOrders() {
  const actor = useActor();
  if (!actor.can(DESK_ACCESS.pickedView)) return null;
  return <PickedOrderList />;
}

function PickedOrderList() {
  const actor = useActor();
  const canRecheck = actor.can(DESK_ACCESS.orderRecheck);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const search = useSettled(text);
  // Ten to a page; the main queue's bar keeps the [ ] keys
  const paging = usePageState(search, 10);
  const pickedQ = usePickedPage({ page: paging.page, limit: paging.pageSize, search });
  const rows = pickedQ.data?.rows ?? [];
  const total = pickedQ.data?.total ?? 0;
  const problem = readProblem(pickedQ);
  // The order whose recheck is on its way: its button turns, the others only wait
  const [asking, setAsking] = useState<string | null>(null);
  const recheck = useQueuedAction((v: { id: string; orderNo: string; reason: string }) => queued('requestRecheck', [v.id, v.reason, actor.id], `Recheck ${v.orderNo}`, [`order:${v.id}`]));
  if (problem === 'loading') return null;
  if (problem === 'missing') {
    // The godown service on staging is older than the route; anything else missing shows nothing, as before
    if (!isMissingRoute(pickedQ.error)) return null;
    return (
      <div className="mt-5">
        <Notice>Picked orders not yet released will list here once the godown service is updated.</Notice>
      </div>
    );
  }
  if (problem === 'offline' || problem === 'failed') return <PhoneReadProblem className="mt-5" problem={problem} query={pickedQ} what="the picked orders not yet released" />;
  const ask = async (o: OrderView) => {
    const reason = await askNote({ title: `Recheck ${o.orderNo}?`, message: 'It comes back to your queue to pick again.', label: 'Why does it need a recheck?', confirmLabel: 'Request recheck', tone: 'warning' });
    if (!reason) return;
    setAsking(o.id);
    // Sent: this toast; kept on the phone (offline): the outbox says it is saved and will sync
    recheck.mutate({ id: o.id, orderNo: o.orderNo, reason }, { onSuccess: () => toast.warning(`${o.orderNo} is back in your queue for a recheck.`) });
  };
  const searching = search.trim() !== '';
  return (
    <section className="mt-5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-white px-4 text-sm font-semibold text-slate-700 shadow-card"
      >
        <span>
          Picked, not yet released ({total.toLocaleString('en-IN')}
          {searching ? ' found' : ''})
        </span>
        <ChevronDown className={cx('h-5 w-5 text-slate-600 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <label className="relative mt-2 block">
          <span className="sr-only">Find a picked order by order number or customer</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Order number or customer"
            className="input min-h-[48px] w-full pl-9"
          />
        </label>
      )}
      {/* The results keep their place while the search changes: the search box never moves */}
      {open && (
        <ResultsRegion>
          {total === 0 && (
            <p className="card mt-2 p-4 text-sm text-slate-600">{searching ? `No picked order matches "${search.trim()}".` : 'No picked order is waiting for release.'}</p>
          )}
          {total > 0 && (
            <div className="relative">
              <ul className="mt-2 space-y-2">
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
                          Picked{verifiedAt ? ` ${formatDateTime(verifiedAt)}` : ''}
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
              <Pagination
                page={paging.page}
                pageSize={paging.pageSize}
                total={total}
                onPageChange={paging.setPage}
                onPageSizeChange={paging.setPageSize}
                loading={pickedQ.isFetching}
                noun="orders"
                keyboard={false}
              />
            </div>
          )}
        </ResultsRegion>
      )}
    </section>
  );
}

export default function PickingQueue() {
  const queueQ = usePickingQueue();
  const queue = queueQ.data ?? NO_ORDERS;
  const isLoading = queueQ.isLoading;
  const problem = readProblem(queueQ);
  const { user } = useActor();
  const today = new Date().toLocaleDateString('en-CA');
  // The count in the header and "need attention first" read the whole queue; the page only splits the long list
  const urgent = queue.filter((o) => o.priority === 'URGENT' || !o.deliveryRequired).length;
  const pager = usePager(queue);
  const firstNo = (pager.page - 1) * pager.pageSize;

  return (
    <>
      <MobileHeader
        subtitle={`Godown · ${user ? shortName(user.fullName) : ''}`}
        title="Picking queue"
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">{queueQ.data ? queue.length : '–'}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">to pick</div>
          </div>
        }
      />
      <MobileSheet wide>
        <MyDesk className="mb-3" />
        {queue.length > 0 && (
          <div className="mb-3 rounded-2xl bg-white px-4 py-2.5 text-xs text-slate-600 shadow-card">
            Sorted by priority: customers waiting at the counter, then urgent, then wanted-by date. {urgent > 0 && <b className="text-rose-600">{urgent} need attention first.</b>}
          </div>
        )}
        {isLoading ? (
          <PhoneCardsSkeleton cards={5} label="Loading the picking queue…" />
        ) : problem === 'offline' || problem === 'failed' ? (
          <PhoneReadProblem problem={problem} query={queueQ} what="the picking queue" />
        ) : queue.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="All caught up"
            description="Nothing is waiting to be picked. New orders from the billing desk, and rechecks sent back by security, appear here the moment they come in."
          />
        ) : (
          <div className="relative">
          <ul className="space-y-3">
            {pager.rows.map((o, at) => {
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
                        {o.status === 'PENDING_INVENTORY' && toPick < o.items.length && <Badge tone="violet">Re-pick {toPick} of {o.items.length}</Badge>}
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
                      {o.status === 'RECHECK' && o.recheckReason && <div className="mt-0.5 break-words text-xs font-medium text-amber-800">{o.recheckReason}</div>}
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" /> {o.customer.area}
                        </span>
                        <span>
                          {o.items.length} line{o.items.length > 1 ? 's' : ''} · {unitsSummary([o])}
                        </span>
                        <span className={cx('inline-flex items-center gap-1', o.wantedBy <= today && 'font-semibold text-rose-600')}>
                          <CalendarClock className="h-3.5 w-3.5" /> {o.wantedBy <= today ? 'Due today' : `By ${formatDate(o.wantedBy)}`}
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
          <Pagination {...pager.bar} noun="orders" />
          </div>
        )}
        <PickedOrders />
      </MobileSheet>
    </>
  );
}
