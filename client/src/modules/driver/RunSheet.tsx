// Screens D.1 & D.2: Daily Trip Overview, Start Odometer, Route Stop Checklist (prd-requirements.md §4)
import { CheckCircle2, ChevronRight, Flag, Gauge, HandCoins, Hourglass, MapPin, Navigation, Phone, Route, Truck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, PriorityBadge, TripBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useDriverTrips } from '../../hooks/useApi';
import { formatDateTime, formatINR, formatKm } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { api } from '../../services/api';
import { HandoverButton } from '../staff/Handover';
import { MyDesk } from '../staff/MyDesk';
import type { OrderView, TripView } from '../../services/views';
import { useSession } from '../../store/session';
import { toast } from '../../store/toast';

export function useActiveTrip() {
  const driverId = useSession((s) => s.userId);
  const { data: trips = [], isLoading } = useDriverTrips(driverId);
  const active = trips.find((t) => t.status !== 'TRIP_CLOSED') ?? null;
  return { trip: active, lastClosed: trips.find((t) => t.status === 'TRIP_CLOSED') ?? null, isLoading };
}

export const mapsUrl = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export function PaymentBadge({ order }: { order: OrderView }) {
  if (order.status === 'DELIVERED' && order.amountReceived > 0) {
    return <span className="rounded-lg bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-800">COLLECTED {formatINR(order.amountReceived)}</span>;
  }
  return order.collectable > 0 ? (
    <span className="rounded-lg bg-yellow-300 px-2 py-1 text-xs font-black text-yellow-950">
      COLLECT {order.paymentMode}: {formatINR(order.collectable)}
    </span>
  ) : (
    <span className="rounded-lg bg-sky-100 px-2 py-1 text-xs font-bold text-sky-800">CREDIT / PREPAID</span>
  );
}

export function DriverHeader({ trip, title, back }: { trip: TripView | null; title: string; back?: React.ReactNode }) {
  const { user } = useActor();
  return (
    <MobileHeader
      variant="driver"
      subtitle={back ?? `Driver · ${user ? shortName(user.fullName) : ''}`}
      title={title}
      right={
        trip && (
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-mono text-sm font-semibold leading-tight">{trip.vehicle.regNumber}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">{trip.tripNumber}</div>
          </div>
        )
      }
    />
  );
}

export function TripCard({ trip }: { trip: TripView }) {
  const collectable = trip.orders.reduce((s, o) => s + o.collectable, 0);
  return (
    <section className="card tint-trip overflow-hidden">
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Truck className="h-4 w-4 text-teal-600" /> {trip.vehicle.model}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
            <Route className="h-3.5 w-3.5" /> {trip.routeName}
          </div>
        </div>
        <TripBadge status={trip.status} />
      </div>
      <div className="mt-3 grid grid-cols-3 divide-x divide-trip-200 border-t border-trip-200 text-center">
        <div className="p-3">
          <div className="font-display text-2xl font-semibold tracking-tight">{trip.orders.length}</div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Stops</div>
        </div>
        <div className="p-3">
          <div className="text-sm font-semibold leading-8">{unitsSummary(trip.orders)}</div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Load</div>
        </div>
        <div className="p-3">
          <div className="text-lg font-semibold leading-8 tabular-nums">{formatINR(collectable)}</div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">To collect</div>
        </div>
      </div>
    </section>
  );
}

