// Counter closing & driver cash handover (blueprint Module H).
//   Expected cash = opening float + counter cash receipts + driver cash handed over − cash expenses
//   Physical cash = Σ(count × denomination);  Variance = Physical − Expected (logged to the audit trail)
// Driver cheques (C1) are never cash: they show on the handover card for the receiver to check.
import { round2 } from '../lib/calc';
import type { CounterClosing, Database, Receipt } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit, inr, localDate } from './orders';
import { counterClosingSchema, handoverSchema, parse } from './schemas';
import { toTripView, tripCash, tripCheques } from './views';

/** Notes and coins counted at closing, ₹500 down to ₹1. */
export const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

/** The single billing counter in the MVP (blueprint counter_closings.counter_id). */
export const COUNTER_ID = 'COUNTER-01';

export function countCash(denominations: Record<string, number>) {
  return round2(Object.entries(denominations).reduce((s, [face, n]) => s + Number(face) * n, 0));
}

/** Physical cash and its variance against what the books expect (+ excess, − shortage). */
export function cashVariance(denominations: Record<string, number>, expected: number) {
  const counted = countCash(denominations);
  return { counted, variance: round2(counted - expected) };
}

export const cashIn = (r: Receipt) => round2(r.components.filter((c) => c.mode === 'CASH').reduce((s, c) => s + c.amount, 0));
const onDay = (iso: string, date: string) => localDate(new Date(iso)) === date;

/** Cash movements the drawer should reflect for one business day. */
function dayFigures(db: Database, date: string) {
  const previous = db.counterClosings.filter((c) => c.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
  const receipts = db.receipts.filter((r) => r.context !== 'DELIVERY' && onDay(r.createdAt, date) && cashIn(r) > 0);
  const handovers = db.cashHandovers.filter((h) => onDay(h.at, date));
  const sum = (rs: Receipt[]) => round2(rs.reduce((s, r) => s + cashIn(r), 0));
  return {
    openingFloat: previous ? previous.carryForward : db.settings.counterOpeningFloat,
    floatFrom: previous ? previous.date : null,
    cashSales: sum(receipts.filter((r) => r.context === 'COUNTER')),
    cashCollections: sum(receipts.filter((r) => r.context === 'COLLECTION')),
    driverCash: round2(handovers.reduce((s, h) => s + h.amount, 0)),
    receipts,
    handovers,
  };
}

export function expectedCash(f: { openingFloat: number; cashSales: number; cashCollections: number; driverCash: number }, expenses: number) {
  return round2(f.openingFloat + f.cashSales + f.cashCollections + f.driverCash - expenses);
}

/** GET /api/counter/day — figures for the closing screen, handovers pending and past closings. */
export function counterDay(date = localDate()) {
  const db = getDb();
  const f = dayFigures(db, date);
  const holding = db.trips.filter(
    (t) => (t.status === 'OUT_FOR_DELIVERY' || t.status === 'TRIP_CLOSED') && !db.cashHandovers.some((h) => h.tripId === t.id) && (tripCash(db, t.id) > 0 || tripCheques(db, t.id).length > 0),
  );
  return {
    date,
    counterId: COUNTER_ID,
    ...f,
    receipts: f.receipts.map((r) => ({ ...r, cash: cashIn(r), customer: db.customers.find((c) => c.id === r.customerId)!, invoiceNo: db.orders.find((o) => o.id === r.orderId)?.invoiceNo ?? null })),
    handovers: f.handovers.map((h) => ({ ...h, trip: db.trips.find((t) => t.id === h.tripId)!, driver: db.users.find((u) => u.id === h.driverId)! })),
    /** Closed trips whose cash (and cheques) can be received now. */
    pendingHandovers: holding.filter((t) => t.status === 'TRIP_CLOSED').map((t) => toTripView(db, t)),
    /** Trips still on the road with cash already collected. */
    onRoad: holding.filter((t) => t.status === 'OUT_FOR_DELIVERY').map((t) => toTripView(db, t)),
    /** Standard float the drawer keeps back; the rest of the count goes to the MD. */
    standardFloat: db.settings.counterOpeningFloat,
    closing: db.counterClosings.find((c) => c.date === date) ?? null,
    history: [...db.counterClosings].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14),
  };
}

