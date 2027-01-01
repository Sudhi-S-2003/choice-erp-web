// Screens D.1 & D.2: Daily Trip Overview, Start Odometer, Route Stop Checklist (prd-requirements.md §4)
import { CheckCircle2, ChevronRight, CloudUpload, Flag, Gauge, HandCoins, Hourglass, MapPin, Navigation, Phone, Route, Truck, Undo2 } from 'lucide-react';
import { memo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { countOf, shortName } from '../../lib/format';
import { SyncChip } from '../../components/Offline';
import { YardPicker } from '../../components/YardPicker';
import { Disclosure } from '../../components/Disclosure';
import { DocumentButton } from '../../components/DocumentButton';
import { manifestDoc } from '../../lib/documentRefs';
import { HeroStat, Button, EmptyState, NumberInput, PriorityBadge, TripBadge, cx } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useDriverTrips, useMyCash, useYards } from '../../hooks/useApi';
import { andList, formatINR, formatKm } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import type { DriverTripCash } from '../../domain/counter';
import { unitsSummary } from '../../lib/units';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { HandoverButton } from '../staff/Handover';
import { orderLabel } from '../../domain/orderInvoices';
import type { OrderView, TripView } from '../../domain/views';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { useSession } from '../../auth/session';
import { toast } from '../../store/toast';
import { confirmFinal } from '../../store/confirm';
import { Facts } from '../inventory/GodownPage';
import { PhoneReadProblem, PhoneSheetSkeleton, readProblem } from '../inventory/PhoneSkeletons';
import { handoverState, otherTripsOwing } from './handover';
import { startTripReview } from './driverReviews';

const NO_TRIPS: TripView[] = [];

/** The driver's open trip and last closed one, with the read itself so a screen tells "no trip" from "did not load". */
export function useActiveTrip() {
  const driverId = useSession((s) => s.me?.id ?? '');
  const query = useDriverTrips(driverId);
  const trips = query.data ?? NO_TRIPS;
  const active = trips.find((t) => t.status !== 'TRIP_CLOSED') ?? null;
  return { trip: active, lastClosed: trips.find((t) => t.status === 'TRIP_CLOSED') ?? null, isLoading: query.isLoading, query };
}

/**
 * D (offline mode): what this phone has queued for the trip. The run sheet treats a queued start as
 * started and a queued delivery as done, so the driver can carry on; each shows "Will sync".
 */
export function useTripOutbox(trip: TripView | null) {
  const items = useOutbox((s) => s.items);
  if (!trip) return { startQueued: false, queuedStartOdometer: null, closeQueued: false, deliverQueued: () => false, queuedFor: () => [] as typeof items };
  const has = (ref: string, op: string) => items.some((i) => i.op === op && i.refs.includes(ref));
  const start = items.find((i) => i.op === 'startTrip' && i.refs.includes(`trip:${trip.id}`));
  return {
    startQueued: !!start,
    queuedStartOdometer: start ? (start.args[1] as number) : null,
    closeQueued: has(`trip:${trip.id}`, 'completeTrip'),
    deliverQueued: (orderId: string) => has(`order:${orderId}`, 'deliverOrder'),
    /** Queued deliveries of this trip's stops. */
    queuedFor: () => items.filter((i) => i.op === 'deliverOrder' && trip.orders.some((o) => i.refs.includes(`order:${o.id}`))),
  };
}

