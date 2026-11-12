// Master data & lookups. Mirrors api-specification.md §2.
import { getDb } from './db';
import { toCustomerView, toItemView } from './views';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Fuzzy-ish match: every search token must appear in one of the fields. */
function matches(search: string, fields: (string | null | undefined)[]) {
  const tokens = search.toLowerCase().split(/\s+/).filter(Boolean).map(norm);
  const hay = fields.map((f) => norm(f ?? '')).join('|');
  return tokens.every((t) => hay.includes(t));
}

/** GET /api/customers?search= — name, phone, GSTIN, area, code. */
export function searchCustomers(search = '') {
  const db = getDb();
  return db.customers.filter((c) => matches(search, [c.name, c.phone, c.gstin, c.area, c.code])).map((c) => toCustomerView(db, c));
}

/** C2: an exact 3-letter shorthand match ("mff" → MFF), case-insensitive. */
export const isExactCode = (search: string, code: string | null) => !!code && search.trim().toUpperCase() === code;

/**
 * GET /api/items?search= — shorthand code, SKU or description (C2: the code too). An exact code
 * match comes first; the rest keep the item master's order.
 */
export function searchItems(search = '') {
  const db = getDb();
  return rankItems(db.items, search).map((i) => toItemView(db, i));
}

export function getItem(id: string) {
  const db = getDb();
  const item = db.items.find((i) => i.id === id);
  return item ? toItemView(db, item) : null;
}

export const listGodowns = () => getDb().godowns;
/** A1: the open company's godowns that take new stock and documents (inactive ones keep their history). */
export const activeGodowns = () => getDb().godowns.filter((g) => g.active !== false);
/** A1: the company's main godown — the default for new orders, counts and receipts (CTL Main, FS Main). */
export const mainGodownId = () => (activeGodowns()[0] ?? getDb().godowns[0])?.id ?? '';
export const listUsers = () => getDb().users;

/** Billing's product search rule, shared with the order-entry combobox: exact code first, then code / name / SKU matches. */
export function rankItems<T extends { name: string; sku: string; shortCode: string | null; hsnCode?: string }>(items: T[], search: string) {
  if (!search.trim()) return items;
  return items
    .filter((i) => isExactCode(search, i.shortCode) || matches(search, [i.name, i.sku, i.hsnCode, i.shortCode]))
    .sort((a, b) => Number(isExactCode(search, b.shortCode)) - Number(isExactCode(search, a.shortCode)));
}