/** POST /api/counter/handovers — the counter receives a driver's cash after the trip closes. */
export function receiveHandover(input: unknown, actorId: string) {
  const body = parse(handoverSchema, input);
  return transact((db) => {
    const trip = db.trips.find((t) => t.id === body.tripId);
    if (!trip) throw notFound(`Trip ${body.tripId}`);
    if (trip.status !== 'TRIP_CLOSED') throw conflict('TRIP_OPEN', `${trip.tripNumber} is still on the road; close the trip first.`);
    if (db.cashHandovers.some((h) => h.tripId === trip.id)) throw conflict('ALREADY_HANDED_OVER', `Cash for ${trip.tripNumber} was already received.`);
    if (db.counterClosings.some((c) => c.date === localDate())) throw conflict('COUNTER_CLOSED', "Today's counter is already closed; receive this cash in tomorrow's drawer.");
    const expected = tripCash(db, trip.id);
    const cheques = tripCheques(db, trip.id);
    if (expected <= 0 && cheques.length === 0) throw badRequest('NO_CASH', `No cash or cheques were collected on ${trip.tripNumber}.`);
    const amount = round2(body.amount);
    const diff = round2(amount - expected);
    const note = body.note?.trim() || null;
    if (diff !== 0 && !note) throw badRequest('NOTE_REQUIRED', `${inr(amount)} differs from the ${inr(expected)} collected; add a note explaining the difference.`);
    const driver = db.users.find((u) => u.id === trip.driverId)!;
    const handover = { id: uid('hnd'), tripId: trip.id, driverId: driver.id, expected, amount, note, receivedBy: actorId, at: nowIso() };
    db.cashHandovers.push(handover);
    audit(
      db,
      actorId,
      null,
      'CASH_HANDOVER',
      `${driver.fullName.split(' (')[0]} handed over ${inr(amount)} for ${trip.tripNumber}${diff !== 0 ? ` — ${diff < 0 ? 'short' : 'excess'} ${inr(Math.abs(diff))}: ${note}` : ''}${
        cheques.length ? `; ${cheques.length} cheque(s) ${cheques.map((c) => `${c.number} ${inr(c.amount)}`).join(', ')} checked (not cash)` : ''
      }`,
      { tripId: trip.id },
    );
    return handover;
  });
}

/** POST /api/counter/close — one closing per business day; a variance needs an explanation. */
export function closeCounter(input: unknown, actorId: string) {
  const body = parse(counterClosingSchema, input);
  return transact((db) => {
    const today = localDate();
    const date = body.date ?? today;
    if (date > today) throw badRequest('FUTURE_DATE', 'Cannot close a day that has not happened yet.');
    if (db.counterClosings.some((c) => c.date === date)) throw conflict('ALREADY_CLOSED', `The counter for ${date} is already closed.`);
    const unknown = Object.keys(body.denominations).filter((k) => !DENOMINATIONS.includes(Number(k) as (typeof DENOMINATIONS)[number]));
    if (unknown.length) throw badRequest('DENOMINATION', `Unknown denomination ₹${unknown[0]}.`);

    const f = dayFigures(db, date);
    const expenses = body.expenses.map((e) => ({ note: e.note.trim(), amount: round2(e.amount) }));
    const expected = expectedCash(f, expenses.reduce((s, e) => s + e.amount, 0));
    const { counted, variance } = cashVariance(body.denominations, expected);
    const notes = body.notes?.trim() || null;
    if (variance !== 0 && !notes) throw badRequest('NOTE_REQUIRED', `Cash is ${variance < 0 ? 'short' : 'in excess'} by ${inr(Math.abs(variance))}; add a closing note before submitting.`);
    const handed = round2(body.cashHandedToMd);
    if (handed > counted) throw badRequest('HANDOVER_TOO_HIGH', `Cannot hand over ${inr(handed)}; only ${inr(counted)} was counted.`);

    const closing: CounterClosing = {
      id: uid('cls'),
      date,
      counterId: COUNTER_ID,
      closedBy: actorId,
      closedAt: nowIso(),
      openingFloat: f.openingFloat,
      cashSales: f.cashSales,
      cashCollections: f.cashCollections,
      driverCash: f.driverCash,
      expenses,
      expectedCash: expected,
      denominations: Object.fromEntries(Object.entries(body.denominations).filter(([, n]) => n > 0)),
      countedCash: counted,
      variance,
      cashHandedToMd: handed,
      carryForward: round2(counted - handed),
      notes,
    };
    db.counterClosings.push(closing);
    audit(db, actorId, null, 'COUNTER_CLOSED', `${date}: expected ${inr(expected)}, counted ${inr(counted)}; ${inr(handed)} handed to MD, ${inr(closing.carryForward)} float carried forward`, { closingId: closing.id });
    if (variance !== 0) audit(db, actorId, null, 'CASH_VARIANCE', `${variance < 0 ? 'Shortage' : 'Excess'} of ${inr(Math.abs(variance))} at ${COUNTER_ID} on ${date} — ${notes}`, { closingId: closing.id });
    return closing;
  });
}