/** After the trip closes, the cash goes to the trip's collector: the billing counter, or a colleague billing named (C2). */
function CashHandoverCard({ trip }: { trip: TripView }) {
  const h = trip.handover;
  const to = trip.collector ? shortName(trip.collector.fullName) : 'the billing counter';
  return h ? (
    <section className="card tint-cash flex items-center gap-3 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <HandCoins className="h-5 w-5" />
      </span>
      <div className="text-sm">
        <div className="font-semibold text-slate-900">{formatINR(h.amount)} handed over</div>
        <div className="text-xs text-slate-500">
          {trip.tripNumber} · received by {trip.collector ? to : 'the counter'} {formatDateTime(h.at)}
        </div>
      </div>
    </section>
  ) : (
    <section className="rounded-2xl bg-yellow-300 p-4 text-yellow-950 shadow-card">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
        <HandCoins className="h-4 w-4" /> Hand over {trip.cheques.length === 0 ? 'cash' : trip.cashCollected > 0 ? 'cash & cheques' : 'cheques'} {trip.collector ? `to ${to} (collector)` : 'at the billing counter'}
      </div>
      <div className="mt-1 font-display text-3xl font-semibold tabular-nums">{formatINR(trip.cashCollected)}</div>
      {trip.cheques.length > 0 && (
        <div className="mt-1 text-sm font-semibold">
          + {trip.cheques.length} cheque(s) {formatINR(trip.chequeTotal)}: {trip.cheques.map((c) => c.number).join(', ')}
        </div>
      )}
      <div className="text-xs">
        Collected on {trip.tripNumber}. {trip.collector ? `${to} confirms the amount and takes it to billing` : 'Billing records it before closing the counter'}; UPI is already in the bank.
      </div>
    </section>
  );
}

/** C1: the trip is assigned but not released — security checks the load, then billing releases it. */
function WaitingForRelease({ trip }: { trip: TripView }) {
  const lines = trip.orders.flatMap((o) => o.items);
  const ticked = lines.filter((l) => l.loaded).length;
  return (
    <section className="card flex items-start gap-3 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
        <Hourglass className="h-5 w-5" />
      </span>
      <div className="text-sm">
        <div className="font-semibold text-slate-900">{trip.status === 'LOADING' ? 'Loading · security is checking the load' : 'Load checked · waiting for billing to release'}</div>
        <div className="text-xs text-slate-500">
          {trip.status === 'LOADING' ? `${ticked}/${lines.length} line(s) ticked. ` : ''}You can start once billing releases the trip with the invoices and e-Way Bills.
        </div>
      </div>
    </section>
  );
}

