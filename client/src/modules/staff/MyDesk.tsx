// C2: what is waiting for the signed-in person, on Home (the bell counts it on every page): handovers to accept or decline
// (point 16), and for a trip's collector the drivers' cash to receive and the cash they hold until
// billing receives it (point 10). Renders nothing when there is nothing to do.
import { ArrowRightLeft, Check, HandCoins, Truck, X } from 'lucide-react';
import { useState } from 'react';
import type { DutyHandover } from '../../api/staff';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Button, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useMyCash, useMyHandovers } from '../../hooks/useApi';
import { useCrewActions } from '../../hooks/useCrewActions';
import { countOf, formatINR, shortName } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { HandoverRow } from '../billing/CounterClosing';

/** Finger-sized on the phone desks. */
const TOUCH = '[@media(pointer:coarse)]:h-12';

function IncomingHandover({ req }: { req: DutyHandover }) {
  const actor = useActor();
  const crew = useCrewActions();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const accept = useAction(() => crew.acceptHandover(req.id));
  const decline = useAction(() => crew.declineHandover(req.id, note));
  const duty = req.label.toLowerCase();
  // Accepting and declining take the handover permission on the role the person acts as
  const mayAnswer = actor.can(DESK_ACCESS.handoverAnswer);
  return (
    <li className={cx('rounded-xl border p-3 text-sm', req.tripId ? 'tint-trip' : 'tint-order')}>
      <div className="flex flex-wrap items-center gap-2">
        <ArrowRightLeft className="h-4 w-4 shrink-0 text-amber-700" />
        <span className="min-w-0 flex-1">
          <b>{req.from}</b> asks you to take over the <b>{duty}</b> of <span className="font-mono text-xs font-semibold">{req.doc}</span>
          <span className="block text-xs text-slate-600">
            “{req.reason}” · {formatInstant(req.requestedAt)}
          </span>
        </span>
      </div>
      {!mayAnswer ? (
        <p className="mt-2 text-xs text-slate-600">The role you are acting as cannot take handovers: switch role to accept or decline.</p>
      ) : declining ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" maxLength={500} placeholder="Why not? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" variant="secondary" className={TOUCH} onClick={() => setDeclining(false)}>
            Back
          </Button>
          <Button
            size="sm"
            variant="danger"
            className={TOUCH}
            busy={decline.isPending}
            busyLabel="Declining…"
            onClick={() =>
              decline.mutate(undefined, {
                onSuccess: () => {
                  toast.success(`Declined the ${duty} of ${req.doc}; ${req.from} stays responsible.`);
                },
              })
            }
          >
            Decline
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="success"
            className={TOUCH}
            busy={accept.isPending}
            busyLabel="Accepting…"
            onClick={() =>
              accept.mutate(undefined, {
                onSuccess: () => {
                  toast.success(`${req.doc}: you are now responsible for the ${duty}.`);
                },
              })
            }
          >
            <Check className="h-3.5 w-3.5" /> Accept
          </Button>
          <Button size="sm" variant="secondary" className={TOUCH} onClick={() => setDeclining(true)}>
            <X className="h-3.5 w-3.5" /> Decline
          </Button>
        </div>
      )}
    </li>
  );
}

/** Shown before "Show all": the desks below stay in reach. */
const FIRST = 2;

export function MyDesk({ className }: { className?: string }) {
  const actor = useActor();
  const { data: hand } = useMyHandovers(actor.id);
  const { data: cash } = useMyCash(actor.id);
  const [everyOne, setEveryOne] = useState(false);
  const incoming = hand?.incoming ?? [];
  const outgoing = hand?.outgoing ?? [];
  const toReceive = cash?.toReceive ?? [];
  const onRoad = cash?.onRoad ?? [];
  const holding = cash?.holding ?? [];
  if (!incoming.length && !outgoing.length && !toReceive.length && !onRoad.length && !holding.length) return null;
  const held = holding.reduce((s, h) => s + h.amount, 0);
  return (
    <div className={cx('space-y-3', className)}>
      {incoming.length > 0 && (
        <section className="card p-4">
          <div className="mb-2 text-sm font-semibold text-slate-900">Handed over to you · {incoming.length}</div>
          <ul className="space-y-2">
            {(everyOne ? incoming : incoming.slice(0, FIRST)).map((r) => (
              <IncomingHandover key={r.id} req={r} />
            ))}
          </ul>
          {incoming.length > FIRST && (
            <Button size="sm" variant="ghost" className={cx(TOUCH, 'mt-2')} aria-expanded={everyOne} onClick={() => setEveryOne((v) => !v)}>
              {everyOne ? 'Show fewer' : `Show all ${incoming.length}`}
            </Button>
          )}
        </section>
      )}
      {outgoing.length > 0 && (
        <section className="card px-4 py-3 text-sm text-slate-700" aria-label="Handed over by you">
          {outgoing.map((r) => (
            <p key={r.id} className="break-words">
              <b>{r.to}</b> has not yet accepted the {r.label.toLowerCase()} of <span className="font-mono text-xs font-semibold">{r.doc}</span>. It is yours until then.
            </p>
          ))}
        </section>
      )}
      {toReceive.length > 0 && (
        <section className="card p-4">
          <div className="mb-2 text-sm font-semibold text-slate-900">Cash to receive from drivers</div>
          <p className="mb-2 text-xs text-slate-500">Billing made you the collector for these trips. Count what the driver hands you; once you confirm, the cash is yours to look after until billing receives it.</p>
          <ul className="space-y-2">
            {toReceive.map((t) => (
              <HandoverRow key={t.id} trip={t} />
            ))}
          </ul>
        </section>
      )}
      {onRoad.map((t) => (
        <p key={t.id} className="card tint-trip flex items-center gap-2 p-3 text-xs text-teal-800">
          <Truck className="h-4 w-4 shrink-0" /> You collect {t.tripNumber}'s cash: {shortName(t.driver.fullName)} is on the road with {formatINR(t.cashCollected)} so far.
        </p>
      ))}
      {holding.length > 0 && (
        <section className="rounded-2xl bg-yellow-300 p-4 text-yellow-950 shadow-card">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
            <HandCoins className="h-4 w-4" /> Cash you hold for billing
          </div>
          <div className="mt-1 font-display text-3xl font-semibold tabular-nums">{formatINR(held)}</div>
          <ul className="mt-1 text-xs">
            {holding.map((h) => (
              <li key={h.id}>
                {h.trip.tripNumber}
                {h.driver && ` · from ${shortName(h.driver.fullName)}`} · {formatINR(h.amount)}
                {(h.trip?.cheques.length ?? 0) > 0 && ` + ${countOf(h.trip?.cheques.length ?? 0, 'cheque')}`}
              </li>
            ))}
          </ul>
          <div className="mt-1 text-xs">Hand it to the billing counter; it stays your responsibility until billing confirms receipt.</div>
        </section>
      )}
    </div>
  );
}
