// The godown desk (blueprint Module I): the discrepancy reasons a pick can flag, with their labels, the damage log as
// the godown lists it, and how a batch is named once it has lots (S3 A6).
import type { DamageAuditLog, DiscrepancyReason, Godown, ItemBatch, StockItem, User } from '../types';

/** As inventory's DISCREPANCY_LABELS (business.constants.ts). S3 A7: WRONG_BRAND_BATCH became WRONG_BRAND; WRONG_BATCH is new. */
export const DISCREPANCY_LABELS: Record<DiscrepancyReason, string> = {
  SHORTAGE: 'Insufficient Physical Stock',
  DAMAGED: 'Physical Damage / Packaging Leak',
  EXPIRED: 'Near Expiry / Expired Batch',
  WRONG_BRAND: 'Wrong Brand Stored in Location',
  WRONG_BATCH: 'Wrong Batch Picked',
};

/**
 * A batch as every screen names it (S3 A6, contract section 2): "B-123 (lot 2)" when the lot is more than 1, the batch
 * number alone for lot 1 or when the answer carries no lot. The same rule as inventory's own `batchLabel` (batch-cost.ts).
 * Shared by the godown, purchase, security, documents and billing screens.
 */
export function batchLabel(b: { batchNumber: string; lot?: number | null }): string {
  return b.lot != null && b.lot > 1 ? `${b.batchNumber} (lot ${b.lot})` : b.batchNumber;
}

/** A damage log entry with its batch, item, godown (as the log names them) and the person who logged it, newest first. */
export interface DamageLogView extends DamageAuditLog {
  batch: Pick<ItemBatch, 'id' | 'batchNumber' | 'lot'>;
  /** `lastPurchaseRate` reads 0 for those who may not see cost (as the loaded catalogue does). */
  item: Pick<StockItem, 'id' | 'sku' | 'name' | 'primaryUom' | 'uomPrecision' | 'lastPurchaseRate'>;
  godown: Pick<Godown, 'id' | 'name'>;
  user: User | null;
}
