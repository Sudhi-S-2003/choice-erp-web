// Counter closing & driver cash handover (blueprint Module H):
//   Expected = opening float + counter cash receipts + driver cash handed over − cash expenses
//   Physical = Σ(count × denomination);  Variance = Physical − Expected (logged for management)
import { Banknote, CheckCircle2, Lock, Plus, Trash2, Truck, Vault } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, PageHeader, SectionTitle, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCounterDay, useUsers } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { DENOMINATIONS, countCash, expectedCash } from '../../services/counter';
import type { TripView } from '../../services/views';
import { toast } from '../../store/toast';
import type { CounterClosing as Closing } from '../../types';

export function VarianceBadge({ variance }: { variance: number }) {
  if (variance === 0) return <Badge tone="emerald">Balanced</Badge>;
  return <Badge tone={variance < 0 ? 'rose' : 'amber'}>{variance < 0 ? `Short ${formatINR(-variance)}` : `Excess ${formatINR(variance)}`}</Badge>;
}

function HandoverRow({ trip }: { trip: TripView }) {
  const actor = useActor();
  const [amount, setAmount] = useState(String(trip.cashCollected));
  const [note, setNote] = useState('');
  const diff = round2((Number(amount) || 0) - trip.cashCollected);
  const receive = useAction(() => api.receiveHandover({ tripId: trip.id, amount: Number(amount), note }, actor.id));
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border border-yellow-200 bg-yellow-50/60 p-3">
      <span className="flex min-w-[12rem] flex-1 items-center gap-2 text-sm">
        <Truck className="h-4 w-4 text-yellow-700" />
        <span>
          <b>{shortName(trip.driver.fullName)}</b> · <span className="font-mono text-xs">{trip.tripNumber}</span>
          <span className="block text-xs text-slate-500">
            Collected {formatINR(trip.cashCollected)} cash{trip.cheques.length > 0 && ` + ${trip.cheques.length} cheque(s) ${formatINR(trip.chequeTotal)}`} · closed {trip.closedAt && formatDateTime(trip.closedAt)}
          </span>
        </span>
      </span>
      <input type="number" min={0} aria-label="Cash received" className="input w-28 text-right font-semibold" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {diff !== 0 && <input className="input w-48 border-amber-400" placeholder={`Why ${diff < 0 ? 'short' : 'over'} ${formatINR(Math.abs(diff))}? *`} value={note} onChange={(e) => setNote(e.target.value)} />}
      <Button
        size="sm"
        variant="success"
        disabled={amount === '' || (diff !== 0 && !note.trim()) || receive.isPending}
        onClick={() => receive.mutate(undefined, { onSuccess: (h) => toast.success(`${formatINR(h.amount)} received from ${shortName(trip.driver.fullName)} for ${trip.tripNumber}.`) })}
      >
        <Banknote className="h-3.5 w-3.5" /> {trip.cheques.length ? 'Receive cash & cheques' : 'Receive cash'}
      </Button>
      {trip.cheques.length > 0 && (
        <div className="w-full space-y-1.5 border-t border-yellow-200 pt-2">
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

function ClosingSummary({ closing, closedBy }: { closing: Closing; closedBy: string }) {
  return (
    <section className="card p-5">
      <SectionTitle action={<VarianceBadge variance={closing.variance} />}>
        <span className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-slate-400" /> Counter closed by {closedBy} at {formatDateTime(closing.closedAt)}
        </span>
      </SectionTitle>
      <div className="grid gap-3 text-sm sm:grid-cols-5">
        {[
          ['Expected', closing.expectedCash],
          ['Counted', closing.countedCash],
          ['Variance', closing.variance],
          ['Handed to MD', closing.cashHandedToMd],
          ['Float carried forward', closing.carryForward],
        ].map(([label, v]) => (
          <div key={label as string} className="rounded-xl bg-slate-50 px-3 py-2">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="font-semibold tabular-nums">{formatINR(v as number)}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
        {Object.entries(closing.denominations)
          .sort((a, b) => Number(b[0]) - Number(a[0]))
          .map(([face, n]) => (
            <Badge key={face}>
              ₹{face} × {n}
            </Badge>
          ))}
      </div>
      {closing.notes && <p className="mt-2 text-xs italic text-slate-600">“{closing.notes}”</p>}
    </section>
  );
}

export default function CounterClosing() {
  const { data: day } = useCounterDay();
  const { data: users = [] } = useUsers();
  const actor = useActor();
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [expenses, setExpenses] = useState<{ note: string; amount: string }[]>([]);
  const [handed, setHanded] = useState('');
  const [notes, setNotes] = useState('');
  const close = useAction((cashHandedToMd: number) =>
    api.closeCounter(
      {
        denominations: Object.fromEntries(DENOMINATIONS.map((d) => [String(d), Number(counts[d]) || 0])),
        expenses: expenses.filter((e) => e.note.trim() || e.amount).map((e) => ({ note: e.note, amount: Number(e.amount) })),
        cashHandedToMd,
        notes,
      },
      actor.id,
    ),
  );
  if (!day) return null;

  const name = (id: string) => shortName(users.find((u) => u.id === id)?.fullName ?? id);
  const expenseTotal = round2(expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const expected = expectedCash(day, expenseTotal);
  const counted = countCash(Object.fromEntries(DENOMINATIONS.map((d) => [String(d), Number(counts[d]) || 0])));
  const variance = round2(counted - expected);
  const counting = Object.values(counts).some((v) => v !== '');
  const suggestedHandover = Math.max(0, round2(counted - day.standardFloat));
  const handedNum = handed === '' ? suggestedHandover : Number(handed);
  const expensesValid = expenses.every((e) => (!e.note.trim() && !e.amount) || (e.note.trim() && Number(e.amount) > 0));
  const canClose = counting && expensesValid && (variance === 0 || notes.trim()) && handedNum <= counted && !close.isPending;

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
        subtitle={`${formatDate(day.date)} — count the drawer by denomination; the variance against the books is logged for management.`}
      />

      {day.closing && <ClosingSummary closing={day.closing} closedBy={name(day.closing.closedBy)} />}

      <section id="handover" className="card p-5">
        <SectionTitle action={<span className="text-xs text-slate-500">Cash collected on delivery comes to the counter once the trip closes.</span>}>Driver cash handover</SectionTitle>
        {day.pendingHandovers.length === 0 && day.onRoad.length === 0 && day.handovers.length === 0 && <p className="text-sm text-slate-500">No driver cash today.</p>}
        {day.pendingHandovers.length > 0 && (
          <ul className="space-y-2">
            {day.pendingHandovers.map((t) => (
              <HandoverRow key={t.id} trip={t} />
            ))}
          </ul>
        )}
        {day.onRoad.map((t) => (
          <p key={t.id} className="mt-2 flex items-center gap-2 text-sm text-teal-800">
            <Truck className="h-4 w-4" /> {shortName(t.driver.fullName)} is still on {t.tripNumber} with {formatINR(t.cashCollected)} collected so far.
          </p>
        ))}
        {day.handovers.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {day.handovers.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  {shortName(h.driver.fullName)} · <span className="font-mono text-xs">{h.trip.tripNumber}</span>
                  <span className="text-xs text-slate-400">
                    received by {name(h.receivedBy)} at {formatDateTime(h.at)}
                  </span>
                  {h.amount !== h.expected && <Badge tone="rose">{formatINR(h.amount - h.expected)} vs collected</Badge>}
                </span>
                <span className="font-semibold tabular-nums">{formatINR(h.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!day.closing && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="card p-5">
            <SectionTitle>Expected cash in drawer</SectionTitle>
            <div className="divide-y divide-slate-100 text-sm">
              {line('Opening float', day.openingFloat, day.floatFrom ? `carried forward from ${formatDate(day.floatFrom)}` : 'default float', ' ')}
              {line('Counter sales — cash', day.cashSales, `${day.receipts.filter((r) => r.context === 'COUNTER').length} receipt(s)`)}
              {line('Old-bill collections — cash', day.cashCollections, `${day.receipts.filter((r) => r.context === 'COLLECTION').length} receipt(s)`)}
              {line('Driver cash handed over', day.driverCash, `${day.handovers.length} trip(s)`)}
              <div className="py-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-slate-600">− Cash expenses</span>
                  <span className="font-semibold tabular-nums">{formatINR(expenseTotal)}</span>
                </div>
                <div className="mt-2 space-y-1.5">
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
                <span className="font-semibold text-slate-900">= Expected cash</span>
                <span className="text-2xl font-semibold tracking-tight tabular-nums">{formatINR(expected)}</span>
              </div>
            </div>
            {day.pendingHandovers.length > 0 && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Receive the pending driver cash above before counting, or it will not be in today's expected figure.</p>
            )}
          </section>

          <section className="card p-5">
            <SectionTitle>Physical count</SectionTitle>
            <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 text-sm">
              {DENOMINATIONS.map((d) => (
                <div key={d} className="contents">
                  <span className="w-14 font-semibold tabular-nums text-slate-700">₹{d}</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    aria-label={`Count of ₹${d}`}
                    className="input text-right tabular-nums"
                    placeholder="0"
                    value={counts[d] ?? ''}
                    onChange={(e) => setCounts((c) => ({ ...c, [d]: e.target.value }))}
                  />
                  <span className="w-28 text-right tabular-nums text-slate-500">{formatINR(d * (Number(counts[d]) || 0))}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-950 px-4 py-3 text-white">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">Physical cash</div>
                <div className="text-2xl font-semibold tabular-nums">{formatINR(counted)}</div>
              </div>
              <div className={cx('rounded-xl px-4 py-3', !counting ? 'bg-slate-50 text-slate-500' : variance === 0 ? 'bg-emerald-50 text-emerald-800' : variance < 0 ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900')}>
                <div className="text-[11px] uppercase tracking-wider">{!counting ? 'Variance' : variance === 0 ? 'Balanced' : variance < 0 ? 'Shortage' : 'Excess'}</div>
                <div className="text-2xl font-semibold tabular-nums">{counting ? formatINR(Math.abs(variance)) : '—'}</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label>
                <span className="label">Cash handed to MD</span>
                <input type="number" min={0} className={cx('input text-right font-semibold', handedNum > counted && 'border-rose-400')} placeholder={String(suggestedHandover)} value={handed} onChange={(e) => setHanded(e.target.value)} />
              </label>
              <div>
                <span className="label">Float carried forward</span>
                <div className="py-1.5 text-right text-lg font-semibold tabular-nums">{formatINR(round2(counted - handedNum))}</div>
              </div>
            </div>
            <label className="mt-3 block">
              <span className="label">Closing note {variance !== 0 && counting && <span className="text-rose-600">* required for a variance</span>}</span>
              <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. ₹300 short — checked against the day book" />
            </label>
            <Button
              className="mt-4 w-full"
              disabled={!canClose}
              onClick={() =>
                close.mutate(handedNum, {
                  onSuccess: (c) => toast[c.variance === 0 ? 'success' : 'warning'](`Counter closed. ${c.variance === 0 ? 'Cash balanced.' : `${c.variance < 0 ? 'Shortage' : 'Excess'} of ${formatINR(Math.abs(c.variance))} logged for management.`}`),
                })
              }
            >
              <Vault className="h-4 w-4" /> Close counter for today
            </Button>
          </section>
        </div>
      )}

      <section className="card p-5">
        <SectionTitle>Recent closings</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm tabular-nums">
            <thead className="table-head">
              <tr>
                <th className="px-3 py-2">Day</th>
                <th className="px-3 py-2 text-right">Opening float</th>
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
                  <td className="px-3 py-2 text-right">{formatINR(c.openingFloat)}</td>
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
