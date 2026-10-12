// Screen I.1: Live Warehouse Picking Queue (prd-requirements.md §3)
import { CalendarClock, ChevronRight, ClipboardCheck, Clock, MapPin, Store } from 'lucide-react';
import { Link } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, EmptyState, PriorityBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { usePickingQueue } from '../../hooks/useApi';
import { formatDate } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';

const waited = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
};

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
            <div className="text-2xl font-semibold leading-none">{queue.length}</div>
            <div className="text-[10px] uppercase tracking-wider text-white/70">to pick</div>
          </div>
        }
      />
      <MobileSheet wide>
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
              return (
                <li key={o.id}>
                  <Link
                    to={`/inventory/verify/${o.id}`}
                    className={cx('card relative flex min-h-[96px] items-center gap-3 overflow-hidden p-4 transition active:scale-[0.99]', first && 'ring-1 ring-rose-200')}
                  >
                    {first && <span className="absolute inset-y-0 left-0 w-1 bg-rose-500" />}
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-slate-500">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-slate-500">{o.orderNo}</span>
                        <PriorityBadge priority={o.priority} />
                        {o.deliveryRequired ? (
                          <Badge tone="blue">Route delivery</Badge>
                        ) : (
                          <Badge tone="rose">
                            <Store className="h-3 w-3" /> Customer waiting
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-base font-semibold text-slate-900">{o.customer.name}</div>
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
      </MobileSheet>
    </>
  );
}
