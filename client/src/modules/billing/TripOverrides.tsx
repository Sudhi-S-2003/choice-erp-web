// D: trips on the road and the supervisor's overrides — add a stop, take an undelivered stop back to
// the depot, or move it to another open trip. Billing sees the same list read-only. Each override needs
// a reason and lands in the activity log (Dispatch: "Trip override: …").
import { ArrowRightLeft, MapPin, PackagePlus, Route, ShieldCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Button, Modal, StatusBadge, TripBadge, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOverrideOptions } from '../../hooks/useApi';
import { formatINR } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { api } from '../../services/api';
import type { OrderView, TripView } from '../../services/views';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';

export function TripsOnRoad({ trips, onOpen }: { trips: TripView[]; onOpen: (tripId: string) => void }) {
  const { can, id: actorId } = useActor();
  const supervisor = can(DEMO_ACCESS.tripOverride);
  const [adding, setAdding] = useState<TripView | null>(null);
  const [moving, setMoving] = useState<OrderView | null>(null);
  const remove = useAction((v: { orderId: string; reason: string }) => api.removeStop(v.orderId, v.reason, actorId));
  const onRoad = trips.filter((t) => t.status === 'OUT_FOR_DELIVERY');
  if (onRoad.length === 0) return null;

  const onRemove = async (o: OrderView) => {
    const reason = await askNote({
      title: `Take ${o.orderNo} off ${o.trip?.tripNumber}?`,
      message: `${o.customer.name}. The goods come back to the depot. ${o.invoiceNo} keeps its invoice${o.einvoice ? ', IRN' : ''}${o.ewayBill ? ' and e-Way Bill' : ''}; it can go out on another trip later.`,
      label: 'Reason (required)',
      confirmLabel: 'Return to depot',
      tone: 'warning',
    });
    if (reason) remove.mutate({ orderId: o.id, reason }, { onSuccess: (r) => toast.info(`${r.orderNo} is returned to the depot, still invoiced as ${r.invoiceNo}.`) });
  };

  return (
    <section className="mt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">On the road</h2>
        <span className="text-xs text-slate-500">
          {supervisor ? 'Supervisor overrides: add a stop, return an undelivered stop to the depot, or move it to another trip. Each needs a reason.' : 'Only the supervisor can change a trip once it has started.'}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {onRoad.map((t) => {
          const delivered = t.orders.filter((o) => o.status === 'DELIVERED').length;
          return (
            <div key={t.id} className="card overflow-hidden border-trip-200">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-trip-200 bg-trip-50 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="font-mono text-sm font-semibold hover:text-brand-700" onClick={() => onOpen(t.id)}>
                      {t.tripNumber}
                    </button>
                    <TripBadge status={t.status} />
                  </div>
                  <div className="text-xs text-slate-500">
                    {t.vehicle.regNumber} · {shortName(t.driver.fullName)} · {t.routeName}
                    {t.takenFromYard && ` · from ${t.takenFromYard}`}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  {delivered}/{t.orders.length} delivered
                  {supervisor && (
                    <Button size="sm" variant="secondary" offline="pause" onClick={() => setAdding(t)}>
                      <PackagePlus className="h-3.5 w-3.5" /> Add stop
                    </Button>
                  )}
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {t.orders.map((o) => (
                  <li key={o.id} className="px-4 py-2.5 text-sm">
                    <div className="flex items-start gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">{o.tripStopPriority}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="whitespace-nowrap font-mono text-xs font-semibold">{o.invoiceNo ?? o.orderNo}</span>
                          <span className="font-medium">{o.customer.name}</span>
                          <StatusBadge status={o.status} />
                        </div>
                        <div className="text-xs text-slate-500">
                          {unitsSummary([o])} · {formatINR(o.grandTotal)} · {o.collectable > 0 ? `COD ${formatINR(o.collectable)}` : o.paymentMode === 'CREDIT' ? 'credit' : 'paid'}
                        </div>
                      </div>
                    </div>
                    {supervisor && o.status === 'OUT_FOR_DELIVERY' && (
                      <div className="mt-1 flex justify-end gap-1">
                        <Button size="sm" variant="ghost" offline="pause" disabled={remove.isPending} onClick={() => setMoving(o)}>
                          <ArrowRightLeft className="h-3.5 w-3.5" /> Move
                        </Button>
                        <Button size="sm" variant="ghost" offline="pause" className="text-rose-700" disabled={remove.isPending} onClick={() => onRemove(o)}>
                          <Undo2 className="h-3.5 w-3.5" /> Return to depot
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
                {t.orders.length === 0 && <li className="px-4 py-3 text-sm text-slate-400">No stops left on this trip.</li>}
              </ul>
              {t.removedStops.length > 0 && (
                <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-xs text-slate-500">
                  Taken off: {t.removedStops.map((r) => `${r.orderNo} (${r.movedTo ? `moved to ${r.movedTo}` : 'returned to depot'})`).join(', ')}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <AddStopModal trip={adding} onClose={() => setAdding(null)} />
      <MoveStopModal order={moving} onClose={() => setMoving(null)} />
    </section>
  );
}

function AddStopModal({ trip, onClose }: { trip: TripView | null; onClose: () => void }) {
  const { id: actorId } = useActor();
  const { data: options } = useOverrideOptions();
  const [orderId, setOrderId] = useState('');
  const [freight, setFreight] = useState('');
  const [reason, setReason] = useState('');
  const add = useAction(() => api.addStop(trip!.id, { orderId, reason, extraCharges: Number(freight) || 0 }, actorId));
  const close = () => {
    setOrderId('');
    setFreight('');
    setReason('');
    onClose();
  };
  const order = options?.addable.find((o) => o.id === orderId);
  const returned = order?.status === 'RETURNED_TO_DEPOT';
  return (
    <Modal
      open={!!trip}
      onClose={close}
      size="md"
      title={`Add a stop to ${trip?.tripNumber ?? ''}`}
      subtitle={trip ? `${trip.vehicle.regNumber} · ${shortName(trip.driver.fullName)} is on the road. Your confirmation stands in for the gate's load check.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!orderId || !reason.trim() || add.isPending}
            onClick={() =>
              add.mutate(undefined, {
                onSuccess: (r) => {
                  toast.success(
                    `${r.orderNo} is stop ${r.stop} on ${r.tripNumber}: ${r.reused ? `same invoice ${r.invoiceNo}, e-Way Bill Part B updated` : `invoice ${r.invoiceNo}${r.irn ? ', e-Invoice' : ''}${r.ewbNo ? `, e-Way Bill ${r.ewbNo}` : ''}`}. It is on the driver's run sheet.`,
                  );
                  close();
                },
              })
            }
          >
            <ShieldCheck className="h-4 w-4" /> Confirm loaded & add stop
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {!options?.addable.length ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-3 py-5 text-center text-sm text-slate-500">No verified delivery order is waiting at the bay.</p>
        ) : (
          <div>
            <span className="label">Order at the dispatch bay</span>
            <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-inset ring-slate-200">
              {options.addable.map((o) => (
                <li key={o.id}>
                  <label className={cx('flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm', o.id === orderId && 'bg-brand-50')}>
                    <input type="radio" name="add-stop" className="mt-1" checked={o.id === orderId} onChange={() => setOrderId(o.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold">{o.invoiceNo ?? o.orderNo}</span>
                        <span className="font-medium">{o.customer.name}</span>
                        {o.status === 'RETURNED_TO_DEPOT' && <StatusBadge status={o.status} />}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3 w-3" /> {o.customer.area} · {unitsSummary([o])} · {formatINR(o.grandTotal)} · {o.paymentMode === 'CREDIT' ? 'credit' : `COD ${o.paymentMode}`}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        {order && !returned && (
          <label className="block">
            <span className="label">Freight ₹ (optional)</span>
            <input type="number" min={0} className="input" value={freight} onChange={(e) => setFreight(e.target.value)} placeholder="0" />
          </label>
        )}
        <label className="block">
          <span className="label">Reason (required)</span>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer called; goods put on the truck at the Chackai gate" />
        </label>
        {order && (
          <div className="rounded-xl bg-violet-50 px-3 py-2 text-xs text-violet-900">
            {returned ? (
              <>
                Already invoiced as <b>{order.invoiceNo}</b>: no new invoice. The e-Way Bill's Part B moves to <b className="font-mono">{trip?.vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b>.
              </>
            ) : (
              <>
                Released now as billing's release would: a tax invoice (FW/FR){order.customer.gstin ? ', an e-Invoice with IRN' : ''}, an e-Way Bill with Part B{' '}
                <b className="font-mono">{trip?.vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b>
                {order.paymentMode === 'CREDIT' ? ', and the amount charged to the account' : `; the driver collects ${formatINR(order.grandTotal + (Number(freight) || 0))}`}.
              </>
            )}{' '}
            It is recorded as <b>loaded outside the gate check</b>.
          </div>
        )}
      </div>
    </Modal>
  );
}

function MoveStopModal({ order, onClose }: { order: OrderView | null; onClose: () => void }) {
  const { id: actorId } = useActor();
  const { data: options } = useOverrideOptions();
  const [toTripId, setToTripId] = useState('');
  const [reason, setReason] = useState('');
  const move = useAction(() => api.moveStop(order!.id, toTripId, reason, actorId));
  const close = () => {
    setToTripId('');
    setReason('');
    onClose();
  };
  const targets = (options?.targets ?? []).filter((t) => t.id !== order?.deliveryTripId);
  const target = targets.find((t) => t.id === toTripId);
  const gate = target && (target.status === 'LOADING' || target.status === 'LOAD_CHECKED');
  return (
    <Modal
      open={!!order}
      onClose={close}
      size="md"
      title={`Move ${order?.invoiceNo ?? ''} to another trip`}
      subtitle={order ? `${order.customer.name}, now stop ${order.tripStopPriority} on ${order.trip?.tripNumber}.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!toTripId || !reason.trim() || move.isPending}
            onClick={() =>
              move.mutate(undefined, {
                onSuccess: (r) => {
                  toast.success(`${r.orderNo} moved from ${r.fromTrip} to ${r.toTrip} as stop ${r.stop}.${r.status === 'LOADING' ? ' Security checks it with that load.' : ' e-Way Bill Part B updated.'}`);
                  close();
                },
              })
            }
          >
            <Route className="h-4 w-4" /> Move stop
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {targets.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-3 py-5 text-center text-sm text-slate-500">No other trip is loading, released or on the road.</p>
        ) : (
          <div>
            <span className="label">Trip</span>
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-inset ring-slate-200">
              {targets.map((t) => (
                <li key={t.id}>
                  <label className={cx('flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm', t.id === toTripId && 'bg-brand-50')}>
                    <input type="radio" name="move-to" checked={t.id === toTripId} onChange={() => setToTripId(t.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold">{t.tripNumber}</span>
                        <TripBadge status={t.status} />
                      </span>
                      <span className="text-xs text-slate-500">
                        {t.vehicle.regNumber} · {shortName(t.driver.fullName)} · {t.routeName} · {t.orders.length} stop(s)
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className="block">
          <span className="label">Reason (required)</span>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Second truck is passing the customer; first one is running late" />
        </label>
        {target && (
          <div className="rounded-xl bg-violet-50 px-3 py-2 text-xs text-violet-900">
            {gate ? (
              <>
                {target.tripNumber} is still at the bay: the order joins its normal security load check, and the e-Way Bill's Part B moves to its vehicle when billing releases it.
              </>
            ) : (
              <>
                The e-Way Bill's Part B moves to <b className="font-mono">{target.vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b> now and the change is logged.
                {target.status === 'STAGED' && ' The trip is already released: it is recorded as loaded outside the gate check.'}
              </>
            )}{' '}
            Same invoice; {order?.collectable ? `${shortName(target.driver.fullName)} collects ${formatINR(order.collectable)} on delivery.` : 'nothing to collect.'}
          </div>
        )}
      </div>
    </Modal>
  );
}
