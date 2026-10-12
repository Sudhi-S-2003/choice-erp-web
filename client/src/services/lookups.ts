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

/** GET /api/items?search= — SKU or description. */
export function searchItems(search = '') {
  const db = getDb();
  return db.items.filter((i) => matches(search, [i.name, i.sku, i.hsnCode])).map((i) => toItemView(db, i));
}

export function getItem(id: string) {
  const db = getDb();
  const item = db.items.find((i) => i.id === id);
  return item ? toItemView(db, item) : null;
}

export const listGodowns = () => getDb().godowns;
export const listUsers = () => getDb().users;
export const listCompanies = () => getDb().companies;
