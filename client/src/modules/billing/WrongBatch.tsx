// The discrepancy queue's two actions on a wrong batch (release 0.1.0 A7, D-B6; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md
// section 6.2): on a WRONG_BATCH line of a DISCREPANCY_FLAGGED order, "Use the picked batch" (POST
// /orders/:id/lines/:lineId/use-picked-batch) makes the batch the godown picked the line's choice, and "Pick again" (POST
// .../pick-again) sends the line back to the godown to be picked again. Each resubmits the whole order as an edit. A picked
// batch with fewer days left than the customer's minimum needs a shelf note: the service says so (400 SHELF_NOTE_REQUIRED, with
// the days left and the minimum), the note dialog asks for it, and the order then waits for the supervisor's price approval.
// The other refusals (BATCH_EXPIRED, CHOSEN_BATCH_GONE, NOT_WRONG_BATCH) show in words under the buttons.
//
// Keys: Tab to each button, Enter or Space presses it; in the note dialog Enter sends (once the note has 3 characters) and Esc
// closes, asking first when something was typed. Shown only to someone allowed both actions' route (order:update).
import { RotateCcw, Shuffle } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Button, Dialog, ErrorBox } from '../../components/ui';
import { dayWords, SHELF_NOTE_MIN, shelfNoteAsked, shelfNoteMissing, wrongBatchRefusal } from '../../domain/batchChoice';
import type { OrderLineView, OrderView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useBillingActions } from '../../hooks/useBillingActions';
import { toast } from '../../store/toast';

/** A WRONG_BATCH line that the two actions apply to: flagged, with the batch the godown picked. */
export const isWrongBatchLine = (l: Pick<OrderLineView, 'isDiscrepancy' | 'discrepancyReason' | 'pickedBatch'>) => l.isDiscrepancy && l.discrepancyReason === 'WRONG_BATCH' && !!l.pickedBatch;

/** The picked batch's name: the service's label, else its number, else a plain description. */
export const pickedBatchName = (l: Pick<OrderLineView, 'pickedBatch'>) => l.pickedBatch?.label ?? l.pickedBatch?.batchNumber ?? null;

/** The two actions and their refusals, under a WRONG_BATCH line. */
export function WrongBatchActions({ order, line }: { order: OrderView; line: OrderLineView }) {
  const may = useActor().can(DESK_ACCESS.wrongBatchResolve);
  const billing = useBillingActions();
  const [asking, setAsking] = useState<{ daysLeft: number | null; minShelfLifeDays: number | null } | null>(null);
  const picked = pickedBatchName(line);
  const done = (r: { status: string; message: string }) => {
    if (r.status === 'PRICE_HOLD' || r.status === 'CREDIT_HOLD') toast.warning(`${order.orderNo}: ${r.message}`);
    else toast.success(`${order.orderNo}: ${r.message}`);
  };
  const take = useAppMutation((shelfNote: string | undefined) => billing.takePickedBatch(order.id, line.id, shelfNote), {
    quietError: true,
    onSuccess: (r) => {
      setAsking(null);
      done(r);
    },
    // A short batch: the service names its days left and the minimum, and the note dialog asks for the reason
    onError: (e, note) => {
      const need = shelfNoteAsked(e);
      if (need && !note) setAsking(need);
    },
  });
  const again = useAppMutation(() => billing.pickAgain(order.id, line.id), { quietError: true, onSuccess: done });
  if (!may || !isWrongBatchLine(line)) return null;

  // The note dialog shows its own refusal; the buttons' refusal shows under them
  const error = asking ? again.error : (take.error ?? again.error);
  const refusal = error ? (wrongBatchRefusal(error, picked) ?? error.message) : null;
  const busy = take.isPending || again.isPending;
  return (
    <div className="mt-2 space-y-2">
      <p className="text-sm">
        <b>The godown picked</b> <span className="font-mono">{picked ?? 'another batch'}</span>
        {line.chosenBatchId ? ' instead of the batch chosen at billing.' : ' instead of the earliest batch.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            again.reset();
            take.mutate(undefined);
          }}
          busy={take.isPending && !asking}
          busyLabel="Sending…"
          disabled={busy && !take.isPending}
        >
          <Shuffle className="h-3.5 w-3.5" /> Use the picked batch{picked ? ` (${picked})` : ''}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            take.reset();
            again.mutate();
          }}
          busy={again.isPending}
          busyLabel="Sending…"
          disabled={busy && !again.isPending}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Pick again
        </Button>
      </div>
      {refusal && <ErrorBox error={error}>{refusal}</ErrorBox>}
      {asking && (
        <ShelfNoteDialog
          orderNo={order.orderNo}
          itemName={line.item.name}
          batch={picked}
          customerName={order.customer.name}
          need={asking}
          busy={take.isPending}
          // Only a refusal of the send with the note (the first one, without it, is what opened the dialog)
          error={take.variables ? take.error : null}
          picked={picked}
          onSend={(note) => take.mutate(note)}
          onClose={() => {
            setAsking(null);
            take.reset();
          }}
        />
      )}
    </div>
  );
}

/** Why the short picked batch is sold anyway: at least 3 characters, then the supervisor approves the price hold. */
function ShelfNoteDialog({
  orderNo,
  itemName,
  batch,
  customerName,
  need,
  busy,
  error,
  picked,
  onSend,
  onClose,
}: {
  orderNo: string;
  itemName: string;
  batch: string | null;
  customerName: string;
  need: { daysLeft: number | null; minShelfLifeDays: number | null };
  busy: boolean;
  error: Error | null;
  picked: string | null;
  onSend: (note: string) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const missing = shelfNoteMissing(note);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (missing || busy) return;
    onSend(note.trim());
  };
  const refusal = error ? (wrongBatchRefusal(error, picked) ?? error.message) : null;
  return (
    <Dialog
      open
      size="md"
      title={`Sell ${batch ?? 'the picked batch'} anyway?`}
      subtitle={`${orderNo} · ${itemName}`}
      dirty={note.trim().length > 0}
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={busy} busyLabel="Sending…" data-primary>
            Use the batch and send for approval
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="space-y-3 text-sm">
        <p className="text-slate-700">
          {batch ? `Batch ${batch}` : 'This batch'} has {need.daysLeft != null ? dayWords(need.daysLeft) : 'fewer days'} left; {customerName} takes at least{' '}
          {need.minShelfLifeDays != null ? dayWords(need.minShelfLifeDays) : 'more'}. The order goes to the supervisor&rsquo;s price approval with the reason
          &ldquo;short shelf life&rdquo;, then back to the godown.
        </p>
        <div>
          <label htmlFor={`${ids}-note`} className="label">
            Reason to sell it anyway
          </label>
          <input
            id={`${ids}-note`}
            className="input"
            autoFocus
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-invalid={(tried && missing) || undefined}
            aria-describedby={`${ids}-hint`}
            placeholder="For example: the customer agreed to take it this week"
          />
          <span id={`${ids}-hint`} className={tried && missing ? 'mt-1 block text-xs text-rose-700' : 'mt-1 block text-xs text-slate-500'}>
            At least {SHELF_NOTE_MIN} characters. Recorded with the order.
          </span>
        </div>
        {refusal && <ErrorBox error={error}>{refusal}</ErrorBox>}
      </form>
    </Dialog>
  );
}
