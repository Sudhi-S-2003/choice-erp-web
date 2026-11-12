// E (point 11): stock-take reminders. The supervisor schedules counts (items, a product group or a whole
// godown; every week, 2 weeks or 4 weeks) for a godown person. Due counts show in the godown app with a
// badge. The count is BLIND: the counter's read model (`countSheet`) never carries the system quantity.
// On submit the system snapshots qtyPhysical and computes each batch's variance; any variance waits for
// the supervisor, and only an approved adjustment changes qtyPhysical (reserved and quarantined stock are
// never touched). The schedule's next due date rolls forward when the count is submitted.
import { round2, round3 } from '../lib/calc';
import type { CountFrequency, CountSchedule, CountScope, CountStatus, Database, ItemBatch, StockCount } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { mintNo } from './numbering';
import { addDays, audit, inr, localDate } from './orders';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { heldByName, requireByName, requirePermission } from './roles';
import { countScheduleSchema, countSubmitSchema, noteSchema, optionalNoteSchema, parse } from './schemas';
import { postCountDoc } from './stockDocs';

export const FREQUENCY_DAYS: Record<CountFrequency, number> = { WEEKLY: 7, BIWEEKLY: 14, FOURWEEKLY: 28 };
export const FREQUENCY_LABEL: Record<CountFrequency, string> = { WEEKLY: 'Every week', BIWEEKLY: 'Every 2 weeks', FOURWEEKLY: 'Every 4 weeks' };
export const SCOPE_LABEL: Record<CountScope, string> = { ITEMS: 'Items', GROUP: 'Product group', GODOWN: 'Whole godown' };
export const COUNT_STATUS_LABEL: Record<CountStatus, string> = {
  OPEN: 'Counting',
  AWAITING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Adjusted',
  REJECTED: 'Rejected',
  MATCHED: 'No variance',
};

const firstName = (db: Readonly<Database>, id: string | null) => db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id ?? '';
const godownName = (db: Readonly<Database>, id: string) => db.godowns.find((g) => g.id === id)?.name ?? id;

function findSchedule(db: Readonly<Database>, id: string) {
  const s = db.countSchedules.find((x) => x.id === id);
  if (!s) throw notFound(`Count schedule ${id}`);
  return s;
}

function findCount(db: Readonly<Database>, id: string) {
  const c = db.stockCounts.find((x) => x.id === id);
  if (!c) throw notFound(`Stock count ${id}`);
  return c;
}

/** Product groups on the item master. */
export const productGroups = (db: Readonly<Database> = getDb()) => [...new Set(db.items.map((i) => i.group))].sort();

export function scopeText(db: Readonly<Database>, s: Pick<CountSchedule, 'scope' | 'itemIds' | 'group' | 'godownId'>) {
  const where = godownName(db, s.godownId);
  if (s.scope === 'GODOWN') return `All stock at ${where}`;
  if (s.scope === 'GROUP') return `${s.group} at ${where}`;
  return `${s.itemIds.map((id) => db.items.find((i) => i.id === id)?.name ?? id).join(', ')} at ${where}`;
}

/** Batches a schedule covers: in its godown and scope, with stock on the shelf. */
export function scopeBatches(db: Readonly<Database>, s: Pick<CountSchedule, 'scope' | 'itemIds' | 'group' | 'godownId'>): ItemBatch[] {
  const inScope = (itemId: string) =>
    s.scope === 'GODOWN' ? true : s.scope === 'GROUP' ? db.items.find((i) => i.id === itemId)?.group === s.group : s.itemIds.includes(itemId);
  return db.batches
    .filter((b) => b.godownId === s.godownId && b.qtyPhysical > 0 && inScope(b.itemId))
    .sort((a, b) => (db.items.find((i) => i.id === a.itemId)?.name ?? '').localeCompare(db.items.find((i) => i.id === b.itemId)?.name ?? '') || a.expiryDate.localeCompare(b.expiryDate));
}

const openCountFor = (db: Readonly<Database>, scheduleId: string) => db.stockCounts.find((c) => c.scheduleId === scheduleId && c.status === 'OPEN');