export default function RunSheet() {
  const { trip, lastClosed, isLoading } = useActiveTrip();
  const actor = useActor();
  const navigate = useNavigate();
  const [odo, setOdo] = useState('');
  const start = useAction(() => api.startTrip(trip!.id, Number(odo), actor.id));

  if (isLoading) return null;

  if (!trip) {
    return (
      <>
        <DriverHeader trip={null} title="Run sheet" />
        <MobileSheet>
          <div className="space-y-3">
            <MyDesk />
            {lastClosed && (lastClosed.cashCollected > 0 || lastClosed.cheques.length > 0) && <CashHandoverCard trip={lastClosed} />}
            <EmptyState
              icon={<Truck className="h-7 w-7" />}
              title="No trip assigned"
              hint={
                lastClosed
                  ? `Last trip ${lastClosed.tripNumber} closed · ${formatKm(lastClosed.totalDistance ?? 0)} km on ${lastClosed.vehicle.regNumber}.`
                  : 'Billing assigns trips from the Dispatch board. Your run sheet appears here automatically.'
              }
            />
          </div>
        </MobileSheet>
      </>
    );
  }

  const minOdo = trip.vehicle.currentOdometer;
  const odoNum = Number(odo);
  const odoError = odo !== '' && odoNum < minOdo ? `Must be at least ${formatKm(minOdo)} km (last recorded).` : null;
  const delivered = trip.orders.filter((o) => o.status === 'DELIVERED').length;
  const allDone = delivered === trip.orders.length;

  return (
    <>
      <DriverHeader trip={trip} title="Run sheet" />
      <MobileSheet>
        <div className="space-y-4">
          <MyDesk />
          <TripCard trip={trip} />

          {(trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED' || trip.status === 'STAGED') && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
              <span>Cash goes to {trip.collector ? `${shortName(trip.collector.fullName)} (collector)` : 'the billing counter'}.</span>
              <HandoverButton kind="TRIP" tripId={trip.id} doc={trip.tripNumber} holderId={trip.driverId} />
            </div>
          )}

          {(trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED') && <WaitingForRelease trip={trip} />}

          {trip.status === 'STAGED' && (
            <section className="card space-y-3 p-4">
              <div className="flex items-center gap-2 font-semibold">
                <Gauge className="h-5 w-5 text-teal-600" /> Start of day
              </div>
              <label className="block">
                <span className="label">Starting odometer (km)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  className={cx('input-lg text-right text-xl font-semibold tabular-nums', odoError && 'border-rose-400')}
                  placeholder={String(minOdo)}
                  value={odo}
                  onChange={(e) => setOdo(e.target.value)}
                />
                {odoError && <span className="text-xs text-rose-600">{odoError}</span>}
              </label>
              <Button
                size="xl"
                className="w-full bg-teal-600 shadow-teal-600/20 hover:bg-teal-700 disabled:bg-teal-300"
                disabled={odo === '' || !!odoError || start.isPending}
                onClick={() => start.mutate(undefined, { onSuccess: () => toast.success('Trip started. Drive safe!') })}
              >
                <Navigation className="h-5 w-5" /> Begin delivery run
              </Button>
            </section>
          )}

          {trip.status === 'OUT_FOR_DELIVERY' && (
            <div className="px-1">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-slate-800">
                  {delivered}/{trip.orders.length} stops delivered
                </span>
                <span className="text-xs text-slate-500">Started at {formatKm(trip.startOdometer ?? 0)} km</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-teal-500 transition-all" style={{ width: `${(delivered / trip.orders.length) * 100}%` }} />
              </div>
            </div>
          )}

          <ol className="relative space-y-3">
            {trip.orders.map((o) => {
              const done = o.status === 'DELIVERED';
              const canOpen = trip.status === 'OUT_FOR_DELIVERY' && !done;
              const body = (
                <div className="flex gap-3">
                  <span
                    className={cx(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                      done ? 'bg-emerald-100 text-emerald-700' : 'bg-teal-600 text-white shadow-sm shadow-teal-600/30',
                    )}
                  >
                    {done ? <CheckCircle2 className="h-5 w-5" /> : o.tripStopPriority}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-base font-semibold text-slate-900">{o.customer.name}</div>
                        <div className="flex items-start gap-1 text-xs text-slate-500">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {o.customer.address}
                        </div>
                      </div>
                      {done ? <Badge tone="emerald">Delivered</Badge> : <Badge tone="amber">Pending</Badge>}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <span className="font-mono font-semibold">{o.invoiceNo ?? o.orderNo}</span>
                      <span>· {unitsSummary([o])}</span>
                      <PriorityBadge priority={o.priority} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <PaymentBadge order={o} />
                      {canOpen && <ChevronRight className="h-5 w-5 text-slate-300" />}
                    </div>
                  </div>
                </div>
              );
              return (
                <li key={o.id} className={cx('card tint-order overflow-hidden', done && 'opacity-75')}>
                  {canOpen ? (
                    <Link to={`/driver/stops/${o.id}`} className="block p-4 active:bg-order-100">
                      {body}
                    </Link>
                  ) : (
                    <div className="p-4">{body}</div>
                  )}
                  <div className="grid grid-cols-2 border-t border-order-200">
                    <a href={`tel:${o.customer.phone}`} className="flex min-h-[48px] items-center justify-center gap-2 text-sm font-semibold text-teal-700 active:bg-teal-50">
                      <Phone className="h-4 w-4" /> Call
                    </a>
                    <a
                      href={mapsUrl(o.customer.address)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-[48px] items-center justify-center gap-2 border-l border-order-200 text-sm font-semibold text-teal-700 active:bg-teal-50"
                    >
                      <Navigation className="h-4 w-4" /> Map
                    </a>
                  </div>
                </li>
              );
            })}
          </ol>

          {trip.status === 'OUT_FOR_DELIVERY' && allDone && (
            <Button size="xl" variant="success" className="w-full" onClick={() => navigate('/driver/trip-end')}>
              <Flag className="h-5 w-5" /> All stops done — close trip
            </Button>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
