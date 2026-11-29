// Godown alerts for the phone app: items at or below their reorder level and batches near or past expiry, with the
// per-godown split, the shortfall and the batch detail.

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
  /** S3 A6: the lot (1 for the first), shown as "B-123 (lot 2)" when more than 1. */
  lot?: number | null;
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

/** GET /api/inventory/alerts */
export interface InventoryAlerts {
  nearExpiryDays: number;
  lowStock: LowStockAlert[];
  expiring: ExpiryAlert[];
  /** Bottom-nav badge: one per low item and one per expiring batch. */
  count: number;
}
