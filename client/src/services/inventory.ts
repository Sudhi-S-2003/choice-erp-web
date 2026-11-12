// Inventory module (I). Mirrors api-specification.md §4.
import { round3 } from '../lib/calc';
import type { DiscrepancyReason } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { byUrgency } from './dispatch';
import { assertClaim } from './duties';
import { assertStatus, audit, findOrder, syncTripStatus } from './orders';
import { damageLogSchema, parse, verifySchema } from './schemas';
import { availableQty, batchById, releaseLine } from './stock';
import { postShortageDoc } from './stockDocs';
import { toItemView, toOrderView } from './views';

export const DISCREPANCY_LABELS: Record<DiscrepancyReason, string> = {
  SHORTAGE: 'Insufficient Physical Stock',
  DAMAGED: 'Physical Damage / Packaging Leak',
  EXPIRED: 'Near Expiry / Expired Batch',
  WRONG_BRAND_BATCH: 'Wrong Brand Stored in Location',
};

/**
 * GET /api/inventory/queue — PRD I.1 priority order: counter pickups (customer waiting) first,
 * then Urgent, then the soonest wanted-by date, then oldest. C1: rechecks join the queue.
 */
export function pickingQueue() {
  const db = getDb();
  return db.orders
    .filter((o) => o.status === 'PENDING_INVENTORY' || o.status === 'RECHECK')
    .sort((a, b) => Number(a.deliveryRequired) - Number(b.deliveryRequired) || byUrgency(a, b))
    .map((o) => toOrderView(db, o));
}

/**
 * POST /api/inventory/orders/:id/verify
 *
 * C1: only lines still to pick need a result (an edit keeps the untouched lines' verification); a
 * recheck re-verifies every line. A clean result returns the order to its truck (LOADING, for
 * security) when it is on one, otherwise to dispatch staging.
 *
 * Shortfall handling per reason (the units no longer sold on this order):
 *  - DAMAGED / EXPIRED     → moved to qty_quarantined_damaged (never sellable)
 *  - SHORTAGE              → qty_physical corrected down to what is on the rack, with a numbered stock adjustment (A4)
 *  - WRONG_BRAND_BATCH     → reservation released only; stock count is not in question
 */
