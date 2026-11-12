import { round3 } from './calc';
import { formatQty } from './format';

interface HasLines {
  items: { requestedQty: number; item: { primaryUom: string } }[];
}

/** Units grouped by UOM, e.g. "17 Pack · 12.500 Kg" (item weights are not in the schema yet). */
export function unitsSummary(orders: HasLines[]) {
  const byUom = new Map<string, number>();
  for (const o of orders) for (const l of o.items) byUom.set(l.item.primaryUom, round3((byUom.get(l.item.primaryUom) ?? 0) + l.requestedQty));
  return [...byUom.entries()].map(([u, q]) => `${formatQty(q, Number.isInteger(q) ? 0 : 3)} ${u}`).join(' · ');
}
