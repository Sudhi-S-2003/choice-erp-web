// 0.2.0 piece 13a (D2-49 amended): the receipt and supplier payment undo, and the withdraw of a request that waits for Tally, on
// the live API (api/tallyRequests.ts). Each write marks stale only the queries that show what it changed (hooks/liveCache.ts:
// receipts, supplierPayments, supplierBills, officeCash, creditNotes), never every live query.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { invalidateLive, type LiveScope } from './liveCache';

const loadApi = () => import('../api/tallyRequests');
type Api = Awaited<ReturnType<typeof loadApi>>;

/** The writes, given how to refresh a scope (a test passes its own). */
export function tallyRequestActions(refresh: (scope: LiveScope) => void) {
  const write = async <T>(scope: LiveScope, run: (api: Api) => Promise<T>): Promise<T> => {
    const result = await run(await loadApi());
    refresh(scope);
    return result;
  };
  return {
    reverseReceipt: (id: string, reason: string) => write('receipts', (a) => a.reverseReceipt(id, reason)),
    withdrawReceipt: (id: string) => write('receipts', (a) => a.withdrawReceiptRequest(id)),
    reversePayment: (id: string, reason: string) => write('supplierPayments', (a) => a.reversePayment(id, reason)),
    withdrawPayment: (id: string) => write('supplierPayments', (a) => a.withdrawPaymentRequest(id)),
    withdrawBill: (id: string) => write('supplierBills', (a) => a.withdrawBillRequest(id)),
    withdrawOfficeCash: (id: string) => write('officeCash', (a) => a.withdrawOfficeCashRequest(id)),
    withdrawCreditNote: (id: string) => write('creditNotes', (a) => a.withdrawCreditNoteRequest(id)),
  };
}

export type TallyRequestActions = ReturnType<typeof tallyRequestActions>;

export function useTallyRequestActions(): TallyRequestActions {
  const qc = useQueryClient();
  return useMemo(() => tallyRequestActions((scope) => void invalidateLive(qc, scope)), [qc]);
}
