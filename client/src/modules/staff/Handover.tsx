// C2 point 16: hand a stage's responsibility to a named colleague. The button shows only to the person
// responsible. Who may take it is the service's answer (GET /staff/users?eligibleFor: active colleagues in this
// book whose role lists the duty's own permission, never the sender); it checks again on sending and on accepting.
// Claims are how a godown person or security takes a pick or a load check in the first place.
import { ArrowRightLeft, Hand } from 'lucide-react';
import { useId, useState } from 'react';
import type { DutyHandover, StaffRow } from '../../api/staff';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, ErrorBox, Modal, cx } from '../../components/ui';
import { isApiError } from '../../api/errors';
import { useActor } from '../../hooks/useActor';
import { useAction, useFleet, useHandovers, useSourced } from '../../hooks/useApi';
import { useNamesById } from '../../hooks/useNames';
import { useCrewActions } from '../../hooks/useCrewActions';
import { shortName } from '../../lib/format';
import { toast } from '../../store/toast';
import type { DutyKind } from '../../types';

/** The duty's name in a sentence (the service's DUTY_LABEL). */
const DUTY_LABEL: Record<DutyKind, string> = { ORDER_BILLING: 'Billing', PICK: 'Pick / recheck', LOAD_CHECK: 'Load check', TRIP: 'Trip (driver)' };
/** Who may claim: the acting role lists the duty's own permission (the service's DUTY_PERMISSION; the wildcard does not count). */
const CLAIM_BY_NAME = { PICK: DESK_BY_NAME.pickWork, LOAD_CHECK: DESK_BY_NAME.gateCheck } as const;
/** Finger-sized on the phone desks. */
const TOUCH = '[@media(pointer:coarse)]:h-12';

/** The colleagues who may take the duty over, asked when the dialog opens. */
const useReceivers = (kind: DutyKind, actorId: string, enabled: boolean) =>
  useSourced<StaffRow[], StaffRow[]>({
    route: 'GET /staff/users',
    key: ['handover-receivers', kind, actorId],
    live: (b, signal) => b.crewApi.receivers(kind, signal),
    adapt: (rows) => rows,
    enabled,
  });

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

/** A request waiting for its receiver. Someone who may force handovers can apply it now, with a note. */
function PendingHandover({ req, className }: { req: DutyHandover; className?: string }) {
  const actor = useActor();
  const crew = useCrewActions();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const force = useAction(() => crew.forceHandover(req.id, note));
  if (!actor.can(DESK_ACCESS.handoverForce)) {
    return (
      <Badge tone="amber" className={className}>
        Handover to {req.to} pending
      </Badge>
    );
  }
  const close = () => {
    setOpen(false);
    setNote('');
  };
  return (
    <span className={cx('inline-flex flex-wrap items-center gap-2', className)}>
      <Badge tone="amber">Handover to {req.to} pending</Badge>
      <Button size="sm" variant="secondary" className={TOUCH} onClick={() => setOpen(true)}>
        Force handover
      </Button>
      <Modal
        open={open}
        onClose={close}
        dismissible={!force.isPending}
        size="sm"
        title={`Force handover · ${req.doc}`}
        subtitle={`${req.from} asked ${req.to} to take over the ${req.label.toLowerCase()}: “${req.reason}”. Forcing makes ${req.to} responsible now, without waiting for them to accept.`}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="warning"
              busy={force.isPending}
              busyLabel="Handing over…"
              onClick={() =>
                force.mutate(undefined, {
                  onSuccess: (r) => {
                    toast.success(`${r.doc}: ${r.to} is now responsible for the ${r.label.toLowerCase()}.`);
                    close();
                  },
                })
              }
            >
              Force handover
            </Button>
          </>
        }
      >
        <label className="block">
          <span className="label">Note (optional)</span>
          <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Left for the day without answering" />
        </label>
      </Modal>
    </span>
  );
}