/** POST /api/stock-take/schedules (supervisor). The first count is due on the start date. */
export function createSchedule(input: unknown, actorId: string) {
  const body = parse(countScheduleSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.stocktakeManage, 'Only the supervisor schedules stock-takes.');
    if (!db.godowns.some((g) => g.id === body.godownId)) throw notFound(`Godown ${body.godownId}`);
    const counter = db.users.find((u) => u.id === body.assignedTo);
    if (!counter || !heldByName(counter, DEMO_BY_NAME.stockCounter)) throw badRequest('ASSIGNEE', 'Choose a godown person to count.');
    if (body.scope === 'ITEMS' && body.itemIds.some((id) => !db.items.some((i) => i.id === id))) throw notFound('Item');
    if (body.scope === 'GROUP' && !productGroups(db).includes(body.group!)) throw badRequest('GROUP', `No product group called ${body.group}.`);
    const s: CountSchedule = {
      id: uid('cs'),
      name: body.name.trim(),
      godownId: body.godownId,
      scope: body.scope,
      itemIds: body.scope === 'ITEMS' ? [...new Set(body.itemIds)] : [],
      group: body.scope === 'GROUP' ? body.group! : null,
      frequency: body.frequency,
      startDate: body.startDate,
      nextDue: body.startDate,
      assignedTo: counter.id,
      active: true,
      createdBy: actorId,
      createdAt: nowIso(),
    };
    db.countSchedules.push(s);
    audit(db, actorId, null, 'COUNT_SCHEDULED', `${s.name}: ${scopeText(db, s)}, ${FREQUENCY_LABEL[s.frequency].toLowerCase()} from ${s.startDate}; counted by ${firstName(db, counter.id)}`, { scheduleId: s.id });
    return s;
  });
}

/** PUT /api/stock-take/schedules/:id/active — pause or resume. */
export function setScheduleActive(id: string, active: boolean, actorId: string) {
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.stocktakeManage, 'Only the supervisor changes stock-take schedules.');
    const s = findSchedule(db, id);
    if (s.active === active) return s;
    s.active = active;
    audit(db, actorId, null, 'COUNT_SCHEDULE_CHANGED', `${s.name} ${active ? 'resumed' : 'paused'}${active ? `; next due ${s.nextDue}` : ''}`, { scheduleId: s.id });
    return s;
  });
}

/** POST /api/stock-take/schedules/:id/start — the assigned godown person starts a due count. */
export function startCount(scheduleId: string, actorId: string) {
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.stockCounter, 'Only the godown counts stock.');
    const s = findSchedule(db, scheduleId);
    if (s.assignedTo !== actorId) throw forbidden(`${s.name} is counted by ${firstName(db, s.assignedTo)}.`);
    if (!s.active) throw conflict('PAUSED', `${s.name} is paused.`);
    if (s.nextDue > localDate()) throw conflict('NOT_DUE', `${s.name} is next due on ${s.nextDue}.`);
    const open = openCountFor(db, s.id);
    if (open) return open;
    const batches = scopeBatches(db, s);
    if (!batches.length) throw conflict('NOTHING_TO_COUNT', `No stock to count for ${scopeText(db, s)}.`);
    const count: StockCount = {
      id: uid('cnt'),
      countNo: mintNo(db, 'SC'),
      scheduleId: s.id,
      godownId: s.godownId,
      dueDate: s.nextDue,
      assignedTo: actorId,
      status: 'OPEN',
      lines: batches.map((b) => ({ id: uid('cnl'), batchId: b.id, itemId: b.itemId, countedQty: null, systemQty: null, variance: null })),
      startedAt: nowIso(),
      submittedBy: null,
      submittedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
    };
    db.stockCounts.push(count);
    audit(db, actorId, null, 'COUNT_STARTED', `${count.countNo} (${s.name}): blind count of ${batches.length} batch(es) at ${godownName(db, s.godownId)}`, { scheduleId: s.id, countId: count.id });
    return count;
  });
}

const costOf = (db: Readonly<Database>, itemId: string) => db.items.find((i) => i.id === itemId)?.lastPurchaseRate ?? 0;
const varianceValue = (db: Readonly<Database>, c: StockCount) => round2(c.lines.reduce((s, l) => s + (l.variance ?? 0) * costOf(db, l.itemId), 0));
/** ₹ with its sign: −₹453.00 / +₹120.00. */
const signedInr = (n: number) => `${n < 0 ? '−' : '+'}${inr(Math.abs(n))}`;

