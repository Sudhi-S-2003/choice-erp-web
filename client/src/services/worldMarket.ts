// A2: World Market (WM-) items. CTL's Tally has one godown; World Market stock sits in twin stock items named
// `WM-<item>` (tally-mapping.md §6). The app shows one product with stock in both godowns: Main posts to the plain
// item (`tallyName`), World Market to the WM- item (`wmTallyName`). The real-data builder links the twins (exact
// name, or the same name after normalising spaces around - and /, which is flagged "check"); WM- items without a
// twin are products stocked only at World Market. Rules & settings → World Market items lets the supervisor
// confirm a flagged link, unlink a twin (it becomes a WM-only product) or link a WM-only item to a main product.
// Every change is audited; A5's sync posts with the names kept here.
import { z } from 'zod';
import { round3 } from '../lib/calc';
import type { Database, Godown, ItemBatch, StockItem, WmLink } from '../types';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requireAdmin } from './company';
import { getDb, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit } from './orders';
import { parse } from './schemas';

/** `WM-X`, `WM- X`, `wm -X`: the prefixes the data has (the research matcher's rule). */
export const WM_PREFIX = /^\s*WM\s*-\s*/i;
/** Name key pairing twins after normalising: upper case, no spaces around - and /, spaces collapsed. */
export const wmNameKey = (s: string) => s.toUpperCase().replace(/\s*([-/])\s*/g, '$1').replace(/\s+/g, ' ').trim();

export const WM_LINK_LABEL: Record<WmLink | 'NONE', string> = {
  EXACT: 'Exact twin',
  NORMALISED: 'Normalised name',
  MANUAL: 'Linked by hand',
  WM_ONLY: 'World Market only',
  NONE: 'No WM- item yet',
};

/** Godowns whose stock Tally keeps in WM- items (World Market). */
export const isWmGodown = (g: Pick<Godown, 'tallyPosting'> | undefined) => g?.tallyPosting === 'WM_ITEMS';

/**
 * The Tally stock item for a product's stock in a godown: World Market → the WM- item (or `WM-<name>`, which A5
 * creates, when the product has none yet); Main → the plain item (null for a World Market-only product).
 */
export function tallyNameAt(item: Pick<StockItem, 'name' | 'tallyName' | 'wmTallyName' | 'wmLink'>, godown: Pick<Godown, 'tallyPosting'> | undefined): string | null {
  if (isWmGodown(godown)) return item.wmTallyName ?? `WM-${item.tallyName ?? item.name}`;
  return item.wmLink === 'WM_ONLY' ? null : item.tallyName ?? item.name;
}

/** A World Market-only product cannot hold stock in a Main Location godown: Tally has no plain item for it. */
export function assertStockableAt(item: StockItem, godown: Godown) {
  if (item.wmLink === 'WM_ONLY' && !isWmGodown(godown)) {
    throw badRequest('WM_ONLY_ITEM', `${item.name} exists in Tally only as World Market stock (${item.wmTallyName}): it cannot be stocked at ${godown.name}. Link it to a main product first (Rules & settings → World Market items).`);
  }
}

export interface WmLinkRow {
  item: StockItem;
  link: WmLink | 'NONE';
  /** Tally names per godown posting. */
  mainTallyName: string | null;
  wmTallyName: string;
  check: boolean;
  note: string | null;
  stockMain: number;
  stockWm: number;
}

const physical = (db: Readonly<Database>, itemId: string, wm: boolean) =>
  round3(db.batches.filter((b) => b.itemId === itemId && isWmGodown(db.godowns.find((g) => g.id === b.godownId)) === wm).reduce((s, b) => s + b.qtyPhysical, 0));

/**
 * GET /api/items/world-market — every WM- link of the open book: exact, normalised (flagged), linked by hand,
 * WM-only, plus products holding World Market stock that have no WM- item yet (A5 creates `WM-<name>`).
 */
export function worldMarketLinks() {
  const db = getDb();
  const hasWm = db.godowns.some((g) => isWmGodown(g));
  const rows: WmLinkRow[] = [];
  for (const item of db.items) {
    const stockWm = physical(db, item.id, true);
    const link = item.wmLink ?? (item.wmTallyName ? 'MANUAL' : stockWm > 0 ? 'NONE' : null);
    if (!link) continue;
    rows.push({
      item, link, mainTallyName: tallyNameAt(item, { tallyPosting: 'MAIN_LOCATION' }), wmTallyName: tallyNameAt(item, { tallyPosting: 'WM_ITEMS' })!,
      check: !!item.wmCheck, note: item.wmNote ?? null, stockMain: physical(db, item.id, false), stockWm,
    });
  }
  const order: (WmLink | 'NONE')[] = ['NORMALISED', 'WM_ONLY', 'NONE', 'MANUAL', 'EXACT'];
  rows.sort((a, b) => Number(b.check) - Number(a.check) || order.indexOf(a.link) - order.indexOf(b.link) || a.item.name.localeCompare(b.item.name));
  const count = (l: WmLink | 'NONE') => rows.filter((r) => r.link === l).length;
  return {
    applies: hasWm,
    counts: { EXACT: count('EXACT'), NORMALISED: count('NORMALISED'), MANUAL: count('MANUAL'), WM_ONLY: count('WM_ONLY'), NONE: count('NONE'), check: rows.filter((r) => r.check).length },
    rows,
  };
}

