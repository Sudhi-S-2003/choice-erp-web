// Counter closing & driver cash handover (blueprint Module H). C2: the change float (₹4,000 by
// default) is counted at opening and set aside at closing, by denomination, and kept out of the books.
//   Expected = counter cash sales + old-bill collection cash + driver cash billing received − cash paid to suppliers from the drawer (E)
//   A4: the counted cash moves into the office cash book; petty cash vouchers draw on that book, not on the drawer.
//   E: cash paid to suppliers from the counter is an expense line of its own, labelled with the PAY voucher.
//   Counted  = Σ(count × denomination) of everything except the float;  Variance = Counted − Expected
//   Handed to MD = counted cash; the float stays in the drawer at the same amount every day.
import { AlertTriangle, ArrowLeft, Banknote, Check, CheckCircle2, Coins, HandCoins, Lock, Truck, Vault } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { countOf, shortName } from '../../lib/format';
import { Badge, Button, NumberInput, PageHeader, SectionTitle, Table, TableScroll, TBody, TD, TextArea, TH, THead, TR, cx } from '../../components/ui';
import { SkeletonForm, SkeletonMetricGrid } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Photo } from '../../components/Photo';
import { useActor } from '../../hooks/useActor';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useAction, useCounterDay } from '../../hooks/useApi';
import { useNamesById } from '../../hooks/useNames';
import { useBillingActions } from '../../hooks/useBillingActions';
import { round2 } from '../../lib/calc';
import { formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant, parseBusinessDate } from '../../lib/time';
import { countCash, denominationText, floatBreakdown } from '../../lib/denominations';
import { expectedCash, type CounterDay, type CounterTrip, type UnclosedDay } from '../../domain/counter';
import { toast } from '../../store/toast';
import { confirmFinal } from '../../store/confirm';
import type { CounterClosing as Closing } from '../../types';
import { CashCount, fromRecord, toCounts, type Counts } from './CashCount';
import { OrderDetailModal } from './OrderDetail';
import { counterCloseReview, counterOpenReview, handoverReview } from './cashReviews';
import { docNoText, namedDoc } from '../../lib/docNo';

export function VarianceBadge({ variance }: { variance: number }) {
  if (variance === 0) return <Badge tone="emerald">Balanced</Badge>;
  return <Badge tone={variance < 0 ? 'rose' : 'amber'}>{variance < 0 ? `Short ${formatINR(-variance)}` : `Excess ${formatINR(variance)}`}</Badge>;
}

/**
 * One cash handover to confirm (Module H). Step DRIVER: the trip's collector — the counter, or a named
 * collector on their own screen (C2) — receives the driver's cash and checks the cheques. Step
 * COLLECTOR (C2): billing receives what a collector has been holding. A different amount needs a note.
 * `onOrder` opens a cheque's order over the screen (a page change would lose a count half typed); without it no link shows.
 */
