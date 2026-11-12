// C2 point 16: hand a stage's responsibility to a named colleague. The button shows only to the person
// responsible; the receiver must hold the stage's role and is never the MD. Claims are how a godown
// person or security takes a pick or a load check in the first place.
import { ArrowRightLeft, Hand } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, Modal, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useFleet, useHandovers, useUsers } from '../../hooks/useApi';
import { api } from '../../services/api';
import { DUTY_BY_NAME, DUTY_LABEL, DUTY_ROLE } from '../../services/duties';
import { everyRoleCan, heldByName, ROLE_LABEL } from '../../services/roles';
import { toast } from '../../store/toast';
import type { DutyKind } from '../../types';

interface DutyProps {
  kind: DutyKind;
  orderId?: string;
  tripId?: string;
  /** Order or trip number, for the dialog and the toasts. */
  doc: string;
  /** Who is responsible now (null = unclaimed). */
  holderId: string | null;
  size?: 'sm' | 'lg';
  className?: string;
}

/** "Hand over" for the responsible person, or the pending request they already sent. */
export function HandoverButton({ kind, orderId, tripId, doc, holderId, size = 'sm', className }: DutyProps) {
  const actor = useActor();
  const { data: users = [] } = useUsers();
  const { data: all = [] } = useHandovers();
  const { data: fleet } = useFleet();
  const [open, setOpen] = useState(false);
  const [toUserId, setTo] = useState('');
  const [reason, setReason] = useState('');
  const send = useAction(() => api.requestHandover({ kind, orderId, tripId, toUserId, reason }, actor.id));
  const pending = all.find((r) => r.status === 'PENDING' && r.kind === kind && (r.orderId ?? undefined) === orderId && (r.tripId ?? undefined) === tripId);
  if (pending) return <Badge tone="amber" className={className}>Handover to {pending.to} pending</Badge>;
  // Nobody holding a role without handovers (the MD's) hands over or takes over. Who may take it: someone whose role names
  // the stage's own permission (by name, so not the supervisor's wildcard), as the backend's staff picker offers.
  if (!holderId || holderId !== actor.id || !actor.everyRoleCan(DEMO_ACCESS.handoverDuties)) return null;
  const role = DUTY_ROLE[kind];
  const busy = (id: string) => (kind === 'TRIP' ? fleet?.drivers.find((d) => d.id === id)?.activeTrip ?? null : null);
  const colleagues = users.filter((u) => u.id !== actor.id && heldByName(u, DUTY_BY_NAME[kind]) && everyRoleCan(u, DEMO_ACCESS.handoverDuties));
  const close = () => {
    setOpen(false);
    setTo('');
    setReason('');
  };
  return (
    <>
      <Button size={size === 'lg' ? 'lg' : 'sm'} variant="secondary" className={className} onClick={() => setOpen(true)}>
        <ArrowRightLeft className="h-3.5 w-3.5" /> Hand over
      </Button>
      <Modal
        open={open}
        onClose={close}
        size="sm"
        title={`Hand over ${DUTY_LABEL[kind].toLowerCase()} · ${doc}`}
        subtitle={`They accept or decline on their own screen; you stay responsible until they accept. Only someone with the ${ROLE_LABEL[role]} role can take it.`}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={!toUserId || !reason.trim() || send.isPending}
              onClick={() =>
                send.mutate(undefined, {
                  onSuccess: (r) => {
                    toast.success(`Asked ${shortName(users.find((u) => u.id === r.toUserId)?.fullName ?? '')} to take over ${doc}.`);
                    close();
                  },
                })
              }
            >
              Send request
            </Button>
          </>
        }
      >
        <label className="block">
          <span className="label">Colleague</span>
          <select className="input" value={toUserId} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose who takes over…</option>
            {colleagues.map((u) => {
              const trip = busy(u.id);
              return (
                <option key={u.id} value={u.id} disabled={!!trip && trip.id !== tripId}>
                  {shortName(u.fullName)}
                  {trip && trip.id !== tripId ? ` (busy on ${trip.tripNumber})` : ''}
                </option>
              );
            })}
          </select>
        </label>
        <label className="mt-3 block">
          <span className="label">Reason</span>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Going off shift at 2 pm" />
        </label>
      </Modal>
    </>
  );
}

/** Who has a pick or load check: a "Claim" button while nobody does, else their name, plus hand-over for them. */
export function ClaimBar({ kind, id, doc, holderId, className }: { kind: 'PICK' | 'LOAD_CHECK'; id: string; doc: string; holderId: string | null; className?: string }) {
  const actor = useActor();
  const { data: users = [] } = useUsers();
  const claim = useAction(() => api.claimDuty(kind, id, actor.id));
  const holder = users.find((u) => u.id === holderId);
  const mine = holderId === actor.id;
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      {holder ? (
        <Badge tone={mine ? 'emerald' : 'slate'}>
          <Hand className="h-3 w-3" /> {mine ? 'You have this' : `With ${shortName(holder.fullName)}`}
        </Badge>
      ) : (
        actor.heldByName(DUTY_BY_NAME[kind]) && (
          <Button size="sm" variant="secondary" offline="pause" disabled={claim.isPending} onClick={() => claim.mutate(undefined, { onSuccess: () => toast.success(`${doc} is yours.`) })}>
            <Hand className="h-3.5 w-3.5" /> Claim {kind === 'PICK' ? 'pick' : 'load check'}
          </Button>
        )
      )}
      <HandoverButton kind={kind} orderId={kind === 'PICK' ? id : undefined} tripId={kind === 'LOAD_CHECK' ? id : undefined} doc={doc} holderId={holderId} />
    </div>
  );
}
