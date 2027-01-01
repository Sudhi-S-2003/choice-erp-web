// A low-stock row as the godown's alerts read it, and the page it comes in (by cursor, page 1 with its count).
import { describe, expect, it } from 'vitest';
import { cursorPageOf } from '../hooks/useServerList';
import { toLowStock } from './inventoryViews';

const row = { itemId: 'i1', sku: 'S1', name: 'Fries', uom: 'Kg', uomPrecision: 3, currentStock: 2, available: 2, reorderLevel: 10, shortfall: 8, onOrder: 0, byGodown: [{ godownId: 'g1', godown: 'Main', available: 2 }] };

describe('the reorder list', () => {
  it('carries the unit precision, and page 1 its count and the next cursor', () => {
    const page = cursorPageOf({ items: [row], pagination: { totalItems: 23 }, nextCursor: 'c2' }, toLowStock);
    expect(page.rows[0]).toMatchObject({ itemId: 'i1', precision: 3, shortfall: 8 });
    expect(page).toMatchObject({ total: 23, capped: false, nextCursor: 'c2' });
  });
  it('a later page counts nothing', () => {
    expect(cursorPageOf({ items: [row], pagination: { totalItems: null }, nextCursor: null }, toLowStock)).toMatchObject({ total: null, nextCursor: null });
  });
});