export function HandoverRow({ trip, step = 'DRIVER', canReceive = true, waiting = 'a billing cashier receives this', onOrder }: { trip: CounterTrip; step?: 'DRIVER' | 'COLLECTOR'; canReceive?: boolean; waiting?: string; onOrder?: (orderId: string) => void }) {
  const actor = useActor();
  const billing = useBillingActions();
  const expected = step === 'DRIVER' ? trip.cashCollected : (trip.handover?.amount ?? 0);
  const from = shortName((step === 'DRIVER' ? trip.driver : trip.collector)?.fullName ?? '');
  const [amount, setAmount] = useState(String(expected));
  const [note, setNote] = useState('');
  const diff = round2((Number(amount) || 0) - expected);
  const receive = useAction(() => (step === 'DRIVER' ? billing.receiveHandover : billing.receiveFromCollector)({ tripId: trip.id, amount: Number(amount), note }, actor.id));
  return (
    <li className="tint-cash flex flex-wrap items-center gap-2 rounded-xl border p-3">
      <span className="flex min-w-[12rem] flex-1 items-center gap-2 text-sm">
        {step === 'DRIVER' ? <Truck className="h-4 w-4 shrink-0 text-yellow-700" /> : <HandCoins className="h-4 w-4 shrink-0 text-yellow-700" />}
        <span className="min-w-0">
          <b>{from}</b> · <span className="font-mono text-xs">{trip.tripNumber}</span>
          {step === 'COLLECTOR' && <Badge tone="amber" className="ml-1">Collector</Badge>}
          <span className="block text-xs text-slate-500">
            {step === 'DRIVER'
              ? `Collected ${formatINR(trip.cashCollected)} cash${trip.cheques.length > 0 ? ` + ${countOf(trip.cheques.length, 'cheque')} ${formatINR(trip.chequeTotal)}` : ''} · closed ${trip.closedAt ? formatInstant(trip.closedAt) : ''}`
              : `Received ${formatINR(expected)} from ${shortName(trip.driver.fullName)} at ${trip.handover ? formatInstant(trip.handover.at) : ''}${trip.cheques.length > 0 ? ` + ${countOf(trip.cheques.length, 'cheque')} ${formatINR(trip.chequeTotal)}` : ''}`}
          </span>
        </span>
      </span>
      {canReceive ? (
        <>
          <NumberInput min={0} aria-label="Cash received" className="w-28 text-right font-semibold" value={amount} onChange={(e) => setAmount(e.target.value)} />
          {diff !== 0 && <input className="input w-48 max-w-full border-amber-400" placeholder={`Why ${diff < 0 ? 'short' : 'over'} ${formatINR(Math.abs(diff))}? *`} value={note} onChange={(e) => setNote(e.target.value)} />}
          <Button
            size="sm"
            variant="success"
            disabled={amount === '' || (diff !== 0 && !note.trim())}
            busy={receive.isPending}
            busyLabel="Receiving…"
            onClick={() => {
              if (amount === '' || (diff !== 0 && !note.trim())) return;
              // D2-50: the cash it takes, reviewed first (the service takes no request key here: a repeat is refused by the trip's state)
              void confirmFinal({
                ...handoverReview({ tripNumber: trip.tripNumber, from, expected, amount: Number(amount), cheques: trip.cheques.length, chequeTotal: trip.chequeTotal, note }),
                send: () => receive.mutateAsync(undefined, { onSuccess: () => toast.success(`${formatINR(Number(amount))} received from ${from} for ${trip.tripNumber}.`) }),
              });
            }}
          >
            <Banknote className="h-3.5 w-3.5" /> {step === 'COLLECTOR' ? `Receive from ${from.split(' ')[0]}` : trip.cheques.length ? 'Receive cash & cheques' : 'Receive cash'}
          </Button>
        </>
      ) : (
        // Receiving it is the billing cashier's own duty (held by name), on a day not closed yet: else shown, not offered
        <span className="text-xs font-medium text-slate-600">{formatINR(expected)} · {waiting}</span>
      )}
      {trip.cheques.length > 0 && (
        <div className="w-full space-y-1.5 border-t border-cash-200 pt-2">
          <div className="text-xs font-semibold text-slate-700">Cheques to check against the photos — not counted in the drawer</div>
          {trip.cheques.map((c) => (
            <div key={`${c.receiptId}-${c.number}`} className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-2 text-xs ring-1 ring-inset ring-slate-200">
              <Photo src={c.photoUrl} alt={`Cheque ${c.number}`} className="h-16 w-28" />
              <span className="min-w-0 flex-1">
                <b className="font-mono">{c.number}</b> · {c.bankName} · dated {formatBusinessDate(c.chequeDate)}
                <span className="block text-slate-500">
                  {namedDoc('Receipt', c.receiptNo)}
                  {onOrder && c.orderId && (
                    <button type="button" className="ml-2 font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]" aria-label={`Open the order paid by cheque ${c.number}`} onClick={() => onOrder(c.orderId!)}>
                      Open order
                    </button>
                  )}
                </span>
              </span>
              <b className="tabular-nums">{formatINR(c.amount)}</b>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

function ClosingSummary({ closing, closedBy }: { closing: Closing; closedBy: string }) {
  return (
    <section className="card p-5">
      <SectionTitle action={<VarianceBadge variance={closing.variance} />}>
        <span className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-slate-400" /> Counter closed by {closedBy} at {formatInstant(closing.closedAt)}
        </span>
      </SectionTitle>
      <div className="grid gap-3 text-sm sm:grid-cols-4">
        {[
          ['Expected (collected)', closing.expectedCash],
          ['Counted (collected)', closing.countedCash],
          ['Variance', closing.variance],
          ['Moved to office cash', closing.cashToOffice],
        ].map(([label, v]) => (
          <div key={label as string} className="rounded-xl bg-slate-50 px-3 py-2">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="font-semibold tabular-nums">{formatINR(v as number)}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-semibold text-slate-600">Collected cash:</span>
        {Object.entries(closing.denominations)
          .sort((a, b) => Number(b[0]) - Number(a[0]))
          .map(([face, n]) => (
            <Badge key={face}>
              ₹{face} × {n}
            </Badge>
          ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        <Coins className="mr-1 inline h-3.5 w-3.5" />
        Change float {formatINR(closing.changeFloat)} set aside ({denominationText(closing.floatDenominations)}) — kept in the drawer, not in the books.
      </p>
      {closing.notes && <p className="mt-2 text-xs italic text-slate-600">“{closing.notes}”</p>}
    </section>
  );
}

/** A step of the counter's day: its number until it is done, then a tick. */
function StepTitle({ n, done = false, action, children }: { n: number; done?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <SectionTitle action={action}>
      <span className="flex items-center gap-2.5">
        <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold', done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700')}>
          {done ? <Check className="h-3.5 w-3.5" aria-label="Done" /> : n}
        </span>
        <span className="min-w-0">{children}</span>
      </span>
    </SectionTitle>
  );
}

/**
 * Earlier days that took cash and were never closed, each with the way to it. A day needs no opening to take cash, so one can be
 * forgotten; until it is closed its cash is not in office cash.
 */
export function UnclosedDays({ days, canClose, onOpen }: { days: UnclosedDay[]; canClose: boolean; onOpen: (date: string) => void }) {
  if (days.length === 0) return null;
  return (
    <section aria-label="Days not closed" className="rounded-2xl bg-amber-50 p-4 ring-1 ring-inset ring-amber-200 sm:p-5">
      <h2 className="flex items-start gap-2 text-sm font-semibold text-amber-950">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {days.length === 1 ? 'An earlier day was not closed' : `${days.length} earlier days were not closed`}
      </h2>
      <p className="mt-1 text-sm text-amber-900">
        {days.length === 1 ? 'Its cash is' : 'Their cash is'} not in office cash yet. {canClose ? 'Count each day by itself, apart from today’s cash.' : 'A billing cashier closes it.'}
      </p>
      <ul className="mt-3 divide-y divide-amber-200/70">
        {days.map((d) => (
          <li key={d.date} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 text-sm text-amber-950">
            <span>
              {formatBusinessDate(d.date)} · <b className="tabular-nums">{formatINR(d.cash)}</b>
            </span>
            <Button size="sm" variant="secondary" onClick={() => onOpen(d.date)}>
              {canClose ? 'Close' : 'View'} {formatBusinessDate(d.date)}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Step 1: the float counted by note and coin. Its figures are its own, so typing redraws this card and not the day. `past`: the day's name when it is an earlier one. */
function OpenCounter({ day, past }: { day: CounterDay; past?: string }) {
  const actor = useActor();
  const billing = useBillingActions();
  const [counts, setCounts] = useState<Counts>({});
  const open = useAction(() => billing.openCounter({ ...(past && { date: day.date }), denominations: toCounts(counts) }, actor.id));
  const usual = floatBreakdown(day.changeFloat);
  const exact = countCash(toCounts(counts)) === day.changeFloat;
  return (
    <div data-cash-counts className="grid gap-5 lg:grid-cols-[minmax(0,38.5rem)_minmax(0,18rem)] lg:gap-10">
      <CashCount label="Change float in the drawer" counts={counts} setCounts={setCounts} target={day.changeFloat} />
      <div className="flex flex-col gap-4">
        <div>
          <Button variant="secondary" className="w-full" onClick={() => setCounts(fromRecord(usual))}>
            Fill the usual make-up
          </Button>
          <p className="mt-2 text-xs text-slate-600">{denominationText(usual)}. Then correct any count that differs.</p>
        </div>
        <Button
          data-cash-next
          className="w-full"
          disabled={!exact}
          busy={open.isPending}
          busyLabel="Opening…"
          onClick={() => {
            if (!exact) return;
            void confirmFinal({
              ...counterOpenReview({ counterId: day.counterId, float: day.changeFloat, day: past }),
              send: () => open.mutateAsync(undefined, { onSuccess: () => toast.success(`Counter open${past ? ` for ${past}` : ''}: ${formatINR(day.changeFloat)} float counted.`) }),
            });
          }}
        >
          <Vault className="h-4 w-4" /> Open counter{past && ` for ${past}`}
        </Button>
      </div>
    </div>
  );
}

/** What the books expect in the drawer besides the float. */
function ExpectedCash({ day, expected, past }: { day: CounterDay; expected: number; past?: string }) {
  const line = (label: string, value: number, sub: string) => (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <span className="min-w-0 text-slate-700">
        {label}
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
      <span className="shrink-0 font-semibold tabular-nums">{formatINR(value)}</span>
    </div>
  );
  return (
    <div>
      <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-900">Cash the books expect</h3>
      <div className="divide-y divide-slate-100 text-sm">
        {line('Counter sales', day.cashSales, countOf(day.receipts.filter((r) => r.context === 'COUNTER').length, 'receipt'))}
        {line('Old-bill collections', day.cashCollections, countOf(day.receipts.filter((r) => r.context === 'COLLECTION').length, 'receipt'))}
        {line('Driver cash received', day.driverCash, countOf(day.handovers.length, 'trip'))}
        {day.supplierPayments.length > 0 && (
          <div className="py-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-slate-700">Less paid to suppliers from the drawer</span>
              <span className="shrink-0 font-semibold tabular-nums">−{formatINR(day.supplierCash)}</span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {day.supplierPayments.map((e) => (
                <li key={e.paymentId} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
                  <Link to={`/purchase/payments?pay=${e.paymentId}`} className="min-w-0 break-words text-slate-700 hover:text-brand-700 hover:underline">
                    {e.note}
                  </Link>
                  <span className="shrink-0 font-semibold tabular-nums">{formatINR(e.amount)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 pt-3">
          <span className="font-semibold text-slate-900">Expected</span>
          <span className="font-display text-xl font-semibold tabular-nums">{formatINR(expected)}</span>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-600">
        The {formatINR(day.changeFloat)} change float is not in this figure. Petty cash is not either: it is paid from <Link to="/billing/office-cash" className="font-semibold text-brand-700 hover:underline">office cash</Link>
        {day.pettyToday.length > 0 ? ` (${past ?? 'today'}: ${day.pettyToday.map((p) => `${docNoText(p.ref)} ${formatINR(p.amount)}`).join(', ')})` : ''}, which holds {formatINR(day.officeCash)}.
      </p>
    </div>
  );
}

/** Step 3: the float set aside, the collected cash counted against the books, and the close. */
function CloseCounter({ day, expected, past }: { day: CounterDay; expected: number; past?: string }) {
  const actor = useActor();
  const billing = useBillingActions();
  const [floatCounts, setFloatCounts] = useState<Counts>({});
  const [counts, setCounts] = useState<Counts>({});
  const [notes, setNotes] = useState('');
  const close = useAction(() => billing.closeCounter({ ...(past && { date: day.date }), floatDenominations: toCounts(floatCounts), denominations: toCounts(counts), notes }, actor.id));
  const counted = countCash(toCounts(counts));
  const variance = round2(counted - expected);
  // Counted once a box holds a figure; a day with no cash to expect has nothing to count (the boxes left empty are ₹0),
  // so it can close without typing a 0 somewhere
  const counting = Object.values(counts).some((v) => v !== '') || expected === 0;
  const floatSet = countCash(toCounts(floatCounts));
  const noteMissing = variance !== 0 && !notes.trim();
  // What is left before the button works, one thing at a time, in the order of the work
  const left =
    floatSet !== day.changeFloat
      ? `Set aside exactly ${formatINR(day.changeFloat)} as the float.`
      : !counting
        ? 'Count the collected cash.'
        : noteMissing
          ? `Write a closing note for the ${variance < 0 ? 'shortage' : 'excess'}.`
          : '';
  return (
    <div data-cash-counts className="max-w-[38.5rem] space-y-6">
      <CashCount label="First, set the change float aside" counts={floatCounts} setCounts={setFloatCounts} target={day.changeFloat} />
      <CashCount label={past ? `Then count only the cash of ${past}` : 'Then count all the other cash'} counts={counts} setCounts={setCounts} />
      <dl className="grid grid-cols-1 overflow-hidden rounded-xl ring-1 ring-inset ring-slate-200 min-[420px]:grid-cols-2">
        <div className="bg-slate-50 px-4 py-3">
          <dt className="text-xs text-slate-600">Counted, goes to office cash</dt>
          <dd className="font-display text-xl font-semibold tabular-nums text-slate-900">{formatINR(counted)}</dd>
        </div>
        <div className={cx('px-4 py-3', !counting ? 'text-slate-500' : variance === 0 ? 'bg-emerald-50 text-emerald-800' : variance < 0 ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900')}>
          <dt className="text-xs">{!counting ? 'Difference from the books' : variance === 0 ? 'Matches the books' : variance < 0 ? 'Short' : 'Excess'}</dt>
          <dd className="font-display text-xl font-semibold tabular-nums">{counting ? formatINR(Math.abs(variance)) : '—'}</dd>
        </div>
      </dl>
      <label className="block text-sm">
        <span className="mb-1.5 block font-semibold text-slate-900">
          Closing note {counting && variance !== 0 && <span className="font-medium text-rose-700">needed for a difference</span>}
        </span>
        <TextArea data-cash-next minRows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. ₹100 short, checked against the day book" />
      </label>
      <div>
        <Button
          className="w-full"
          disabled={!!left}
          busy={close.isPending}
          busyLabel="Closing the counter…"
          onClick={() => {
            if (left) return;
            void confirmFinal({
              ...counterCloseReview({ counterId: day.counterId, float: floatSet, expected, counted, variance, notes, day: past }),
              send: () =>
                close.mutateAsync(undefined, {
                  onSuccess: (c) =>
                    toast[c.variance === 0 ? 'success' : 'warning'](
                      `Counter closed${past ? ` for ${past}` : ''}; ${formatINR(c.cashToOffice)} moved to office cash. ${c.variance === 0 ? 'Cash balanced.' : `${c.variance < 0 ? 'Shortage' : 'Excess'} of ${formatINR(Math.abs(c.variance))} logged for management.`}`,
                    ),
                }),
            });
          }}
        >
          <Vault className="h-4 w-4" /> Close counter for {past ?? 'today'}
        </Button>
        {/* Why the button waits, so a keyboard user who Tabs past it knows what is left */}
        {left && <p className="mt-2 text-center text-xs text-slate-600">{left}</p>}
      </div>
    </div>
  );
}

export default function CounterClosing() {
  const [params, setParams] = useSearchParams();
  // ?date= is an earlier day to close late; today, a day to come and nonsense are all today's own screen
  const asked = parseBusinessDate(params.get('date'));
  const date = asked && asked < businessToday() ? asked : undefined;
  const { data: day, error: dayError, refetch } = useCounterDay(date);
  // The people the day names (who opened, closed and received), read by id (0.2.0 B2: no staff directory)
  const people = useNamesById(
    'users',
    useMemo(() => (day ? [day.opening?.openedBy, day.closing?.closedBy, ...day.handovers.map((h) => h.billingReceivedBy ?? h.receivedBy), ...day.history.map((c) => c.closedBy)].map((id) => id ?? '') : []), [day]),
  );
  const actor = useActor();
  // Separation of duties: opening and closing the counter is billing's own work, held BY NAME (the supervisor's `*` does
  // not count; the service refuses it with BILLING_ONLY). Closing also needs the close route's own permission.
  const countsCash = actor.canByName(DESK_BY_NAME.cashDesk);
  const closesCounter = countsCash && actor.can(DESK_ACCESS.counterClose);
  const [orderId, setOrderId] = useState<string | null>(null);
  if (!day && dayError) return <LoadFailed error={dayError} onRetry={refetch} what="the counter's day" />;
  if (!day)
    return (
      <div className="space-y-5" role="status" aria-busy="true">
        <SkeletonMetricGrid />
        <SkeletonForm fields={6} />
      </div>
    );

  const name = (id: string) => shortName(people.get(id)?.fullName ?? 'a staff member');
  const expected = expectedCash(day, day.supplierCash);
  const toReceive = day.pendingHandovers.length + day.fromCollectors.length;
  const toCome = day.awaitingCollector.length + day.onRoad.length;
  // A closed day takes no more cash (the service answers COUNTER_ALREADY_CLOSED): it waits for the next day
  const receiving = { canReceive: countsCash && !day.closing, waiting: day.closing ? 'receive it on the next day' : undefined, onOrder: actor.can(DESK_ACCESS.ordersView) ? setOrderId : undefined };
  const past = date && formatBusinessDate(date);
  const show = (to?: string) => {
    setParams(to ? { date: to } : {});
    window.scrollTo({ top: 0 });
  };
  const noDriverCash = toReceive + toCome + day.handovers.length === 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`Collections · ${day.counterId}`}
        title="Counter closing"
        subtitle={
          past
            ? `${past}, an earlier day. Count the change float, then only that day's cash. It moves to office cash under that date.`
            : `${formatBusinessDate(day.date)}. Count the change float, receive the drivers' cash, then count the day's cash. It all moves to office cash.`
        }
        actions={
          <>
            {past && (
              <Button variant="secondary" onClick={() => show()}>
                <ArrowLeft className="h-4 w-4" /> Today's counter
              </Button>
            )}
            {day.closing ? <Badge>Closed</Badge> : day.opening ? <Badge tone="emerald">Open</Badge> : <Badge tone="amber">{past ? 'Not opened' : 'Not opened yet'}</Badge>}
          </>
        }
      />

      <UnclosedDays days={day.unclosedDays.filter((d) => d.date !== day.date)} canClose={closesCounter} onOpen={show} />

      {!countsCash && !day.closing && (
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 ring-1 ring-inset ring-slate-200" role="note">
          You can view the day here. Opening and closing the counter and receiving the drivers' cash are the billing cashier's own duty: sign in as a billing cashier to do them.
        </p>
      )}
      {day.closing && <ClosingSummary closing={day.closing} closedBy={name(day.closing.closedBy)} />}

      <section id="float" className="card p-5">
        <StepTitle n={1} done={!!day.opening} action={<span className="block text-xs text-slate-500">The {formatINR(day.changeFloat)} float stays in the drawer, outside the books and reports.</span>}>
          Open the counter
        </StepTitle>
        {day.opening ? (
          <p className="text-sm text-slate-700">
            {formatINR(day.changeFloat)} counted by {name(day.opening.openedBy)} at {formatInstant(day.opening.openedAt)} <span className="text-xs text-slate-500">({denominationText(day.opening.denominations)})</span>
          </p>
        ) : day.closing ? (
          <p className="text-sm text-slate-500">No opening count was recorded for this day.</p>
        ) : !countsCash ? (
          <p className="text-sm text-slate-500">The counter {past ? `was not opened on ${past}` : 'has not been opened today'}: the billing cashier counts the float at opening.</p>
        ) : (
          <OpenCounter key={day.date} day={day} past={past} />
        )}
      </section>

      {/* Drivers' cash always comes into today's drawer, so an earlier day has nothing to receive */}
      {!past && (
        <section id="handover" className="card p-5">
          <StepTitle n={2} done={day.handovers.length > 0 && toReceive + toCome === 0} action={<span className="block text-xs text-slate-500">It reaches billing after the trip closes, from the driver or the trip's collector.</span>}>
            Receive the drivers' cash
          </StepTitle>
          {noDriverCash && <p className="text-sm text-slate-500">No driver cash today.</p>}
          {(day.pendingHandovers.length > 0 || day.fromCollectors.length > 0) && (
            <ul className="space-y-2">
              {/* The service takes the counter's cash only from those who hold the cash desk themselves (BILLING_ONLY) */}
              {day.pendingHandovers.map((t) => (
                <HandoverRow key={t.id} trip={t} {...receiving} />
              ))}
              {day.fromCollectors.map((h) => (
                <HandoverRow key={h.id} trip={h.trip} step="COLLECTOR" {...receiving} />
              ))}
            </ul>
          )}
          {day.awaitingCollector.map((t) => (
            <p key={t.id} className="mt-2 flex items-center gap-2 text-sm text-amber-800">
              <HandCoins className="h-4 w-4 shrink-0" /> {shortName(t.driver.fullName)} has {formatINR(t.cashCollected)} from {t.tripNumber} for {shortName(t.collector?.fullName ?? '')} (collector) to receive.
            </p>
          ))}
          {day.onRoad.map((t) => (
            <p key={t.id} className="mt-2 flex items-center gap-2 text-sm text-teal-800">
              <Truck className="h-4 w-4 shrink-0" /> {shortName(t.driver.fullName)} is still on {t.tripNumber} with {formatINR(t.cashCollected)} collected so far
              {t.collector ? ` (collector: ${shortName(t.collector.fullName)})` : ''}.
            </p>
          ))}
          {day.handovers.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {day.handovers.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {shortName(h.driver.fullName)}
                    {h.collector && <> → {shortName(h.collector.fullName)}</>} · <span className="font-mono text-xs">{h.trip.tripNumber}</span>
                    <span className="text-xs text-slate-400">
                      received by {name(h.billingReceivedBy ?? h.receivedBy)} at {formatInstant(h.billingAt ?? h.at)}
                    </span>
                    {h.amount !== h.expected && <Badge tone="rose">{formatINR(h.amount - h.expected)} vs collected</Badge>}
                    {h.billingAmount != null && h.billingAmount !== h.amount && <Badge tone="rose">{formatINR(h.billingAmount - h.amount)} vs collector</Badge>}
                  </span>
                  <span className="font-semibold tabular-nums">{formatINR(h.billingAmount ?? h.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {!day.closing && (
        <section id="closing" className="card p-5">
          <StepTitle n={past ? 2 : 3}>{closesCounter ? 'Count and close' : "The day's cash"}</StepTitle>
          <div className={cx('grid gap-6', closesCounter && 'lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-10')}>
            <ExpectedCash day={day} expected={expected} past={past} />
            {closesCounter && (
              <div className="min-w-0 space-y-5">
                {!past && day.opening && toReceive > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Receive the drivers' cash in step 2 ({countOf(toReceive, 'trip')}) before you count, or it will not be in the expected figure.</p>}
                {day.opening ? <CloseCounter key={day.date} day={day} expected={expected} past={past} /> : <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">Open the counter in step 1 first. The closing count then appears here.</p>}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="card p-5">
        <SectionTitle>Recent closings</SectionTitle>
        {day.history.length === 0 ? (
          <p className="text-sm text-slate-500">No closings yet. Each closed day is listed here.</p>
        ) : (
          <TableScroll label="Recent closings">
            <Table className="min-w-[760px] tabular-nums">
              <THead>
                <TH>Day</TH>
                <TH numeric>Float set aside</TH>
                <TH numeric>Expected</TH>
                <TH numeric>Counted</TH>
                <TH>Variance</TH>
                <TH numeric>To office cash</TH>
                <TH>Closed by</TH>
              </THead>
              <TBody>
                {day.history.map((c) => (
                  <TR key={c.id} hover={false}>
                    <TD nowrap>{formatBusinessDate(c.date)}</TD>
                    <TD numeric className="text-slate-500">
                      {formatINR(c.changeFloat)}
                    </TD>
                    <TD numeric>{formatINR(c.expectedCash)}</TD>
                    <TD numeric>{formatINR(c.countedCash)}</TD>
                    <TD className="min-w-[14rem]">
                      <VarianceBadge variance={c.variance} />
                      {/* The whole reason for a short or excess count, wrapped */}
                      {c.notes && c.variance !== 0 && <div className="mt-0.5 max-w-[28rem] break-words text-[11px] text-slate-500">{c.notes}</div>}
                    </TD>
                    <TD numeric>{formatINR(c.cashToOffice)}</TD>
                    <TD className="min-w-[8rem] break-words text-xs text-slate-500">{name(c.closedBy)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </section>

      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
    </div>
  );
}
