// Counter closing & driver cash handover (blueprint Module H). C2: the change float (₹4,000 by
// default) is counted at opening and set aside at closing, by denomination, and kept out of the books.
//   Expected = counter cash sales + old-bill collection cash + driver cash billing received − cash expenses
//   E: cash paid to suppliers from the counter is an expense line of its own, labelled with the PAY voucher.
//   Counted  = Σ(count × denomination) of everything except the float;  Variance = Counted − Expected
//   Handed to MD = counted cash; the float stays in the drawer at the same amount every day.
import { Banknote, CheckCircle2, Coins, HandCoins, Lock, Plus, Trash2, Truck, Vault } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, PageHeader, SectionTitle, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCounterDay, useUsers } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { DENOMINATIONS, countCash, denominationText, expectedCash, floatBreakdown } from '../../services/counter';
import type { TripView } from '../../services/views';
import { toast } from '../../store/toast';
import type { CounterClosing as Closing } from '../../types';

export function VarianceBadge({ variance }: { variance: number }) {
  if (variance === 0) return <Badge tone="emerald">Balanced</Badge>;
  return <Badge tone={variance < 0 ? 'rose' : 'amber'}>{variance < 0 ? `Short ${formatINR(-variance)}` : `Excess ${formatINR(variance)}`}</Badge>;
}

/**
 * One cash handover to confirm (Module H). Step DRIVER: the trip's collector — the counter, or a named
 * collector on their own screen (C2) — receives the driver's cash and checks the cheques. Step
 * COLLECTOR (C2): billing receives what a collector has been holding. A different amount needs a note.
 */
