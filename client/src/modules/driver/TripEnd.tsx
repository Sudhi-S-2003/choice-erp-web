// Screen D.4: Trip Closure & End Odometer (prd-requirements.md §4, frontend-ui-spec.md §4.8)
import { ArrowLeft, Banknote, CheckCircle2, Flag, Gauge, QrCode, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useYards } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatINR, formatKm } from '../../lib/format';
import { MobileSheet } from '../../layouts/Layouts';
import type { DeliverInput } from '../../services/schemas';
import { queued, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { YardPicker } from '../../components/YardPicker';
import { DriverHeader, TripCard, useActiveTrip, useTripOutbox } from './RunSheet';

export default function TripEnd() {
  const { trip, isLoading } = useActiveTrip();
  const actor = useActor();
  const navigate = useNavigate();
  const [odo, setOdo] = useState('');
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  const sync = useTripOutbox(trip);
  const close = useQueuedAction(() =>
    queued('completeTrip', [trip!.id, Number(odo), yardId, actor.id], `Close ${trip!.tripNumber} at ${odo} km, parked at ${yards.find((y) => y.id === yardId)?.name ?? 'a yard'}`, [`trip:${trip!.id}`]),
  );

  if (isLoading) return null;
  if (!trip || (trip.status !== 'OUT_FOR_DELIVERY' && !sync.startQueued) || sync.closeQueued) {
    return (
      <>
        <DriverHeader trip={null} title="Close trip" />
        <MobileSheet>
          <div className="card p-6 text-center text-sm text-slate-600">
            {sync.closeQueued ? 'Trip close saved on this phone; it syncs when you are back online.' : 'No trip on the road right now.'}{' '}
            <Link to="/driver/run-sheet" className="font-semibold text-teal-700">
              Back to run sheet
            </Link>
          </div>
        </MobileSheet>
      </>
    );
  }

  // D: deliveries saved on this phone while offline count as done; their collection is counted too.
  const pending = trip.orders.filter((o) => o.status !== 'DELIVERED' && !sync.deliverQueued(o.id));
  const queuedCollection = sync.queuedFor().flatMap((i) => (i.args[1] as DeliverInput).collection ?? []);
  const sumMode = (mode: 'CASH' | 'UPI' | 'CHEQUE') =>
    round2(
      trip.orders.flatMap((o) => o.receipts).reduce((s, r) => s + r.components.filter((c) => c.mode === mode).reduce((a, c) => a + c.amount, 0), 0) +
        queuedCollection.filter((c) => c.mode === mode).reduce((a, c) => a + c.amount, 0),
    );
  const cash = sumMode('CASH');
  const upi = sumMode('UPI');
  const cheque = sumMode('CHEQUE');
  const start = trip.startOdometer ?? sync.queuedStartOdometer ?? trip.vehicle.currentOdometer;
  const end = Number(odo);
  const distance = odo !== '' ? round2(end - start) : null;
  const odoError = odo !== '' && end <= start ? `Must be greater than the start reading of ${formatKm(start)} km.` : null;

  return (
    <>
      <DriverHeader
        trip={trip}
        title="Close trip"
        back={
          <Link to="/driver/run-sheet" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Run sheet
          </Link>
        }
      />
      <MobileSheet>
        <div className="space-y-3">
          <TripCard trip={trip} />

          <section className="card p-4">
            <div className="mb-2 font-semibold">Trip summary</div>
            <ul className="divide-y divide-slate-100 text-sm">
              {trip.orders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    {o.status === 'DELIVERED' || sync.deliverQueued(o.id) ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <span className="h-4 w-4 shrink-0 rounded-full border-2 border-amber-400" />}
                    <span className="truncate">
                      {o.tripStopPriority}. {o.customer.name}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">{o.amountReceived > 0 ? formatINR(o.amountReceived) : o.paymentMode === 'CREDIT' ? 'Credit' : '—'}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-yellow-100 px-3 py-2.5 text-yellow-950">
                <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider">
                  <Banknote className="h-3.5 w-3.5" /> Cash to hand over
                </div>
                <div className="text-xl font-semibold tabular-nums">{formatINR(cash)}</div>
              </div>
              <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-violet-900">
                <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider">
                  <QrCode className="h-3.5 w-3.5" /> UPI (already in bank)
                </div>
                <div className="text-xl font-semibold tabular-nums">{formatINR(upi)}</div>
              </div>
            </div>
            {trip.cheques.length > 0 && (
              <div className="mt-2 rounded-xl bg-sky-50 px-3 py-2.5 text-sky-950">
                <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider">
                  <ScrollText className="h-3.5 w-3.5" /> Cheques to hand over · {trip.cheques.length}
                </div>
                <div className="text-xl font-semibold tabular-nums">{formatINR(cheque)}</div>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {trip.cheques.map((c) => (
                    <li key={`${c.receiptId}-${c.number}`}>
                      {c.number} · {c.bankName} · {c.customer}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {pending.length > 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              {pending.length} stop(s) still pending. Complete every delivery before closing the trip.
            </div>
          ) : (
            <section className="card space-y-3 p-4">
              <div className="flex items-center gap-2 font-semibold">
                <Gauge className="h-5 w-5 text-teal-600" /> End of run
              </div>
              <label className="block">
                <span className="label">Ending odometer (km)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  className={cx('input-lg text-right text-xl font-semibold tabular-nums', odoError && 'border-rose-400')}
                  value={odo}
                  onChange={(e) => setOdo(e.target.value)}
                  placeholder={String(start)}
                />
                {odoError && <span className="text-xs text-rose-600">{odoError}</span>}
              </label>
              <div>
                <span className="label">Parked at (yard)</span>
                <YardPicker value={yardId} onChange={setYardId} />
              </div>
              <div className="flex items-center justify-between rounded-xl bg-teal-50 px-3 py-2.5 text-sm text-teal-900">
                <span>Total trip distance</span>
                <b className="text-lg tabular-nums">{distance != null && !odoError ? `${formatKm(distance)} km` : '—'}</b>
              </div>
              <Button
                size="xl"
                className="w-full bg-teal-600 shadow-teal-600/20 hover:bg-teal-700 disabled:bg-teal-300"
                disabled={odo === '' || !!odoError || !yardId || close.isPending}
                onClick={() =>
                  close.mutate(undefined, {
                    onQueued: () => navigate('/driver/run-sheet'),
                    onSuccess: (r) => {
                      toast.success(
                        `${trip.tripNumber} closed · ${formatKm(r.totalDistance)} km. Vehicle is free for the next run.${cash > 0 ? ` Hand ${formatINR(cash)} cash to ${trip.collector ? `${trip.collector.fullName.split(' (')[0]} (collector)` : 'the billing counter'}.` : ''}${trip.cheques.length ? ` Hand over ${trip.cheques.length} cheque(s) too.` : ''}`,
                      );
                      navigate('/driver/run-sheet');
                    },
                  })
                }
              >
                <Flag className="h-5 w-5" /> Close trip & submit run-sheet
              </Button>
            </section>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
