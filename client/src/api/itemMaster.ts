// The item master (inventory-godown-service, catalog/item-master.service.ts): the Items page lists the catalogue a page at
// a time, adds and edits items, and imports a CSV of new and changed items after a preview. Writes need
// product:master_manage (purchase and the supervisor); a GST rate or HSN change needs a reason. The brand, category, group and
// unit are named by id, from their own lists (api/taxa.ts, api/units.ts). Refusals come as sentences (DUPLICATE_NAME,
// REASON_REQUIRED, TAXON_INACTIVE, UNIT_INACTIVE, UOM_LOCKED...). Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { ItemPageSchema, LiveItemSchema } from './masters';
import { cursorQuery, type CursorQuery } from './paging';
import { TAXON_KINDS } from './taxa';

export const STORAGE_ZONES = ['DRY', 'CHILLED', 'FROZEN'] as const;
export type StorageZone = (typeof STORAGE_ZONES)[number];
export const ZONE_LABEL: Record<StorageZone, string> = { DRY: 'Dry', CHILLED: 'Chilled', FROZEN: 'Frozen' };

/** An item as an edit or an add answers it: the list's fields without the stock. */
const ItemViewSchema = LiveItemSchema.omit({ stock: true });
export type ItemView = z.infer<typeof ItemViewSchema>;

/** GET /inventory/items: one page, searched on the server (each word in name, SKU, brand, HSN or code; a barcode whole). */
export const listItemPage = (q: CursorQuery & { search: string; showDormant: boolean }, signal?: AbortSignal) =>
  request(ENDPOINTS.inventory.items, {
    query: { ...cursorQuery(q), search: q.search.trim() || undefined, showDormant: q.showDormant, sortBy: 'name', sortOrder: 'asc' },
    signal,
    schema: ItemPageSchema,
  });

/** The editable item, as PUT /inventory/items/:id takes it whole. */
export interface ItemBody {
  name: string;
  brandId: string | null;
  categoryId: string | null;
  groupId: string;
  hsnCode: string;
  gstRate: number;
  mrp: number;
  /** Its code and decimals are the item's. */
  unitId: string;
  reorderLevel: number;
  storageZone: StorageZone;
  barcode: string | null;
}

export const updateItem = (id: string, body: ItemBody & { reason?: string }) => request(pathOf(ENDPOINTS.inventory.item, { id }), { method: 'PUT', body, schema: ItemViewSchema });

/** POST /inventory/items: a new item, idempotent on sourceRequestId. Both books start every list at the selling price. */
export interface NewItemBody {
  sourceRequestId: string;
  name: string;
  brandId?: string;
  categoryId?: string;
  groupId: string;
  hsnCode: string;
  gstRate: number;
  mrp: number;
  unitId: string;
  reorderLevel?: number;
  storageZone?: StorageZone;
  barcode?: string;
  purchaseRate: number;
  sellingPrice: number;
}
export const createItem = (body: NewItemBody) => request(ENDPOINTS.inventory.items, { body, schema: ItemViewSchema });

/** The open book's own Tally names for an item; null clears one (Tally then gets the item's name). The other book's stay. */
export interface TallyNamesBody {
  tallyName: string | null;
  wmTallyName: string | null;
  reason?: string;
}
/** PUT /inventory/items/:id/tally-names (admin:settings:manage). A name another item of the book goes by is refused, in words. */
export const updateTallyNames = (id: string, body: TallyNamesBody) =>
  request(pathOf(ENDPOINTS.inventory.itemTallyNames, { id }), {
    method: 'PUT',
    body: { tallyName: body.tallyName?.trim() || null, wmTallyName: body.wmTallyName?.trim() || null, ...(body.reason?.trim() ? { reason: body.reason.trim() } : {}) },
    schema: ItemViewSchema,
  });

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
  /** Brands, categories and groups the lists do not have (the first 100), each with how many rows name it. */
  missing: z.array(z.object({ kind: z.enum(TAXON_KINDS), name: z.string(), rows: z.number() })),
  missingMore: z.number(),
  items: z.array(ImportRowSchema),
});
export type ItemImportPreview = z.infer<typeof ImportPreviewSchema>;

/**
 * Nothing is saved; refused rows first (the first 100 rows of the answer). A row naming a brand, category or group the lists do
 * not have is refused, unless `createMissing` (confirmed in the dialog) adds it with the import.
 */
export const previewItemImport = (csv: string, createMissing = false) =>
  request(ENDPOINTS.inventory.itemsImportPreview, { body: { csv, ...(createMissing ? { createMissing } : {}) }, query: { limit: 100 }, schema: ImportPreviewSchema });

export interface ItemImportOptions {
  createMissing?: boolean;
  reason?: string;
}
/** All or nothing: a refused row refuses the file (400 ROWS_REFUSED); a GST rate or HSN change needs the reason. */
export const importItems = (csv: string, o: ItemImportOptions = {}) =>
  request(ENDPOINTS.inventory.itemsImport, {
    body: { csv, ...(o.createMissing ? { createMissing: true } : {}), ...(o.reason?.trim() ? { reason: o.reason.trim() } : {}) },
    schema: z.object({ created: z.number(), updated: z.number(), listsAdded: z.number() }),
  });
