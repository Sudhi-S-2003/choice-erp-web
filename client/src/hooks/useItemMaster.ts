// The item master on the live API: the Items page (modules/purchase/Items.tsx). The list reads through useSourced (asked
// only with the route's permission, keyed under LIVE); writes call the service and refresh the live answers that show
// items (liveCache.ts), so the pickers, the stock ledger and the price lists see the change too.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ItemBody, NewItemBody } from '../api/itemMaster';
import type { LiveItem } from '../api/masters';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const loadItemMaster = () => import('../api/itemMaster');

/** GET /inventory/items: one page of the catalogue, searched on the server. */
export const useItemMasterPage = (q: { page: number; limit: number; search: string; showDormant: boolean }) =>
  useSourced<PageOf<LiveItem>, { items: LiveItem[]; total: number }>({
    route: 'GET /inventory/items',
    key: ['item-master', q.search.trim(), q.showDormant, q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listItemPage({ ...q, limit: Math.min(Math.max(1, q.limit), 100) }, signal);
      return { items: r.items, total: r.pagination.totalItems };
    },
    adapt: (r) => ({ rows: r.items, total: r.total }),
    keepPrevious: true,
  });

/** The item master writes. Each refreshes the live answers that show items. */
export function useItemMasterActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const refresh = () => void invalidateLive(qc, 'items');
    const write = async <T>(run: (m: Awaited<ReturnType<typeof loadItemMaster>>) => Promise<T>): Promise<T> => {
      const result = await run(await loadItemMaster());
      refresh();
      return result;
    };
    return {
      create: (body: NewItemBody) => write((m) => m.createItem(body)),
      update: (id: string, body: ItemBody & { reason?: string }) => write((m) => m.updateItem(id, body)),
      importCsv: (csv: string, reason?: string) => write((m) => m.importItems(csv, reason)),
      // Reads that save nothing: no refresh
      preview: async (csv: string) => (await loadItemMaster()).previewItemImport(csv),
      exportCsv: async () => (await loadItemMaster()).exportItemsCsv(),
      sampleCsv: async () => (await loadItemMaster()).itemsSampleCsv(),
    };
  }, [qc]);
}
