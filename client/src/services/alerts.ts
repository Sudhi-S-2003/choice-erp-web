// Godown alerts for the phone app: items at or below their reorder level and batches near or past
// expiry. The rules are the dashboard's own (`lowStockItems`, `isNearExpiry`), so the MD and the
// godown always see the same list; this adds the per-godown split, the shortfall and the batch detail.
import { round2, round3 } from '../lib/calc';
import type { Database } from '../types';
import { daysToExpiry, expiryState, lowStockItems } from './dashboard';
import { getDb } from './db';
import { availableQty } from './stock';

export interface LowStockAlert {
  itemId: string;
  sku: string;
  name: string;
  uom: string;
  precision: number;
  reorderLevel: number;
  /** Available across both godowns — what the reorder level is compared with. */
  available: number;
  /** Reorder level − available (0 when exactly at the level). */
  shortfall: number;
  /** E: still pending on sent / partly received purchase orders ("on order"). */
  onOrder: number;
  byGodown: { godownId: string; godown: string; available: number }[];
}

export interface ExpiryAlert {
  batchId: string;
  batchNumber: string;
  itemId: string;
  sku: string;
  name: string;
  uom: string;
  precision: number;
  godownId: string;
  godown: string;
  expiryDate: string;
  /** Whole days left (negative once expired). */
  daysLeft: number;
  expired: boolean;
  /** Still on the shelf: physical − quarantined. */
  onShelf: number;
  /** Unreserved, so it can be quarantined from the damage logger right away. */
  available: number;
  reserved: number;
  valueAtCost: number;
}

export function inventoryAlerts(db: Database, now = new Date()) {
  const godownName = (id: string) => db.godowns.find((g) => g.id === id)?.name ?? id;

  const lowStock: LowStockAlert[] = lowStockItems(db).map((l) => ({
    itemId: l.id,
    sku: l.sku,
    name: l.name,
    uom: l.uom,
    precision: l.precision,
    reorderLevel: l.reorderLevel,
    available: l.available,
    shortfall: round3(Math.max(0, l.reorderLevel - l.available)),
    onOrder: l.onOrder,
    byGodown: db.godowns.map((g) => ({
      godownId: g.id,
      godown: g.name,
      available: round3(db.batches.filter((b) => b.itemId === l.id && b.godownId === g.id).reduce((s, b) => s + availableQty(b), 0)),
    })),
  }));

  const expiring: ExpiryAlert[] = db.batches
    .filter((b) => expiryState(b.expiryDate, db.settings.nearExpiryDays, now) !== 'OK' && b.qtyPhysical - b.qtyQuarantinedDamaged > 0)
    .map((b) => {
      const item = db.items.find((i) => i.id === b.itemId)!;
      const days = daysToExpiry(b.expiryDate, now);
      const onShelf = round3(b.qtyPhysical - b.qtyQuarantinedDamaged);
      return {
        batchId: b.id,
        batchNumber: b.batchNumber,
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        uom: item.primaryUom,
        precision: item.uomPrecision,
        godownId: b.godownId,
        godown: godownName(b.godownId),
        expiryDate: b.expiryDate,
        daysLeft: Math.ceil(days),
        expired: days < 0,
        onShelf,
        available: availableQty(b),
        reserved: b.qtyReservedInProgress,
        valueAtCost: round2(onShelf * item.lastPurchaseRate),
      };
    })
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.name.localeCompare(b.name));

  return {
    nearExpiryDays: db.settings.nearExpiryDays,
    lowStock,
    expiring,
    /** Bottom-nav badge: one per low item and one per expiring batch. */
    count: lowStock.length + expiring.length,
  };
}

export type InventoryAlerts = ReturnType<typeof inventoryAlerts>;

/** GET /api/inventory/alerts */
export const listInventoryAlerts = () => inventoryAlerts(getDb());
