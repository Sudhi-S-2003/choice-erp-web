// A2: World Market (WM-) items. CTL's Tally has one godown; World Market stock sits in twin stock items named
// `WM-<item>` (tally-mapping.md §6). The app shows one product with stock in both godowns: Main posts to the plain
// item (`tallyName`), World Market to the WM- item (`wmTallyName`). The link labels and the Tally name for a product's
// stock in a godown.
import type { Godown, StockItem, WmLink } from '../types';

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
