// The item master's live layer without a server: the paths from endpoints.ts, the bodies the service takes (a reason only
// when one is given), and the import preview read as the page shows it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { importItems, previewItemImport, updateItem } from './itemMaster';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const methodOf = (call = 0) => (fetchMock.mock.calls[call][1] as RequestInit).method;
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const item = {
  id: 'item-fruit88', sku: 'FRUIT-88', barcode: null, name: 'Fruitoman 8x8 Sauce 200 g', brand: 'FRUITOMAN', category: 'SAUCES', dormant: false, brandId: 'brd-1', groupId: 'grp-1', unitId: 'unit-nos',
  tallyName: null, wmTallyName: null, wmLink: null, wmCheck: false, wmNote: null, primaryUom: 'Nos', uomPrecision: 0, hsnCode: '21032000', gstRate: 5, mrp: 36,
  reorderLevel: 0, shortCode: 'FRU', group: 'Sauces & Condiments', storageZone: 'DRY', prices: { MRP: 36, RETAIL: 32 },
};

describe('the item master', () => {
  it('an edit is a PUT of the whole item, with the reason only when given', async () => {
    answer(item);
    const body = { name: item.name, brandId: 'brd-1', categoryId: null, groupId: 'grp-1', hsnCode: item.hsnCode, gstRate: 5, mrp: 36, unitId: 'unit-nos', reorderLevel: 0, storageZone: 'DRY' as const, barcode: null };
    const saved = await updateItem('item-fruit88', { ...body, reason: 'Rate changed by a GST notification' });
    expect(urlOf().pathname).toBe('/api/inventory/items/item-fruit88');
    expect(methodOf()).toBe('PUT');
    expect(sent()).toEqual({ ...body, reason: 'Rate changed by a GST notification' });
    expect(saved.gstRate).toBe(5);
  });

  it('an import sends the file, the reason only when there is one, and createMissing only when confirmed', async () => {
    answer({ created: 1, updated: 2, listsAdded: 0 });
    await importItems('sku,name\n', { reason: '  ' });
    expect(urlOf().pathname).toBe('/api/inventory/items/import');
    expect(sent()).toEqual({ csv: 'sku,name\n' });
    answer({ created: 0, updated: 1, listsAdded: 2 });
    await importItems('sku,name\n', { createMissing: true, reason: ' New rate ' });
    expect(sent(1)).toEqual({ csv: 'sku,name\n', createMissing: true, reason: 'New rate' });
  });

  it('the preview asks for the first page of rows and reads each row', async () => {
    answer({ valid: 1, invalid: 1, creates: 1, updates: 0, unchanged: 0, needsReason: false, missing: [{ kind: 'BRAND', name: 'Amul', rows: 1 }], missingMore: 0, items: [
      { line: 3, ok: false, error: 'Unknown SKU "NOPE-1": leave it blank for a new item', sku: 'NOPE-1', name: '', action: null, changes: null, needsReason: false },
      { line: 2, ok: true, error: null, sku: null, name: 'Amul Butter 500g', action: 'NEW', changes: null, needsReason: false },
    ] });
    const preview = await previewItemImport('csv');
    expect(urlOf().pathname).toBe('/api/inventory/items/import/preview');
    expect(urlOf().searchParams.get('limit')).toBe('100');
    expect(preview.items.map((r) => r.action)).toEqual([null, 'NEW']);
  });
});
