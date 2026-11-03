// Godown-to-godown (G2G) stock transfers. Business rule (14 Oct): a delivery challan is used
// only for these transfers, never for customer dispatch; the move also gets an e-Way Bill
// because every vehicle movement does. Stock leaves the sending godown's qty_physical on
// dispatch, is in transit (in no godown) on the road, and lands as the same batch number at
// the receiving godown when its checker confirms receipt.
// Both godowns are treated as one registration while Choice Trade Links issues every document.
import { round2, round3 } from '../lib/calc';
import type { Database, StockTransfer } from '../types';
import { issueEwayBill, vehicleNoFor } from './compliance';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { mintNo } from './numbering';
import { audit } from './orders';
import { parse, receiveTransferSchema, transferSchema } from './schemas';
import { availableQty, batchById } from './stock';
import { assertStockableAt } from './worldMarket';
import { parkVehicle, takeVehicleFrom, yardName } from './yards';

// A vehicle is busy from assignment (C1: loading) until the trip closes.
const ACTIVE_TRIP = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY'];

function findTransfer(db: Database, id: string) {
  const t = db.transfers.find((x) => x.id === id);
  if (!t) throw notFound(`Transfer ${id}`);
  return t;
}

/** POST /api/inventory/transfers — dispatch: challan + e-Way Bill, stock leaves the source godown. */
export function createTransfer(input: unknown, actorId: string) {
  const body = parse(transferSchema, input);
  return transact((db) => {
    if (body.fromGodownId === body.toGodownId) throw badRequest('SAME_GODOWN', 'Pick two different godowns.');
    const from = db.godowns.find((g) => g.id === body.fromGodownId);
    const to = db.godowns.find((g) => g.id === body.toGodownId);
    if (!from || !to) throw notFound('Godown');
    // A1: a transfer stays within one company (both godowns are in this book) and between active godowns.
    if (from.companyId !== to.companyId) throw badRequest('OTHER_COMPANY', 'A transfer stays within one company: sell to the sister company instead.');
    if (from.active === false || to.active === false) throw badRequest('INACTIVE_GODOWN', `${from.active === false ? from.name : to.name} is inactive.`);
    const vehicle = db.vehicles.find((v) => v.id === body.vehicleId);
    if (!vehicle) throw notFound('Vehicle');
    const onTrip = db.trips.find((t) => t.vehicleId === vehicle.id && ACTIVE_TRIP.includes(t.status));
    if (onTrip) throw conflict('VEHICLE_BUSY', `${vehicle.regNumber} is on ${onTrip.tripNumber}.`);
    const moving = db.transfers.find((t) => t.vehicleId === vehicle.id && t.status === 'IN_TRANSIT');
    if (moving) throw conflict('VEHICLE_BUSY', `${vehicle.regNumber} is on transfer ${moving.challanNo} until it is received.`);
    if (new Set(body.lines.map((l) => l.batchId)).size !== body.lines.length) throw badRequest('DUPLICATE_BATCH', 'Each batch can appear only once.');

    const lines = body.lines.map((l) => {
      const batch = batchById(db, l.batchId);
      const item = db.items.find((i) => i.id === batch.itemId)!;
      if (batch.godownId !== from.id) throw badRequest('GODOWN_MISMATCH', `Batch ${batch.batchNumber} is not stored in ${from.name}.`);
      assertStockableAt(item, to); // A2: a World Market-only product has no Main Location item in Tally
      const qty = item.uomPrecision === 0 ? l.qty : round3(l.qty);
      if (item.uomPrecision === 0 && !Number.isInteger(qty)) throw badRequest('WHOLE_UNITS', `${item.name} moves in whole ${item.primaryUom}s.`);
      const available = availableQty(batch);
      if (qty > available) throw conflict('INSUFFICIENT_STOCK', `Only ${available} ${item.primaryUom} of batch ${batch.batchNumber} is free to move.`);
      batch.qtyPhysical = round3(batch.qtyPhysical - qty);
      return { itemId: item.id, batchId: batch.id, qty, value: round2(qty * item.lastPurchaseRate), toBatchId: null };
    });

    const now = nowIso();
    const challanNo = mintNo(db, 'DC');
    const transfer: StockTransfer = {
      id: uid('trf'),
      challanNo,
      fromGodownId: from.id,
      toGodownId: to.id,
      vehicleId: vehicle.id,
      lines,
      totalValue: round2(lines.reduce((s, l) => s + l.value, 0)),
      notes: body.notes?.trim() || null,
      status: 'IN_TRANSIT',
      ewayBill: null,
      createdBy: actorId,
      createdAt: now,
      receivedBy: null,
      receivedAt: null,
      takenFromYardId: body.takenFromYardId,
      recordedYardId: null,
      parkedAtYardId: null,
    };
    // D: the godown person dispatching it says which yard the vehicle was taken from.
    transfer.recordedYardId = takeVehicleFrom(db, vehicle, body.takenFromYardId, actorId, { label: challanNo, refs: { transferId: transfer.id } });
    transfer.ewayBill = issueEwayBill(db, { docType: 'CHL', docNo: challanNo, fromGodownId: from.id, distanceKm: body.distanceKm, vehicleRegNumber: vehicle.regNumber }, new Date(now));
    db.transfers.push(transfer);
    audit(
      db,
      actorId,
      null,
      'TRANSFER_DISPATCHED',
      `${challanNo}: ${lines.length} batch(es) ${from.name} → ${to.name} on ${vehicleNoFor(vehicle.regNumber)}; EWB ${transfer.ewayBill.ewbNo} (DEMO); taken from ${yardName(db, body.takenFromYardId)}`,
      { transferId: transfer.id, batchId: lines[0].batchId },
    );
    return toTransferView(db, transfer);
  });
}

