// The supervisor's credit allowance writes on the live API (release 0.1.0, S2; modules/admin/CreditAllowances.tsx): change
// the amount a day or a standing allowance's last day, and revoke, each with a reason. Each refreshes only the live answers
// that show allowances (liveCache.ts `allowances`), after a refusal too: a refusal such as ALLOWANCE_ENDED means the list
// on screen is out of date. Giving one goes with the credit approval (useAdminActions.approveCredit).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { AllowanceChangeBody } from '../domain/creditAllowance';
import { invalidateLive } from './liveCache';

const loadAllowances = () => import('../api/creditAllowances');

export function useCreditAllowanceActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (m: Awaited<ReturnType<typeof loadAllowances>>) => Promise<T>): Promise<T> => {
      try {
        return await run(await loadAllowances());
      } finally {
        void invalidateLive(qc, 'allowances');
      }
    };
    return {
      change: (id: string, body: AllowanceChangeBody) => write((m) => m.changeCreditAllowance(id, body)),
      revoke: (id: string, reason: string) => write((m) => m.revokeCreditAllowance(id, reason)),
    };
  }, [qc]);
}
