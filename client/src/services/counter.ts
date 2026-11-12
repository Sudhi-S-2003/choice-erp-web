// Counter closing & driver cash handover (blueprint Module H).
//   C2: the change float (settings.changeFloat, ₹4,000) is kept out of the books. It is counted by
//   denomination when the counter opens and set aside by denomination when it closes; it never
//   enters expected cash, variance, reports or the dashboard.
//   Expected cash = counter cash sales + old-bill collection cash + driver cash billing received − supplier cash (E)
//   Counted cash  = Σ(count × denomination) of everything except the float;  Variance = Counted − Expected
//   To office cash = counted cash (the float stays in the drawer for tomorrow). A4: it moves into the office cash book;
//   the MD takes cash from there by voucher, and petty cash draws on the book, not on the drawer.
// Driver cash (C2 point 10): each trip has a collector, billing (the counter) by default. A collector
// who is not billing receives the cash from the driver, holds it (custody), and hands it to billing,
// who confirms receipt. Only then does it count in the counter closing. Cheques (C1) travel with the
// cash for checking but are never cash.
// E: cash paid to suppliers from the counter (supplier payments in CASH) is a cash expense line of the
// day, labelled with its PAY voucher, so expected collected cash stays right. The float is untouched.
import { round2 } from '../lib/calc';
import { DENOMINATIONS, countCash, denominationText } from '../lib/denominations';
import type { CashExpense, CashHandover, CounterClosing, CounterOpening, Database, Receipt } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { officeCashBalance, postOfficeCash } from './officeCash';
import { audit, inr, localDate } from './orders';
import { DEMO_BY_NAME } from '../data/demoAccess';
import { requireByName } from './roles';
import { counterClosingSchema, counterOpeningSchema, handoverSchema, parse } from './schemas';
import { toTripView, tripCash, tripCheques } from './views';

export { DENOMINATIONS, countCash, denominationText, floatBreakdown } from '../lib/denominations';

/** The single billing counter in the MVP (blueprint counter_closings.counter_id). */
export const COUNTER_ID = 'COUNTER-01';

/** Physical cash and its variance against what the books expect (+ excess, − shortage). */
export function cashVariance(denominations: Record<string, number>, expected: number) {
  const counted = countCash(denominations);
  return { counted, variance: round2(counted - expected) };
}

const nonZero = (d: Record<string, number>) => Object.fromEntries(Object.entries(d).filter(([, n]) => n > 0));

function assertKnownDenominations(d: Record<string, number>) {
  const unknown = Object.keys(d).filter((k) => !DENOMINATIONS.includes(Number(k) as (typeof DENOMINATIONS)[number]));
  if (unknown.length) throw badRequest('DENOMINATION', `Unknown denomination ₹${unknown[0]}.`);
}

export const cashIn = (r: Receipt) => round2(r.components.filter((c) => c.mode === 'CASH').reduce((s, c) => s + c.amount, 0));
const onDay = (iso: string, date: string) => localDate(new Date(iso)) === date;
const firstName = (db: Database, id: string | null) => db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id ?? '';

/** Cash movements the drawer should reflect for one business day (the float is never one of them). */
function dayFigures(db: Database, date: string) {
  const opening = db.counterOpenings.find((o) => o.date === date) ?? null;
  const receipts = db.receipts.filter((r) => r.context !== 'DELIVERY' && onDay(r.createdAt, date) && cashIn(r) > 0);
  const handovers = db.cashHandovers.filter((h) => h.billingAt && onDay(h.billingAt, date));
  const sum = (rs: Receipt[]) => round2(rs.reduce((s, r) => s + cashIn(r), 0));
  const supplierPayments = supplierCashLines(db, date);
  return {
    opening,
    changeFloat: opening?.changeFloat ?? db.settings.changeFloat,
    cashSales: sum(receipts.filter((r) => r.context === 'COUNTER')),
    cashCollections: sum(receipts.filter((r) => r.context === 'COLLECTION')),
    driverCash: round2(handovers.reduce((s, h) => s + (h.billingAmount ?? 0), 0)),
    receipts,
    handovers,
    /** E: cash paid to suppliers from the drawer — expense lines the closing adds by itself. */
    supplierPayments,
    supplierCash: round2(supplierPayments.reduce((s, e) => s + e.amount, 0)),
  };
}

