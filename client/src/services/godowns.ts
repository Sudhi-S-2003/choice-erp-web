// A1: Company master → Godowns. Each company's book has its own godowns (CTL: Main + World Market; FS: Main).
// The supervisor adds, edits and deactivates them, and decides which company a godown belongs to: an empty
// godown (no stock, nothing open on it) can be moved to the sister company's book, where it is added when that
// book next opens. Its history stays in the book it leaves (inactive there). Transfers stay within one company.
import { z } from 'zod';
import type { CompanyCode, Database, Godown, GodownMove } from '../types';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requireAdmin } from './company';
import { getDb, markGodownMoveApplied, nowIso, onCommit, pendingGodownMoves, pushGodownMove, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit } from './orders';
import { parse } from './schemas';

export const TALLY_POSTING_LABEL: Record<NonNullable<Godown['tallyPosting']>, string> = {
  MAIN_LOCATION: 'Main Location (the plain stock item)',
  WM_ITEMS: 'WM- stock items (World Market workaround)',
};

export const godownSchema = z.object({
  name: z.string().trim().min(2, 'Name the godown').max(40, 'At most 40 characters'),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^GDN-[A-Z0-9]{2,8}$/, 'Code is GDN- and 2–8 letters or digits, e.g. GDN-WM'),
  address: z.string().trim().min(4, 'Enter the address printed on e-Way Bills and challans'),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode is 6 digits'),
  tallyPosting: z.enum(['MAIN_LOCATION', 'WM_ITEMS']),
});
export type GodownInput = z.input<typeof godownSchema>;

function findGodown(db: Readonly<Database>, id: string) {
  const g = db.godowns.find((x) => x.id === id);
  if (!g) throw notFound(`Godown ${id}`);
  return g;
}

const OPEN_ORDER = ['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'RECHECK', 'VERIFIED', 'LOADING', 'LOAD_CHECKED'];

/** Why a godown cannot be emptied out of this book (deactivated or moved), or null. */
export function blockers(db: Readonly<Database>, id: string): string[] {
  const out: string[] = [];
  const stock = db.batches.filter((b) => b.godownId === id && (b.qtyPhysical > 0 || b.qtyReservedInProgress > 0 || b.qtyQuarantinedDamaged > 0));
  if (stock.length) out.push(`${stock.length} batch(es) still hold stock`);
  const orders = db.orders.filter((o) => OPEN_ORDER.includes(o.status) && o.items.some((l) => l.godownId === id));
  if (orders.length) out.push(`${orders.length} open order(s) take stock from it`);
  if (db.transfers.some((t) => t.status === 'IN_TRANSIT' && (t.fromGodownId === id || t.toGodownId === id))) out.push('a transfer to or from it is in transit');
  if (db.purchaseOrders.some((p) => p.godownId === id && ['APPROVED', 'SENT', 'PARTLY_RECEIVED', 'AWAITING_APPROVAL', 'DRAFT'].includes(p.status))) out.push('an open purchase order receives into it');
  if (db.goodsReceipts.some((g) => g.godownId === id && g.status === 'AWAITING_INSPECTION')) out.push('a receiving note waits for inspection there');
  if (db.godowns.filter((g) => g.active !== false && g.id !== id).length === 0) out.push('it is the only active godown');
  return out;
}

/** GET /api/godowns/manage — every godown of this company, with what stops it being emptied out. */
export function manageGodowns() {
  const db = getDb();
  const company = db.companies.find((c) => c.code === db.meta.company) ?? db.companies[0];
  return {
    company: { code: db.meta.company as CompanyCode, name: company.name },
    godowns: db.godowns.map((g) => ({ ...g, active: g.active !== false, tallyPosting: g.tallyPosting ?? 'MAIN_LOCATION', blockers: blockers(db, g.id) })),
  };
}

export function createGodown(input: unknown, actorId: string) {
  const body = parse(godownSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.godownsEdit, 'godowns');
    if (db.godowns.some((g) => g.code === body.code)) throw conflict('DUPLICATE_CODE', `${body.code} is already a godown here.`);
    if (db.godowns.some((g) => g.name.toLowerCase() === body.name.toLowerCase())) throw conflict('DUPLICATE_NAME', `${body.name} is already a godown here.`);
    const company = db.companies.find((c) => c.code === db.meta.company) ?? db.companies[0];
    const g: Godown = { id: uid('gdn'), companyId: company.id, ...body, active: true, movedTo: null };
    db.godowns.push(g);
    audit(db, actorId, null, 'GODOWN_ADDED', `${g.name} (${g.code}) added to ${company.name}; Tally: ${TALLY_POSTING_LABEL[g.tallyPosting!]}`);
    return g;
  });
}