function findItem(db: Database, id: string) {
  const i = db.items.find((x) => x.id === id);
  if (!i) throw notFound(`Item ${id}`);
  return i;
}

/**
 * What has used a product's stock (optionally only in some godowns): orders, transfers, purchase orders, receiving
 * notes, supplier bills, counts, count schedules and damage logs. Empty = only its opening / estimated batches.
 */
export function itemUsage(db: Readonly<Database>, itemId: string, godownIds?: Set<string>): string[] {
  const inScope = (g: string) => !godownIds || godownIds.has(g);
  const out: string[] = [];
  const orders = db.orders.filter((o) => o.items.some((l) => l.itemId === itemId && inScope(l.godownId)));
  if (orders.length) out.push(`${orders.length} order(s)`);
  if (db.transfers.some((t) => t.lines.some((l) => l.itemId === itemId) && (inScope(t.fromGodownId) || inScope(t.toGodownId)))) out.push('a godown transfer');
  if (db.purchaseOrders.some((p) => p.lines.some((l) => l.itemId === itemId) && inScope(p.godownId))) out.push('a purchase order');
  if (db.goodsReceipts.some((g) => g.lines.some((l) => l.itemId === itemId) && inScope(g.godownId))) out.push('a receiving note');
  if (!godownIds && db.purchaseBills.some((b) => b.lines.some((l) => l.itemId === itemId))) out.push('a supplier bill');
  if (db.stockCounts.some((c) => c.lines.some((l) => l.itemId === itemId) && inScope(c.godownId))) out.push('a stock count');
  if (db.countSchedules.some((s) => s.itemIds.includes(itemId) && inScope(s.godownId))) out.push('a count schedule');
  const batchIds = new Set(db.batches.filter((b) => b.itemId === itemId && inScope(b.godownId)).map((b) => b.id));
  if (db.damageLogs.some((d) => batchIds.has(d.batchId))) out.push('a damage log');
  if (db.stockDocs.some((d) => d.lines.some((l) => batchIds.has(l.batchId)))) out.push('a stock document');
  if (db.returnInspections.some((r) => r.lines.some((l) => l.itemId === itemId && (!l.godownId || inScope(l.godownId))))) out.push('a return');
  if (db.batches.some((b) => batchIds.has(b.id) && (b.qtyReservedInProgress > 0 || b.qtyQuarantinedDamaged > 0))) out.push('reserved or quarantined stock');
  return out;
}

const wmGodownIds = (db: Readonly<Database>) => new Set(db.godowns.filter((g) => isWmGodown(g)).map((g) => g.id));

/** A display name not yet used by another product ("X" → "X (WM)"). */
function freeName(db: Readonly<Database>, name: string, exceptId?: string) {
  const taken = (n: string) => db.items.some((i) => i.id !== exceptId && i.name.trim().toUpperCase() === n.trim().toUpperCase());
  return taken(name) ? `${name} (WM)` : name;
}

/** POST /api/items/:id/world-market/confirm — the supervisor confirms a flagged (normalised) link. */
export function confirmWmLink(itemId: string, actorId: string) {
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.worldMarketEdit, 'World Market links');
    const item = findItem(db, itemId);
    if (!item.wmCheck) throw conflict('NOT_FLAGGED', `${item.name}'s World Market link is not waiting for a check.`);
    item.wmCheck = false;
    audit(db, actorId, null, 'WM_LINK_CONFIRMED', `${item.name}: World Market item ${item.wmTallyName} confirmed as its twin (${WM_LINK_LABEL[item.wmLink ?? 'MANUAL'].toLowerCase()})`);
    return item;
  });
}

const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason') });

/**
 * POST /api/items/:id/world-market/unlink — the WM- item becomes its own World Market-only product, taking the
 * product's World Market stock with it. Only before anything used that stock (orders, transfers, receipts…).
 */
