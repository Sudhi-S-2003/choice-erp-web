// C2 point 16: responsibility handover. Each stage has one light "responsible person" field:
//   ORDER_BILLING  order.billingOwnerId (null = the clerk who raised it)   billing stages     needs BILLING
//   PICK           order.pickerId (claimed by a godown person)             pick / recheck     needs INVENTORY
//   LOAD_CHECK     trip.securityId (claimed by security)                   loading            needs SECURITY
//   TRIP           trip.driverId                                           before trip start  needs DRIVER
// The responsible person asks a named colleague (with a reason); the receiver accepts or declines on
// their own screen, and until then the original person stays responsible. The supervisor can force a
// pending request. The MD can neither send nor receive. Everything is audited.
import type { Database, DutyKind, HandoverRequest, OrderStatus, UserRole } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { ACTIVE_TRIP } from './dispatch';
import { audit, findOrder, findTrip } from './orders';
import type { Permission } from '../auth/permissions.generated';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { everyRoleCan, heldByName, requireByName, requirePermission, ROLE_LABEL } from './roles';
import { handoverDecisionSchema, handoverRequestSchema, parse } from './schemas';

/** The role each stage's messages name (a label only). */
export const DUTY_ROLE: Record<DutyKind, UserRole> = { ORDER_BILLING: 'BILLING', PICK: 'INVENTORY', LOAD_CHECK: 'SECURITY', TRIP: 'DRIVER' };
/** The permission that does each stage's work, held by name (the supervisor's wildcard does not count): the backend's DUTY_PERMISSION. */
export const DUTY_BY_NAME: Record<DutyKind, readonly Permission[]> = {
  ORDER_BILLING: DEMO_BY_NAME.billingWork,
  PICK: DEMO_BY_NAME.pickWork,
  LOAD_CHECK: DEMO_BY_NAME.gateCheck,
  TRIP: DEMO_BY_NAME.driverWork,
};
export const DUTY_LABEL: Record<DutyKind, string> = { ORDER_BILLING: 'Billing', PICK: 'Pick / recheck', LOAD_CHECK: 'Load check', TRIP: 'Trip (driver)' };

