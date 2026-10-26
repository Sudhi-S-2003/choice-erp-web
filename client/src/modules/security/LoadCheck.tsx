// C1 security app, screen 2: one truck. Every order's lines with item, batch, quantity and unit; security
// ticks each line as loaded, flags a short or missing line (the order goes back to the godown as a
// RECHECK), and signs the load off once every order is on the truck with every line ticked.
import { AlertTriangle, ArrowLeft, Check, CheckCheck, RotateCcw, ShieldCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, Segmented, StatusBadge, TripBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useTrip } from '../../hooks/useApi';
import { formatDateTime, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { ClaimBar } from '../staff/Handover';
import type { OrderLineView, OrderView } from '../../services/views';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { ExpiryBadge } from '../inventory/PickVerify';
import { askNote } from '../../store/noteDialog';

/** Why an order on the truck cannot be ticked right now. */
function awayNote(o: OrderView) {
  switch (o.status) {
    case 'RECHECK':
      return `With the godown for a recheck: ${o.recheckReason ?? ''}`;
    case 'PENDING_INVENTORY':
      return 'Billing changed this order; the changed lines are with the godown to pick.';
    case 'DISCREPANCY_FLAGGED':
      return 'The godown found a shortage; billing is resolving it.';
    case 'CREDIT_HOLD':
      return 'On credit hold after an edit; waiting for the supervisor.';
    default:
      return null;
  }
}

interface Flag {
  lineId: string;
  issue: 'SHORT' | 'MISSING';
  found: string;
  reason: string;
}

export default function LoadCheck() {
  const { id } = useParams();
  const { data: trip, isLoading } = useTrip(id);
  const actor = useActor();
  const [flag, setFlag] = useState<Flag | null>(null);

  // D (offline mode): ticks, flags, rechecks and the sign-off wait in the outbox without a connection.
  const outboxItems = useOutbox((s) => s.items);
  const orderNo = (orderId: string) => trip?.orders.find((o) => o.id === orderId)?.orderNo ?? '';
  const mark = useQueuedAction((v: { orderId: string; lineIds: string[]; loaded: boolean }) =>
    queued('markLoaded', [v.orderId, v.lineIds, v.loaded, actor.id], `${v.loaded ? 'Tick' : 'Untick'} ${v.lineIds.length} line(s) of ${orderNo(v.orderId)}`, [`order:${v.orderId}`, ...v.lineIds.map((l) => `line:${l}`)]),
  );
  const sendFlag = useQueuedAction((v: { orderId: string; flag: Flag }) =>
    queued(
      'flagLoadLine',
      [v.orderId, { lineId: v.flag.lineId, issue: v.flag.issue, foundQty: v.flag.issue === 'SHORT' ? Number(v.flag.found) : undefined, reason: v.flag.reason }, actor.id],
      `Flag a line of ${orderNo(v.orderId)} ${v.flag.issue === 'SHORT' ? 'short' : 'missing'}`,
      [`order:${v.orderId}`, `line:${v.flag.lineId}`],
    ),
  );
  const recheck = useQueuedAction((v: { orderId: string; reason: string }) => queued('requestRecheck', [v.orderId, v.reason, actor.id], `Recheck ${orderNo(v.orderId)}`, [`order:${v.orderId}`]));
  const signOff = useQueuedAction(() => queued('signOffLoad', [id!, actor.id], `Sign off the load of ${trip?.tripNumber ?? ''}`, [`trip:${id}`]));

  if (isLoading) return null;
  if (!trip) return <p className="p-4 text-slate-500">Trip not found.</p>;

  // A tick waiting in the outbox counts as made; an order flagged or sent for a recheck counts as away.
  const queuedTick = (lineId: string) => {
    const item = [...outboxItems].reverse().find((i) => i.op === 'markLoaded' && i.refs.includes(`line:${lineId}`));
    return item ? (item.args[2] as boolean) : null;
  };
  const isLoaded = (l: OrderLineView) => queuedTick(l.id) ?? l.loaded;
  const sentBack = (o: OrderView) => outboxItems.some((i) => (i.op === 'flagLoadLine' || i.op === 'requestRecheck') && i.refs.includes(`order:${o.id}`));
  const signOffQueued = outboxItems.some((i) => i.op === 'signOffLoad' && i.refs.includes(`trip:${trip.id}`));
  const onTruckOrders = trip.orders.filter((o) => (o.status === 'LOADING' || o.status === 'LOAD_CHECKED') && !sentBack(o));
  const truckLines = onTruckOrders.flatMap((o) => o.items);
  const p = { ticked: truckLines.filter(isLoaded).length, lines: truckLines.length, away: trip.orders.length - onTruckOrders.length };
  const checkable = trip.status === 'LOADING' && !signOffQueued;
  const ready = checkable && trip.orders.length > 0 && p.away === 0 && p.ticked === p.lines;
  const blockers = [p.away > 0 && `${p.away} order(s) are with the godown`, p.ticked < p.lines && `${p.lines - p.ticked} line(s) not ticked`].filter(Boolean);

  const askRecheck = async (o: OrderView) => {
    const reason = await askNote({ title: `Send ${o.orderNo} for a recheck?`, message: 'The godown checks the pick again.', label: 'Why should the godown recheck it?', confirmLabel: 'Request recheck', tone: 'warning' });
    if (!reason) return;
    recheck.mutate({ orderId: o.id, reason }, { onSuccess: () => toast.warning(`${o.orderNo} sent back to the godown for a recheck.`) });
  };

  const flagValid = (l: OrderLineView, f: Flag) => f.reason.trim().length > 0 && (f.issue === 'MISSING' || (f.found !== '' && Number(f.found) >= 0 && Number(f.found) < l.requestedQty));

  return (
    <div>
      <MobileHeader
        subtitle={
          <Link to="/security/trips" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Trucks · {trip.tripNumber}
          </Link>
        }
        title={trip.vehicle.regNumber}
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">
              {p.ticked}/{p.lines}
            </div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">loaded</div>
          </div>
        }
      />
      <MobileSheet>
        <div className="space-y-3">
          <section className="card tint-trip p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-sm">
                <div className="font-semibold text-slate-900">{trip.vehicle.model}</div>
                <div className="text-xs text-slate-500">
                  Driver {shortName(trip.driver.fullName)} · {trip.routeName}
                </div>
              </div>
              <TripBadge status={trip.status} />
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-black/5">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${p.lines ? (p.ticked / p.lines) * 100 : 0}%` }} />
            </div>
            {checkable && <ClaimBar className="mt-3" kind="LOAD_CHECK" id={trip.id} doc={trip.tripNumber} holderId={trip.securityId} />}
            {checkable && trip.securityId && trip.securityId !== actor.id && (
              <p className="mt-2 text-xs text-rose-600">{shortName(trip.securityUser?.fullName ?? '')} is checking this truck; ask them to hand it over before you tick or sign off.</p>
            )}
            {trip.status === 'LOAD_CHECKED' && (
              <p className="mt-2 text-xs text-violet-700">
                Signed off by {trip.loadCheckedByUser ? shortName(trip.loadCheckedByUser.fullName) : 'security'} {trip.loadCheckedAt && formatDateTime(trip.loadCheckedAt)}. Billing releases the trip with its invoices next.
              </p>
            )}
          </section>

          {trip.orders.map((o) => {
            const note = awayNote(o);
            const onTruck = (o.status === 'LOADING' || o.status === 'LOAD_CHECKED') && !sentBack(o);
            const allTicked = o.items.every(isLoaded);
            return (
              <section key={o.id} className={cx('card overflow-hidden', note ? 'border-alert-200 ring-1 ring-rose-200' : 'border-order-200')}>
                <header className={cx('flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3', note ? 'border-alert-200 bg-alert-50' : 'border-order-200 bg-order-50')}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">{o.tripStopPriority}</span>
                      <span className="font-mono text-sm font-semibold text-slate-500">{o.orderNo}</span>
                      <StatusBadge status={o.status} />
                      <SyncChip refKey={`order:${o.id}`} />
                    </div>
                    <div className="mt-0.5 break-words text-base font-semibold text-slate-900">{o.customer.name}</div>
                  </div>
                  {checkable && o.status === 'LOADING' && onTruck && (
                    <Button size="sm" variant="secondary" disabled={allTicked || mark.isPending} onClick={() => mark.mutate({ orderId: o.id, lineIds: o.items.map((l) => l.id), loaded: true })}>
                      <CheckCheck className="h-3.5 w-3.5" /> Tick all
                    </Button>
                  )}
                </header>
                {note && (
                  <div className="flex items-start gap-2 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span className="min-w-0 break-words">{note}</span>
                  </div>
                )}
                <ul className="divide-y divide-slate-100">
                  {o.items.map((l) => {
                    const f = flag?.lineId === l.id ? flag : null;
                    const canTick = checkable && o.status === 'LOADING' && onTruck;
                    const loaded = isLoaded(l);
                    return (
                      <li key={l.id} className="px-3 py-2.5">
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            disabled={!canTick || mark.isPending}
                            onClick={() => mark.mutate({ orderId: o.id, lineIds: [l.id], loaded: !loaded })}
                            aria-label={loaded ? `Untick ${l.item.name}` : `Tick ${l.item.name} as loaded`}
                            className={cx(
                              'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 transition-colors',
                              loaded ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-white text-slate-300',
                              !canTick && 'opacity-60',
                            )}
                          >
                            <Check className="h-6 w-6" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="text-base font-semibold tabular-nums text-slate-900">
                              {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom}
                            </div>
                            <div className="break-words text-sm text-slate-700">{l.item.name}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              {l.batch && <Badge tone="slate">Batch {l.batch.batchNumber}</Badge>}
                              {l.batch && <ExpiryBadge iso={l.batch.expiryDate} />}
                              <span>{shortGodown(l.godown.name)}</span>
                              <SyncChip refKey={`line:${l.id}`} />
                            </div>
                          </div>
                          {onTruck && checkable && !f && (
                            <button
                              type="button"
                              className="min-h-[44px] shrink-0 rounded-lg px-2 text-xs font-semibold text-rose-700 active:bg-rose-50"
                              onClick={() => setFlag({ lineId: l.id, issue: 'SHORT', found: '', reason: '' })}
                            >
                              Flag
                            </button>
                          )}
                        </div>
                        {f && (
                          <div className="mt-2 space-y-2 rounded-xl bg-rose-50 p-3">
                            <Segmented
                              value={f.issue}
                              onChange={(v) => setFlag({ ...f, issue: v })}
                              options={[
                                { value: 'SHORT', label: 'Short' },
                                { value: 'MISSING', label: 'Missing' },
                              ]}
                            />
                            {f.issue === 'SHORT' && (
                              <label className="block">
                                <span className="label text-rose-700">How many are on the truck?</span>
                                <input type="number" inputMode="decimal" min={0} className="input-lg text-right text-lg font-bold" value={f.found} onChange={(e) => setFlag({ ...f, found: e.target.value })} placeholder={`less than ${l.requestedQty}`} />
                              </label>
                            )}
                            <label className="block">
                              <span className="label text-rose-700">Reason for the godown</span>
                              <textarea className="input text-base" rows={2} value={f.reason} onChange={(e) => setFlag({ ...f, reason: e.target.value })} placeholder="Only 18 cartons came out of the godown" />
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <Button size="lg" variant="secondary" onClick={() => setFlag(null)}>
                                Cancel
                              </Button>
                              <Button
                                size="lg"
                                variant="danger"
                                disabled={!flagValid(l, f) || sendFlag.isPending}
                                onClick={() =>
                                  sendFlag.mutate(
                                    { orderId: o.id, flag: f },
                                    {
                                      onSuccess: () => {
                                        setFlag(null);
                                        toast.warning(`${o.orderNo} sent back to the godown for a recheck.`);
                                      },
                                    },
                                  )
                                }
                              >
                                <AlertTriangle className="h-4 w-4" /> Send to recheck
                              </Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {onTruck && checkable && (
                  <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-3 py-2">
                    {o.status === 'LOADING' && o.items.some(isLoaded) && (
                      <Button size="sm" variant="ghost" onClick={() => mark.mutate({ orderId: o.id, lineIds: o.items.map((l) => l.id), loaded: false })}>
                        <Undo2 className="h-3.5 w-3.5" /> Untick all
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => askRecheck(o)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Request recheck
                    </Button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </MobileSheet>
      {signOffQueued && (
        <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-center gap-2 text-sm font-semibold text-slate-800">
            Sign-off saved on this phone <SyncChip refKey={`trip:${trip.id}`} op="signOffLoad" />
          </div>
        </div>
      )}
      {checkable && (
        <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
          <div className="mx-auto max-w-md">
            <Button
              size="xl"
              variant="success"
              className="w-full"
              disabled={!ready || signOff.isPending}
              onClick={() => signOff.mutate(undefined, { onSuccess: (r) => toast.success(`${r.tripNumber} load checked. Billing can release it now.`) })}
            >
              <ShieldCheck className="h-5 w-5" /> Sign off load check
            </Button>
            {!ready && blockers.length > 0 && <p className="mt-1 text-center text-xs text-slate-500">{blockers.join(' · ')}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
