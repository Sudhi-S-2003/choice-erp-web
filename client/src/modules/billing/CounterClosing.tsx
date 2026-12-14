// Counter closing & driver cash handover (blueprint Module H). C2: the change float (₹4,000 by
// default) is counted at opening and set aside at closing, by denomination, and kept out of the books.
//   Expected = counter cash sales + old-bill collection cash + driver cash billing received − cash paid to suppliers from the drawer (E)
//   A4: the counted cash moves into the office cash book; petty cash vouchers draw on that book, not on the drawer.
//   E: cash paid to suppliers from the counter is an expense line of its own, labelled with the PAY voucher.
//   Counted  = Σ(count × denomination) of everything except the float;  Variance = Counted − Expected
//   Handed to MD = counted cash; the float stays in the drawer at the same amount every day.
import { Banknote, CheckCircle2, Coins, HandCoins, Lock, Truck, Vault } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { countOf, shortName } from '../../lib/format';
import { Badge, Button, NumberInput, PageHeader, SectionTitle, Table, TableScroll, TBody, TD, TextArea, TH, THead, Tooltip, TR, cx } from '../../components/ui';
import { SkeletonForm, SkeletonMetricGrid } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { useActor } from '../../hooks/useActor';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useAction, useCounterDay } from '../../hooks/useApi';
import { useNamesById } from '../../hooks/useNames';
import { useBillingActions } from '../../hooks/useBillingActions';
import { round2 } from '../../lib/calc';
import { formatINR } from '../../lib/format';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { DENOMINATIONS, countCash, denominationText, floatBreakdown } from '../../lib/denominations';
import { expectedCash, type CounterTrip } from '../../domain/counter';
import { toast } from '../../store/toast';
import { confirmFinal } from '../../store/confirm';
import type { CounterClosing as Closing } from '../../types';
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
 */
