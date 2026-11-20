// Billing's product search rule, shared with the order-entry combobox and the scan review: an exact 3-letter
// shorthand first, then code / name / SKU / HSN matches.

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Fuzzy-ish match: every search token must appear in one of the fields. */
function matches(search: string, fields: (string | null | undefined)[]) {
  const tokens = search.toLowerCase().split(/\s+/).filter(Boolean).map(norm);
  const hay = fields.map((f) => norm(f ?? '')).join('|');
  return tokens.every((t) => hay.includes(t));
}

/** C2: an exact 3-letter shorthand match ("mff" → MFF), case-insensitive. */
export const isExactCode = (search: string, code: string | null) => !!code && search.trim().toUpperCase() === code;

/** Billing's product search rule, shared with the order-entry combobox: exact code first, then code / name / SKU matches. */
export function rankItems<T extends { name: string; sku: string; shortCode: string | null; hsnCode?: string }>(items: T[], search: string) {
  if (!search.trim()) return items;
  return items
    .filter((i) => isExactCode(search, i.shortCode) || matches(search, [i.name, i.sku, i.hsnCode, i.shortCode]))
    .sort((a, b) => Number(isExactCode(search, b.shortCode)) - Number(isExactCode(search, a.shortCode)));
}