/** D: stops the supervisor took off this trip while it was on the road. */
function RemovedStops({ trip }: { trip: TripView }) {
  if (!trip.removedStops.length) return null;
  return (
    <section className="card tint-alert p-4">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Undo2 className="h-4 w-4 text-rose-600" /> Changed by the supervisor
      </div>
      <ul className="space-y-1 text-sm">
        {trip.removedStops.map((r) => (
          <li key={`${r.orderId}-${r.at}`}>
            <b>{r.customer}</b> <span className="font-mono text-xs">{orderLabel(r)}</span>:{' '}
            {r.movedTo ? `moved to ${r.movedTo}. Hand the goods over as the supervisor says.` : 'taken off this trip. Bring the goods back to the depot.'}
          </li>
        ))}
      </ul>
    </section>
  );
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

/** `width`: as wide as the sheet under it. */
export function DriverHeader({ trip, title, back, width }: { trip: TripView | null; title: string; back?: React.ReactNode; width?: 'narrow' | 'wide' }) {
  const { user } = useActor();
  return (
    <MobileHeader
      variant="driver"
      width={width}
      subtitle={back ?? `Driver · ${user ? shortName(user.fullName) : ''}`}
      title={title}
      right={
        trip && (
          <HeroStat label={trip.tripNumber} value={trip.vehicle.regNumber} code />
        )
      }
    />
  );
}

export function TripCard({ trip }: { trip: TripView }) {
  const collectable = trip.orders.reduce((s, o) => s + o.collectable, 0);
  return (
    <section className="card tint-trip overflow-hidden">
      <div className="px-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900">
            <Truck className="h-4 w-4 shrink-0 text-teal-600" aria-hidden /> <span className="min-w-0 break-words">{trip.vehicle.model}</span>
          </div>
          <span className="shrink-0">
            <TripBadge status={trip.status} />
          </span>
        </div>
        <div className="mt-1 flex items-start gap-2 text-sm text-slate-600">
          <Route className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{trip.routeName}</span>
        </div>
      </div>
      {/* Two figures side by side, and the load (as many units as it has) on a line of its own */}
      <dl className="mt-3 grid grid-cols-[1fr_2fr] border-t border-trip-200 text-center">
        <div className="flex flex-col-reverse p-3">
          <dt className="text-xs text-slate-600">{trip.orders.length === 1 ? 'Stop' : 'Stops'}</dt>
          <dd className="text-xl font-semibold tabular-nums">{trip.orders.length}</dd>
        </div>
        <div className="flex flex-col-reverse border-l border-trip-200 p-3">
          <dt className="text-xs text-slate-600">To collect</dt>
          <dd className="text-xl font-semibold tabular-nums">{formatINR(collectable)}</dd>
        </div>
        <div className="col-span-2 border-t border-trip-200 px-4 py-2.5 text-sm text-slate-700">
          <dt className="sr-only">Load</dt>
          <dd className="font-medium">{unitsSummary(trip.orders)}</dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * After the trip closes, the cash goes to the trip's collector: the billing counter, or a colleague billing named (C2).
 * `state` comes from handoverState (./handover.ts), from the trip's own handover (`cash`).
 */
function CashHandoverCard({ trip, state, cash }: { trip: TripView; state: 'owe' | 'settled'; cash: DriverTripCash }) {
  const to = trip.collector ? shortName(trip.collector.fullName) : 'the billing counter';
  const owed = cash.cashHeld;
  return state === 'settled' ? (
    <section className="card tint-cash flex items-center gap-3 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <HandCoins className="h-5 w-5" />
      </span>
      <div className="text-sm">
        <div className="font-semibold text-slate-900">{formatINR(cash.handover?.amount ?? trip.cashCollected)} handed over</div>
        <div className="text-xs text-slate-600">
          {trip.tripNumber} · received by {cash.handover ? shortName(cash.handover.receivedBy.fullName) : trip.collector ? to : 'the counter'}
          {cash.handover && ` · ${formatInstant(cash.handover.receivedAt)}`}
        </div>
      </div>
    </section>
  ) : (
    <section className="rounded-2xl bg-yellow-300 p-4 text-yellow-950 shadow-card">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
        <HandCoins className="h-4 w-4" /> Hand over {trip.cheques.length === 0 ? 'cash' : owed > 0 ? 'cash & cheques' : 'cheques'} {trip.collector ? `to ${to} (collector)` : 'at the billing counter'}
      </div>
      <div className="mt-1 font-display text-3xl font-semibold tabular-nums">{formatINR(owed)}</div>
      {trip.cheques.length > 0 && (
        <div className="mt-1 text-sm font-semibold">
          + {countOf(trip.cheques.length, 'cheque')} {formatINR(trip.chequeTotal)}: {trip.cheques.map((c) => c.number).join(', ')}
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
        <div className="text-xs text-slate-600">
          {trip.status === 'LOADING' ? `${ticked}/${countOf(lines.length, 'line')} ticked. ` : ''}You can start once billing releases the trip with the invoices and e-Way Bills.
        </div>
      </div>
    </section>
  );
}

/** The yard and the reading the journey starts with. It keeps what is typed to itself: the stops below are not drawn again. */
function StartForm({ trip }: { trip: TripView }) {
  const actor = useActor();
  const { data: yards = [] } = useYards();
  const [odo, setOdo] = useState('');
  const [yardId, setYardId] = useState('');
  const start = useQueuedAction(() =>
    queued('startTrip', [trip.id, Number(odo), yardId, actor.id], `Start ${trip.tripNumber} at ${odo} km from ${yards.find((y) => y.id === yardId)?.name ?? 'a yard'}`, [`trip:${trip.id}`]),
  );
  const minOdo = trip.vehicle.currentOdometer;
  const odoError = odo !== '' && Number(odo) < minOdo ? `Must be at least ${formatKm(minOdo)} km (last recorded).` : null;
  const recordedYard = yards.find((y) => y.id === trip.vehicle.currentYardId);
  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center gap-2 font-semibold">
        <Gauge className="h-5 w-5 text-teal-600" /> Start of day
      </div>
      <div>
        <span className="label">Taken from (yard)</span>
        <YardPicker label="Taken from (yard)" value={yardId} onChange={setYardId} recordedId={trip.vehicle.currentYardId} />
        {yardId && recordedYard && yardId !== recordedYard.id && (
          <p className="mt-1.5 text-xs text-amber-700">
            {trip.vehicle.regNumber} is recorded at {recordedYard.name}. That's fine if it was moved: the office sees a location mismatch.
          </p>
        )}
      </div>
      <label className="block">
        <span className="label">Starting odometer (km)</span>
        <NumberInput
          large
          inputMode="numeric"
          className={cx('text-right text-xl font-semibold tabular-nums', odoError && 'border-rose-400')}
          placeholder={String(minOdo)}
          value={odo}
          onChange={(e) => setOdo(e.target.value)}
        />
        {odoError && <span className="text-xs text-rose-600">{odoError}</span>}
      </label>
      <Button
        size="xl"
        className="w-full bg-teal-600 shadow-teal-600/20 hover:bg-teal-700"
        disabled={odo === '' || !!odoError || !yardId}
        busy={start.isPending}
        busyLabel="Starting…"
        // Kept on the phone (offline): the outbox says it is saved and will sync; sent: this message
        // D2-50: reviewed first; it may be kept on the phone (offline), so it is confirmed, then queued or sent as before
        onClick={async () => {
          if (odo === '' || odoError || !yardId) return;
          const ok = await confirmFinal(startTripReview({ tripNumber: trip.tripNumber, regNumber: trip.vehicle.regNumber, odometer: Number(odo), yard: yards.find((y) => y.id === yardId)?.name ?? 'a yard', stops: trip.orders.length }));
          if (ok) start.mutate(undefined, { onSuccess: () => toast.success(`${trip.tripNumber} started at ${formatKm(Number(odo))} km. Drive safe!`) });
        }}
      >
        <Navigation className="h-5 w-5" /> Begin delivery run
      </Button>
      {(odo === '' || !yardId) && <p className="text-center text-xs text-slate-600">To start: {andList([!yardId && 'choose the yard', odo === '' && 'enter the odometer reading'])}.</p>}
    </section>
  );
}

interface StopProps {
  order: OrderView;
  /** The stop to drive to now. */
  next: boolean;
  /** Opens its delivery: the trip is on the road. */
  canOpen: boolean;
}

/** A stop still to deliver: who and where first, then what to collect; Call and Map under it. */
const StopCard = memo(function StopCard({ order: o, next, canOpen }: StopProps) {
  const body = (
    <div className="flex gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-600 text-sm font-bold text-white">{o.tripStopPriority}</span>
      <div className="min-w-0 flex-1">
        {next && <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Next stop</div>}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 break-words text-base font-semibold leading-snug text-slate-900">{o.customer.name}</div>
          {canOpen && <ChevronRight className="h-6 w-6 shrink-0 text-slate-400" aria-hidden />}
        </div>
        <div className="mt-0.5 flex items-start gap-1 text-sm text-slate-600">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{o.customer.address}</span>
        </div>
        <Facts className="mt-2" of={[<span className="font-mono font-semibold">{orderLabel(o)}</span>, unitsSummary([o])]} />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <PaymentBadge order={o} />
          <PriorityBadge priority={o.priority} />
        </div>
      </div>
    </div>
  );
  return (
    <li className={cx('card tint-order flex flex-col overflow-hidden', next && 'ring-2 ring-teal-600')}>
      {canOpen ? (
        <Link to={`/driver/stops/${o.id}`} className="block flex-1 p-4 active:bg-order-100">
          {body}
        </Link>
      ) : (
        <div className="flex-1 p-4">{body}</div>
      )}
      <div className="grid grid-cols-2 border-t border-order-200">
        <a href={`tel:${o.customer.phone}`} className="flex min-h-[48px] items-center justify-center gap-2 text-sm font-semibold text-teal-700 active:bg-teal-50">
          <Phone className="h-4 w-4" aria-hidden /> Call
        </a>
        <a
          href={mapsUrl(o.customer.address)}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-[48px] items-center justify-center gap-2 border-l border-order-200 text-sm font-semibold text-teal-700 active:bg-teal-50"
        >
          <Navigation className="h-4 w-4" aria-hidden /> Map
        </a>
      </div>
    </li>
  );
});

/** The stops already delivered, one line each: closed while there are others to drive to. */
function DeliveredStops({ orders, open }: { orders: readonly OrderView[]; open: boolean }) {
  if (orders.length === 0) return null;
  return (
    <Disclosure className="card px-4 py-2" defaultOpen={open} summary={`Delivered · ${orders.length}`} summaryClassName="text-sm font-semibold text-slate-800">
      <ul className="divide-y divide-slate-100">
        {orders.map((o) => (
          <li key={o.id} className="flex items-start gap-3 py-3 text-sm">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="break-words font-medium text-slate-900">
                {o.tripStopPriority}. {o.customer.name}
              </div>
              <div className="break-words font-mono text-xs text-slate-600">{orderLabel(o)}</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <PaymentBadge order={o} />
                {/* Delivered on this phone, waiting to sync */}
                {o.status !== 'DELIVERED' && <SyncChip refKey={`order:${o.id}`} op="deliverOrder" />}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

export default function RunSheet() {
  const { trip, lastClosed, isLoading, query } = useActiveTrip();
  const problem = readProblem(query);
  const actor = useActor();
  // Starting the trip with its odometer reading is POST /driver/trips/:id/start's (trip:odometer_log)
  const canStart = actor.can(DESK_ACCESS.tripOdometer);
  // The driver's own trips and their handover state settle the last trip's "hand over" card (asked only once a trip has
  // closed); the same read as Home's (MyDesk)
  const { data: myCash } = useMyCash(!trip && lastClosed ? actor.id : '');
  const navigate = useNavigate();
  const sync = useTripOutbox(trip);

  if (isLoading) {
    return (
      <>
        <DriverHeader trip={null} title="Run sheet" />
        <MobileSheet wide>
          <PhoneSheetSkeleton lines={3} label="Loading your run sheet…" />
        </MobileSheet>
      </>
    );
  }

  if (problem === 'offline' || problem === 'failed') {
    return (
      <>
        <DriverHeader trip={null} title="Run sheet" />
        <MobileSheet wide>
          <div className="space-y-3">
            <PhoneReadProblem problem={problem} query={query} what="your run sheet" />
          </div>
        </MobileSheet>
      </>
    );
  }

  if (!trip) {
    const own = myCash?.driverTrips ?? [];
    const cash = own.find((t) => t.tripId === lastClosed?.id) ?? null;
    const handover = lastClosed ? handoverState(lastClosed, businessToday(), cash) : null;
    // Earlier trips whose cash the driver still holds
    const earlier = otherTripsOwing(own, lastClosed?.id ?? null);
    return (
      <>
        <DriverHeader trip={null} title="Run sheet" />
        <MobileSheet wide>
          <div className="space-y-3">
            {lastClosed && handover && cash && <CashHandoverCard trip={lastClosed} state={handover} cash={cash} />}
            {earlier.length > 0 && (
              <section className="card p-4 text-sm">
                <div className="mb-1 font-semibold text-slate-900">Still to hand over from earlier trips</div>
                <ul className="space-y-1 text-xs text-slate-700">
                  {earlier.map((t) => (
                    <li key={t.tripId} className="flex flex-wrap justify-between gap-2">
                      <span className="font-mono font-semibold">{t.tripNumber ?? 'A trip'}</span>
                      <span className="tabular-nums">
                        {formatINR(t.cashHeld)}
                        {t.chequeCount > 0 && ` + ${countOf(t.chequeCount, 'cheque')} ${formatINR(t.chequeTotal)}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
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

  // D: a queued start counts as started and a queued delivery as done (both show "Will sync").
  const started = trip.status === 'OUT_FOR_DELIVERY' || sync.startQueued;
  const isDone = (o: OrderView) => o.status === 'DELIVERED' || sync.deliverQueued(o.id);
  const toGo = trip.orders.filter((o) => !isDone(o));
  const finished = trip.orders.filter(isDone);
  const delivered = finished.length;
  const allDone = toGo.length === 0;

  return (
    <>
      <DriverHeader trip={trip} title="Run sheet" />
      <MobileSheet wide>
        <div className="space-y-4">
          <TripCard trip={trip} />
          {/* 0.2.0 9d: the trip's manifest PDF (the loading list), which the route lets a driver read for the driver's own trip; 48 px */}
          <DocumentButton label="Manifest" title={`Manifest ${trip.tripNumber}`} doc={manifestDoc(trip.id)} access={DESK_ACCESS.tripManifestPdf} size="lg" className="w-full" />

          {(trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED' || trip.status === 'STAGED') && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
              <span>Cash goes to {trip.collector ? `${shortName(trip.collector.fullName)} (collector)` : 'the billing counter'}.</span>
              <HandoverButton kind="TRIP" tripId={trip.id} doc={trip.tripNumber} holderId={trip.driverId} />
            </div>
          )}

          {(trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED') && <WaitingForRelease trip={trip} />}

          {trip.status === 'STAGED' && sync.startQueued && (
            <section className="card flex items-start gap-3 p-4">
              <CloudUpload className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="text-sm">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                  Trip start saved on this phone <SyncChip refKey={`trip:${trip.id}`} op="startTrip" />
                </div>
                <div className="text-xs text-slate-600">You can deliver now; everything syncs in order when you're back online.</div>
              </div>
            </section>
          )}

          {trip.status === 'STAGED' && !sync.startQueued && !canStart && (
            <section className="card p-4 text-sm text-slate-600">Released and ready to start. The driver starts the run with the odometer reading.</section>
          )}

          {trip.status === 'STAGED' && !sync.startQueued && canStart && <StartForm trip={trip} />}

          <RemovedStops trip={trip} />

          {started && (
            <div className="px-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-semibold text-slate-800">
                  {delivered} of {countOf(trip.orders.length, 'stop')} delivered
                </span>
                <span className="text-xs text-slate-600">{trip.startOdometer != null ? `Started at ${formatKm(trip.startOdometer)} km${trip.takenFromYard ? ` · from ${trip.takenFromYard}` : ''}` : 'Start waiting to sync'}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-teal-500 transition-all" style={{ width: `${(delivered / trip.orders.length) * 100}%` }} />
              </div>
            </div>
          )}

          {started && allDone && !sync.closeQueued && canStart && (
            <Button size="xl" variant="success" className="w-full" onClick={() => navigate('/driver/trip-end')}>
              <Flag className="h-5 w-5" /> All stops done: close trip
            </Button>
          )}
          {toGo.length > 0 && (
            <ol className="grid gap-3 md:grid-cols-2">
              {toGo.map((o, i) => (
                <StopCard key={o.id} order={o} next={started && i === 0} canOpen={started && !sync.closeQueued} />
              ))}
            </ol>
          )}
          <DeliveredStops orders={finished} open={allDone} />
          {sync.closeQueued && (
            <section className="card flex items-start gap-3 p-4">
              <CloudUpload className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="text-sm">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                  Trip close saved on this phone <SyncChip refKey={`trip:${trip.id}`} op="completeTrip" />
                </div>
                <div className="text-xs text-slate-600">It closes, and the vehicle is recorded at its yard, once the phone is back online.</div>
              </div>
            </section>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
