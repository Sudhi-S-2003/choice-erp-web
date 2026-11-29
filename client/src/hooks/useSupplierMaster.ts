// The supplier master's status and CSV on the live API (modules/purchase/Suppliers.tsx, SupplierImport.tsx, SupplierLedger.tsx;
// release 0.1.0, M4). Writes refresh only the live answers that show suppliers (liveCache.ts, the `suppliers` scope).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { invalidateLive } from './liveCache';

const loadSuppliers = () => import('../api/suppliers');

export function useSupplierMasterActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (s: Awaited<ReturnType<typeof loadSuppliers>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadSuppliers());
      void invalidateLive(qc, 'suppliers');
      return result;
    };
    return {
      deactivate: (id: string, reason: string) => write((s) => s.deactivateSupplier(id, reason)),
      reactivate: (id: string, reason: string) => write((s) => s.reactivateSupplier(id, reason)),
      importCsv: (csv: string) => write((s) => s.importSuppliers(csv)),
      // Reads that save nothing: no refresh
      preview: async (csv: string) => (await loadSuppliers()).previewSupplierImport(csv),
      exportCsv: async () => (await loadSuppliers()).exportSuppliersCsv(),
      sampleCsv: async () => (await loadSuppliers()).suppliersSampleCsv(),
    };
  }, [qc]);
}
