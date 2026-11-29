// Web 0.1.0 (26 Nov 2026): put a trip's stops in another order, PUT /dispatch/trips/:id/sequence. Billing (dispatch:
// manifest_assign) does it while the trip is loading or load-checked; once it is out for delivery only the supervisor
// (dispatch:trip_override), and the driver's run sheet follows. Every way works: drag a stop with the mouse, the 48 px up and
// down buttons on a phone, or the keyboard (Alt+Up and Alt+Down on a stop's handle move it, focus stays on it, and the new
// place is read out). Nothing is sent until Save; the order is a draft of this dialog.
// Renders: the board does not re-render while stops move: the draft lives here. A drag re-renders this list only when the
// stop under the pointer changes (dragenter, not every pointer move), and then only the two rows whose "drop here" mark
// changes, as each row is memoized and its handlers are stable (useCallback, the index passed back).
import { ArrowDown, ArrowUp, GripVertical, ListOrdered } from 'lucide-react';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Badge, Button, Dialog, Notice, StatusBadge, cx } from '../../components/ui';
import { byStopOrder, moveEntry, orderChanged } from '../../domain/stopOrder';
import type { OrderView, TripView } from '../../domain/views';
import { useTripSequence } from '../../hooks/useScreens010';
import { toast } from '../../store/toast';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';

/** May this trip's stops be put in another order now, by this person? (The service's own rule: dispatch.service.ts resequence.) */
export function canReorder(status: string, may: { sequence: boolean; onRoad: boolean }): boolean {
  if (!may.sequence) return false;
  if (status === 'LOADING' || status === 'LOAD_CHECKED' || status === 'STAGED') return true;
  return status === 'OUT_FOR_DELIVERY' && may.onRoad;
}

const handleId = (tripId: string, orderId: string) => `stop-${tripId}-${orderId}`;

