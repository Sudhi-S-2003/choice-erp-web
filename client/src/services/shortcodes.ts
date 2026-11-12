// C2 point 17: 3-letter product shorthands for fast billing. A code is exactly three letters A–Z,
// stored uppercase and unique across items. Billing staff (and the supervisor) set or clear codes;
// "Suggest" derives an unused code from the item name. The billing product search ranks an exact
// code match first (services/lookups.ts).
import type { Database, StockItem } from '../types';
import { getDb, transact } from './db';
import { conflict, notFound } from './errors';
import { audit } from './orders';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requirePermission } from './roles';
import { parse, shortCodeSchema } from './schemas';

export const SHORT_CODE = /^[A-Z]{3}$/;

/** Letters-only words of a product name ("2M WHITE COMPOUND CHIPS 1KG" → WHITE, COMPOUND, CHIPS, KG). */
const words = (name: string) =>
  name
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(Boolean);

/** Candidate codes from a name, most natural first: initials, then first letters of words, then letters in order. */
export function codeCandidates(name: string): string[] {
  const ws = words(name).filter((w) => w.length > 1 || words(name).length < 3);
  const letters = ws.join('');
  const out: string[] = [];
  const add = (c: string) => SHORT_CODE.test(c) && !out.includes(c) && out.push(c);
  if (ws.length >= 3) add(ws[0][0] + ws[1][0] + ws[2][0]);
  if (ws.length >= 2) {
    add(ws[0][0] + ws[1].slice(0, 2));
    add(ws[0].slice(0, 2) + ws[1][0]);
    for (let k = 2; k < ws.length; k++) add(ws[0][0] + ws[1][0] + ws[k][0]);
  }
  const consonants = letters.slice(1).replace(/[AEIOU]/g, '');
  if (letters) add(letters[0] + consonants.slice(0, 2));
  add(letters.slice(0, 3));
  // First letter plus any two later letters, in order.
  for (let i = 1; i < letters.length; i++) for (let j = i + 1; j < letters.length; j++) add(letters[0] + letters[i] + letters[j]);
  return out;
}

/** An unused code for the item (its own current code counts as free); null when every combination is taken. */
export function suggestShortCode(db: Readonly<Database>, item: Pick<StockItem, 'id' | 'name'>): string | null {
  const taken = new Set(db.items.filter((i) => i.id !== item.id && i.shortCode).map((i) => i.shortCode));
  const first = codeCandidates(item.name).find((c) => !taken.has(c));
  if (first) return first;
  const a = words(item.name).join('')[0] ?? 'X';
  for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
    const c = a + String.fromCharCode(65 + i) + String.fromCharCode(65 + j);
    if (!taken.has(c)) return c;
  }
  return null;
}

/** GET /api/items/:id/short-code/suggest */
export function suggestFor(itemId: string) {
  const db = getDb();
  const item = db.items.find((i) => i.id === itemId);
  if (!item) throw notFound(`Item ${itemId}`);
  return suggestShortCode(db, item);
}

/** PUT /api/items/:id/short-code — set (3 letters, unique) or clear (null). Billing or the supervisor. */
export function setShortCode(itemId: string, input: unknown, actorId: string) {
  const { shortCode } = parse(shortCodeSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.shortcodes, 'Only billing staff or the supervisor can change product shorthands.');
    const item = db.items.find((i) => i.id === itemId);
    if (!item) throw notFound(`Item ${itemId}`);
    if (shortCode === item.shortCode) return item;
    const clash = shortCode ? db.items.find((i) => i.id !== item.id && i.shortCode === shortCode) : null;
    if (clash) throw conflict('CODE_TAKEN', `${shortCode} is already the shorthand for ${clash.name}.`);
    const before = item.shortCode;
    item.shortCode = shortCode;
    audit(db, actorId, null, 'SHORTCODE_SET', `${item.name} (${item.sku}): ${before ?? '—'} → ${shortCode ?? '— (cleared)'}`);
    return item;
  });
}