export function unlinkWm(itemId: string, input: unknown, actorId: string) {
  const { reason } = parse(reasonSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.worldMarketEdit, 'World Market links');
    const item = findItem(db, itemId);
    if (!item.wmTallyName || item.wmLink === 'WM_ONLY') throw conflict('NOT_LINKED', `${item.name} has no linked World Market item.`);
    const wmIds = wmGodownIds(db);
    const used = itemUsage(db, item.id, wmIds);
    if (used.length) throw conflict('WM_STOCK_USED', `${item.name}'s World Market stock is already used by ${used.join(', ')}: it can no longer be unlinked.`);
    const wmName = item.wmTallyName;
    const created: StockItem = {
      ...item,
      id: uid('item'),
      sku: uniqueSku(db, `${item.sku}-WM`),
      name: freeName(db, wmName.replace(WM_PREFIX, '').trim()),
      shortCode: null,
      tallyName: null,
      wmTallyName: wmName,
      wmLink: 'WM_ONLY',
      wmCheck: false,
      wmNote: `Unlinked from ${item.name}: ${reason}`,
    };
    db.items.push(created);
    // The WM- item keeps the product's prices until real price lists arrive (A3).
    for (const p of db.prices.filter((x) => x.itemId === item.id)) db.prices.push({ ...p, id: `${created.id}-${p.priceLevel}`, itemId: created.id });
    for (const b of db.batches) if (b.itemId === item.id && wmIds.has(b.godownId)) b.itemId = created.id;
    item.wmTallyName = null;
    item.wmLink = null;
    item.wmCheck = false;
    audit(db, actorId, null, 'WM_LINK_REMOVED', `${item.name} unlinked from ${wmName}: ${created.name} (${created.sku}) is now a World Market-only product with the World Market stock; ${reason}`);
    return created;
  });
}

const linkSchema = z.object({ targetItemId: z.string().min(1, 'Choose the main product') });

/**
 * POST /api/items/:id/world-market/link — a World Market-only product becomes the World Market stock of a main
 * product. Refused when the units or GST rates differ, when the target already has a WM- item, or once the
 * WM-only product has been used anywhere (it is removed: its stock moves to the target).
 */
export function linkWm(wmItemId: string, input: unknown, actorId: string) {
  const { targetItemId } = parse(linkSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.worldMarketEdit, 'World Market links');
    const wm = findItem(db, wmItemId);
    const target = findItem(db, targetItemId);
    if (wm.wmLink !== 'WM_ONLY' || !wm.wmTallyName) throw conflict('NOT_WM_ONLY', `${wm.name} is not a World Market-only product.`);
    if (target.id === wm.id || target.wmLink === 'WM_ONLY') throw badRequest('TARGET_WM_ONLY', `${target.name} is World Market-only itself: choose a product with a Main Location item.`);
    if (target.wmTallyName) throw conflict('ALREADY_LINKED', `${target.name} is already linked to ${target.wmTallyName}.`);
    if (target.primaryUom !== wm.primaryUom) throw badRequest('UNIT_DIFFERS', `Units differ: ${wm.wmTallyName} is in ${wm.primaryUom}, ${target.name} in ${target.primaryUom}. Fix the unit in Tally first.`);
    if (target.gstRate !== wm.gstRate) throw badRequest('GST_DIFFERS', `GST rates differ: ${wm.wmTallyName} ${wm.gstRate}%, ${target.name} ${target.gstRate}%. Fix the rate in Tally first.`);
    const used = itemUsage(db, wm.id);
    if (used.length) throw conflict('WM_STOCK_USED', `${wm.name} is already used by ${used.join(', ')}: it can no longer be merged into another product.`);
    let moved = 0;
    for (const b of db.batches.filter((x) => x.itemId === wm.id)) {
      const same = db.batches.find((x: ItemBatch) => x.itemId === target.id && x.godownId === b.godownId && x.batchNumber === b.batchNumber);
      moved = round3(moved + b.qtyPhysical);
      if (same) {
        same.qtyPhysical = round3(same.qtyPhysical + b.qtyPhysical);
        db.batches.splice(db.batches.indexOf(b), 1);
      } else b.itemId = target.id;
    }
    db.items.splice(db.items.indexOf(wm), 1);
    db.prices = db.prices.filter((p) => p.itemId !== wm.id);
    target.wmTallyName = wm.wmTallyName;
    target.wmLink = 'MANUAL';
    target.wmCheck = false;
    target.wmNote = null;
    if (!wm.dormant) target.dormant = false; // an active WM- item makes the product active
    audit(db, actorId, null, 'WM_LINK_ADDED', `${wm.wmTallyName} linked to ${target.name}: its World Market stock (${moved} ${target.primaryUom}) is now ${target.name}'s; ${wm.name} (${wm.sku}) removed`);
    return target;
  });
}

function uniqueSku(db: Readonly<Database>, sku: string) {
  let s = sku;
  for (let n = 2; db.items.some((i) => i.sku === s); n++) s = `${sku}${n}`;
  return s;
}
