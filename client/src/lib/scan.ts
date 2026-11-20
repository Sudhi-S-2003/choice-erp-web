// What a scanner reads, as the godown service compares it (inventory-godown-service verify: the item's EAN or SKU,
// trimmed and case-insensitive, with no GS1 parsing).

/**
 * A scanned code as the service compares it: trimmed, no spaces, upper case. A GS1 carton code (`01` + a 14-digit GTIN,
 * with or without brackets) becomes its EAN-13, because the service matches the item's EAN or SKU and parses no GS1.
 */
export function scannable(raw: string): string {
  const code = raw.replace(/\s+/g, '').toUpperCase();
  const gs1 = /^\(?01\)?(\d{14})/.exec(code);
  if (gs1) return gs1[1].startsWith('0') ? gs1[1].slice(1) : gs1[1];
  return code;
}

/** Whether a scanned code is this line's item: its carton barcode (EAN) or its SKU. */
export function matchesScan(l: { item: { sku: string }; barcode?: string | null }, code: string): boolean {
  const barcode = l.barcode;
  return (!!barcode && barcode.replace(/\s+/g, '').toUpperCase() === code) || l.item.sku.replace(/\s+/g, '').toUpperCase() === code;
}
