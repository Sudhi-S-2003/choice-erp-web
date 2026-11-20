// The phone desks' paged reads (review 19 Nov 2026: P7, P9): one page of an alerts list with its own total, and a value at
// cost that stays null when the service left it out (the godown has no cost view), never a ₹0.00.
import { describe, expect, it } from 'vitest';
import { toAlertsPage } from './inventoryViews';

const page = (totalItems: number) => ({ totalItems, totalPages: Math.ceil(totalItems / 10), currentPage: 1, limit: 10, hasNextPage: totalItems > 10, hasPrevPage: false });
const batch = (batchId: string, valueAtCost?: number) => ({
  batchId,
  batchNumber: `B-${batchId}`,
  itemId: 'i2',
  sku: 'S2',
  itemName: 'Fries',
  uom: 'Kg',
  uomPrecision: 3,
  godownId: 'gdn-chk',
  godownName: 'Main',
  binCode: null,
  expiryDate: '2026-11-20',
  daysRemaining: -1,
  expired: true,
  onShelf: 10,
  physical: 10,
  reserved: 0,
  quarantined: 0,
  available: 10,
  ...(valueAtCost === undefined ? {} : { valueAtCost }),
});

describe('toAlertsPage', () => {
  it('keeps the value at cost null when the answer has none, and the number when it has one', () => {
    const a = toAlertsPage({ nearExpiryWindowDays: 30, count: 23, nearExpiry: { items: [batch('b1'), batch('b2', 1250.5)], pagination: page(23) } });
    expect(a.expiring.map((e) => e.valueAtCost)).toEqual([null, 1250.5]);
  });
  it("gives the list's own total across its pages, not the rows on this page", () => {
    const a = toAlertsPage({ nearExpiryWindowDays: 30, count: 23, nearExpiry: { items: [batch('b1')], pagination: page(23) } });
    expect(a.total).toBe(23);
    expect(a.lowStock).toEqual([]);
    expect(a.nearExpiryDays).toBe(30);
  });
});
