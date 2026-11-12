// C2: what is waiting for the signed-in person, on their own screen — handovers to accept or decline
// (point 16), and for a trip's collector the drivers' cash to receive and the cash they hold until
// billing receives it (point 10). Renders nothing when there is nothing to do.
import { ArrowRightLeft, Check, HandCoins, Truck, X } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useMyCash, useMyHandovers } from '../../hooks/useApi';
import { formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import type { HandoverView } from '../../services/duties';
import { toast } from '../../store/toast';
import { HandoverRow } from '../billing/CounterClosing';

function IncomingHandover({ req }: { req: HandoverView }) {
  const actor = useActor();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const accept = useAction(() => api.acceptHandover(req.id, actor.id));
  const decline = useAction(() => api.declineHandover(req.id, note, actor.id));
  return (
    <li className={cx('rounded-xl border p-3 text-sm', req.tripId ? 'tint-trip' : 'tint-order')}>
      <div className="flex flex-wrap items-center gap-2">
        <ArrowRightLeft className="h-4 w-4 shrink-0 text-amber-700" />
        <span className="min-w-0 flex-1">
          <b>{req.from}</b> asks you to take over the <b>{req.label.toLowerCase()}</b> of <span className="font-mono text-xs font-semibold">{req.doc}</span>
          <span className="block text-xs text-slate-600">
            “{req.reason}” · {formatDateTime(req.requestedAt)}
          </span>
        </span>
      </div>
      {declining ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" placeholder="Why not? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" variant="secondary" onClick={() => setDeclining(false)}>
            Back
          </Button>
          <Button size="sm" variant="danger" disabled={decline.isPending} onClick={() => decline.mutate(undefined, { onSuccess: () => toast.info(`Declined; ${req.from} stays responsible for ${req.doc}.`) })}>
            Decline
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="success" className="min-h-[40px]" disabled={accept.isPending} onClick={() => accept.mutate(undefined, { onSuccess: () => toast.success(`${req.doc}: you are now responsible.`) })}>
            <Check className="h-3.5 w-3.5" /> Accept
          </Button>
          <Button size="sm" variant="secondary" className="min-h-[40px]" onClick={() => setDeclining(true)}>
            <X className="h-3.5 w-3.5" /> Decline
          </Button>
        </div>
      )}
    </li>
  );
}

export function MyDesk({ className }: { className?: string }) {
  const actor = useActor();
  const { data: hand } = useMyHandovers(actor.id);
  const { data: cash } = useMyCash(actor.id);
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
            {incoming.map((r) => (
              <IncomingHandover key={r.id} req={r} />
            ))}
          </ul>
        </section>
      )}
      {outgoing.length > 0 && (
        <section className="card p-3 text-xs text-slate-600">
          {outgoing.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-1.5 py-0.5">
              <Badge tone="amber">Waiting</Badge> {r.to} to accept the {r.label.toLowerCase()} of <span className="font-mono font-semibold">{r.doc}</span> — you stay responsible until then.
            </div>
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
          <Truck className="h-4 w-4 shrink-0" /> You collect {t.tripNumber}'s cash: {t.driver.fullName.split(' (')[0]} is on the road with {formatINR(t.cashCollected)} so far.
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
                {h.trip.tripNumber} · from {h.driver.fullName.split(' (')[0]} · {formatINR(h.amount)}
                {h.trip.cheques.length > 0 && ` + ${h.trip.cheques.length} cheque(s)`}
              </li>
            ))}
          </ul>
          <div className="mt-1 text-xs">Hand it to the billing counter; it stays your responsibility until billing confirms receipt.</div>
        </section>
      )}
    </div>
  );
}