export function HandoverRow({ trip, step = 'DRIVER', canReceive = true }: { trip: CounterTrip; step?: 'DRIVER' | 'COLLECTOR'; canReceive?: boolean }) {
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
        // Receiving it is the billing cashier's own duty (held by name): shown, not offered
        <span className="text-xs font-medium text-slate-600">Waiting for the billing counter · {formatINR(expected)}</span>
      )}
      {trip.cheques.length > 0 && (
        <div className="w-full space-y-1.5 border-t border-cash-200 pt-2">
          <div className="text-xs font-semibold text-slate-700">Cheques to check against the photos — not counted in the drawer</div>
          {trip.cheques.map((c) => (
            <div key={`${c.receiptId}-${c.number}`} className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-2 text-xs ring-1 ring-inset ring-slate-200">
              <Tooltip content="Open cheque photo">
                <a href={c.photoUrl} target="_blank" rel="noreferrer">
                  <img src={c.photoUrl} alt={`Cheque ${c.number}`} className="h-12 w-24 rounded object-cover ring-1 ring-slate-200" />
                </a>
              </Tooltip>
              <span className="min-w-0 flex-1">
                <b className="font-mono">{c.number}</b> · {c.bankName} · dated {formatBusinessDate(c.chequeDate)}
                <span className="block text-slate-500">{namedDoc('Receipt', c.receiptNo)}</span>
              </span>
              <b className="tabular-nums">{formatINR(c.amount)}</b>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

type Counts = Record<number, string>;
const toCounts = (c: Counts) => Object.fromEntries(DENOMINATIONS.map((d) => [String(d), Number(c[d]) || 0]));
const fromRecord = (r: Record<string, number>): Counts => Object.fromEntries(Object.entries(r).map(([k, n]) => [Number(k), String(n)]));

/** ₹500 … ₹1 count grid with the running total (and the target, for the float). */
function DenominationGrid({ label, counts, setCounts, target }: { label: string; counts: Counts; setCounts: (f: (c: Counts) => Counts) => void; target?: number }) {
  const total = countCash(toCounts(counts));
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="label mb-0">{label}</span>
        <span className={cx('text-sm font-semibold tabular-nums', target != null && (total === target ? 'text-emerald-700' : 'text-rose-600'))}>
          {formatINR(total)}
          {target != null && total !== target && <span className="text-xs font-medium"> of {formatINR(target)}</span>}
        </span>
      </div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 text-sm">
        {DENOMINATIONS.map((d) => (
          <div key={d} className="contents">
            <span className="w-14 font-semibold tabular-nums text-slate-700">₹{d}</span>
            <NumberInput
              min={0}
              step={1}
              inputMode="numeric"
              aria-label={`${label}: count of ₹${d}`}
              className="text-right tabular-nums"
              placeholder="0"
              value={counts[d] ?? ''}
              onChange={(e) => setCounts((c) => ({ ...c, [d]: e.target.value }))}
            />
            <span className="w-24 text-right tabular-nums text-slate-500">{formatINR(d * (Number(counts[d]) || 0))}</span>
          </div>
        ))}
      </div>
    </div>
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

export default function CounterClosing() {
  const { data: day, error: dayError, refetch } = useCounterDay();
  // The people the day names (who opened, closed and received), read by id (0.2.0 B2: no staff directory)
  const people = useNamesById(
    'users',
    useMemo(() => (day ? [day.opening?.openedBy, day.closing?.closedBy, ...day.handovers.map((h) => h.billingReceivedBy ?? h.receivedBy), ...day.history.map((c) => c.closedBy)].map((id) => id ?? '') : []), [day]),
  );
  const actor = useActor();
  const billing = useBillingActions();
  // Separation of duties: opening and closing the counter is billing's own work, held BY NAME (the supervisor's `*` does
  // not count; the service refuses it with BILLING_ONLY). Closing also needs the close route's own permission.
  const countsCash = actor.canByName(DESK_BY_NAME.cashDesk);
  const closesCounter = countsCash && actor.can(DESK_ACCESS.counterClose);
  const [openCounts, setOpenCounts] = useState<Counts>({});
  const [floatCounts, setFloatCounts] = useState<Counts>({});
  const [counts, setCounts] = useState<Counts>({});
  const [notes, setNotes] = useState('');
  const open = useAction(() => billing.openCounter({ denominations: toCounts(openCounts) }, actor.id));
  const close = useAction(() =>
    billing.closeCounter(
      {
        floatDenominations: toCounts(floatCounts),
        denominations: toCounts(counts),
        notes,
      },
      actor.id,
    ),
  );
  if (!day && dayError) return <LoadFailed error={dayError} onRetry={refetch} what="the counter's day" />;
  if (!day)
    return (
      <div className="space-y-5" role="status" aria-busy="true">
        <SkeletonMetricGrid />
        <SkeletonForm fields={6} />
      </div>
    );

  const name = (id: string) => shortName(people.get(id)?.fullName ?? id);
  const expenseTotal = day.supplierCash;
  const expected = expectedCash(day, expenseTotal);
  const counted = countCash(toCounts(counts));
  const variance = round2(counted - expected);
  // Counted once a box holds a figure; a day with no cash to expect has nothing to count (the boxes left empty are ₹0),
  // so it can close without typing a 0 somewhere
  const counting = Object.values(counts).some((v) => v !== '') || expected === 0;
  const floatSet = countCash(toCounts(floatCounts));
  const floatOk = floatSet === day.changeFloat;
  const canClose = closesCounter && !!day.opening && floatOk && counting && (variance === 0 || notes.trim());
  const noDriverCash = day.pendingHandovers.length + day.fromCollectors.length + day.awaitingCollector.length + day.onRoad.length + day.handovers.length === 0;

  const line = (label: string, value: number, sub?: string, sign = '+') => (
    <div className="flex items-baseline justify-between py-1.5">
      <span className="text-slate-600">
        {sign} {label}
        {sub && <span className="text-xs text-slate-400"> · {sub}</span>}
      </span>
      <span className="font-semibold tabular-nums">{formatINR(value)}</span>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`Collections · ${day.counterId}`}
        title="Counter closing"
        subtitle={`${formatBusinessDate(day.date)} — count the change float at opening; at closing set it aside and count the collected cash by denomination. It all moves to office cash.`}
      />

      {!countsCash && !day.closing && (
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 ring-1 ring-inset ring-slate-200" role="note">
          Opening and closing the counter is the billing cashier's own duty: only people who hold it themselves can count the float or close the day. You can view the day here.
        </p>
      )}
      {day.closing && <ClosingSummary closing={day.closing} closedBy={name(day.closing.closedBy)} />}

      <section id="float" className="card p-5">
        <SectionTitle action={<span className="block text-xs text-slate-500">Kept in the drawer, outside the books and reports.</span>}>
          <span className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-slate-400" /> Change float {formatINR(day.changeFloat)}
          </span>
        </SectionTitle>
        {day.opening ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Counted at opening by {name(day.opening.openedBy)} at {formatInstant(day.opening.openedAt)}:
            <span className="text-xs text-slate-500">{denominationText(day.opening.denominations)}</span>
          </p>
        ) : day.closing ? (
          <p className="text-sm text-slate-500">No opening count was recorded for this day.</p>
        ) : !countsCash ? (
          <p className="text-sm text-slate-500">The counter has not been opened today: the billing cashier counts the float at opening.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <DenominationGrid label="Opening float count" counts={openCounts} setCounts={setOpenCounts} target={day.changeFloat} />
            <div className="space-y-2">
              <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setOpenCounts(fromRecord(floatBreakdown(day.changeFloat)))}>
                Fill the usual make-up
              </button>
              <Button
                className="w-full"
                disabled={countCash(toCounts(openCounts)) !== day.changeFloat}
                busy={open.isPending}
                busyLabel="Opening…"
                onClick={() => {
                  if (countCash(toCounts(openCounts)) !== day.changeFloat) return;
                  void confirmFinal({
                    ...counterOpenReview({ counterId: day.counterId, float: day.changeFloat }),
                    send: () => open.mutateAsync(undefined, { onSuccess: () => toast.success(`Counter open: ${formatINR(day.changeFloat)} float counted.`) }),
                  });
                }}
              >
                <Vault className="h-4 w-4" /> Open counter
              </Button>
            </div>
          </div>
        )}
      </section>

      <section id="handover" className="card p-5">
        <SectionTitle action={<span className="block text-xs text-slate-500">Driver cash reaches billing after the trip closes — directly, or through the trip's collector.</span>}>Driver cash handover</SectionTitle>
        {noDriverCash && <p className="text-sm text-slate-500">No driver cash today.</p>}
        {(day.pendingHandovers.length > 0 || day.fromCollectors.length > 0) && (
          <ul className="space-y-2">
            {/* The service takes the counter's cash only from those who hold the cash desk themselves (BILLING_ONLY) */}
            {day.pendingHandovers.map((t) => (
              <HandoverRow key={t.id} trip={t} canReceive={countsCash} />
            ))}
            {day.fromCollectors.map((h) => (
              <HandoverRow key={h.id} trip={h.trip} step="COLLECTOR" canReceive={countsCash} />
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

      {!day.closing && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="card p-5">
            <SectionTitle>Expected collected cash</SectionTitle>
            <div className="divide-y divide-slate-100 text-sm">
              {line('Counter sales — cash', day.cashSales, `${countOf(day.receipts.filter((r) => r.context === 'COUNTER').length, 'receipt')}`, ' ')}
              {line('Old-bill collections — cash', day.cashCollections, `${countOf(day.receipts.filter((r) => r.context === 'COLLECTION').length, 'receipt')}`)}
              {line('Driver cash received by billing', day.driverCash, `${countOf(day.handovers.length, 'trip')}`)}
              {day.supplierPayments.length > 0 && (
                <div className="py-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-slate-600">− Paid to suppliers from the drawer</span>
                    <span className="font-semibold tabular-nums">{formatINR(expenseTotal)}</span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {day.supplierPayments.map((e) => (
                      <div key={e.paymentId} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
                        <Link to={`/purchase/payments?pay=${e.paymentId}`} className="text-slate-700 hover:text-brand-700 hover:underline">
                          {e.note}
                        </Link>
                        <span className="font-semibold tabular-nums">{formatINR(e.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex items-baseline justify-between pt-3">
                <span className="font-semibold text-slate-900">= Expected collected cash</span>
                <span className="font-display text-2xl font-semibold tracking-tight tabular-nums">{formatINR(expected)}</span>
              </div>
            </div>
            <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">The {formatINR(day.changeFloat)} change float is not part of this figure: set it aside first, then count the rest.</p>
            <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Expenses are petty cash vouchers paid from <Link to="/billing/office-cash" className="font-semibold text-brand-700 hover:underline">office cash</Link>, not from this drawer, so they are not in this figure
              {day.pettyToday.length > 0 ? ` (today: ${day.pettyToday.map((p) => `${docNoText(p.ref)} ${formatINR(p.amount)}`).join(', ')})` : ''}. Office cash holds {formatINR(day.officeCash)}.
            </p>
            {(day.pendingHandovers.length > 0 || day.fromCollectors.length > 0) && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Receive the pending driver and collector cash above before counting, or it will not be in today's expected figure.</p>
            )}
          </section>

          {closesCounter && (
          <section className="card space-y-5 p-5">
            <SectionTitle>Closing count</SectionTitle>
            {!day.opening && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Count the opening float above first; the counter can only close after it opened.</p>}
            <DenominationGrid label="1. Change float set aside" counts={floatCounts} setCounts={setFloatCounts} target={day.changeFloat} />
            <DenominationGrid label="2. Collected cash (everything else)" counts={counts} setCounts={setCounts} />
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              <div className="rounded-xl bg-slate-950 px-4 py-3 text-white">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">Collected · to office cash</div>
                <div className="font-display text-2xl font-semibold tabular-nums">{formatINR(counted)}</div>
              </div>
              <div className={cx('rounded-xl px-4 py-3', !counting ? 'bg-slate-50 text-slate-500' : variance === 0 ? 'bg-emerald-50 text-emerald-800' : variance < 0 ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900')}>
                <div className="text-[11px] uppercase tracking-wider">{!counting ? 'Variance' : variance === 0 ? 'Balanced' : variance < 0 ? 'Shortage' : 'Excess'}</div>
                <div className="font-display text-2xl font-semibold tabular-nums">{counting ? formatINR(Math.abs(variance)) : '—'}</div>
              </div>
            </div>
            <label className="block">
              <span className="label">Closing note {variance !== 0 && counting && <span className="text-rose-600">* required for a variance</span>}</span>
              <TextArea minRows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. ₹100 short — checked against the day book" />
            </label>
            <Button
              className="w-full"
              disabled={!canClose}
              busy={close.isPending}
              busyLabel="Closing the counter…"
              onClick={() => {
                if (!canClose) return;
                void confirmFinal({
                  ...counterCloseReview({ counterId: day.counterId, float: floatSet, expected, counted, variance, notes }),
                  send: () =>
                    close.mutateAsync(undefined, {
                      onSuccess: (c) =>
                        toast[c.variance === 0 ? 'success' : 'warning'](
                          `Counter closed; ${formatINR(c.cashToOffice)} moved to office cash. ${c.variance === 0 ? 'Cash balanced.' : `${c.variance < 0 ? 'Shortage' : 'Excess'} of ${formatINR(Math.abs(c.variance))} logged for management.`}`,
                        ),
                    }),
                });
              }}
            >
              <Vault className="h-4 w-4" /> Close counter for today
            </Button>
            {day.opening && !floatOk && floatSet > 0 && <p className="text-center text-xs text-rose-600">Set aside exactly {formatINR(day.changeFloat)} as the float.</p>}
            {/* Why the button waits, so a keyboard user who Tabs past it knows what is left */}
            {day.opening && floatOk && !counting && <p className="text-center text-xs text-slate-500">Count the collected cash by denomination to close.</p>}
            {day.opening && floatOk && counting && variance !== 0 && !notes.trim() && <p className="text-center text-xs text-rose-600">Write a closing note for the {variance < 0 ? 'shortage' : 'excess'}.</p>}
          </section>
          )}
        </div>
      )}

      <section className="card p-5">
        <SectionTitle>Recent closings</SectionTitle>
        <TableScroll label="Recent closings">
          <Table className="min-w-[760px] tabular-nums">
            <THead tint="cash">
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
      </section>
    </div>
  );
}
