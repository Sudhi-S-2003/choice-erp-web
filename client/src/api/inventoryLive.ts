// The godown desk's calls in one module, loaded the first time a desk needs one (store/outbox.ts for the writes,
// hooks/useApi.ts for the reads).
//
// `liveOutboxOps` are the phone outbox's calls: each takes `{ requestKey }` and then the arguments the screen queued,
// in the order they are stored on the outbox item (keep that order: items already waiting in a browser replay with it).
// `requestKey` is the outbox item's id when the change waited (so a replay after a lost reply sends the same key and the
// API returns the first result), or a fresh key when it ran at once.
import { ApiError } from './errors';
import { recheckOrder } from './orders';
import { completeTrip, deliverOrder, flagLoadLine, getRunSheet, getTrip, markLoaded, signOffLoad, startTrip, type DeliverBody } from './logistics';
import { inspectGrn, type InspectBody } from './procurement';
import { createStockDoc, createTransfer, type CreateTransferBody, inspectReturn, type InspectReturnBody, logDamage, type LogDamageBody, type RaiseStockDocBody, receiveTransfer, countParts, saveCountLines, submitCount, type CountPart, type VerifyBody, verifyPick } from './inventory';

export interface LiveCallContext {
  requestKey: string;
}

/** The verify form as the screen fills it: one result per line, whose `orderItemId` is the pick lineId. */
export interface VerifyForm {
  verificationResults: {
    orderItemId: string;
    verifiedQty: number;
    isDiscrepancy: boolean;
    reason?: VerifyBody['verificationResults'][number]['reason'];
    /** WRONG_BATCH: the batch the godown really picked (S3 A7). */
    pickedBatchId?: string;
    notes?: string;
    scannedBarcode?: string;
  }[];
}

/**
 * The pick as the service takes it: the reason and notes only on a flagged line, and the picked batch only with WRONG_BATCH
 * (the service refuses a picked batch for any other reason, and WRONG_BATCH without one).
 */
export const verifyBody = (body: VerifyForm): VerifyBody => ({
  verificationResults: body.verificationResults.map((r) => ({
    lineId: r.orderItemId,
    verifiedQty: r.verifiedQty,
    isDiscrepancy: r.isDiscrepancy,
    ...(r.isDiscrepancy && r.reason ? { reason: r.reason } : {}),
    ...(r.isDiscrepancy && r.reason === 'WRONG_BATCH' && r.pickedBatchId ? { pickedBatchId: r.pickedBatchId } : {}),
    ...(r.isDiscrepancy && r.notes?.trim() ? { notes: r.notes.trim() } : {}),
    ...(r.scannedBarcode ? { scannedBarcode: r.scannedBarcode } : {}),
  })),
});

/** The inspection form as the godown screen fills it: every receiving note line. */
interface InspectForm {
  lines: { grnLineId: string; receivedQty: number; batchNumber?: string; expiryDate?: string; condition: InspectBody['lines'][number]['condition']; acceptedQty: number; reason?: InspectBody['lines'][number]['reason']; note?: string }[];
}

/** The inspection as the service takes it: batch and expiry only when something was received, no blank text. */
export const inspectBody = (body: InspectForm): InspectBody => ({
  lines: body.lines.map((l) => ({
    grnLineId: l.grnLineId,
    receivedQty: l.receivedQty,
    acceptedQty: l.acceptedQty,
    condition: l.condition,
    ...(l.receivedQty > 0 && l.batchNumber?.trim() ? { batchNumber: l.batchNumber.trim().toUpperCase() } : {}),
    ...(l.receivedQty > 0 && l.expiryDate ? { expiryDate: l.expiryDate } : {}),
    ...(l.reason ? { reason: l.reason } : {}),
    ...(l.note?.trim() ? { note: l.note.trim() } : {}),
  })),
});

/** A replayed item whose first try landed (the reply was lost): an outbox item's key starts `obx-`. */
const isReplay = (ctx: LiveCallContext) => ctx.requestKey.startsWith('obx-');

/** A replay refused because the first try already moved the trip: re-read it and accept it when it is where it should be. */
async function landed(e: unknown, ctx: LiveCallContext, tripId: string, done: readonly string[]) {
  if (!isReplay(ctx) || !(e instanceof ApiError) || e.code !== 'TRIP_INVALID_STATE') return false;
  const now = await (done.includes('LOAD_CHECKED') ? getTrip(tripId) : getRunSheet(tripId)).catch(() => null);
  return !!now && done.includes(now.status);
}

/** The delivery form as the driver's screen fills it (domain/schemas.ts deliverSchema): already the service's fields. */
interface DeliverForm {
  podPhotoUrl: string;
  receiverName: string;
  notes?: string;
  geo?: string;
  collection?: { mode: 'CASH' | 'UPI' | 'CHEQUE'; amount: number; reference?: string | null; bankName?: string; chequeDate?: string; photoUrl?: string }[];
}

/** The delivery as the service takes it, keyed so a replay after a lost reply returns the first delivery. */
export const deliverBody = (b: DeliverForm, sourceRequestId: string): DeliverBody => ({
  podPhotoUrl: b.podPhotoUrl,
  receiverName: b.receiverName.trim(),
  ...(b.notes?.trim() ? { notes: b.notes.trim() } : {}),
  ...(b.geo?.trim() ? { geo: b.geo.trim() } : {}),
  collection: (b.collection ?? []).map((c) => ({
    mode: c.mode,
    amount: c.amount,
    ...(c.reference?.trim() ? { reference: c.reference.trim() } : {}),
    ...(c.mode === 'CHEQUE' && c.bankName?.trim() ? { bankName: c.bankName.trim() } : {}),
    ...(c.mode === 'CHEQUE' && c.chequeDate ? { chequeDate: c.chequeDate } : {}),
    ...(c.mode === 'CHEQUE' && c.photoUrl ? { photoUrl: c.photoUrl } : {}),
  })),
  sourceRequestId,
});