/** E: the day's cash supplier payments as counter expense lines, labelled with the PAY voucher. */
export function supplierCashLines(db: Readonly<Database>, date: string): CashExpense[] {
  return db.supplierPayments
    .filter((p) => p.fromCounter && onDay(p.createdAt, date))
    .map((p) => ({ note: `Supplier payment ${p.voucherNo} · ${db.suppliers.find((s) => s.id === p.supplierId)?.name ?? ''}`, amount: p.amount, paymentId: p.id }));
}

/** Collected cash the books expect. The change float is excluded by design (C2). `paidOut` is E's cash paid to suppliers from the drawer. */
export function expectedCash(f: { cashSales: number; cashCollections: number; driverCash: number }, paidOut: number) {
  return round2(f.cashSales + f.cashCollections + f.driverCash - paidOut);
}

/** A4: collected cash sitting in the drawer on a day not closed yet (0 once closed: it has moved to office cash). */
export function drawerExpected(db: Readonly<Database>, date: string) {
  if (db.counterClosings.some((c) => c.date === date)) return 0;
  const f = dayFigures(db as Database, date);
  return expectedCash(f, f.supplierCash);
}

/** Closed or on-the-road trips whose driver still has cash or cheques no one has received yet. */
function tripsWithDriverCash(db: Database) {
  return db.trips.filter(
    (t) => (t.status === 'OUT_FOR_DELIVERY' || t.status === 'TRIP_CLOSED') && !db.cashHandovers.some((h) => h.tripId === t.id) && (tripCash(db, t.id) > 0 || tripCheques(db, t.id).length > 0),
  );
}

const handoverView = (db: Database, h: CashHandover) => ({
  ...h,
  trip: toTripView(db, db.trips.find((t) => t.id === h.tripId)!),
  driver: db.users.find((u) => u.id === h.driverId)!,
  collector: h.collectorId ? db.users.find((u) => u.id === h.collectorId) ?? null : null,
});

/** GET /api/counter/day — figures for the closing screen, handovers pending and past closings. */
export function counterDay(date = localDate()) {
  const db = getDb();
  const f = dayFigures(db, date);
  const withDrivers = tripsWithDriverCash(db);
  return {
    date,
    counterId: COUNTER_ID,
    ...f,
    receipts: f.receipts.map((r) => ({ ...r, cash: cashIn(r), customer: db.customers.find((c) => c.id === r.customerId)!, invoiceNo: db.orders.find((o) => o.id === r.orderId)?.invoiceNo ?? null })),
    handovers: f.handovers.map((h) => handoverView(db, h)),
    /** Closed trips collected by the counter itself: billing receives the driver's cash (and cheques) now. */
    pendingHandovers: withDrivers.filter((t) => t.status === 'TRIP_CLOSED' && !t.collectorId).map((t) => toTripView(db, t)),
    /** Closed trips whose named collector has not received the driver's cash yet (for information). */
    awaitingCollector: withDrivers.filter((t) => t.status === 'TRIP_CLOSED' && t.collectorId).map((t) => toTripView(db, t)),
    /** Trips still on the road with cash already collected. */
    onRoad: withDrivers.filter((t) => t.status === 'OUT_FOR_DELIVERY').map((t) => toTripView(db, t)),
    /** Cash a collector received from a driver and still holds: billing confirms receipt from them. */
    fromCollectors: db.cashHandovers.filter((h) => h.collectorId && !h.billingAt).map((h) => handoverView(db, h)),
    closing: db.counterClosings.find((c) => c.date === date) ?? null,
    /** A4: what the office holds; the day's petty vouchers draw on it, so they are not in the expected figure. */
    officeCash: officeCashBalance(db),
    pettyToday: db.officeCash.filter((e) => e.kind === 'PETTY_CASH' && e.date === date).map((e) => ({ id: e.id, ref: e.ref, narration: e.narration, amount: e.cashOut })),
    history: [...db.counterClosings].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14),
  };
}

