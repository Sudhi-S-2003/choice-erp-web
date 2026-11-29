// A product chosen from GET /inventory/items searched on the server as you type (one page of matches per pause, the item picker
// of hooks/useApi.ts), never the whole catalogue: the godown's damage, stock document and transfer forms and scan review
// (29 Nov 2026: each read every item and every batch of the book before). The chosen one's name stays shown whatever the
// last search found. `unavailable` greys out a product that cannot be chosen here, with the reason ("No stock in this
// godown"). Keys and touch are the shared dropdown's (SearchSelect.tsx); `large` gives the phone desks' 48 px field.
import { useMemo, useState } from 'react';
import type { ItemView } from '../domain/views';
import { useItemPicker } from '../hooks/useApi';
import { moreMatches, SearchSelect, type SelectOption } from './SearchSelect';

/** The search's products as the dropdown lists them: the name, the SKU (and why one cannot be chosen) under it. */
export function itemChoices(rows: readonly ItemView[], unavailable?: (item: ItemView) => string | null): SelectOption[] {
  return rows.map((i) => {
    const why = unavailable?.(i) ?? null;
    return { value: i.id, label: i.name, hint: why ? `${i.sku} · ${why}` : i.sku, disabled: !!why };
  });
}

/**
 * A scanned line's choices (scan review): with nothing typed, the engine's candidates; with a search, the server's matches.
 * The candidates come first, best match first, each saying how well it matched; every choice says its code and SKU.
 */
export function rankedItemChoices(rows: readonly ItemView[], candidates: readonly { itemId: string; score: number }[]): SelectOption[] {
  const score = new Map(candidates.map((c) => [c.itemId, c.score]));
  return [...rows]
    .sort((a, b) => (score.get(b.id) ?? -1) - (score.get(a.id) ?? -1))
    .map((i) => {
      const s = score.get(i.id);
      return { value: i.id, label: `${i.shortCode ? `${i.shortCode} · ` : ''}${i.name}`, hint: [i.sku, s !== undefined ? `${Math.round(s * 100)}% match` : null].filter(Boolean).join(' · ') };
    });
}

/** The godown's stock of the item on the shelf there (reserved and quarantined included); 0 when it holds none. */
export const physicalAt = (item: Pick<ItemView, 'stock'>, godownId: string) => item.stock.find((s) => s.godownId === godownId)?.physical ?? 0;

interface Props {
  value: string | null;
  onChange: (item: ItemView) => void;
  /** The chosen product's name when the current answer may not hold it (it came from a link or a saved line). */
  selectedName?: string | null;
  /** Each product's near-expiry badge is of this godown (the service's own `godownId`). */
  godownId?: string;
  unavailable?: (item: ItemView) => string | null;
  /** Show dormant products too. */
  showDormant?: boolean;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  large?: boolean;
  disabled?: boolean;
  className?: string;
}

export function ItemSearchField({ value, onChange, selectedName, godownId, unavailable, showDormant, id, ariaLabel, placeholder = 'Search item name or SKU…', large, disabled, className }: Props) {
  // null until the field first opens: nothing is asked before someone looks
  const [text, setText] = useState<string | null>(null);
  const found = useItemPicker(text ?? '', { godownId: godownId || undefined, showDormant }, text !== null);
  const rows = found.data?.rows;
  const options = useMemo(() => itemChoices(rows ?? [], unavailable), [rows, unavailable]);
  return (
    <SearchSelect
      id={id}
      ariaLabel={ariaLabel}
      value={value ?? ''}
      onChange={(itemId) => {
        const item = rows?.find((r) => r.id === itemId);
        if (item) onChange(item);
      }}
      options={options}
      search
      onSearch={setText}
      loading={found.isFetching}
      more={moreMatches(options.length, found.data?.total, found.data?.capped)}
      selectedLabel={selectedName ?? undefined}
      placeholder={placeholder}
      searchPlaceholder="Name, SKU, brand or code"
      large={large}
      disabled={disabled}
      className={className}
    />
  );
}
