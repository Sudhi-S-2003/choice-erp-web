// The item master (inventory-godown-service, catalog/item-master.service.ts): the Items page lists the catalogue a page at
// a time, adds and edits items, and imports a CSV of new and changed items after a preview. Writes need
// product:master_manage (purchase and the supervisor); a GST rate or HSN change needs a reason. Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { ItemPageSchema, LiveItemSchema } from './masters';

export const STORAGE_ZONES = ['DRY', 'CHILLED', 'FROZEN'] as const;
export type StorageZone = (typeof STORAGE_ZONES)[number];
export const ZONE_LABEL: Record<StorageZone, string> = { DRY: 'Dry', CHILLED: 'Chilled', FROZEN: 'Frozen' };

/** An item as an edit or an add answers it: the list's fields without the stock. */
const ItemViewSchema = LiveItemSchema.omit({ stock: true });
export type ItemView = z.infer<typeof ItemViewSchema>;

/** GET /inventory/items: one page, searched on the server (each word in name, SKU, brand, HSN or code; a barcode whole). */
export const listItemPage = (q: { page: number; limit: number; search: string; showDormant: boolean }, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.items, {
    query: { page: q.page, limit: q.limit, search: q.search.trim() || undefined, showDormant: q.showDormant, sortBy: 'name', sortOrder: 'asc' },
    signal,
    schema: ItemPageSchema,
  });

/** The editable item, as PUT /inventory/items/:id takes it whole. */
export interface ItemBody {
  name: string;
  brand: string | null;
  category: string | null;
  group: string;
  hsnCode: string;
  gstRate: number;
  mrp: number;
  primaryUom: string;
  uomPrecision: number;
  reorderLevel: number;
  storageZone: StorageZone;
  barcode: string | null;
}

export const updateItem = (id: string, body: ItemBody & { reason?: string }) => request(pathOf(ENDPOINTS.inventory.item, { id }), { method: 'PUT', body, schema: ItemViewSchema });

/** POST /inventory/items: a new item, idempotent on sourceRequestId. Both books start every list at the selling price. */
export interface NewItemBody {
  sourceRequestId: string;
  name: string;
  brand?: string;
  category?: string;
  group: string;
  hsnCode: string;
  gstRate: number;
  mrp: number;
  primaryUom: string;
  uomPrecision: number;
  reorderLevel?: number;
  storageZone?: StorageZone;
  barcode?: string;
  purchaseRate: number;
  sellingPrice: number;
}
export const createItem = (body: NewItemBody) => request(ENDPOINTS.inventory.items, { body, schema: ItemViewSchema });

/** The whole item master as a CSV (text/csv, with a BOM), to edit and import again. Prices stay with the price lists. */
export const exportItemsCsv = () => request(ENDPOINTS.inventory.itemsCsv, { schema: z.string() });
export const itemsSampleCsv = () => request(ENDPOINTS.inventory.itemsSampleCsv, { schema: z.string() });

const ImportRowSchema = z.object({
  line: z.number(),
  ok: z.boolean(),
  error: z.string().nullable(),
  sku: z.string().nullable(),
  name: z.string(),
  action: z.enum(['NEW', 'UPDATE', 'UNCHANGED']).nullable(),
  changes: z.string().nullable(),
  needsReason: z.boolean(),
});
const ImportPreviewSchema = z.object({
  valid: z.number(),
  invalid: z.number(),
  creates: z.number(),
  updates: z.number(),
  unchanged: z.number(),
  needsReason: z.boolean(),
  items: z.array(ImportRowSchema),
});
export type ItemImportPreview = z.infer<typeof ImportPreviewSchema>;

/** Nothing is saved; refused rows first (the first 100 rows of the answer). */
export const previewItemImport = (csv: string) => request(ENDPOINTS.inventory.itemsImportPreview, { body: { csv }, query: { page: 1, limit: 100 }, schema: ImportPreviewSchema });
/** All or nothing: a refused row refuses the file (400 ROWS_REFUSED); a GST rate or HSN change needs the reason. */
export const importItems = (csv: string, reason?: string) =>
  request(ENDPOINTS.inventory.itemsImport, { body: { csv, ...(reason?.trim() ? { reason: reason.trim() } : {}) }, schema: z.object({ created: z.number(), updated: z.number() }) });
