// The item master on the live API: the Items page (modules/purchase/Items.tsx). The list reads through useSourced (asked
// only with the route's permission, keyed under LIVE); writes call the service and refresh the live answers that show
// items (liveCache.ts), so the pickers, the stock ledger and the price lists see the change too.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ItemBody, ItemImportOptions, NewItemBody, TallyNamesBody } from '../api/itemMaster';
import type { LiveItem } from '../api/masters';
import { invalidateLive, type LiveScope } from './liveCache';
import { useSourced } from './useApi';
import { cursorPageOf, type CursorPageOf } from './useServerList';
import type { CursorQuery } from '../api/paging';

const loadItemMaster = () => import('../api/itemMaster');

/** GET /inventory/items: one page of the catalogue, searched on the server. */
export const useItemMasterPage = (q: CursorQuery & { search: string; showDormant: boolean }) =>
  useSourced<CursorPageOf<LiveItem>, CursorPageOf<LiveItem>>({
    route: 'GET /inventory/items',
    key: ['item-master', q.search.trim(), q.showDormant, q.cursor ?? '', q.limit],
    live: async (b, signal) => cursorPageOf(await b.listItemPage(q, signal), (i) => i),
    adapt: (r) => r,
    keepPrevious: true,
  });

/** The item master writes. Each refreshes the live answers that show items. */
export function useItemMasterActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T>(run: (m: Awaited<ReturnType<typeof loadItemMaster>>) => Promise<T>, ...scopes: LiveScope[]): Promise<T> => {
      const result = await run(await loadItemMaster());
      void invalidateLive(qc, ...scopes);
      return result;
    };
    return {
      create: (body: NewItemBody) => write((m) => m.createItem(body), 'items'),
      update: (id: string, body: ItemBody & { reason?: string }) => write((m) => m.updateItem(id, body), 'items'),
      tallyNames: (id: string, body: TallyNamesBody) => write((m) => m.updateTallyNames(id, body), 'items'),
      // The brands, categories and groups it adds show in their own lists too
      importCsv: (csv: string, o: ItemImportOptions) => write((m) => m.importItems(csv, o), 'items', ...(o.createMissing ? (['taxa'] as const) : [])),
      // Reads that save nothing: no refresh
      preview: async (csv: string, createMissing: boolean) => (await loadItemMaster()).previewItemImport(csv, createMissing),
      exportCsv: async () => (await loadItemMaster()).exportItemsCsv(),
      sampleCsv: async () => (await loadItemMaster()).itemsSampleCsv(),
    };
  }, [qc]);
}