/** Statuses where an order is with billing. */
export const BILLING_STAGES: OrderStatus[] = ['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'DISCREPANCY_FLAGGED', 'VERIFIED'];
export const PICK_STAGES: OrderStatus[] = ['PENDING_INVENTORY', 'RECHECK'];
/** A trip's driver can change only before the trip starts. */
const BEFORE_START = ['LOADING', 'LOAD_CHECKED', 'STAGED'];

const name = (db: Database, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : 'nobody');

interface DutyRef {
  kind: DutyKind;
  orderId?: string | null;
  tripId?: string | null;
}

/** The duty's current holder (null = unclaimed) and its document number; throws when it is not at that stage. */
export function dutyHolder(db: Database, ref: DutyRef): { holder: string | null; doc: string; orderId: string | null; tripId: string | null } {
  if (ref.kind === 'ORDER_BILLING' || ref.kind === 'PICK') {
    const order = findOrder(db, ref.orderId ?? '');
    if (ref.kind === 'ORDER_BILLING') {
      if (!BILLING_STAGES.includes(order.status)) throw conflict('WRONG_STAGE', `${order.orderNo} is not with billing (it is ${order.status.toLowerCase().replace(/_/g, ' ')}).`);
      return { holder: order.billingOwnerId ?? order.billingAgentId, doc: order.orderNo, orderId: order.id, tripId: order.deliveryTripId };
    }
    if (!PICK_STAGES.includes(order.status)) throw conflict('WRONG_STAGE', `${order.orderNo} is not with the godown for a pick or recheck.`);
    return { holder: order.pickerId, doc: order.orderNo, orderId: order.id, tripId: order.deliveryTripId };
  }
  const trip = findTrip(db, ref.tripId ?? '');
  if (ref.kind === 'LOAD_CHECK') {
    if (trip.status !== 'LOADING') throw conflict('WRONG_STAGE', `${trip.tripNumber} is not waiting for the load check.`);
    return { holder: trip.securityId, doc: trip.tripNumber, orderId: null, tripId: trip.id };
  }
  if (!BEFORE_START.includes(trip.status)) throw conflict('TRIP_STARTED', `${trip.tripNumber} has already started; its driver can no longer change.`);
  return { holder: trip.driverId, doc: trip.tripNumber, orderId: null, tripId: trip.id };
}

/** Rules every request, acceptance and force re-checks: not the MD, the receiver holds the stage's role, a driver is free. */
function assertReceiver(db: Database, req: Pick<HandoverRequest, 'kind' | 'toUserId' | 'tripId'>) {
  const to = db.users.find((u) => u.id === req.toUserId);
  if (!to) throw notFound(`User ${req.toUserId}`);
  // Nobody holding a role without handovers (the MD's) takes one over, and the receiver's role names the stage's own
  // permission itself (the supervisor's wildcard does not count)
  if (!everyRoleCan(to, DEMO_ACCESS.handoverDuties)) throw forbidden('The MD neither hands over nor takes over duties.');
  const role = DUTY_ROLE[req.kind];
  if (!heldByName(to, DUTY_BY_NAME[req.kind])) throw badRequest('ROLE_REQUIRED', `${name(db, to.id)} does not hold the ${ROLE_LABEL[role]} role needed for the ${DUTY_LABEL[req.kind].toLowerCase()}.`);
  if (req.kind === 'TRIP') {
    const busy = db.trips.find((t) => t.driverId === to.id && t.id !== req.tripId && ACTIVE_TRIP.includes(t.status));
    if (busy) throw conflict('DRIVER_BUSY', `${name(db, to.id)} is busy on ${busy.tripNumber}.`);
  }
  return to;
}

/** POST /api/claims — a godown person claims a pick or recheck; security claims a load check. */
export function claimDuty(kind: 'PICK' | 'LOAD_CHECK', id: string, actorId: string) {
  return transact((db) => {
    requireByName(db, actorId, DUTY_BY_NAME[kind], kind === 'PICK' ? 'Only the godown claims a pick.' : 'Only security claims a load check.');
    const { holder, doc, orderId, tripId } = dutyHolder(db, kind === 'PICK' ? { kind, orderId: id } : { kind, tripId: id });
    if (holder === actorId) return { holder };
    if (holder) throw conflict('CLAIMED', `${name(db, holder)} has claimed ${doc}; ask them to hand it over.`);
    if (kind === 'PICK') findOrder(db, id).pickerId = actorId;
    else findTrip(db, id).securityId = actorId;
    audit(db, actorId, orderId, kind === 'PICK' ? 'PICK_CLAIMED' : 'LOAD_CHECK_CLAIMED', `${name(db, actorId)} took ${kind === 'PICK' ? 'the pick for' : 'the load check of'} ${doc}`, tripId ? { tripId } : undefined);
    return { holder: actorId };
  });
}

/** Refuses an action on a claimed pick or load check by anyone but the person who claimed it. */
export function assertClaim(db: Database, holder: string | null, actorId: string, doc: string) {
  if (holder && holder !== actorId) throw conflict('CLAIMED', `${name(db, holder)} is responsible for ${doc}; ask them to hand it over.`);
}

const describe = (db: Database, req: HandoverRequest, doc: string) => `${DUTY_LABEL[req.kind]} of ${doc}: ${name(db, req.fromUserId)} → ${name(db, req.toUserId)}`;

/** POST /api/handovers — the responsible person asks a named colleague to take over, with a reason. */
export function requestHandover(input: unknown, actorId: string) {
  const body = parse(handoverRequestSchema, input);
  return transact((db) => {
    const actor = db.users.find((u) => u.id === actorId);
    if (!actor) throw notFound(`User ${actorId}`);
    if (!everyRoleCan(actor, DEMO_ACCESS.handoverDuties)) throw forbidden('The MD neither hands over nor takes over duties.');
    const { holder, doc, orderId, tripId } = dutyHolder(db, body);
    if (!holder) throw conflict('UNCLAIMED', `Nobody has claimed ${doc} yet; claim it first.`);
    if (holder !== actorId) throw forbidden(`Only ${name(db, holder)}, who is responsible for ${doc}, can hand it over.`);
    if (body.toUserId === actorId) throw badRequest('SAME_PERSON', 'Choose a colleague to hand over to.');
    const ref = { kind: body.kind, orderId: body.kind === 'ORDER_BILLING' || body.kind === 'PICK' ? orderId : null, tripId: body.kind === 'LOAD_CHECK' || body.kind === 'TRIP' ? tripId : null };
    assertReceiver(db, { ...ref, toUserId: body.toUserId });
    if (db.handoverRequests.some((r) => r.status === 'PENDING' && r.kind === ref.kind && r.orderId === ref.orderId && r.tripId === ref.tripId)) {
      throw conflict('ALREADY_PENDING', `A handover of ${doc} is already waiting for an answer.`);
    }
    const req: HandoverRequest = {
      id: uid('hov'),
      ...ref,
      fromUserId: actorId,
      toUserId: body.toUserId,
      reason: body.reason.trim(),
      status: 'PENDING',
      requestedAt: nowIso(),
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
    };
    db.handoverRequests.push(req);
    audit(db, actorId, ref.orderId, 'HANDOVER_REQUESTED', `${describe(db, req, doc)} — ${req.reason}`, tripId ? { tripId } : undefined);
    return req;
  });
}

function findRequest(db: Database, id: string) {
  const req = db.handoverRequests.find((r) => r.id === id);
  if (!req) throw notFound(`Handover ${id}`);
  if (req.status !== 'PENDING') throw conflict('NOT_PENDING', `This handover was already ${req.status.toLowerCase()}.`);
  return req;
}

/** Moves the duty to the receiver, after re-checking every rule (the stage may have moved on since the request). */
function apply(db: Database, req: HandoverRequest, actorId: string, status: 'ACCEPTED' | 'FORCED', note: string | null) {
  const { holder, doc, tripId } = dutyHolder(db, req);
  if (holder !== req.fromUserId) throw conflict('STALE', `${name(db, req.fromUserId)} is no longer responsible for ${doc}; decline this handover.`);
  assertReceiver(db, req);
  if (req.kind === 'ORDER_BILLING') findOrder(db, req.orderId!).billingOwnerId = req.toUserId;
  else if (req.kind === 'PICK') findOrder(db, req.orderId!).pickerId = req.toUserId;
  else if (req.kind === 'LOAD_CHECK') findTrip(db, req.tripId!).securityId = req.toUserId;
  else {
    const trip = findTrip(db, req.tripId!);
    trip.driverId = req.toUserId;
    trip.updatedAt = nowIso();
  }
  req.status = status;
  req.decidedBy = actorId;
  req.decidedAt = nowIso();
  req.decisionNote = note;
  audit(
    db,
    actorId,
    req.orderId,
    status === 'FORCED' ? 'HANDOVER_FORCED' : 'HANDOVER_ACCEPTED',
    `${describe(db, req, doc)}${status === 'FORCED' ? ` — forced by ${name(db, actorId)}${note ? `: ${note}` : ''}` : ''}; ${name(db, req.toUserId)} is now responsible`,
    tripId ? { tripId } : undefined,
  );
  return req;
}

/** POST /api/handovers/:id/accept — only the named receiver. */
export function acceptHandover(id: string, actorId: string) {
  return transact((db) => {
    const req = findRequest(db, id);
    if (req.toUserId !== actorId) throw forbidden(`Only ${name(db, req.toUserId)} can accept this handover.`);
    return apply(db, req, actorId, 'ACCEPTED', null);
  });
}

/** POST /api/handovers/:id/decline — the receiver says no; the original person stays responsible. */
export function declineHandover(id: string, input: unknown, actorId: string) {
  const { note } = parse(handoverDecisionSchema, input);
  return transact((db) => {
    const req = findRequest(db, id);
    if (req.toUserId !== actorId) throw forbidden(`Only ${name(db, req.toUserId)} can decline this handover.`);
    req.status = 'DECLINED';
    req.decidedBy = actorId;
    req.decidedAt = nowIso();
    req.decisionNote = note?.trim() || null;
    const doc = req.orderId ? findOrder(db, req.orderId).orderNo : findTrip(db, req.tripId!).tripNumber;
    audit(db, actorId, req.orderId, 'HANDOVER_DECLINED', `${describe(db, req, doc)} declined${req.decisionNote ? `: ${req.decisionNote}` : ''}; ${name(db, req.fromUserId)} stays responsible`, req.tripId ? { tripId: req.tripId } : undefined);
    return req;
  });
}

/** POST /api/handovers/:id/force — the supervisor applies a pending handover without waiting for the receiver. */
export function forceHandover(id: string, input: unknown, actorId: string) {
  const { note } = parse(handoverDecisionSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.handoverForce, 'Only the supervisor can force a handover.');
    return apply(db, findRequest(db, id), actorId, 'FORCED', note?.trim() || null);
  });
}