/** POST /api/counter/open — the clerk counts the change float by denomination; it must total the float exactly. */
export function openCounter(input: unknown, actorId: string) {
  const body = parse(counterOpeningSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.cashDesk, 'Only billing opens the counter.');
    const date = body.date ?? localDate();
    if (date > localDate()) throw badRequest('FUTURE_DATE', 'Cannot open a day that has not happened yet.');
    if (db.counterOpenings.some((o) => o.date === date)) throw conflict('ALREADY_OPEN', `The counter for ${date} is already open.`);
    if (db.counterClosings.some((c) => c.date === date)) throw conflict('ALREADY_CLOSED', `The counter for ${date} is already closed.`);
    assertKnownDenominations(body.denominations);
    const float = db.settings.changeFloat;
    const counted = countCash(body.denominations);
    if (counted !== float) throw badRequest('FLOAT_MISMATCH', `The float count is ${inr(counted)}; the change float is ${inr(float)}. Recount before opening.`);
    const opening: CounterOpening = { id: uid('opn'), date, counterId: COUNTER_ID, changeFloat: float, denominations: nonZero(body.denominations), openedBy: actorId, openedAt: nowIso() };
    db.counterOpenings.push(opening);
    audit(db, actorId, null, 'COUNTER_OPENED', `${date}: change float ${inr(float)} counted (${denominationText(opening.denominations)}); kept out of the books`, { openingId: opening.id });
    return opening;
  });
}

/**
 * POST /api/counter/handovers — step 1: the trip's collector receives the driver's cash (and checks the
 * cheques) after the trip closes. For the billing counter this is also billing's receipt (one step); a
 * named collector holds the cash until billing receives it from them (`receiveFromCollector`).
 */
export function receiveHandover(input: unknown, actorId: string) {
  const body = parse(handoverSchema, input);
  return transact((db) => {
    const trip = db.trips.find((t) => t.id === body.tripId);
    if (!trip) throw notFound(`Trip ${body.tripId}`);
    if (trip.collectorId) {
      if (trip.collectorId !== actorId) throw forbidden(`${trip.tripNumber}'s cash goes to ${firstName(db, trip.collectorId)}, the collector billing chose for this trip.`);
    } else {
      requireByName(db, actorId, DEMO_BY_NAME.cashDesk, `${trip.tripNumber}'s cash comes to the billing counter.`);
    }
    if (trip.status !== 'TRIP_CLOSED') throw conflict('TRIP_OPEN', `${trip.tripNumber} is still on the road; close the trip first.`);
    if (db.cashHandovers.some((h) => h.tripId === trip.id)) throw conflict('ALREADY_HANDED_OVER', `Cash for ${trip.tripNumber} was already received.`);
    if (!trip.collectorId && db.counterClosings.some((c) => c.date === localDate())) throw conflict('COUNTER_CLOSED', "Today's counter is already closed; receive this cash in tomorrow's drawer.");
    const expected = tripCash(db, trip.id);
    const cheques = tripCheques(db, trip.id);
    if (expected <= 0 && cheques.length === 0) throw badRequest('NO_CASH', `No cash or cheques were collected on ${trip.tripNumber}.`);
    const amount = round2(body.amount);
    const diff = round2(amount - expected);
    const note = body.note?.trim() || null;
    if (diff !== 0 && !note) throw badRequest('NOTE_REQUIRED', `${inr(amount)} differs from the ${inr(expected)} collected; add a note explaining the difference.`);
    const now = nowIso();
    const counter = !trip.collectorId;
    const handover: CashHandover = {
      id: uid('hnd'),
      tripId: trip.id,
      driverId: trip.driverId,
      collectorId: trip.collectorId,
      expected,
      amount,
      note,
      receivedBy: actorId,
      at: now,
      billingAmount: counter ? amount : null,
      billingNote: counter ? note : null,
      billingReceivedBy: counter ? actorId : null,
      billingAt: counter ? now : null,
    };
    db.cashHandovers.push(handover);
    const chequeText = cheques.length ? `; ${cheques.length} cheque(s) ${cheques.map((c) => `${c.number} ${inr(c.amount)}`).join(', ')} checked (not cash)` : '';
    audit(
      db,
      actorId,
      null,
      'CASH_HANDOVER',
      `${firstName(db, trip.driverId)} handed over ${inr(amount)} for ${trip.tripNumber}${counter ? '' : ` to ${firstName(db, actorId)} (collector), who holds it until billing receives it`}${
        diff !== 0 ? ` — ${diff < 0 ? 'short' : 'excess'} ${inr(Math.abs(diff))}: ${note}` : ''
      }${chequeText}`,
      { tripId: trip.id },
    );
    return handover;
  });
}

