// Reorder from low stock: for each item at or below its reorder level, the supplier it was last bought
// from, the last purchase rate and a suggested quantity. Purchase raises a PO pre-filled from these and
// can change anything before saving.
import { round3 } from '../lib/calc';
import type { Database, PoStatus } from '../types';
import { itemStockLevels, lowStockItems } from './dashboard';
import { getDb } from './db';

const ORDERED: PoStatus[] = ['SENT', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED'];

export interface ReorderSuggestion {
  itemId: string;
  sku: string;
  name: string;
  uom: string;
  precision: number;
  gstRate: number;
  available: number;
  reorderLevel: number;
  onOrder: number;
  /** Enough to reach twice the reorder level after what is available and on order; 0 when that is covered. */
  suggestedQty: number;
  rate: number;
  supplierId: string | null;
  supplierName: string | null;
}

/** 2 × reorder level − available − on order, rounded up to the unit's precision, never below 0. */
export function suggestedQty(reorderLevel: number, available: number, onOrder: number, precision: number) {
  const raw = Math.max(0, 2 * reorderLevel - available - onOrder);
  const step = 10 ** precision;
  // toFixed drops float noise (0.1 × 1000 = 100.00000000000001), so ceil only rounds real fractions up.
  return round3(Math.ceil(Number((raw * step).toFixed(6))) / step);
}

/** The supplier on the item's latest PO that went to a supplier (sent or later), or null if it has never been ordered. */
export function lastSupplierFor(db: Readonly<Database>, itemId: string) {
  const po = db.purchaseOrders
    .filter((p) => ORDERED.includes(p.status) && p.lines.some((l) => l.itemId === itemId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return po ? db.suppliers.find((s) => s.id === po.supplierId) ?? null : null;
}

function suggest(db: Readonly<Database>, level: ReturnType<typeof itemStockLevels>[number]): ReorderSuggestion {
  const item = db.items.find((i) => i.id === level.id)!;
  const supplier = lastSupplierFor(db, item.id);
  return {
    itemId: item.id,
    sku: item.sku,
    name: item.name,
    uom: item.primaryUom,
    precision: item.uomPrecision,
    gstRate: item.gstRate,
    available: level.available,
    reorderLevel: level.reorderLevel,
    onOrder: level.onOrder,
    suggestedQty: suggestedQty(level.reorderLevel, level.available, level.onOrder, item.uomPrecision),
    rate: item.lastPurchaseRate,
    supplierId: supplier?.id ?? null,
    supplierName: supplier?.name ?? null,
  };
}

/** Low-stock items (the dashboard's and godown alerts' list, most critical first) with their suggestions. */
export function reorderList(db: Readonly<Database> = getDb()) {
  return lowStockItems(db).map((l) => suggest(db, l));
}

/** Suggestions for the given items (low or not), in the order asked: the PO editor's ?items= pre-fill. */
export function reorderFor(itemIds: string[], db: Readonly<Database> = getDb()) {
  const levels = itemStockLevels(db);
  return itemIds.flatMap((id) => {
    const level = levels.find((l) => l.id === id);
    return level ? [suggest(db, level)] : [];
  });
}