/**
 * POST /api/stock-take/counts/:id/submit — the counted quantity for every batch. The system quantity is
 * read here, never shown to the counter; any variance waits for the supervisor (no stock changes yet).
 */
export function submitCount(countId: string, input: unknown, actorId: string) {
  const body = parse(countSubmitSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.stockCounter, 'Only the godown counts stock.');
    const c = findCount(db, countId);
    if (c.assignedTo !== actorId) throw forbidden(`${c.countNo} is counted by ${firstName(db, c.assignedTo)}.`);
    if (c.status !== 'OPEN') throw conflict('INVALID_STATE', `${c.countNo} was already submitted.`);
    for (const l of c.lines) {
      const inp = body.lines.find((x) => x.lineId === l.id);
      if (!inp) throw badRequest('COUNT_EVERY_LINE', `Count every batch on ${c.countNo}.`);
      const batch = db.batches.find((b) => b.id === l.batchId)!;
      l.countedQty = round3(inp.countedQty);
      l.systemQty = batch.qtyPhysical;
      l.variance = round3(l.countedQty - l.systemQty);
    }
    const off = c.lines.filter((l) => l.variance !== 0);
    c.status = off.length ? 'AWAITING_APPROVAL' : 'MATCHED';
    c.submittedBy = actorId;
    c.submittedAt = nowIso();
    const s = findSchedule(db, c.scheduleId);
    let next = s.nextDue;
    while (next <= localDate()) next = addDays(next, FREQUENCY_DAYS[s.frequency]);
    s.nextDue = next;
    audit(
      db,
      actorId,
      null,
      'COUNT_SUBMITTED',
      `${c.countNo} at ${godownName(db, c.godownId)}: ${c.lines.length} batch(es) counted; ${
        off.length ? `${off.length} variance(s), ${signedInr(varianceValue(db, c))} at cost — waiting for supervisor approval` : 'no variance'
      }; ${s.name} next due ${s.nextDue}`,
      { scheduleId: s.id, countId: c.id },
    );
    return c;
  });
}