export function updateGodown(id: string, input: unknown, actorId: string) {
  const body = parse(godownSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.godownsEdit, 'godowns');
    const g = findGodown(db, id);
    if (db.godowns.some((x) => x.id !== id && x.code === body.code)) throw conflict('DUPLICATE_CODE', `${body.code} is already a godown here.`);
    if (db.godowns.some((x) => x.id !== id && x.name.toLowerCase() === body.name.toLowerCase())) throw conflict('DUPLICATE_NAME', `${body.name} is already a godown here.`);
    const changed = (Object.keys(body) as (keyof typeof body)[]).filter((k) => (g[k] ?? 'MAIN_LOCATION') !== body[k]);
    if (!changed.length) return g;
    Object.assign(g, body);
    audit(db, actorId, null, 'GODOWN_UPDATED', `${g.name}: ${changed.join(', ')} updated`);
    return g;
  });
}

export function setGodownActive(id: string, active: boolean, actorId: string) {
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.godownsEdit, 'godowns');
    const g = findGodown(db, id);
    if ((g.active !== false) === active) return g;
    if (!active) {
      const why = blockers(db, id);
      if (why.length) throw conflict('GODOWN_IN_USE', `${g.name} cannot be deactivated: ${why.join('; ')}.`);
    } else if (g.movedTo) throw conflict('GODOWN_MOVED', `${g.name} now belongs to the sister company.`);
    g.active = active;
    audit(db, actorId, null, active ? 'GODOWN_REACTIVATED' : 'GODOWN_DEACTIVATED', `${g.name} ${active ? 'reactivated' : 'deactivated (history kept)'}`);
    return g;
  });
}

/**
 * POST /api/godowns/:id/move — the godown now belongs to the sister company. Only an empty godown moves: it
 * becomes inactive here (its history stays) and the sister's book adds it the next time it opens.
 */
export function moveGodown(id: string, input: { to: CompanyCode }, actorId: string) {
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.godownsEdit, 'godowns');
    const g = findGodown(db, id);
    if (input.to === db.meta.company) throw badRequest('SAME_COMPANY', `${g.name} already belongs to this company.`);
    if (g.active === false) throw conflict('INACTIVE', `${g.name} is inactive.`);
    const why = blockers(db, id);
    if (why.length) throw conflict('GODOWN_IN_USE', `${g.name} cannot move: ${why.join('; ')}.`);
    g.active = false;
    g.movedTo = input.to;
    const move: GodownMove = { id: uid('gmv'), mode: db.meta.mode, from: db.meta.company, to: input.to, godown: { ...g, active: true, movedTo: null }, at: nowIso(), by: actorId, applied: false };
    onCommit(() => pushGodownMove(move));
    audit(db, actorId, null, 'GODOWN_MOVED', `${g.name} (${g.code}) moved to ${input.to}: inactive here, history kept; added to ${input.to}'s godowns when its book opens`);
    return g;
  });
}

/** Adds godowns the sister company moved to this one (run when a book opens). Returns how many. */
export function applyGodownMoves() {
  const moves = pendingGodownMoves();
  if (!moves.length) return 0;
  transact((db) => {
    const company = db.companies.find((c) => c.code === db.meta.company) ?? db.companies[0];
    for (const m of moves) {
      const existing = db.godowns.find((g) => g.id === m.godown.id || g.code === m.godown.code);
      if (existing) Object.assign(existing, { active: true, movedTo: null, companyId: company.id });
      else db.godowns.push({ ...m.godown, companyId: company.id, active: true, movedTo: null });
      audit(db, m.by, null, 'GODOWN_RECEIVED', `${m.godown.name} (${m.godown.code}) moved here from ${m.from}`);
    }
  });
  moves.forEach((m) => markGodownMoveApplied(m.id));
  return moves.length;
}