/** POST /api/counter/collector-handovers — step 2 (C2): billing confirms the cash a collector hands over. */
export function receiveFromCollector(input: unknown, actorId: string) {
  const body = parse(handoverSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.cashDesk, 'Only billing receives cash from a collector.');
    const h = db.cashHandovers.find((x) => x.tripId === body.tripId);
    const trip = db.trips.find((t) => t.id === body.tripId);
    if (!h || !trip) throw notFound(`Collector cash for trip ${body.tripId}`);
    if (!h.collectorId) throw conflict('NO_COLLECTOR', `${trip.tripNumber}'s cash was received at the counter directly.`);
    if (h.billingAt) throw conflict('ALREADY_HANDED_OVER', `Billing already received ${trip.tripNumber}'s cash from ${firstName(db, h.collectorId)}.`);
    if (db.counterClosings.some((c) => c.date === localDate())) throw conflict('COUNTER_CLOSED', "Today's counter is already closed; receive this cash in tomorrow's drawer.");
    const amount = round2(body.amount);
    const diff = round2(amount - h.amount);
    const note = body.note?.trim() || null;
    if (diff !== 0 && !note) throw badRequest('NOTE_REQUIRED', `${inr(amount)} differs from the ${inr(h.amount)} ${firstName(db, h.collectorId)} received from the driver; add a note explaining the difference.`);
    h.billingAmount = amount;
    h.billingNote = note;
    h.billingReceivedBy = actorId;
    h.billingAt = nowIso();
    const cheques = tripCheques(db, trip.id);
    audit(
      db,
      actorId,
      null,
      'COLLECTOR_CASH_RECEIVED',
      `${firstName(db, h.collectorId)} handed ${inr(amount)} to billing for ${trip.tripNumber} (collected from ${firstName(db, h.driverId)})${
        diff !== 0 ? ` — ${diff < 0 ? 'short' : 'excess'} ${inr(Math.abs(diff))}: ${note}` : ''
      }${cheques.length ? `; ${cheques.length} cheque(s) passed on` : ''}`,
      { tripId: trip.id },
    );
    return h;
  });
}

/** Cash not yet with billing, per person: drivers still holding trip cash, collectors who have not handed it over. */
export function cashCustody(db: Readonly<Database>) {
  const rows = new Map<string, { userId: string; name: string; kind: 'DRIVER' | 'COLLECTOR'; amount: number; trips: { tripId: string; tripNumber: string; status: string; amount: number }[] }>();
  const add = (userId: string, kind: 'DRIVER' | 'COLLECTOR', tripId: string, amount: number) => {
    if (amount <= 0) return;
    const trip = db.trips.find((t) => t.id === tripId)!;
    const key = `${kind}:${userId}`;
    const row = rows.get(key) ?? { userId, name: firstName(db as Database, userId), kind, amount: 0, trips: [] };
    row.amount = round2(row.amount + amount);
    row.trips.push({ tripId, tripNumber: trip.tripNumber, status: trip.status, amount });
    rows.set(key, row);
  };
  for (const t of db.trips) {
    if ((t.status === 'OUT_FOR_DELIVERY' || t.status === 'TRIP_CLOSED') && !db.cashHandovers.some((h) => h.tripId === t.id)) add(t.driverId, 'DRIVER', t.id, tripCash(db as Database, t.id));
  }
  for (const h of db.cashHandovers) if (h.collectorId && !h.billingAt) add(h.collectorId, 'COLLECTOR', h.tripId, h.amount);
  return [...rows.values()].sort((a, b) => Number(a.kind === 'COLLECTOR') - Number(b.kind === 'COLLECTOR') || b.amount - a.amount);
}