/** POST /api/stock-take/counts/:id/approve — applies each variance to qtyPhysical (supervisor). */
export function approveCount(countId: string, input: unknown, actorId: string) {
  const body = parse(optionalNoteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.stocktakeManage, 'Only the supervisor approves stock adjustments.');
    const c = findCount(db, countId);
    if (c.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', `${c.countNo} has no adjustment waiting for approval.`);
    const changes: string[] = [];
    const moved: { batch: ItemBatch; before: number; after: number }[] = [];
    for (const l of c.lines.filter((x) => x.variance)) {
      const b = db.batches.find((x) => x.id === l.batchId)!;
      const item = db.items.find((i) => i.id === l.itemId)!;
      const next = round3(b.qtyPhysical + l.variance!);
      const held = round3(b.qtyReservedInProgress + b.qtyQuarantinedDamaged);
      if (next < held)
        throw conflict(
          'HELD_STOCK',
          `${item.name} batch ${b.batchNumber}: the adjustment would leave ${next} on the shelf, below the ${held} reserved or quarantined. Reject the count and recount once those orders are picked.`,
        );
      const before = b.qtyPhysical;
      b.qtyPhysical = next;
      moved.push({ batch: b, before, after: next });
      changes.push(`${item.name} ${b.batchNumber} ${before} → ${next}`);
      audit(db, actorId, null, 'STOCK_ADJUSTED', `${c.countNo}: ${item.name} batch ${b.batchNumber} physical ${before} → ${next} (${l.variance! > 0 ? '+' : ''}${l.variance} counted)`, { countId: c.id, batchId: b.id });
    }
    Object.assign(c, { status: 'APPROVED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note?.trim() || null });
    // A4: the approved variances are a numbered stock adjustment; this approval is its check.
    postCountDoc(db, actorId, c.id, c.countNo, c.godownId, moved, c.decisionNote);
    audit(db, actorId, null, 'STOCK_ADJUSTMENT_APPROVED', `${c.countNo} approved (${signedInr(varianceValue(db, c))} at cost): ${changes.join('; ')}${c.decisionNote ? ` — ${c.decisionNote}` : ''}`, {
      countId: c.id,
      scheduleId: c.scheduleId,
    });
    return c;
  });
}

/** POST /api/stock-take/counts/:id/reject — no stock changes (supervisor, with a note). */
export function rejectCount(countId: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.stocktakeManage, 'Only the supervisor rejects stock adjustments.');
    const c = findCount(db, countId);
    if (c.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', `${c.countNo} has no adjustment waiting for approval.`);
    Object.assign(c, { status: 'REJECTED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note.trim() });
    audit(db, actorId, null, 'STOCK_ADJUSTMENT_REJECTED', `${c.countNo} rejected, stock unchanged: ${c.decisionNote}`, { countId: c.id, scheduleId: c.scheduleId });
    return c;
  });
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

/**
 * The counter's sheet (godown app). BLIND by construction: built field by field, it carries item, batch,
 * expiry and the counted quantity, never the system quantity or the variance.
 */
export function countSheet(countId: string) {
  const db = getDb();
  const c = findCount(db, countId);
  const s = findSchedule(db, c.scheduleId);
  return {
    id: c.id,
    countNo: c.countNo,
    name: s.name,
    scope: scopeText(db, s),
    godown: godownName(db, c.godownId),
    dueDate: c.dueDate,
    status: c.status,
    assignedTo: c.assignedTo,
    assigneeName: firstName(db, c.assignedTo),
    submittedAt: c.submittedAt,
    lines: c.lines.map((l) => {
      const b = db.batches.find((x) => x.id === l.batchId)!;
      const item = db.items.find((i) => i.id === l.itemId)!;
      return { id: l.id, batchNumber: b.batchNumber, expiryDate: b.expiryDate, itemName: item.name, sku: item.sku, uom: item.primaryUom, precision: item.uomPrecision, countedQty: l.countedQty };
    }),
  };
}
export type CountSheet = ReturnType<typeof countSheet>;

/** Supervisor's view of a count: system quantity and variance once it is submitted. */
export function toCountView(db: Readonly<Database>, c: StockCount) {
  const s = findSchedule(db, c.scheduleId);
  return {
    ...c,
    name: s.name,
    scope: scopeText(db, s),
    godown: godownName(db, c.godownId),
    assigneeName: firstName(db, c.assignedTo),
    decidedByName: c.decidedBy ? firstName(db, c.decidedBy) : null,
    varianceValue: varianceValue(db, c),
    lines: c.lines.map((l) => {
      const b = db.batches.find((x) => x.id === l.batchId)!;
      const item = db.items.find((i) => i.id === l.itemId)!;
      return { ...l, batchNumber: b.batchNumber, expiryDate: b.expiryDate, itemName: item.name, uom: item.primaryUom, precision: item.uomPrecision, value: round2((l.variance ?? 0) * item.lastPurchaseRate) };
    }),
  };
}
export type CountView = ReturnType<typeof toCountView>;

/** Godown app: counts due (with a badge) and counts in progress. */
export function godownCounts(db: Readonly<Database> = getDb(), today = localDate()) {
  const due = db.countSchedules
    .filter((s) => s.active && s.nextDue <= today && !openCountFor(db, s.id))
    .map((s) => ({ scheduleId: s.id, name: s.name, scope: scopeText(db, s), dueDate: s.nextDue, assignedTo: s.assignedTo, assigneeName: firstName(db, s.assignedTo), batches: scopeBatches(db, s).length }));
  const open = db.stockCounts
    .filter((c) => c.status === 'OPEN')
    .map((c) => ({ countId: c.id, countNo: c.countNo, name: findSchedule(db, c.scheduleId).name, dueDate: c.dueDate, assignedTo: c.assignedTo, assigneeName: firstName(db, c.assignedTo), lines: c.lines.length, counted: c.lines.filter((l) => l.countedQty != null).length }));
  return { due, open, count: due.length + open.length };
}

export const listGodownCounts = () => godownCounts();

export function stockTakeOverview() {
  const db = getDb();
  return {
    schedules: db.countSchedules.map((s) => ({ ...s, scopeText: scopeText(db, s), assigneeName: firstName(db, s.assignedTo), batches: scopeBatches(db, s).length })).sort((a, b) => a.nextDue.localeCompare(b.nextDue)),
    counts: [...db.stockCounts].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((c) => toCountView(db, c)),
    groups: productGroups(db),
  };
}

export const getCount = (id: string) => toCountView(getDb(), findCount(getDb(), id));
