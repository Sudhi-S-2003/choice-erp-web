// 0.2.0 piece 13a: one Withdraw for a screen's documents. A plain confirm first (D2-50: it takes a request back, posts
// nothing), then the withdraw; a refusal in words (domain/tallyRequest.ts). When the service says the cancel was already handed
// to Tally (409 TALLY_REQUEST_SENT), that document's Withdraw is hidden from then on: the page now knows it cannot.
import { useMutation } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { tallyRequestRefusal, withdrawnWords, withdrawQuestion, type WithdrawTarget } from '../domain/tallyRequest';
import { confirm } from '../store/confirm';
import { toast } from '../store/toast';

/** Asks, then withdraws; resolves true when the withdraw went through. `markSent` hears of a request already handed to Tally. */
export async function askWithdraw(t: WithdrawTarget, run: (id: string) => Promise<unknown>, markSent: (id: string) => void = () => undefined): Promise<boolean> {
  if (!(await confirm(withdrawQuestion(t)))) return false;
  try {
    await run(t.id);
    toast.success(withdrawnWords(t));
    return true;
  } catch (e) {
    if ((e as { code?: unknown })?.code === 'TALLY_REQUEST_SENT') markSent(t.id);
    toast.error(tallyRequestRefusal(e) ?? e);
    return false;
  }
}

export function useTallyWithdraw(run: (id: string) => Promise<unknown>) {
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set());
  const m = useMutation({ mutationFn: run });
  const { mutateAsync, isPending, variables } = m;
  const markSent = useCallback((id: string) => setSent((s) => new Set(s).add(id)), []);
  const ask = useCallback((t: WithdrawTarget) => askWithdraw(t, mutateAsync, markSent), [mutateAsync, markSent]);
  return { ask, busyId: isPending ? (variables ?? null) : null, wasSent: (id: string) => sent.has(id) };
}
