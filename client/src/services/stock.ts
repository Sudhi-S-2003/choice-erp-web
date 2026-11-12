// Stock reservation rules from claude.md §5 ("The 4-Stage Stock Reservation Rules").
import { round3 } from '../lib/calc';
import type { Database, ItemBatch, OrderItem } from '../types';
import { badRequest, conflict, notFound } from './errors';

/** qty_available = qty_physical - qty_reserved_in_progress - qty_quarantined_damaged */
export const availableQty = (b: ItemBatch) => round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);

export interface GodownStock {
  godownId: string;
  physical: number;
  reserved: number;
  quarantined: number;
  available: number;
}

/**
 * A1: rows grouped by item, built once per table (real data has thousands of items). Keyed on the array and its
 * length: a commit makes new arrays, and inside a transaction a batch is only ever added (length changes) or
 * changed in place (same objects, so the sums stay right).
 */
const byItemCache = new WeakMap<readonly { itemId: string }[], { length: number; map: Map<string, unknown[]> }>();
export function rowsByItem<T extends { itemId: string }>(rows: readonly T[]): Map<string, T[]> {
  const hit = byItemCache.get(rows);
  if (hit && hit.length === rows.length) return hit.map as Map<string, T[]>;
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.itemId);
    if (list) list.push(r);
    else map.set(r.itemId, [r]);
  }
  byItemCache.set(rows, { length: rows.length, map });
  return map;
}

export function godownStock(db: Database, itemId: string): GodownStock[] {
  const mine = rowsByItem(db.batches).get(itemId) ?? [];
  return db.godowns.map((g) => {
    const batches = mine.filter((b) => b.godownId === g.id);
    const sum = (f: (b: ItemBatch) => number) => round3(batches.reduce((s, b) => s + f(b), 0));
    return {
      godownId: g.id,
      physical: sum((b) => b.qtyPhysical),
      reserved: sum((b) => b.qtyReservedInProgress),
      quarantined: sum((b) => b.qtyQuarantinedDamaged),
      available: sum(availableQty),
    };
  });
}

export const batchById = (db: Database, id: string) => {
  const b = db.batches.find((x) => x.id === id);
  if (!b) throw notFound(`Batch ${id}`);
  return b;
};

/**
 * Picks batches first-expiry-first-out within one godown. Throws INSUFFICIENT_STOCK when
 * the godown cannot cover the quantity — the UI must then offer an inter-godown split.
 */
export function allocateFefo(db: Database, itemId: string, godownId: string, qty: number) {
  const batches = db.batches
    .filter((b) => b.itemId === itemId && b.godownId === godownId && availableQty(b) > 0)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const allocations: { batchId: string; qty: number }[] = [];
  let remaining = round3(qty);
  for (const b of batches) {
    if (remaining <= 0) break;
    const take = Math.min(availableQty(b), remaining);
    allocations.push({ batchId: b.id, qty: round3(take) });
    remaining = round3(remaining - take);
  }
  if (remaining > 0) {
    const item = db.items.find((i) => i.id === itemId);
    const godown = db.godowns.find((g) => g.id === godownId);
    const have = round3(qty - remaining);
    throw conflict(
      'INSUFFICIENT_STOCK',
      `${item?.name ?? itemId}: requested ${qty} but only ${have} ${item?.primaryUom ?? ''} available in ${godown?.name ?? godownId}.`,
    );
  }
  return allocations;
}

export function reserve(db: Database, batchId: string, qty: number) {
  const b = batchById(db, batchId);
  if (availableQty(b) < qty) throw conflict('INSUFFICIENT_STOCK', `Batch ${b.batchNumber} cannot cover ${qty}.`);
  b.qtyReservedInProgress = round3(b.qtyReservedInProgress + qty);
}

/** Returns whatever a line still holds in qty_reserved_in_progress to available stock. */
export function releaseLine(db: Database, line: OrderItem, qty = line.reservedQty) {
  if (!line.batchId || qty <= 0) return;
  const b = batchById(db, line.batchId);
  b.qtyReservedInProgress = round3(Math.max(0, b.qtyReservedInProgress - qty));
  line.reservedQty = round3(line.reservedQty - qty);
}

/** qty_billed: physical and reserved both decrement permanently. */
export function billLine(db: Database, line: OrderItem) {
  if (!line.batchId) throw badRequest('NO_BATCH', 'Line has no allocated batch.');
  const b = batchById(db, line.batchId);
  const qty = line.requestedQty;
  if (b.qtyPhysical < qty) throw conflict('NEGATIVE_STOCK', `Batch ${b.batchNumber} would go negative.`);
  b.qtyPhysical = round3(b.qtyPhysical - qty);
  b.qtyReservedInProgress = round3(Math.max(0, b.qtyReservedInProgress - line.reservedQty));
  line.reservedQty = 0;
}

/** Counter sale path: deducts straight from available stock without a reservation step. */
export function sellDirect(db: Database, batchId: string, qty: number) {
  const b = batchById(db, batchId);
  if (availableQty(b) < qty) throw conflict('INSUFFICIENT_STOCK', `Batch ${b.batchNumber} cannot cover ${qty}.`);
  b.qtyPhysical = round3(b.qtyPhysical - qty);
}