export const liveOutboxOps = {
  // ---- the security gate (dispatch:gate_check by name)
  markLoaded: (_ctx: LiveCallContext, orderId: string, lineIds: string[], loaded: boolean, _actorId: string) => markLoaded(orderId, lineIds, loaded),
  flagLoadLine: (_ctx: LiveCallContext, orderId: string, body: unknown, _actorId: string) => {
    const f = body as { lineId: string; issue: 'SHORT' | 'MISSING' | 'DAMAGED'; foundQty?: number; reason: string };
    return flagLoadLine(orderId, { lineId: f.lineId, issue: f.issue, ...(f.issue === 'SHORT' && f.foundQty != null ? { foundQty: f.foundQty } : {}), reason: f.reason.trim() });
  },
  signOffLoad: async (ctx: LiveCallContext, tripId: string, _actorId: string) => {
    try {
      return await signOffLoad(tripId);
    } catch (e) {
      if (await landed(e, ctx, tripId, ['LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY', 'TRIP_CLOSED'])) return null;
      throw e;
    }
  },
  // ---- the driver (the trip's own driver only)
  startTrip: async (ctx: LiveCallContext, tripId: string, startOdometer: number, takenFromYardId: string, _driverId: string) => {
    try {
      return await startTrip(tripId, startOdometer, takenFromYardId);
    } catch (e) {
      if (await landed(e, ctx, tripId, ['OUT_FOR_DELIVERY', 'TRIP_CLOSED'])) return null;
      throw e;
    }
  },
  // Idempotent: the outbox item's id is the key, so a replay returns the first delivery
  deliverOrder: (ctx: LiveCallContext, orderId: string, body: unknown, _driverId: string) => deliverOrder(orderId, deliverBody(body as DeliverForm, ctx.requestKey)),
  completeTrip: async (ctx: LiveCallContext, tripId: string, endOdometer: number, parkedAtYardId: string, _driverId: string) => {
    try {
      return await completeTrip(tripId, endOdometer, parkedAtYardId);
    } catch (e) {
      if (await landed(e, ctx, tripId, ['TRIP_CLOSED'])) return null;
      throw e;
    }
  },
  // ---- the godown
  // Not idempotent: a replay after a lost reply is refused as already inspected, which is what the first try did (only
  // the assignee can inspect a note, so nobody else did it).
  inspectGrn: async (ctx: LiveCallContext, grnId: string, body: unknown, _actorId: string) => {
    try {
      return await inspectGrn(grnId, inspectBody(body as InspectForm));
    } catch (e) {
      if (isReplay(ctx) && e instanceof ApiError && e.code === 'GRN_ALREADY_INSPECTED') return null;
      throw e;
    }
  },
  verifyOrder: (_ctx: LiveCallContext, orderId: string, body: unknown, _actorId: string) => verifyPick(orderId, verifyBody(body as VerifyForm)),
  requestRecheck: (_ctx: LiveCallContext, orderId: string, reason: string, _actorId: string) => recheckOrder(orderId, reason),
  inspectReturn: (ctx: LiveCallContext, returnId: string, body: unknown, _actorId: string) => inspectReturn(returnId, body as InspectReturnBody, ctx.requestKey),
  raiseStockDoc: (ctx: LiveCallContext, body: unknown, _actorId: string) => createStockDoc(body as RaiseStockDocBody, ctx.requestKey),
  // A part of the sheet as it was counted, under the part's own key: a replay changes nothing
  saveCountLines: (_ctx: LiveCallContext, countId: string, part: CountPart, _actorId: string) => saveCountLines(countId, part),
  // The sheet is saved in parts before; the submit carries no lines. An item queued by an older version of the app carries
  // the whole sheet instead ({ lines }): its lines are saved first, in parts under the item's key, then it is submitted
  submitCount: async (ctx: LiveCallContext, countId: string, body: { lines: { lineId: string; countedQty: number }[] } | null, _actorId: string) => {
    for (const part of countParts((body?.lines ?? []).map((l) => ({ batchId: l.lineId, countedQty: l.countedQty })), ctx.requestKey)) await saveCountLines(countId, part);
    return submitCount(countId);
  },
  logDamage: (ctx: LiveCallContext, body: unknown, _actorId: string) => logDamage(body as LogDamageBody, ctx.requestKey),
  createTransfer: (ctx: LiveCallContext, body: unknown, _actorId: string) => createTransfer(body as CreateTransferBody, ctx.requestKey),
  receiveTransfer: (_ctx: LiveCallContext, transferId: string, parkedAtYardId: string, _actorId: string) => receiveTransfer(transferId, parkedAtYardId),
};


// The reads the godown hooks need
export {
  getCount,
  getCountsDue,
  getDispatchFleet,
  getPickCard,
  countPickingQueue,
  listPickingQueue,
  getReturn,
  getTransfer,
  getTransferVehicles,
  listDamage,
  listItemBatches,
  listEstimatedBatches,
  listReturns,
  listStockDocs,
  listTransfers,
  listParkingYards,
  startCount,
} from './inventory';