/** POST /api/inventory/transfers/:id/receive — the receiving godown confirms; stock lands there. D: and says where the vehicle is parked. */
export function receiveTransfer(id: string, input: unknown, actorId: string) {
  const { parkedAtYardId } = parse(receiveTransferSchema, input);
  return transact((db) => {
    const t = findTransfer(db, id);
    if (t.status !== 'IN_TRANSIT') throw conflict('INVALID_STATE', `${t.challanNo} was already received.`);
    const yard = parkVehicle(db, db.vehicles.find((v) => v.id === t.vehicleId)!, parkedAtYardId);
    t.parkedAtYardId = yard.id;
    for (const line of t.lines) {
      const src = batchById(db, line.batchId);
      let dest = db.batches.find((b) => b.itemId === line.itemId && b.godownId === t.toGodownId && b.batchNumber === src.batchNumber);
      if (!dest) {
        dest = { id: uid('batch'), itemId: line.itemId, godownId: t.toGodownId, batchNumber: src.batchNumber, expiryDate: src.expiryDate, qtyPhysical: 0, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0 };
        db.batches.push(dest);
      }
      dest.qtyPhysical = round3(dest.qtyPhysical + line.qty);
      line.toBatchId = dest.id;
    }
    t.status = 'RECEIVED';
    t.receivedBy = actorId;
    t.receivedAt = nowIso();
    const to = db.godowns.find((g) => g.id === t.toGodownId)!;
    audit(db, actorId, null, 'TRANSFER_RECEIVED', `${t.challanNo}: ${t.lines.length} batch(es) received at ${to.name}; vehicle parked at ${yard.name}`, { transferId: t.id, batchId: t.lines[0].toBatchId ?? undefined });
    return toTransferView(db, t);
  });
}

export function toTransferView(db: Database, t: StockTransfer) {
  const godown = (id: string) => db.godowns.find((g) => g.id === id)!;
  const user = (id: string | null) => (id ? db.users.find((u) => u.id === id) ?? null : null);
  return {
    ...t,
    from: godown(t.fromGodownId),
    to: godown(t.toGodownId),
    vehicle: db.vehicles.find((v) => v.id === t.vehicleId)!,
    company: db.companies.find((c) => c.code === (db.settings.invoicingCompanyCode ?? 'CTL')) ?? db.companies[0],
    createdByUser: user(t.createdBy),
    receivedByUser: user(t.receivedBy),
    takenFromYard: t.takenFromYardId ? yardName(db, t.takenFromYardId) : null,
    parkedAtYard: t.parkedAtYardId ? yardName(db, t.parkedAtYardId) : null,
    lines: t.lines.map((l) => {
      const batch = db.batches.find((b) => b.id === l.batchId)!;
      return { ...l, item: db.items.find((i) => i.id === l.itemId)!, batch };
    }),
  };
}
export type TransferView = ReturnType<typeof toTransferView>;

export function listTransfers() {
  const db = getDb() as Database;
  return [...db.transfers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => toTransferView(db, t));
}
