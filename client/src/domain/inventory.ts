// The godown desk (blueprint Module I): the discrepancy reasons a pick can flag, with their labels, and the damage
// log as the godown lists it.
import type { DamageAuditLog, DiscrepancyReason, Godown, ItemBatch, StockItem, User } from '../types';

export const DISCREPANCY_LABELS: Record<DiscrepancyReason, string> = {
  SHORTAGE: 'Insufficient Physical Stock',
  DAMAGED: 'Physical Damage / Packaging Leak',
  EXPIRED: 'Near Expiry / Expired Batch',
  WRONG_BRAND_BATCH: 'Wrong Brand Stored in Location',
};

/** A damage log entry with its batch, item, godown (as the log names them) and the person who logged it, newest first. */
export interface DamageLogView extends DamageAuditLog {
  batch: Pick<ItemBatch, 'id' | 'batchNumber'>;
  /** `lastPurchaseRate` reads 0 for those who may not see cost (as the loaded catalogue does). */
  item: Pick<StockItem, 'id' | 'sku' | 'name' | 'primaryUom' | 'uomPrecision' | 'lastPurchaseRate'>;
  godown: Pick<Godown, 'id' | 'name'>;
  user: User | null;
}
