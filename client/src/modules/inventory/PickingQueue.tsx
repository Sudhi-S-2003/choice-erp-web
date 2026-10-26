// Screen I.1: Live Warehouse Picking Queue (prd-requirements.md §3). C1: rechecks and re-picks of
// edited lines join the queue; picked orders can be sent back for a recheck from here.
import { CalendarClock, ChevronDown, ChevronRight, ClipboardCheck, Clock, Hand, MapPin, RotateCcw, Store, Truck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, PriorityBadge, StatusBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useOrders, usePickingQueue } from '../../hooks/useApi';
import { SyncChip } from '../../components/Offline';
import { queued, useQueuedAction } from '../../store/outbox';
import type { OrderView } from '../../services/views';
import { toast } from '../../store/toast';
import { formatDate } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { MyDesk } from '../staff/MyDesk';
import { askNote } from '../../store/noteDialog';

const waited = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
};

/** Picked orders not yet released: the godown can still ask for a recheck. */
function PickedOrders() {
  const actor = useActor();
  const { data: picked = [] } = useOrders(['VERIFIED', 'LOADING', 'LOAD_CHECKED']);
  const [open, setOpen] = useState(false);
  const recheck = useQueuedAction((v: { id: string; orderNo: string; reason: string }) => queued('requestRecheck', [v.id, v.reason, actor.id], `Recheck ${v.orderNo}`, [`order:${v.id}`]));
  if (picked.length === 0) return null;
  const ask = async (o: OrderView) => {
    const reason = await askNote({ title: `Recheck ${o.orderNo}?`, message: 'It comes back to your queue to pick again.', label: 'Why does it need a recheck?', confirmLabel: 'Request recheck', tone: 'warning' });
    if (!reason) return;
    recheck.mutate({ id: o.id, orderNo: o.orderNo, reason }, { onSuccess: () => toast.warning(`${o.orderNo} is back in your queue for a recheck.`) });
  };
  return (
    <section className="mt-5">
      <button type="button" onClick={() => setOpen(!open)} className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-white px-4 text-sm font-semibold text-slate-700 shadow-card">
        <span>Picked, not yet released ({picked.length})</span>
        <ChevronDown className={cx('h-5 w-5 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="mt-2 space-y-2">
          {picked.map((o) => (
            <li key={o.id} className="card tint-order flex flex-wrap items-center gap-2 p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-slate-500">{o.orderNo}</span>
                  <StatusBadge status={o.status} />
                  <SyncChip refKey={`order:${o.id}`} />
                  {o.trip && <span className="text-xs text-slate-500">{o.trip.tripNumber}</span>}
                </div>
                <div className="truncate text-sm font-semibold text-slate-900">{o.customer.name}</div>
              </div>
              <Button size="lg" variant="secondary" className="text-rose-700" onClick={() => ask(o)} disabled={recheck.isPending}>
                <RotateCcw className="h-4 w-4" /> Recheck
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function PickingQueue() {
  const { data: queue = [] } = usePickingQueue();
  const { user } = useActor();
  const today = new Date().toLocaleDateString('en-CA');
  const urgent = queue.filter((o) => o.priority === 'URGENT' || !o.deliveryRequired).length;

  return (
    <>
      <MobileHeader
        subtitle={`Godown · ${user ? shortName(user.fullName) : ''}`}
        title="Picking queue"
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">{queue.length}</div>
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
        {queue.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="All caught up" hint="New orders from the billing desk appear here the moment they are submitted." />
        ) : (
          <ul className="space-y-3">
            {queue.map((o, i) => {
              const first = !o.deliveryRequired || o.priority === 'URGENT';
              const toPick = o.items.filter((l) => l.verifiedQty == null).length;
              return (
                <li key={o.id}>
                  <Link
                    to={`/inventory/verify/${o.id}`}
                    className={cx('card relative flex min-h-[96px] items-center gap-3 overflow-hidden p-4 transition active:scale-[0.99]', o.status === 'RECHECK' ? 'tint-alert' : 'tint-order', first && 'ring-1 ring-rose-200')}
                  >
                    {first && <span className="absolute inset-y-0 left-0 w-1 bg-rose-500" />}
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/80 text-sm font-semibold text-slate-500 ring-1 ring-inset ring-black/5">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-slate-500">{o.orderNo}</span>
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
                      <div className="mt-0.5 truncate text-base font-semibold text-slate-900">{o.customer.name}</div>
                      {o.status === 'RECHECK' && o.recheckReason && <div className="mt-0.5 line-clamp-2 text-xs font-medium text-amber-800">{o.recheckReason}</div>}
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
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
        )}
        <PickedOrders />
      </MobileSheet>
    </>
  );
}
