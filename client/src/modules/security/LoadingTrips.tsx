// C1 security app, screen 1: trips on the loading bay. Phone width, like the godown app.
import { ChevronRight, ShieldCheck, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, EmptyState, TripBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useLoadingTrips } from '../../hooks/useApi';
import { formatDateTime } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { MyDesk } from '../staff/MyDesk';
import type { TripView } from '../../services/views';

/** Lines ticked as loaded across the orders that are on the truck right now. */
export function loadProgress(trip: TripView) {
  const onTruck = trip.orders.filter((o) => o.status === 'LOADING' || o.status === 'LOAD_CHECKED');
  const lines = onTruck.flatMap((o) => o.items);
  return {
    ticked: lines.filter((l) => l.loaded).length,
    lines: lines.length,
    away: trip.orders.length - onTruck.length,
  };
}

export default function LoadingTrips() {
  const { data: trips = [] } = useLoadingTrips();
  const { user } = useActor();
  const waiting = trips.filter((t) => t.status === 'LOADING').length;
  return (
    <>
      <MobileHeader
        subtitle={`Security · ${user ? shortName(user.fullName) : ''}`}
        title="Load check"
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">{waiting}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">to check</div>
          </div>
        }
      />
      <MobileSheet>
        <MyDesk className="mb-3" />
        {trips.length > 0 && (
          <div className="mb-3 rounded-2xl bg-white px-4 py-2.5 text-xs text-slate-600 shadow-card">
            Tick every line as it goes on the truck. Flag anything short or missing: the order goes back to the godown. Billing can release the trip only after you sign it off.
          </div>
        )}
        {trips.length === 0 ? (
          <EmptyState icon={<ShieldCheck className="h-7 w-7" />} title="No trucks loading" hint="Trips appear here as soon as billing assigns orders to a vehicle." />
        ) : (
          <ul className="space-y-3">
            {trips.map((t) => {
              const p = loadProgress(t);
              return (
                <li key={t.id}>
                  <Link to={`/security/trips/${t.id}`} className={cx('card flex min-h-[96px] items-center gap-3 p-4 transition active:scale-[0.99]', p.away > 0 ? 'tint-alert' : 'tint-trip', t.status === 'LOADING' && 'ring-1 ring-amber-200')}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/80 text-slate-500 ring-1 ring-inset ring-black/5">
                      <Truck className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-slate-900">{t.vehicle.regNumber}</span>
                        <TripBadge status={t.status} />
                        {p.away > 0 && <Badge tone="rose">{p.away} with godown</Badge>}
                        {t.securityUser && t.status === 'LOADING' && <Badge tone={t.securityUser.id === user?.id ? 'emerald' : 'slate'}>{t.securityUser.id === user?.id ? 'You' : shortName(t.securityUser.fullName)}</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {t.tripNumber} · {shortName(t.driver.fullName)} · {t.orders.length} order(s) · {unitsSummary(t.orders)}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-black/5">
                          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${p.lines ? (p.ticked / p.lines) * 100 : 0}%` }} />
                        </div>
                        <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-600">
                          {p.ticked}/{p.lines}
                        </span>
                      </div>
                      {t.status === 'LOAD_CHECKED' && t.loadCheckedAt && <div className="mt-1 text-[11px] text-violet-700">Signed off {formatDateTime(t.loadCheckedAt)} · waiting for billing to release</div>}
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
