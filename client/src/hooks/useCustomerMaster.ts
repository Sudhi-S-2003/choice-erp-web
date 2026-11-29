// The customer master's writes on the live API (modules/billing/CustomerMaster.tsx, CreditTerms.tsx and the customer page).
// Each refreshes only the live answers that show customers (liveCache.ts): the directory, the pickers, the ledger and the
// receivables.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CustomerBody } from '../api/customerMaster';
import type { CreditTermsBody } from '../domain/creditTerms';
import type { Channel } from '../types';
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
      create: (body: CustomerBody & { code: string; channel: Channel }) => write((m) => m.createCustomer(body)),
      update: (id: string, body: Partial<CustomerBody>) => write((m) => m.updateCustomer(id, body)),
      importCsv: (csv: string) => write((m) => m.importCustomers(csv)),
      // 0.1.0: the credit terms (customer:credit_terms_manage) and M3 deactivation (customer:manage), each with a reason
      setCreditTerms: (id: string, body: CreditTermsBody) => write((m) => m.setCreditTerms(id, body)),
      // 0.1.0 (A7): the minimum shelf life (customer:shelf_life_manage), with a reason; order entry's batch list and price
      // preview read it too
      setShelfLife: async (id: string, body: { minShelfLifeDays: number; reason: string }) => {
        const result = await (await loadCustomerMaster()).setShelfLife(id, body);
        void invalidateLive(qc, 'shelfLife');
        return result;
      },
      deactivate: (id: string, reason: string) => write((m) => m.deactivateCustomer(id, reason)),
      reactivate: (id: string, reason: string) => write((m) => m.reactivateCustomer(id, reason)),
      // 0.1.0 (M3): the sister company's mark (admin:settings:manage), with a reason
      setSisterCompany: (id: string, sister: string | null, reason: string) => write((m) => m.setSisterCompany(id, sister, reason)),
      // Reads that save nothing: no refresh
      preview: async (csv: string) => (await loadCustomerMaster()).previewCustomerImport(csv),
      exportCsv: async () => (await loadCustomerMaster()).exportCustomersCsv(),
      sampleCsv: async () => (await loadCustomerMaster()).customersSampleCsv(),
    };
  }, [qc]);
}
