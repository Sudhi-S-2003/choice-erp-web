// 0.2.0 piece 13a (owner, "Yes, bring it back"; D2-49 amended): a supplier payment's undo, on the payments register. The
// supervisor (purchase:voucher_reverse) gives a reason, reviews the voucher, the supplier, the amount and the bills that reopen
// in `confirmFinal`, and only its Confirm sends POST /payables/payments/:id/reverse. A payment that never reached Tally is
// reversed at once; one that may be in Tally waits as "Cancel requested: waits for Tally" until Tally confirms, and can be
// withdrawn until then. Each row shows where it stands (Reversed, the request with who, when and why, a refusal).
import { Undo2 } from 'lucide-react';
import { useCallback } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { TallyRequestNote } from '../../components/TallyRequestNote';
import { Badge, Button } from '../../components/ui';
import type { PaymentView } from '../../domain/payables';
import { canWithdraw, mayRequestCancel, PROVEN_IN_T0, reverseOutcomeWords, tallyRequestRefusal } from '../../domain/tallyRequest';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useTallyRequestActions } from '../../hooks/useTallyRequestActions';
import { useTallyWithdraw } from '../../hooks/useTallyWithdraw';
import { formatInstant } from '../../lib/time';
import { namedDoc } from '../../lib/docNo';
import { confirmFinal } from '../../store/confirm';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { reversePaymentReview } from './finalReviews';

type Reversible = Pick<PaymentView, 'id' | 'voucherNo' | 'amount' | 'mode' | 'reference' | 'fromCounter' | 'allocations'> & { supplier: { name: string } };

/** The reason first (asked again until it is 3 to 500 letters), then the review; only the review's Confirm calls `send`. */
export async function askReversePayment(p: Reversible, send: (reason: string) => Promise<unknown>): Promise<boolean> {
  const reason = await askReason({
    title: `Reverse ${namedDoc('payment', p.voucherNo)}?`,
    message: 'Why is it reversed? The review comes next: nothing is sent until you confirm it.',
    confirmLabel: 'Next: review',
    tone: 'warning',
  });
  if (reason === null) return false;
  return confirmFinal({ ...reversePaymentReview({ ...p, supplierName: p.supplier.name, reason }), send: () => send(reason) });
}

/** Whether a row offers Reverse: proven in T0, the person's permission, active, nothing waiting for Tally or final. */
export const offersPaymentReverse = (p: Pick<PaymentView, 'status' | 'tallyRequest' | 'tallyCancelFinal'>, may: boolean) =>
  PROVEN_IN_T0.supplierPaymentReverse && may && p.status !== 'REVERSED' && mayRequestCancel(p);

/** One Reverse and one Withdraw for the whole register: the row on its way shows busy, the others wait. */
export function usePaymentReverser() {
  const actor = useActor();
  const actions = useTallyRequestActions();
  const reverse = useAction((v: { id: string; reason: string }) => actions.reversePayment(v.id, v.reason), tallyRequestRefusal);
  const withdraw = useTallyWithdraw(actions.withdrawPayment);
  const { mutateAsync, isPending, variables } = reverse;
  const ask = useCallback(
    (p: Reversible) =>
      askReversePayment(p, (reason) => mutateAsync({ id: p.id, reason }, { onSuccess: (a) => toastOutcome(p.voucherNo, a) })),
    [mutateAsync],
  );
  return {
    may: actor.can(DESK_ACCESS.supplierPaymentReverse),
    mayWithdraw: actor.can(DESK_ACCESS.supplierPaymentRequestWithdraw),
    ask,
    busyId: isPending ? (variables?.id ?? null) : null,
    withdraw,
  };
}

function toastOutcome(voucherNo: string | null, a: Parameters<typeof reverseOutcomeWords>[1]) {
  toast.success(reverseOutcomeWords(voucherNo, a, 'its bills are open again and its cash or bank line is reversed.'));
}

/**
 * A payment's state and actions in its row (`compact`) or on its own card: Reversed with when and why, the request waiting for
 * Tally with its Withdraw, a refusal, and Reverse.
 */
export function PaymentTallyActions({ p, reverser, compact = false }: { p: PaymentView; reverser: ReturnType<typeof usePaymentReverser>; compact?: boolean }) {
  const undone = p.status === 'REVERSED';
  const reversible = offersPaymentReverse(p, reverser.may);
  const withdrawable = reverser.mayWithdraw && canWithdraw(p, reverser.withdraw.wasSent(p.id));
  return (
    <>
      {undone && (
        <div className="mt-1 whitespace-normal font-sans text-[11px] font-normal text-rose-700">
          <Badge tone="rose">Reversed</Badge> <span className="text-slate-600">{p.reversedAt ? formatInstant(p.reversedAt) : ''}</span>
          {p.reversedByName && <span className="text-slate-600"> by {p.reversedByName}</span>}
          {p.reverseReason && <span className="block break-words text-slate-600">{p.reverseReason}</span>}
        </div>
      )}
      <TallyRequestNote
        doc={p}
        undone={undone}
        noun="payment"
        compact={compact}
        className={compact ? undefined : 'mt-2'}
        withdrawing={reverser.withdraw.busyId === p.id}
        onWithdraw={withdrawable ? () => void reverser.withdraw.ask({ id: p.id, noun: 'payment', number: p.voucherNo, action: 'CANCEL' }) : undefined}
      />
      {reversible && (
        <Button
          size="sm"
          variant="ghost"
          offline="pause"
          className="mt-1 px-1.5 font-sans text-xs text-rose-700"
          disabled={reverser.busyId !== null && reverser.busyId !== p.id}
          busy={reverser.busyId === p.id}
          busyLabel="Reversing…"
          onClick={() => void reverser.ask(p)}
        >
          <Undo2 className="h-3.5 w-3.5" aria-hidden /> Reverse<span className="sr-only"> {namedDoc('payment', p.voucherNo)}</span>
        </Button>
      )}
    </>
  );
}
