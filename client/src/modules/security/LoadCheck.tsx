// C1 security app, screen 2: one truck. Every order's lines with item, batch, quantity and unit; security
// ticks each line as loaded, flags a short or missing line (the order goes back to the godown as a
// RECHECK), and signs the load off once every order is on the truck with every line ticked.
import { AlertTriangle, ArrowLeft, Check, CheckCheck, Loader2, RotateCcw, ShieldCheck, Truck, Undo2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { countOf, plural, shortName } from '../../lib/format';
import { Badge, HeroStat, Button, EmptyState, NumberInput, Segmented, StatusBadge, TextArea, TripBadge, cx } from '../../components/ui';
import { Pagination } from '../../components/Pagination';
import { useActor } from '../../hooks/useActor';
import { DESK_BY_NAME } from '../../auth/deskAccess';
import { useTrip } from '../../hooks/useApi';
import { usePager } from '../../hooks/usePager';
import { formatQty } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { ClaimBar } from '../staff/Handover';
import type { OrderLineView, OrderView } from '../../domain/views';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { ExpiryBadge } from '../inventory/PickVerify';
import { PhoneReadProblem, PhoneSheetSkeleton, readProblem } from '../inventory/PhoneSkeletons';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { loadSignOffReview } from '../driver/driverReviews';
import { batchLabel } from '../../domain/inventory';

const NO_ORDERS: OrderView[] = [];
const ORDERS_PER_PAGE = 25;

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
  const tripQ = useTrip(id);
  const { data: trip } = tripQ;
  const problem = readProblem(tripQ);
  const actor = useActor();
  const navigate = useNavigate();
  const [flag, setFlag] = useState<Flag | null>(null);
  // Which button's write is on its way ("all:<order>", "tick:<line>", …): that one turns, the others only wait
  const [working, setWorking] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Paging only splits a long truck's list of orders, 25 to a page, so the phone is not one endless scroll. Every count
  // (lines ticked, orders away), the sign-off check (every order on the truck, every line ticked) and its blockers read
  // ALL the trip's orders, never this page; "Tick all" works on one order, so nothing here needs to see the other pages.
  const pager = usePager(trip?.orders ?? NO_ORDERS, id ?? '', ORDERS_PER_PAGE);

  // D (offline mode): ticks, flags, rechecks and the sign-off wait in the outbox without a connection.
  const outboxItems = useOutbox((s) => s.items);
  const orderNo = (orderId: string) => trip?.orders.find((o) => o.id === orderId)?.orderNo ?? '';
  const mark = useQueuedAction((v: { orderId: string; lineIds: string[]; loaded: boolean }) =>
    queued('markLoaded', [v.orderId, v.lineIds, v.loaded, actor.id], `${v.loaded ? 'Tick' : 'Untick'} ${countOf(v.lineIds.length, 'line')} of ${orderNo(v.orderId)}`, [`order:${v.orderId}`, ...v.lineIds.map((l) => `line:${l}`)]),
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

  if (!trip) {
    return (
      <div>
        <MobileHeader
          subtitle={
            <Link to="/security/trips" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" /> Trucks
            </Link>
          }
          title="Load check"
        />
        <MobileSheet>
          {problem === 'loading' ? (
            <PhoneSheetSkeleton lines={4} label="Loading the truck's checklist…" />
          ) : problem === 'offline' || problem === 'failed' ? (
            <PhoneReadProblem problem={problem} query={tripQ} what="the truck's checklist" />
          ) : (
            <EmptyState
              icon={Truck}
              title="Trip not found"
              description="Billing may have released or cancelled it. Go back to the trucks on the bay to see what is still loading."
              actionLabel="Back to trucks"
              onAction={() => navigate('/security/trips')}
            />
          )}
        </MobileSheet>
      </div>
    );
  }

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
  // Ticking, flagging and signing off are the gate's own work (dispatch:gate_check held by name): the supervisor's `*` and
  // anyone else who can open the desk see the load read-only instead of buttons the service would refuse
  const guard = actor.canByName(DESK_BY_NAME.gateCheck);
  // The check is this guard's to take (claim or ask for it): the claim bar shows while the truck is loading
  const gateWork = guard && trip.status === 'LOADING' && !signOffQueued;
  // Held by another guard: the service refuses every tick, flag and sign-off but theirs (409, assertLoadCheckHolder), so
  // the controls wait, as a pick claimed by someone else does, until they hand it over
  const heldByOther = !!trip.securityId && trip.securityId !== actor.id;
  const checkable = gateWork && !heldByOther;
  const ready = checkable && trip.orders.length > 0 && p.away === 0 && p.ticked === p.lines;
  const blockers = [p.away > 0 && `${countOf(p.away, 'order')} ${plural(p.away, 'is', 'are')} with the godown`, p.ticked < p.lines && `${countOf(p.lines - p.ticked, 'line')} not ticked`].filter(Boolean);
  // A long truck runs to more than one page: say which pages still hold an order away or a line not ticked, so the guard
  // goes straight there instead of paging through to find it
  const onTruckIds = new Set(onTruckOrders.map((o) => o.id));
  const openPages =
    pager.total > pager.pageSize
      ? [...new Set(trip.orders.flatMap((o, i) => (!onTruckIds.has(o.id) || !o.items.every(isLoaded) ? [Math.floor(i / pager.pageSize) + 1] : [])))].sort((a, b) => a - b)
      : [];
  const nextOpenPage = openPages.find((pg) => pg !== pager.page) ?? null;
  const goToPage = (pg: number) => {
    pager.setPage(pg);
    listRef.current?.scrollIntoView({ block: 'start' });
  };

  // Sent: the messages below; kept on the phone (offline): the outbox says each one is saved and will sync.
  // A single tick shows in its own box, so it has no message.
  const markAll = (o: OrderView, loaded: boolean) => {
    const lineIds = o.items.map((l) => l.id);
    setWorking(`${loaded ? 'all' : 'none'}:${o.id}`);
    mark.mutate(
      { orderId: o.id, lineIds, loaded },
      { onSuccess: () => toast.success(loaded ? `All ${countOf(lineIds.length, 'line')} of ${o.orderNo} ticked as loaded.` : `${o.orderNo}: every line unticked.`, { key: 'load-tick-all' }) },
    );
  };

  const askRecheck = async (o: OrderView) => {
    const reason = await askNote({ title: `Send ${o.orderNo} for a recheck?`, message: 'The godown checks the pick again.', label: 'Why should the godown recheck it?', confirmLabel: 'Request recheck', tone: 'warning' });
    if (!reason) return;
    setWorking(`recheck:${o.id}`);
    recheck.mutate({ orderId: o.id, reason }, { onSuccess: () => toast.warning(`${o.orderNo} sent back to the godown for a recheck.`) });
  };

  const flagValid = (l: OrderLineView, f: Flag) => f.reason.trim().length > 0 && (f.issue === 'MISSING' || (f.found !== '' && Number(f.found) >= 0 && Number(f.found) < l.requestedQty));

  return (
    <div className={cx((checkable || signOffQueued) && 'pb-16')}>
      <MobileHeader
        subtitle={
          <Link to="/security/trips" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Trucks · {trip.tripNumber}
          </Link>
        }
        title={trip.vehicle.regNumber}
        right={
          <HeroStat label="loaded" value={<>{p.ticked}/{p.lines}</>} />
        }
      />
      <MobileSheet>
        <div className="space-y-3">
          <section className="card tint-trip p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-sm">
                <div className="font-semibold text-slate-900">{trip.vehicle.model}</div>
                <div className="text-xs text-slate-600">
                  Driver {shortName(trip.driver.fullName)} · {trip.routeName}
                </div>
              </div>
              <TripBadge status={trip.status} />
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-black/5">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${p.lines ? (p.ticked / p.lines) * 100 : 0}%` }} />
            </div>
            {!guard && trip.status === 'LOADING' && (
              <p className="mt-3 text-xs text-slate-600">View only: a gate guard ticks the lines and signs off the load.</p>
            )}
            {gateWork && <ClaimBar className="mt-3" kind="LOAD_CHECK" id={trip.id} doc={trip.tripNumber} holderId={trip.securityId} />}
            {gateWork && heldByOther && (
              <p className="mt-2 text-xs text-rose-600">{shortName(trip.securityUser?.fullName ?? '') || 'Another guard'} is checking this truck; ask them to hand it over before you tick or sign off.</p>
            )}
            {trip.status === 'LOAD_CHECKED' && (
              <p className="mt-2 text-xs text-violet-700">
                Signed off by {trip.loadCheckedByUser ? shortName(trip.loadCheckedByUser.fullName) : 'security'} {trip.loadCheckedAt && formatInstant(trip.loadCheckedAt)}. Billing releases the trip with its invoices next.
              </p>
            )}
          </section>

          <div ref={listRef} className="relative scroll-mt-4 space-y-3">
          {pager.rows.map((o) => {
            const note = awayNote(o);
            const onTruck = (o.status === 'LOADING' || o.status === 'LOAD_CHECKED') && !sentBack(o);
            const allTicked = o.items.every(isLoaded);
            return (
              <section key={o.id} className={cx('card overflow-hidden', note ? 'border-alert-200 ring-1 ring-rose-200' : 'border-order-200')}>
                <header className={cx('flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3', note ? 'border-alert-200 bg-alert-50' : 'border-order-200 bg-order-50')}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">{o.tripStopPriority}</span>
                      <span className="font-mono text-sm font-semibold text-slate-600">{o.orderNo}</span>
                      <StatusBadge status={o.status} />
                      <SyncChip refKey={`order:${o.id}`} />
                    </div>
                    <div className="mt-0.5 break-words text-base font-semibold text-slate-900">{o.customer.name}</div>
                  </div>
                  {checkable && o.status === 'LOADING' && onTruck && (
                    <Button
                      size="lg"
                      variant="secondary"
                      disabled={allTicked}
                      busy={mark.isPending && working === `all:${o.id}`}
                      busyLabel="Ticking…"
                      onClick={() => markAll(o, true)}
                    >
                      <CheckCheck className="h-4 w-4" /> Tick all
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
                    const ticking = mark.isPending && working === `tick:${l.id}`;
                    // One item can be here twice, once a godown
                    const lineName = [l.item.name, shortGodown(l.godown.name)].filter(Boolean).join(', ');
                    return (
                      <li key={l.id} className="px-3 py-2.5">
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            // Stays focusable while the tick saves (a disabled button would throw keyboard focus onto the page)
                            disabled={!canTick}
                            aria-disabled={mark.isPending || undefined}
                            onClick={() => {
                              if (mark.isPending) return;
                              setWorking(`tick:${l.id}`);
                              mark.mutate({ orderId: o.id, lineIds: [l.id], loaded: !loaded });
                            }}
                            // Only the gate can tick; for anyone else the box just shows the state, and says so
                            aria-label={canTick ? (loaded ? `Untick ${lineName}` : `Tick ${lineName} as loaded`) : `${lineName}: ${loaded ? 'loaded' : 'not loaded yet'}`}
                            aria-busy={ticking || undefined}
                            className={cx(
                              'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 transition-colors',
                              loaded ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-white text-slate-300',
                              !canTick && 'opacity-60',
                              ticking && 'cursor-progress',
                            )}
                          >
                            {ticking ? <Loader2 className={cx('h-6 w-6 animate-spin', !loaded && 'text-slate-500')} aria-hidden /> : <Check className="h-6 w-6" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="text-base font-semibold tabular-nums text-slate-900">
                              {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom}
                            </div>
                            <div className="break-words text-sm text-slate-700">{l.item.name}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                              {l.batch && <Badge tone="slate">Batch {batchLabel(l.batch)}</Badge>}
                              {l.batch && <ExpiryBadge iso={l.batch.expiryDate} />}
                              <span>{shortGodown(l.godown.name)}</span>
                              <SyncChip refKey={`line:${l.id}`} />
                            </div>
                          </div>
                          {onTruck && checkable && !f && (
                            <button
                              type="button"
                              className="min-h-[48px] shrink-0 rounded-lg px-2 text-xs font-semibold text-rose-700 active:bg-rose-50"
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
                                <NumberInput large inputMode="decimal" min={0} className="text-right text-lg font-bold" value={f.found} onChange={(e) => setFlag({ ...f, found: e.target.value })} placeholder={`less than ${l.requestedQty}`} />
                              </label>
                            )}
                            <label className="block">
                              <span className="label text-rose-700">Reason for the godown</span>
                              <TextArea large minRows={2} value={f.reason} onChange={(e) => setFlag({ ...f, reason: e.target.value })} placeholder="Only 18 cartons came out of the godown" />
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <Button size="lg" variant="secondary" onClick={() => setFlag(null)}>
                                Cancel
                              </Button>
                              <Button
                                size="lg"
                                variant="danger"
                                disabled={!flagValid(l, f)}
                                busy={sendFlag.isPending}
                                busyLabel="Sending…"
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
                      <Button
                        size="lg"
                        variant="ghost"
                       
                        busy={mark.isPending && working === `none:${o.id}`}
                        busyLabel="Unticking…"
                        onClick={() => markAll(o, false)}
                      >
                        <Undo2 className="h-4 w-4" /> Untick all
                      </Button>
                    )}
                    <Button
                      size="lg"
                      variant="ghost"
                      className="text-rose-700"
                     
                      busy={recheck.isPending && working === `recheck:${o.id}`}
                      busyLabel="Sending…"
                      onClick={() => askRecheck(o)}
                    >
                      <RotateCcw className="h-4 w-4" /> Request recheck
                    </Button>
                  </div>
                )}
              </section>
            );
          })}
          <Pagination {...pager.bar} noun="orders" />
          </div>
        </div>
      </MobileSheet>
      {signOffQueued && (
        <div data-action-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-center gap-2 text-sm font-semibold text-slate-800">
            Sign-off saved on this phone <SyncChip refKey={`trip:${trip.id}`} op="signOffLoad" />
          </div>
        </div>
      )}
      {checkable && (
        <div data-action-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
          <div className="mx-auto max-w-md">
            <Button
              size="xl"
              variant="success"
              className="w-full"
              disabled={!ready}
              busy={signOff.isPending}
              busyLabel="Signing off…"
              // D2-50: reviewed first; it may be kept on the phone (offline), so it is confirmed, then queued or sent as before
              onClick={async () => {
                if (!ready) return;
                const ok = await confirmFinal(loadSignOffReview({ tripNumber: trip.tripNumber, regNumber: trip.vehicle.regNumber, orders: onTruckOrders.length, lines: p.ticked }));
                if (ok) signOff.mutate(undefined, { onSuccess: () => toast.success(`${trip.tripNumber} load checked. Billing can release it now.`) });
              }}
            >
              <ShieldCheck className="h-5 w-5" /> Sign off load check
            </Button>
            {!ready && blockers.length > 0 && (
              <p className="mt-1 text-center text-xs text-slate-600">
                {blockers.join(' · ')}
                {openPages.length > 0 && ` · open on page ${openPages.join(', ')}`}
              </p>
            )}
            {!ready && nextOpenPage !== null && (
              <button type="button" onClick={() => goToPage(nextOpenPage)} className="mx-auto mt-0.5 block min-h-[48px] px-3 text-sm font-semibold text-brand-700">
                Go to page {nextOpenPage}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