export interface HandoverView extends HandoverRequest {
  doc: string;
  from: string;
  to: string;
  label: string;
}

const toView = (db: Database, r: HandoverRequest): HandoverView => ({
  ...r,
  doc: r.orderId ? db.orders.find((o) => o.id === r.orderId)?.orderNo ?? '' : db.trips.find((t) => t.id === r.tripId)?.tripNumber ?? '',
  from: name(db, r.fromUserId),
  to: name(db, r.toUserId),
  label: DUTY_LABEL[r.kind],
});

/** GET /api/handovers — newest first (the supervisor's list). */
export function listHandovers() {
  const db = getDb() as Database;
  return [...db.handoverRequests].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)).map((r) => toView(db, r));
}

/** GET /api/handovers/mine — pending requests to and from one person. */
export function myHandovers(userId: string) {
  const db = getDb() as Database;
  const pending = db.handoverRequests.filter((r) => r.status === 'PENDING');
  return {
    incoming: pending.filter((r) => r.toUserId === userId).map((r) => toView(db, r)),
    outgoing: pending.filter((r) => r.fromUserId === userId).map((r) => toView(db, r)),
  };
}

/** Colleagues who could take a duty over (the stage's role, not the MD, not the sender). */
export function eligibleReceivers(db: Readonly<Database>, kind: DutyKind, fromUserId: string) {
  return db.users.filter((u) => u.id !== fromUserId && heldByName(u, DUTY_BY_NAME[kind]) && everyRoleCan(u, DEMO_ACCESS.handoverDuties));
}