/** "Hand over" for the responsible person, or the pending request already sent. */
export function HandoverButton({ kind, orderId, tripId, doc, holderId, size = 'sm', className }: DutyProps) {
  const actor = useActor();
  const crew = useCrewActions();
  const [open, setOpen] = useState(false);
  const [toUserId, setTo] = useState('');
  const [reason, setReason] = useState('');
  const onOrder = kind === 'ORDER_BILLING' || kind === 'PICK';
  // The service keeps a pending request on the order for a billing duty or a pick, on the trip for the others
  const docId = onOrder ? orderId : tripId;
  const { data: waiting = [] } = useHandovers(onOrder ? { status: 'PENDING', kind, orderId } : { status: 'PENDING', kind, tripId }, !!docId);
  const { data: colleagues = [], isLoading: asking } = useReceivers(kind, actor.id, open);
  const { data: fleet } = useFleet();
  const send = useAction(() => crew.createHandover({ kind, ...(onOrder ? { orderId } : { tripId }), toUserId, reason: reason.trim() }));
  // 400 HANDOVER_NOT_HELD: the colleague chosen cannot accept handovers ("<Name> cannot accept handovers.")
  const notHeld = isApiError(send.error) && send.error.code === 'HANDOVER_NOT_HELD' ? send.error : null;
  const fieldId = useId();
  const pending = waiting[0];
  if (pending) return <PendingHandover req={pending} className={className} />;
  // Only the person responsible hands over, and only from a role that holds handovers
  if (!holderId || holderId !== actor.id || !actor.everyRoleCan(DESK_ACCESS.handoverDuties)) return null;
  const busy = (id: string) => (kind === 'TRIP' ? fleet?.drivers.find((d) => d.id === id)?.activeTrip ?? null : null);
  // A driver busy on another trip is listed but cannot be chosen; the trip number is the second line
  const colleagueOptions: SelectOption[] = colleagues.map((u) => {
    const trip = busy(u.id);
    const other = !!trip && trip.id !== tripId;
    return { value: u.id, label: shortName(u.fullName), hint: other ? `Busy on ${trip.tripNumber}` : u.username, disabled: other };
  });
  const close = () => {
    setOpen(false);
    setTo('');
    setReason('');
    send.reset();
  };
  return (
    <>
      <Button size={size === 'lg' ? 'lg' : 'sm'} variant="secondary" className={cx(TOUCH, className)} onClick={() => setOpen(true)}>
        <ArrowRightLeft className="h-3.5 w-3.5" /> Hand over
      </Button>
      <Modal
        open={open}
        onClose={close}
        dismissible={!send.isPending}
        size="sm"
        title={`Hand over ${DUTY_LABEL[kind].toLowerCase()} · ${doc}`}
        subtitle="They accept or decline on their own screen; you stay responsible until they accept. Only colleagues in this book who do this work are offered."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={!toUserId || !reason.trim()}
              busy={send.isPending}
              busyLabel="Sending…"
              onClick={() =>
                send.mutate(undefined, {
                  onSuccess: (r) => {
                    toast.success(`Asked ${r.to} to take over the ${r.label.toLowerCase()} of ${r.doc}.`);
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
        {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
        <div>
          <label htmlFor={`${fieldId}-colleague`} className="label">
            Colleague
          </label>
          <SearchSelect
            id={`${fieldId}-colleague`}
            value={toUserId}
            onChange={(v) => {
              setTo(v);
              // Another colleague chosen: the refusal was about the one before
              if (notHeld) send.reset();
            }}
            options={colleagueOptions}
            disabled={asking}
            placeholder={asking ? 'Finding colleagues…' : colleagues.length ? 'Choose who takes over…' : 'Nobody else in this book does this work'}
          />
          {notHeld && (
            <div className="mt-2">
              <ErrorBox error={notHeld}>{notHeld.message} Choose a colleague who can accept handovers.</ErrorBox>
            </div>
          )}
        </div>
        <label className="mt-3 block">
          <span className="label">Reason</span>
          <input className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Going off shift at 2 pm" />
        </label>
      </Modal>
    </>
  );
}

/** Who has a pick or load check: a "Claim" button while nobody does, else their name, plus hand-over for them. */
export function ClaimBar({ kind, id, doc, holderId, className }: { kind: 'PICK' | 'LOAD_CHECK'; id: string; doc: string; holderId: string | null; className?: string }) {
  const actor = useActor();
  const crew = useCrewActions();
  // The holder read by id (0.2.0 B2: no staff directory)
  const holders = useNamesById('users', holderId ? [holderId] : []);
  const claim = useAction(() => crew.claim(kind, id));
  const holder = holderId ? holders.get(holderId) : undefined;
  const mine = holderId === actor.id;
  const what = kind === 'PICK' ? 'pick' : 'load check';
  // The claim route's permission, and the duty's own permission on the acting role itself
  const mayClaim = actor.can(DESK_ACCESS.dutyClaim) && actor.heldByName(CLAIM_BY_NAME[kind]);
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      {holderId ? (
        <Badge tone={mine ? 'emerald' : 'slate'}>
          <Hand className="h-3 w-3" /> {mine ? 'You have this' : `With ${shortName(holder?.fullName ?? 'a colleague')}`}
        </Badge>
      ) : (
        mayClaim && (
          <Button
            size="sm"
            variant="secondary"
            className={TOUCH}
            offline="pause"
            busy={claim.isPending}
            busyLabel="Claiming…"
            onClick={() =>
              claim.mutate(undefined, {
                onSuccess: () => {
                  toast.success(`You have the ${what} of ${doc}.`);
                },
              })
            }
          >
            <Hand className="h-3.5 w-3.5" /> Claim {what}
          </Button>
        )
      )}
      <HandoverButton kind={kind} orderId={kind === 'PICK' ? id : undefined} tripId={kind === 'LOAD_CHECK' ? id : undefined} doc={doc} holderId={holderId} />
    </div>
  );
}