export function verifyOrder(orderId: string, input: unknown, actorId: string) {
  const { verificationResults } = parse(verifySchema, input);
  return transact((db) => {
    const order = findOrder(db, orderId);
    assertStatus(order, ['PENDING_INVENTORY', 'RECHECK'], 'verify');
    assertClaim(db, order.pickerId, actorId, `the pick of ${order.orderNo}`); // C2: a claimed pick is that person's
    const wasRecheck = order.status === 'RECHECK';
    const byLine = new Map(verificationResults.map((r) => [r.orderItemId, r]));

    for (const line of order.items) {
      const r = byLine.get(line.id);
      const item = db.items.find((i) => i.id === line.itemId)!;
      if (!r) {
        if (line.verifiedQty == null) throw badRequest('INCOMPLETE', `${item.name} has not been checked yet.`);
        continue; // verified before this edit and untouched since
      }
      if (r.verifiedQty > line.requestedQty) throw badRequest('OVER_PICK', `${item.name}: cannot verify more than requested.`);
      // Guard from claude.md §6.3: no silent short-picks into VERIFIED.
      if (r.verifiedQty < line.requestedQty && !r.isDiscrepancy) {
        throw badRequest('UNACKNOWLEDGED_DISCREPANCY', `${item.name}: short quantity must be flagged as a discrepancy.`);
      }
      if (r.isDiscrepancy && !r.reason) throw badRequest('REASON_REQUIRED', `${item.name}: choose an issue type.`);
      line.verifiedQty = r.verifiedQty;
      line.isDiscrepancy = r.isDiscrepancy;
      line.discrepancyReason = r.isDiscrepancy ? r.reason! : null;
      line.discrepancyNotes = r.isDiscrepancy ? r.notes?.trim() || null : null;
    }

    order.inventoryCheckerId = actorId;
    order.pickerId = null; // the pick is done; a later recheck or re-pick starts unclaimed
    order.updatedAt = nowIso();
    const recheck = wasRecheck ? `Recheck (${order.recheckReason}): ` : '';
    order.recheckReason = null;
    order.recheckRequestedBy = null;
    order.recheckRequestedAt = null;
    const flagged = order.items.filter((l) => l.isDiscrepancy);
    const trip = order.deliveryTripId ? db.trips.find((t) => t.id === order.deliveryTripId) : undefined;

    if (flagged.length === 0) {
      order.status = trip ? 'LOADING' : 'VERIFIED';
      audit(
        db,
        actorId,
        order.id,
        'VERIFIED',
        `${recheck}All lines picked and verified; ${trip ? `back on ${trip.tripNumber} for the security check` : 'staged at dispatch bay'}`,
        trip ? { tripId: trip.id } : undefined,
      );
      syncTripStatus(db, order.deliveryTripId, actorId);
      return { orderId: order.id, status: order.status, notification: trip ? `Back on ${trip.tripNumber}; security checks it before release.` : 'Order staged for dispatch.' };
    }

    for (const line of flagged) {
      // Kept separately: billing's adjustment rebuilds the lines, the dashboard still needs the reasons.
      db.discrepancies.push({
        id: uid('dsc'),
        orderId: order.id,
        itemId: line.itemId,
        batchId: line.batchId,
        godownId: line.godownId,
        reason: line.discrepancyReason!,
        requestedQty: line.requestedQty,
        verifiedQty: line.verifiedQty ?? 0,
        checkerId: actorId,
        at: order.updatedAt,
      });
      const shortfall = round3(line.requestedQty - (line.verifiedQty ?? 0));
      if (shortfall <= 0 || !line.batchId) continue;
      releaseLine(db, line, shortfall);
      const batch = batchById(db, line.batchId);
      if (line.discrepancyReason === 'DAMAGED' || line.discrepancyReason === 'EXPIRED') {
        batch.qtyQuarantinedDamaged = round3(batch.qtyQuarantinedDamaged + shortfall);
      } else if (line.discrepancyReason === 'SHORTAGE') {
        const before = batch.qtyPhysical;
        batch.qtyPhysical = round3(Math.max(0, before - shortfall));
        postShortageDoc(db, actorId, order.id, order.orderNo, batch, before, batch.qtyPhysical);
      }
    }

    order.status = 'DISCREPANCY_FLAGGED';
    order.discrepancyFlaggedAt = order.updatedAt;
    order.discrepancyNote = flagged
      .map((l) => {
        const item = db.items.find((i) => i.id === l.itemId)!;
        return `${item.name}: requested ${l.requestedQty}, found ${l.verifiedQty} sound — ${DISCREPANCY_LABELS[l.discrepancyReason!]}${l.discrepancyNotes ? `. ${l.discrepancyNotes}` : ''}`;
      })
      .join('\n');
    audit(db, actorId, order.id, 'DISCREPANCY_FLAGGED', `${recheck}${order.discrepancyNote}`, trip ? { tripId: trip.id } : undefined);
    syncTripStatus(db, order.deliveryTripId, actorId);
    const agent = db.users.find((u) => u.id === order.billingAgentId);
    return {
      orderId: order.id,
      status: order.status,
      notification: `Alert sent back to billing agent ${agent?.fullName.split(' (')[0] ?? 'Billing'}.`,
    };
  });
}

/** POST /api/inventory/damage-log — Screen I.3. */
export function logDamage(input: unknown, actorId: string) {
  const body = parse(damageLogSchema, input);
  return transact((db) => {
    const batch = batchById(db, body.batchId);
    if (batch.godownId !== body.godownId) throw badRequest('GODOWN_MISMATCH', 'Batch is not stored in the selected godown.');
    const available = availableQty(batch);
    if (body.quantity > available) {
      throw conflict('INSUFFICIENT_STOCK', `Only ${available} unreserved units in batch ${batch.batchNumber} can be quarantined.`);
    }
    // Quarantined stock stays inside qty_physical; the available formula subtracts it.
    // Decrementing qty_physical as well would double-count the loss.
    batch.qtyQuarantinedDamaged = round3(batch.qtyQuarantinedDamaged + body.quantity);
    const log = {
      id: uid('dmg'),
      godownId: body.godownId,
      batchId: batch.id,
      quantity: body.quantity,
      category: body.category,
      remarks: body.remarks?.trim() || null,
      loggedBy: actorId,
      loggedAt: nowIso(),
    };
    db.damageLogs.push(log);
    audit(db, actorId, null, 'DAMAGE_LOGGED', `${body.quantity} quarantined from batch ${batch.batchNumber} (${body.category})`, { batchId: batch.id });
    return { success: true, auditLogId: log.id, quarantinedQty: body.quantity, message: 'Stock quarantined successfully.' };
  });
}

export function listDamageLogs() {
  const db = getDb();
  return [...db.damageLogs]
    .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
    .map((l) => {
      const batch = db.batches.find((b) => b.id === l.batchId);
      if (!batch) throw notFound(`Batch ${l.batchId}`);
      return {
        ...l,
        batch,
        item: db.items.find((i) => i.id === batch.itemId)!,
        godown: db.godowns.find((g) => g.id === l.godownId)!,
        user: db.users.find((u) => u.id === l.loggedBy) ?? null,
      };
    });
}

export function stockOverview() {
  const db = getDb();
  return db.items.map((i) => toItemView(db, i));
}
