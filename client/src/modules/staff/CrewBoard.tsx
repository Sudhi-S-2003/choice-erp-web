// C2 point 15: crew board — today's orders and trips by stage for drivers, the godown and security
// (billing may look too). Read-only, and it never shows money: no prices, totals, credit or balances.
// Item lines and a trip's load list open on tap, so anyone free can help pick or load.
// Built for a 375 px phone: everything wraps, nothing scrolls sideways. Live: GET /staff/crew-board (staff:crew_view).
import { ChevronDown, Flame, Hand, Phone, Store, Truck, UsersRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { CrewOrderView as CrewOrder, CrewStageKey as CrewStage, CrewTripView as CrewTrip } from '../../api/staff';
import { SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Badge, CodeChip, EmptyState, PageHeader, cx } from '../../components/ui';
import { useCrewBoard, useCrewOrderLines } from '../../hooks/useApi';
import { countOf, formatQty } from '../../lib/format';
import { formatBusinessDate } from '../../lib/time';
import { formatPhone, listPhoneText, telOf } from '../../domain/staffRecord';
import { ServiceBadge } from '../admin/ServiceBadge';
import { GodownSwitch } from '../../components/GodownSwitch';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';

const STAGE_TONE: Record<CrewStage, string> = {
  WAITING_PICK: 'bg-sky-500',
  RECHECK: 'bg-amber-500',
  STAGING: 'bg-emerald-500',
  LOADING: 'bg-indigo-500',
  LOAD_CHECKED: 'bg-violet-500',
  RELEASED: 'bg-blue-500',
  ON_ROAD: 'bg-teal-500',
  DELIVERED: 'bg-slate-400',
};

/** Shows or hides a card's lines. `label` names it for a screen reader with the document it belongs to, as a board shows many. */
function Toggle({ open, onClick, label, children }: { open: boolean; onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={label}
      className="mt-1.5 flex min-h-[36px] [@media(pointer:coarse)]:min-h-[48px] w-full items-center justify-between gap-2 rounded-lg bg-white/70 px-2 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-black/5"
    >
      {children}
      <ChevronDown className={cx('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
    </button>
  );
}

const CALL = 'inline-flex min-h-[32px] items-center gap-1 font-semibold text-brand-700 [@media(pointer:coarse)]:min-h-[48px]';

/**
 * The driver, their service badge and how to reach them (0.2.0 part 8): their own phone, else "via <colleague> <phone>" (a
 * colleague's phone, labelled so it is never read as the driver's own), or why that does not reach, or no phone at all.
 */
function DriverLine({ t }: { t: CrewTrip }) {
  const via = !t.driverPhone ? t.driverContactVia : null;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
      {t.driverPhone ? (
        <a href={telOf(t.driverPhone)} className={CALL}>
          <Phone className="h-3.5 w-3.5" /> {t.driver}
        </a>
      ) : (
        <span className="font-semibold text-slate-800">{t.driver}</span>
      )}
      <ServiceBadge joinedOn={t.driverJoinedOn} />
      {via && !via.left && via.phone ? (
        <a href={telOf(via.phone)} className={CALL}>
          <Phone className="h-3.5 w-3.5" /> via {via.name} {formatPhone(via.phone)}
        </a>
      ) : via ? (
        <span className="text-amber-800">{listPhoneText({ phone: '', contactVia: via })}</span>
      ) : (
        !t.driverPhone && <span className="text-slate-500">No phone</span>
      )}
    </span>
  );
}

function TripRow({ t }: { t: CrewTrip }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="card tint-trip p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-900">
          <Truck className="h-4 w-4 shrink-0 text-brand-700" /> {t.tripNumber}
        </span>
        <span className="font-mono text-xs text-slate-500">{t.vehicle}</span>
      </div>
      {t.route && <div className="mt-1 break-words text-xs text-slate-500">{t.route}</div>}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
        <DriverLine t={t} />
        <span className="text-slate-500">
          {t.stage === 'ON_ROAD' || t.stage === 'DELIVERED' ? `${t.delivered}/${t.stops} delivered` : `${countOf(t.stops, 'stop')}`}
        </span>
      </div>
      {t.load.length > 0 && (
        <>
          <Toggle open={open} onClick={() => setOpen(!open)} label={`Load list of ${t.tripNumber}: ${countOf(t.load.length, 'product')}`}>
            Load list · {countOf(t.load.length, 'product')}
          </Toggle>
          {open && (
            <ul className="mt-1.5 divide-y divide-black/5 text-xs">
              {t.load.map((l) => (
                <li key={l.itemId} className="flex items-start justify-between gap-2 py-1.5">
                  <span className="min-w-0 break-words text-slate-800">
                    {l.code && <CodeChip code={l.code} />} {l.name}
                    {l.orders > 1 && <span className="text-slate-500"> · {l.orders} orders</span>}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-slate-900">
                    {formatQty(l.qty, l.precision)} {l.uom}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

function OrderRow({ o }: { o: CrewOrder }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cx('card p-4', o.stage === 'RECHECK' || o.pickChanged ? 'tint-alert' : 'tint-order')}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-xs font-semibold text-slate-900">{o.invoiceNo ?? o.orderNo}</span>
        {o.urgent && (
          <Badge tone="rose">
            <Flame className="h-3 w-3" /> Urgent
          </Badge>
        )}
        {o.counterPickup && (
          <Badge tone="violet">
            <Store className="h-3 w-3" /> Counter pickup
          </Badge>
        )}
      </div>
      <div className="mt-1 break-words text-sm font-semibold text-slate-900">{o.customer}</div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-500">
        <span className="break-words">{o.area}</span>
        {o.phone && (
          <a href={telOf(o.phone)} className={CALL}>
            <Phone className="h-3.5 w-3.5" /> {formatPhone(o.phone)}
          </a>
        )}
      </div>
      {(o.trip || o.picker) && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 border-t border-black/5 pt-1.5 text-xs text-slate-600">
          {o.trip && (
            <span>
              <b className="font-mono">{o.trip.tripNumber}</b>
              {o.trip.stop != null && ` · stop ${o.trip.stop}`} · <span className="font-mono">{o.trip.vehicle}</span> · {o.trip.driver}
            </span>
          )}
          {o.picker && (
            <span className="inline-flex items-center gap-1">
              <Hand className="h-3 w-3" /> {o.picker}
            </span>
          )}
        </div>
      )}
      {(o.stage === 'WAITING_PICK' || o.stage === 'RECHECK') && o.wantedBy ? <div className="mt-0.5 text-xs text-slate-600">Wanted by {formatBusinessDate(o.wantedBy)}</div> : null}
      <Toggle open={open} onClick={() => setOpen(!open)} label={`Items of ${o.invoiceNo ?? o.orderNo}: ${o.itemCount}`}>
        Items · {o.itemCount}
      </Toggle>
      {open && <OrderLines order={o} />}
    </li>
  );
}

/** An opened order's lines: read from the service only now, one order at a time (0.2.0 A5: the board carries the count). */
function OrderLines({ order }: { order: CrewOrder }) {
  const { data, isLoading, error, refetch } = useCrewOrderLines(order.id);
  if (!data) {
    return error ? (
      <div className="mt-1.5">
        <LoadFailed error={error} onRetry={refetch} what={`the items of ${order.invoiceNo ?? order.orderNo}`} />
      </div>
    ) : isLoading ? (
      <p role="status" className="mt-1.5 text-xs text-slate-500">
        Loading the items…
      </p>
    ) : null;
  }
  return (
    <>
      <ul className="mt-1.5 divide-y divide-black/5 text-xs">
        {data.items.map((l) => (
          <li key={l.id} className="flex items-start justify-between gap-2 py-1.5">
            <span className="min-w-0 break-words text-slate-800">
              {l.code && <CodeChip code={l.code} />} {l.name}
              <span className="block text-[11px] text-slate-500">{l.godown}</span>
            </span>
            <span className="shrink-0 text-right font-mono font-semibold text-slate-900">
              {formatQty(l.qty, l.precision)} {l.uom}
              {l.orderedQty != null && (
                <span className="block font-sans text-[11px] font-normal text-amber-700">
                  ordered {formatQty(l.orderedQty, l.precision)}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {data.truncated && <p className="mt-1 text-[11px] text-slate-500">More lines than this list holds: billing has the whole order.</p>}
    </>
  );
}

const SUBTITLE = 'Where every order and trip is, for the godown, security and drivers. No money on this screen.';

export default function CrewBoard({ desktop }: { desktop?: boolean }) {
  const { data: board, isLoading, error, refetch } = useCrewBoard();
  const { pathname } = useLocation();
  const [only, setOnly] = useState<CrewStage | null>(null);
  // The godown's board is its godown's; security's and the drivers' is the whole day's
  const where = pathname.startsWith('/inventory') ? <GodownSwitch /> : null;
  if (!board) {
    // Not asked (no crew permission on the acting role): nothing to show. Loading or failed: said so, never a blank screen
    if (!isLoading && !error) return null;
    const state = error ? <LoadFailed error={error} onRetry={refetch} what="the crew board" /> : <SkeletonTable columns={3} rows={6} tableOnly label="Loading the crew board…" />;
    return desktop ? (
      <div className="mx-auto max-w-6xl">
        <PageHeader eyebrow="Today" title="Crew board" subtitle={SUBTITLE} />
        {state}
      </div>
    ) : (
      <>
        <MobileHeader width="desk" title="Crew board" subtitle={where ?? 'Today'} variant={pathname.startsWith('/driver') ? 'driver' : 'brand'} />
        <MobileSheet desk>{state}</MobileSheet>
      </>
    );
  }
  const stages = board.stages.filter((s) => (only ? s.key === only : s.orders.length || s.trips.length));
  const total = board.stages.reduce((n, s) => n + s.orders.length, 0);

  const body = (
    <div className="space-y-4">
      <div className="card flex flex-wrap gap-2 p-3">
        {board.stages.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={only === s.key}
            onClick={() => setOnly(only === s.key ? null : s.key)}
            className={cx(
              'inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold ring-1 ring-inset [@media(pointer:coarse)]:min-h-[48px]',
              only === s.key ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200',
              !s.orders.length && !s.trips.length && only !== s.key && 'text-slate-500',
            )}
          >
            <span className={cx('h-2 w-2 rounded-full', STAGE_TONE[s.key])} />
            {s.label} · {s.orders.length}
          </button>
        ))}
      </div>
      {board.truncated && (
        <p role="status" className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
          More is under way than this board holds: some orders or trips do not show here.
        </p>
      )}
      {total === 0 && !board.stages.some((s) => s.trips.length) ? (
        <EmptyState icon={<UsersRound className="h-7 w-7" />} title="Nothing moving yet today" hint="Orders show here from the moment billing sends them to the godown." />
      ) : (
        stages.map((s) => (
          <section key={s.key}>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
              <span className={cx('h-2.5 w-2.5 rounded-full', STAGE_TONE[s.key])} /> {s.label}
              <span className="text-xs font-normal text-slate-500">
                {countOf(s.orders.length, 'order')}{s.trips.length ? ` · ${countOf(s.trips.length, 'trip')}` : ''}
              </span>
            </h2>
            {!s.trips.length && !s.orders.length && <p className="card px-4 py-5 text-center text-sm text-slate-500">Nothing at this stage now.</p>}
            <ul className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
              {s.trips.map((t) => (
                <TripRow key={t.id} t={t} />
              ))}
              {s.orders.map((o) => (
                <OrderRow key={o.id} o={o} />
              ))}
            </ul>
          </section>
        ))
      )}
      <p className="px-1 pb-2 text-center text-xs text-slate-600">Read-only. Prices, totals and balances stay with billing.</p>
    </div>
  );

  if (desktop) {
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader eyebrow={`Today · ${formatBusinessDate(board.date)}`} title="Crew board" subtitle={SUBTITLE} />
        {body}
      </div>
    );
  }
  return (
    <>
      <MobileHeader width="desk" title="Crew board" subtitle={where ?? `Today · ${formatBusinessDate(board.date)}`} variant={pathname.startsWith('/driver') ? 'driver' : 'brand'} />
      <MobileSheet desk>{body}</MobileSheet>
    </>
  );
}