/** GET /api/counter/my-cash — a collector's own screen: drivers' cash to receive, and cash they hold for billing. */
export function myCash(userId: string) {
  const db = getDb();
  const mine = db.trips.filter((t) => t.collectorId === userId);
  const withDrivers = tripsWithDriverCash(db).filter((t) => t.collectorId === userId);
  return {
    toReceive: withDrivers.filter((t) => t.status === 'TRIP_CLOSED').map((t) => toTripView(db, t)),
    onRoad: withDrivers.filter((t) => t.status === 'OUT_FOR_DELIVERY').map((t) => toTripView(db, t)),
    holding: db.cashHandovers.filter((h) => h.collectorId === userId && !h.billingAt).map((h) => handoverView(db, h)),
    trips: mine.length,
  };
}

/**
 * POST /api/counter/close — one closing per business day, after the opening float count. The clerk
 * sets the float aside by denomination (it must total the day's float) and counts the rest as
 * collected cash; a variance needs an explanation. A4: all the counted cash moves into the office cash book.
 */
export function closeCounter(input: unknown, actorId: string) {
  const body = parse(counterClosingSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.cashDesk, 'Only billing closes the counter.');
    const today = localDate();
    const date = body.date ?? today;
    if (date > today) throw badRequest('FUTURE_DATE', 'Cannot close a day that has not happened yet.');
    if (db.counterClosings.some((c) => c.date === date)) throw conflict('ALREADY_CLOSED', `The counter for ${date} is already closed.`);
    assertKnownDenominations(body.denominations);
    assertKnownDenominations(body.floatDenominations);

    const f = dayFigures(db, date);
    if (!f.opening) throw conflict('NOT_OPENED', `Count the ${inr(db.settings.changeFloat)} change float to open the counter for ${date} first.`);
    const floatCounted = countCash(body.floatDenominations);
    if (floatCounted !== f.changeFloat) throw badRequest('FLOAT_MISMATCH', `Set aside exactly the ${inr(f.changeFloat)} change float; ${inr(floatCounted)} is counted as float.`);
    // E: the day's cash supplier payments left the drawer: lines the closing adds, labelled with their vouchers.
    // A4: other expenses are petty cash vouchers, paid from office cash, so they are not on the closing.
    const expenses: CashExpense[] = f.supplierPayments;
    const expected = expectedCash(f, f.supplierCash);
    const { counted, variance } = cashVariance(body.denominations, expected);
    const notes = body.notes?.trim() || null;
    if (variance !== 0 && !notes) throw badRequest('NOTE_REQUIRED', `Collected cash is ${variance < 0 ? 'short' : 'in excess'} by ${inr(Math.abs(variance))}; add a closing note before submitting.`);

    const closing: CounterClosing = {
      id: uid('cls'),
      date,
      counterId: COUNTER_ID,
      closedBy: actorId,
      closedAt: nowIso(),
      changeFloat: f.changeFloat,
      floatDenominations: nonZero(body.floatDenominations),
      cashSales: f.cashSales,
      cashCollections: f.cashCollections,
      driverCash: f.driverCash,
      expenses,
      expectedCash: expected,
      denominations: nonZero(body.denominations),
      countedCash: counted,
      variance,
      cashToOffice: counted,
      notes,
    };
    db.counterClosings.push(closing);
    if (counted > 0) postOfficeCash(db, { kind: 'COUNTER_CLOSING', ref: date, cashIn: counted, date, narration: `Counter closing ${date}: counted collected cash`, by: actorId, closingId: closing.id });
    audit(
      db,
      actorId,
      null,
      'COUNTER_CLOSED',
      `${date}: expected ${inr(expected)}, counted ${inr(counted)}; ${inr(counted)} moved to office cash (now ${inr(officeCashBalance(db))}); change float ${inr(f.changeFloat)} set aside (not in the books)`,
      { closingId: closing.id },
    );
    if (variance !== 0) audit(db, actorId, null, 'CASH_VARIANCE', `${variance < 0 ? 'Shortage' : 'Excess'} of ${inr(Math.abs(variance))} in collected cash at ${COUNTER_ID} on ${date} — ${notes}`, { closingId: closing.id });
    return closing;
  });
}