/** Mounted only while open, so the draft starts from the trip as it is each time. */
export function StopOrderDialog({ trip, onClose }: { trip: TripView; onClose: () => void }) {
  const initial = useMemo(() => byStopOrder(trip.orders), [trip.orders]);
  const [order, setOrder] = useState<readonly string[]>(initial);
  const [over, setOver] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  /** The stop moved last, and whether its handle takes the focus back (a keyboard or button move). */
  const [moved, setMoved] = useState<{ id: string; focus: boolean } | null>(null);
  const dragged = useRef<{ index: number; id: string } | null>(null);
  const save = useTripSequence();
  const byId = useMemo(() => new Map(trip.orders.map((o) => [o.id, o])), [trip.orders]);
  const changed = orderChanged(initial, order);
  const onRoad = trip.status === 'OUT_FOR_DELIVERY';
  // What a screen reader hears after a move, worked out from the draft (no state of its own)
  const said = moved ? `${byId.get(moved.id)?.orderNo ?? 'The stop'} is now stop ${order.indexOf(moved.id) + 1} of ${order.length}.` : '';

  const move = useCallback((id: string, from: number, to: number, focus: boolean) => {
    setOrder((list) => moveEntry(list, from, to));
    setMoved({ id, focus });
  }, []);
  // The moved stop's handle keeps the focus after the list redraws (moving a node can drop focus in some browsers)
  useLayoutEffect(() => {
    if (moved?.focus) document.getElementById(handleId(trip.id, moved.id))?.focus();
  }, [order, moved, trip.id]);

  const onDragStart = useCallback((index: number, id: string) => {
    dragged.current = { index, id };
  }, []);
  const onDragEnter = useCallback((index: number) => setOver(index), []);
  const onDragEnd = useCallback(() => {
    dragged.current = null;
    setOver(null);
  }, []);
  const onDrop = useCallback(
    (index: number) => {
      const d = dragged.current;
      if (d) move(d.id, d.index, index, false);
      dragged.current = null;
      setOver(null);
    },
    [move],
  );

  const submit = () =>
    save.mutate(
      { tripId: trip.id, orderIds: order, reason },
      {
        onSuccess: () => {
          toast.success(`${trip.tripNumber}: the stops are in the new order${onRoad ? '; the driver’s run sheet follows it' : ''}.`);
          onClose();
        },
      },
    );

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      dirty={changed && !save.isPending}
      dismissible={!save.isPending}
      title={
        <span className="flex items-center gap-2">
          <ListOrdered className="h-5 w-5" /> Stop order, {trip.tripNumber}
        </span>
      }
      subtitle={`${trip.vehicle.regNumber} · ${trip.routeName}. Drag a stop, use its arrows, or Alt+Up and Alt+Down on its handle.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!changed} busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            Save the order
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {onRoad && <Notice>The trip is on the road: the driver’s run sheet changes to this order as soon as it is saved.</Notice>}
        <ol className="space-y-1.5" aria-label={`Stops of ${trip.tripNumber}, in delivery order`}>
          {order.map((id, i) => {
            const o = byId.get(id);
            return o ? (
              <StopRow
                key={id}
                tripId={trip.id}
                order={o}
                index={i}
                count={order.length}
                over={over === i}
                onMove={move}
                onDragStart={onDragStart}
                onDragEnter={onDragEnter}
                onDragEnd={onDragEnd}
                onDrop={onDrop}
              />
            ) : null;
          })}
        </ol>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
        <div>
          <label htmlFor={`stop-reason-${trip.id}`} className="mb-1 block text-xs font-medium text-slate-700">
            Why (optional, kept in the trip&apos;s log)
          </label>
          <input id={`stop-reason-${trip.id}`} className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer asked for the morning" />
        </div>
      </div>
    </Dialog>
  );
}

interface StopRowProps {
  tripId: string;
  order: OrderView;
  index: number;
  count: number;
  /** A dragged stop would drop here. */
  over: boolean;
  onMove: (id: string, from: number, to: number, focus: boolean) => void;
  onDragStart: (index: number, id: string) => void;
  onDragEnter: (index: number) => void;
  onDragEnd: () => void;
  onDrop: (index: number) => void;
}

const StopRow = memo(function StopRow({ tripId, order: o, index, count, over, onMove, onDragStart, onDragEnter, onDragEnd, onDrop }: StopRowProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    onMove(o.id, index, e.key === 'ArrowUp' ? index - 1 : index + 1, true);
  };
  const delivered = o.status === 'DELIVERED';
  return (
    <li
      draggable
      onDragStart={(e: DragEvent<HTMLLIElement>) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', o.id);
        onDragStart(index, o.id);
      }}
      onDragEnter={() => onDragEnter(index)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(index);
      }}
      onDragEnd={onDragEnd}
      className={cx('flex items-center gap-2 rounded-xl bg-white px-2 py-2 ring-1 ring-inset transition-shadow duration-fast', over ? 'ring-2 ring-brand-400' : 'ring-slate-200')}
    >
      <button
        type="button"
        id={handleId(tripId, o.id)}
        className="flex h-10 w-8 shrink-0 cursor-grab items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-500 active:cursor-grabbing [@media(pointer:coarse)]:hidden"
        aria-label={`${o.orderNo}, stop ${index + 1} of ${count}. Alt+Up or Alt+Down moves it.`}
        onKeyDown={onKeyDown}
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </button>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">{index + 1}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-semibold">{o.orderNo}</span>
          {delivered ? <Badge tone="emerald">Delivered</Badge> : <StatusBadge status={o.status} />}
        </div>
        <div className="break-words text-sm text-slate-800">{o.customer.name}</div>
      </div>
      <div className="flex shrink-0 gap-1">
        <Button size="sm" variant="ghost" className="px-2" disabled={index === 0} onClick={() => onMove(o.id, index, index - 1, true)} aria-label={`Move ${o.orderNo} up`}>
          <ArrowUp className="h-4 w-4" aria-hidden />
        </Button>
        <Button size="sm" variant="ghost" className="px-2" disabled={index === count - 1} onClick={() => onMove(o.id, index, index + 1, true)} aria-label={`Move ${o.orderNo} down`}>
          <ArrowDown className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </li>
  );
});

/** The trip card's "Stop order" button and its dialog, shown only where this person may reorder this trip now. */
export function StopOrderButton({ trip }: { trip: TripView }) {
  const actor = useActor();
  const [open, setOpen] = useState(false);
  const may = canReorder(trip.status, { sequence: actor.can(DESK_ACCESS.tripSequence), onRoad: actor.can(DESK_ACCESS.tripSequenceOnRoad) });
  if (!may || trip.orders.length < 2) return null;
  return (
    <>
      <Button size="sm" variant="secondary" offline="pause" onClick={() => setOpen(true)}>
        <ListOrdered className="h-3.5 w-3.5" /> Stop order<span className="sr-only"> of {trip.tripNumber}</span>
      </Button>
      {open && <StopOrderDialog key={trip.id} trip={trip} onClose={() => setOpen(false)} />}
    </>
  );
}
