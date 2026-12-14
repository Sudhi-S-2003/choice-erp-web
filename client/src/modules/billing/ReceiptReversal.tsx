// 0.2.0 piece 13a (owner, "Yes, bring it back"; D2-49 amended): a collection receipt's undo, on the receipt itself. The supervisor
// (receivables:receipt_reverse) gives a reason, reviews the receipt, the customer, the amount and the bills that reopen in
// `confirmFinal`, and only its Confirm sends POST /receivables/receipts/:id/reverse. A receipt that never reached Tally is reversed
// at once; one that may be in Tally waits as "Cancel requested: waits for Tally" until Tally confirms, and can be withdrawn until
// then. A counter or delivery receipt settles a sale directly and is never reversed here (the service refuses it too).
import { Undo2 } from 'lucide-react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { TallyRequestNote } from '../../components/TallyRequestNote';
import { Badge, Button } from '../../components/ui';
import { canWithdraw, mayRequestCancel, PROVEN_IN_T0, reverseOutcomeWords, tallyRequestRefusal } from '../../domain/tallyRequest';
import type { ReceiptView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useReceiptById } from '../../hooks/usePurchaseLists';
import { useTallyRequestActions } from '../../hooks/useTallyRequestActions';
import { useTallyWithdraw } from '../../hooks/useTallyWithdraw';
import { formatInstant } from '../../lib/time';
import { confirmFinal } from '../../store/confirm';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { reverseReceiptReview } from './finalReviews';
import { namedDoc } from '../../lib/docNo';

type Reversible = Pick<ReceiptView, 'id' | 'receiptNo' | 'total' | 'components' | 'allocations'> & { customer: { name: string } };

/** The reason first (asked again until it is 3 to 500 letters), then the review; only the review's Confirm calls `send`. */
export async function askReverseReceipt(r: Reversible, send: (reason: string) => Promise<unknown>): Promise<boolean> {
  const reason = await askReason({
    title: `Reverse ${namedDoc('receipt', r.receiptNo)}?`,
    message: 'Why is it reversed? The review comes next: nothing is sent until you confirm it.',
    confirmLabel: 'Next: review',
    tone: 'warning',
  });
  if (reason === null) return false;
  return confirmFinal({ ...reverseReceiptReview({ ...r, customer: r.customer.name, reason }), send: () => send(reason) });
}

/** The receipt's Tally state and its Reverse and Withdraw, above its PDF. Reads the receipt by id, so it is always current. */
export function ReceiptTallyPanel({ receiptId }: { receiptId: string }) {
  const actor = useActor();
  const { data: r } = useReceiptById({ id: receiptId });
  const actions = useTallyRequestActions();
  const reverse = useAction((v: { id: string; reason: string }) => actions.reverseReceipt(v.id, v.reason), tallyRequestRefusal);
  const withdraw = useTallyWithdraw(actions.withdrawReceipt);
  if (!r || r.id !== receiptId) return null;
  const undone = r.status === 'REVERSED';
  const reversible = offersReceiptReverse(r, actor.can(DESK_ACCESS.receiptReverse));
  const withdrawable = actor.can(DESK_ACCESS.receiptRequestWithdraw) && canWithdraw(r, withdraw.wasSent(r.id));
  if (!undone && !reversible && !r.tallyRequest && !r.tallyRefusal) return null;
  return (
    <div className="mb-3 space-y-2">
      {undone && (
        <p className="text-sm text-slate-700">
          <Badge tone="rose">Reversed</Badge> {r.reversedAt ? formatInstant(r.reversedAt) : ''}
          {r.reverseReason ? <span className="block break-words text-xs text-slate-600">{r.reverseReason}</span> : null}
        </p>
      )}
      <TallyRequestNote
        doc={r}
        undone={undone}
        noun="receipt"
        withdrawing={withdraw.busyId === r.id}
        onWithdraw={withdrawable ? () => void withdraw.ask({ id: r.id, noun: 'receipt', number: r.receiptNo, action: 'CANCEL' }) : undefined}
      />
      {reversible && (
        <Button
          variant="danger"
          size="sm"
          offline="pause"
          busy={reverse.isPending}
          busyLabel="Reversing…"
          onClick={() =>
            void askReverseReceipt(r, (reason) =>
              reverse.mutateAsync({ id: r.id, reason }, { onSuccess: (a) => toast.success(reverseOutcomeWords(r.receiptNo, a, 'its bills are open again and its cash or bank line is reversed.')) }),
            )
          }
        >
          <Undo2 className="h-4 w-4" aria-hidden /> Reverse receipt
        </Button>
      )}
    </div>
  );
}

/** Whether the panel offers Reverse: proven in T0, the person's permission, a collection, active, nothing waiting or final. */
export function offersReceiptReverse(r: Pick<ReceiptView, 'context' | 'status' | 'tallyRequest' | 'tallyCancelFinal'>, may: boolean): boolean {
  return PROVEN_IN_T0.receiptReverse && may && r.context === 'COLLECTION' && r.status !== 'REVERSED' && mayRequestCancel(r);
}