export function HandoverRow({ trip, step = 'DRIVER' }: { trip: TripView; step?: 'DRIVER' | 'COLLECTOR' }) {
  const actor = useActor();
  const expected = step === 'DRIVER' ? trip.cashCollected : (trip.handover?.amount ?? 0);
  const from = shortName((step === 'DRIVER' ? trip.driver : trip.collector)?.fullName ?? '');
  const [amount, setAmount] = useState(String(expected));
  const [note, setNote] = useState('');
  const diff = round2((Number(amount) || 0) - expected);
  const receive = useAction(() => (step === 'DRIVER' ? api.receiveHandover : api.receiveFromCollector)({ tripId: trip.id, amount: Number(amount), note }, actor.id));
  return (
    <li className="tint-cash flex flex-wrap items-center gap-2 rounded-xl border p-3">
      <span className="flex min-w-[12rem] flex-1 items-center gap-2 text-sm">
        {step === 'DRIVER' ? <Truck className="h-4 w-4 shrink-0 text-yellow-700" /> : <HandCoins className="h-4 w-4 shrink-0 text-yellow-700" />}
        <span className="min-w-0">
          <b>{from}</b> · <span className="font-mono text-xs">{trip.tripNumber}</span>
          {step === 'COLLECTOR' && <Badge tone="amber" className="ml-1">Collector</Badge>}
          <span className="block text-xs text-slate-500">
            {step === 'DRIVER'
              ? `Collected ${formatINR(trip.cashCollected)} cash${trip.cheques.length > 0 ? ` + ${trip.cheques.length} cheque(s) ${formatINR(trip.chequeTotal)}` : ''} · closed ${trip.closedAt ? formatDateTime(trip.closedAt) : ''}`
              : `Received ${formatINR(expected)} from ${shortName(trip.driver.fullName)} at ${trip.handover ? formatDateTime(trip.handover.at) : ''}${trip.cheques.length > 0 ? ` + ${trip.cheques.length} cheque(s) ${formatINR(trip.chequeTotal)}` : ''}`}
          </span>
        </span>
      </span>
      <input type="number" min={0} aria-label="Cash received" className="input w-28 text-right font-semibold" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {diff !== 0 && <input className="input w-48 max-w-full border-amber-400" placeholder={`Why ${diff < 0 ? 'short' : 'over'} ${formatINR(Math.abs(diff))}? *`} value={note} onChange={(e) => setNote(e.target.value)} />}
      <Button
        size="sm"
        variant="success"
        disabled={amount === '' || (diff !== 0 && !note.trim()) || receive.isPending}
        onClick={() => receive.mutate(undefined, { onSuccess: () => toast.success(`${formatINR(Number(amount))} received from ${from} for ${trip.tripNumber}.`) })}
      >
        <Banknote className="h-3.5 w-3.5" /> {step === 'COLLECTOR' ? `Receive from ${from.split(' ')[0]}` : trip.cheques.length ? 'Receive cash & cheques' : 'Receive cash'}
      </Button>
      {trip.cheques.length > 0 && (
        <div className="w-full space-y-1.5 border-t border-cash-200 pt-2">
          <div className="text-xs font-semibold text-slate-700">Cheques to check against the photos — not counted in the drawer</div>
          {trip.cheques.map((c) => (
            <div key={`${c.receiptId}-${c.number}`} className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-2 text-xs ring-1 ring-inset ring-slate-200">
              <a href={c.photoUrl} target="_blank" rel="noreferrer" title="Open cheque photo">
                <img src={c.photoUrl} alt={`Cheque ${c.number}`} className="h-12 w-24 rounded object-cover ring-1 ring-slate-200" />
              </a>
              <span className="min-w-0 flex-1">
                <b className="font-mono">{c.number}</b> · {c.bankName} · dated {formatDate(c.chequeDate)}
                <span className="block text-slate-500">
                  {c.customer} · {c.invoiceNo} · {c.receiptNo}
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
          {target != null && total !== target && <span className="ml-1 text-xs font-medium">of {formatINR(target)}</span>}
        </span>
      </div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 text-sm">
        {DENOMINATIONS.map((d) => (
          <div key={d} className="contents">
            <span className="w-14 font-semibold tabular-nums text-slate-700">₹{d}</span>
            <input
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              aria-label={`${label}: count of ₹${d}`}
              className="input text-right tabular-nums"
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
          <Lock className="h-4 w-4 text-slate-400" /> Counter closed by {closedBy} at {formatDateTime(closing.closedAt)}
        </span>
      </SectionTitle>
      <div className="grid gap-3 text-sm sm:grid-cols-4">
        {[
          ['Expected (collected)', closing.expectedCash],
          ['Counted (collected)', closing.countedCash],
          ['Variance', closing.variance],
          ['Handed to MD', closing.cashHandedToMd],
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
  const { data: day } = useCounterDay();
  const { data: users = [] } = useUsers();
  const actor = useActor();
  const [openCounts, setOpenCounts] = useState<Counts>({});
  const [floatCounts, setFloatCounts] = useState<Counts>({});
  const [counts, setCounts] = useState<Counts>({});
  const [expenses, setExpenses] = useState<{ note: string; amount: string }[]>([]);
  const [notes, setNotes] = useState('');
  const open = useAction(() => api.openCounter({ denominations: toCounts(openCounts) }, actor.id));
  const close = useAction(() =>
    api.closeCounter(
      {
        floatDenominations: toCounts(floatCounts),
        denominations: toCounts(counts),
        expenses: expenses.filter((e) => e.note.trim() || e.amount).map((e) => ({ note: e.note, amount: Number(e.amount) })),
        notes,
      },
      actor.id,
    ),
  );
  if (!day) return null;

  const name = (id: string) => shortName(users.find((u) => u.id === id)?.fullName ?? id);
  const expenseTotal = round2(expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0) + day.supplierCash);
  const expected = expectedCash(day, expenseTotal);
  const counted = countCash(toCounts(counts));
  const variance = round2(counted - expected);
  const counting = Object.values(counts).some((v) => v !== '');
  const floatSet = countCash(toCounts(floatCounts));
  const floatOk = floatSet === day.changeFloat;
  const expensesValid = expenses.every((e) => (!e.note.trim() && !e.amount) || (e.note.trim() && Number(e.amount) > 0));
  const canClose = !!day.opening && floatOk && counting && expensesValid && (variance === 0 || notes.trim()) && !close.isPending;
  const noDriverCash = day.pendingHandovers.length + day.fromCollectors.length + day.awaitingCollector.length + day.onRoad.length + day.handovers.length === 0;

  const line = (label: string, value: number, sub?: string, sign = '+') => (
    <div className="flex items-baseline justify-between py-1.5">
      <span className="text-slate-600">
        {sign} {label}
        {sub && <span className="ml-1 text-xs text-slate-400">{sub}</span>}
      </span>
      <span className="font-semibold tabular-nums">{formatINR(value)}</span>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`Collections · ${day.counterId}`}
        title="Counter closing"
        subtitle={`${formatDate(day.date)} — count the change float at opening; at closing set it aside, count the collected cash by denomination and hand it all to the MD.`}
      />

      {day.closing && <ClosingSummary closing={day.closing} closedBy={name(day.closing.closedBy)} />}

      <section id="float" className="card p-5">
        <SectionTitle action={<span className="text-xs text-slate-500">Kept in the drawer, outside the books and reports.</span>}>
          <span className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-slate-400" /> Change float {formatINR(day.changeFloat)}
          </span>
        </SectionTitle>
        {day.opening ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Counted at opening by {name(day.opening.openedBy)} at {formatDateTime(day.opening.openedAt)}:
            <span className="text-xs text-slate-500">{denominationText(day.opening.denominations)}</span>
          </p>
        ) : day.closing ? (
          <p className="text-sm text-slate-500">No opening count was recorded for this day.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <DenominationGrid label="Opening float count" counts={openCounts} setCounts={setOpenCounts} target={day.changeFloat} />
            <div className="space-y-2">
              <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setOpenCounts(fromRecord(floatBreakdown(day.changeFloat)))}>
                Fill the usual make-up
              </button>
              <Button
                className="w-full"
                disabled={countCash(toCounts(openCounts)) !== day.changeFloat || open.isPending}
                onClick={() => open.mutate(undefined, { onSuccess: () => toast.success(`Counter open: ${formatINR(day.changeFloat)} float counted.`) })}
              >
                <Vault className="h-4 w-4" /> Open counter
              </Button>
            </div>
          </div>
        )}
      </section>

      <section id="handover" className="card p-5">
        <SectionTitle action={<span className="text-xs text-slate-500">Driver cash reaches billing after the trip closes — directly, or through the trip's collector.</span>}>Driver cash handover</SectionTitle>
        {noDriverCash && <p className="text-sm text-slate-500">No driver cash today.</p>}
        {(day.pendingHandovers.length > 0 || day.fromCollectors.length > 0) && (
          <ul className="space-y-2">
            {day.pendingHandovers.map((t) => (
              <HandoverRow key={t.id} trip={t} />
            ))}
            {day.fromCollectors.map((h) => (
              <HandoverRow key={h.id} trip={h.trip} step="COLLECTOR" />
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
                    received by {name(h.billingReceivedBy ?? h.receivedBy)} at {formatDateTime(h.billingAt ?? h.at)}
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
              {line('Counter sales — cash', day.cashSales, `${day.receipts.filter((r) => r.context === 'COUNTER').length} receipt(s)`, ' ')}
              {line('Old-bill collections — cash', day.cashCollections, `${day.receipts.filter((r) => r.context === 'COLLECTION').length} receipt(s)`)}
              {line('Driver cash received by billing', day.driverCash, `${day.handovers.length} trip(s)`)}
              <div className="py-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-slate-600">− Cash expenses</span>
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
                  {expenses.map((e, i) => (
                    <div key={i} className="flex gap-2">
                      <input className="input flex-1" placeholder="What for (e.g. loading charges)" value={e.note} onChange={(ev) => setExpenses((xs) => xs.map((x, j) => (j === i ? { ...x, note: ev.target.value } : x)))} />
                      <input type="number" min={0} className="input w-28 text-right" placeholder="₹" value={e.amount} onChange={(ev) => setExpenses((xs) => xs.map((x, j) => (j === i ? { ...x, amount: ev.target.value } : x)))} />
                      <button type="button" aria-label="Remove expense" className="rounded p-1 text-slate-400 hover:text-rose-600" onClick={() => setExpenses((xs) => xs.filter((_, j) => j !== i))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button type="button" onClick={() => setExpenses((xs) => [...xs, { note: '', amount: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                    <Plus className="h-3 w-3" /> Add cash expense
                  </button>
                </div>
              </div>
              <div className="flex items-baseline justify-between pt-3">
                <span className="font-semibold text-slate-900">= Expected collected cash</span>
                <span className="font-display text-2xl font-semibold tracking-tight tabular-nums">{formatINR(expected)}</span>
              </div>
            </div>
            <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">The {formatINR(day.changeFloat)} change float is not part of this figure: set it aside first, then count the rest.</p>
            {(day.pendingHandovers.length > 0 || day.fromCollectors.length > 0) && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Receive the pending driver and collector cash above before counting, or it will not be in today's expected figure.</p>
            )}
          </section>

          <section className="card space-y-5 p-5">
            <SectionTitle>Closing count</SectionTitle>
            {!day.opening && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Count the opening float above first; the counter can only close after it opened.</p>}
            <DenominationGrid label="1. Change float set aside" counts={floatCounts} setCounts={setFloatCounts} target={day.changeFloat} />
            <DenominationGrid label="2. Collected cash (everything else)" counts={counts} setCounts={setCounts} />
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-950 px-4 py-3 text-white">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">Collected · to MD</div>
                <div className="font-display text-2xl font-semibold tabular-nums">{formatINR(counted)}</div>
              </div>
              <div className={cx('rounded-xl px-4 py-3', !counting ? 'bg-slate-50 text-slate-500' : variance === 0 ? 'bg-emerald-50 text-emerald-800' : variance < 0 ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900')}>
                <div className="text-[11px] uppercase tracking-wider">{!counting ? 'Variance' : variance === 0 ? 'Balanced' : variance < 0 ? 'Shortage' : 'Excess'}</div>
                <div className="font-display text-2xl font-semibold tabular-nums">{counting ? formatINR(Math.abs(variance)) : '—'}</div>
              </div>
            </div>
            <label className="block">
              <span className="label">Closing note {variance !== 0 && counting && <span className="text-rose-600">* required for a variance</span>}</span>
              <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. ₹100 short — checked against the day book" />
            </label>
            <Button
              className="w-full"
              disabled={!canClose}
              onClick={() =>
                close.mutate(undefined, {
                  onSuccess: (c) =>
                    toast[c.variance === 0 ? 'success' : 'warning'](
                      `Counter closed; ${formatINR(c.cashHandedToMd)} to the MD. ${c.variance === 0 ? 'Cash balanced.' : `${c.variance < 0 ? 'Shortage' : 'Excess'} of ${formatINR(Math.abs(c.variance))} logged for management.`}`,
                    ),
                })
              }
            >
              <Vault className="h-4 w-4" /> Close counter for today
            </Button>
            {day.opening && !floatOk && floatSet > 0 && <p className="text-center text-xs text-rose-600">Set aside exactly {formatINR(day.changeFloat)} as the float.</p>}
          </section>
        </div>
      )}

      <section className="card p-5">
        <SectionTitle>Recent closings</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm tabular-nums">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-3 py-2">Day</th>
                <th className="px-3 py-2 text-right">Float set aside</th>
                <th className="px-3 py-2 text-right">Expected</th>
                <th className="px-3 py-2 text-right">Counted</th>
                <th className="px-3 py-2">Variance</th>
                <th className="px-3 py-2 text-right">Handed to MD</th>
                <th className="px-3 py-2">Closed by</th>
              </tr>
            </thead>
            <tbody>
              {day.history.map((c) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{formatDate(c.date)}</td>
                  <td className="px-3 py-2 text-right text-slate-500">{formatINR(c.changeFloat)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(c.expectedCash)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(c.countedCash)}</td>
                  <td className="px-3 py-2">
                    <VarianceBadge variance={c.variance} />
                    {c.notes && c.variance !== 0 && <div className="mt-0.5 max-w-xs truncate text-[11px] text-slate-500">{c.notes}</div>}
                  </td>
                  <td className="px-3 py-2 text-right">{formatINR(c.cashHandedToMd)}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{name(c.closedBy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
