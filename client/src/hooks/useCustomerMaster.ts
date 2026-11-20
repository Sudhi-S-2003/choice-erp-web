// The customer master's writes on the live API (modules/billing/CustomerMaster.tsx). Each refreshes only the live answers
// that show customers (liveCache.ts): the directory, the pickers, the ledger and the receivables.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CustomerBody } from '../api/customerMaster';
import { invalidateLive } from './liveCache';

const loadCustomerMaster = () => import('../api/customerMaster');

export function useCustomerMasterActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (m: Awaited<ReturnType<typeof loadCustomerMaster>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadCustomerMaster());
      void invalidateLive(qc, 'customers');
      return result;
    };
    return {
      create: (body: CustomerBody & { code: string }) => write((m) => m.createCustomer(body)),
      update: (id: string, body: Partial<CustomerBody>) => write((m) => m.updateCustomer(id, body)),
      importCsv: (csv: string) => write((m) => m.importCustomers(csv)),
      // Reads that save nothing: no refresh
      preview: async (csv: string) => (await loadCustomerMaster()).previewCustomerImport(csv),
      exportCsv: async () => (await loadCustomerMaster()).exportCustomersCsv(),
      sampleCsv: async () => (await loadCustomerMaster()).customersSampleCsv(),
    };
  }, [qc]);
}
