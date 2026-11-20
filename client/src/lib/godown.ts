/** "Godown 1 (Chackai)" → "Chackai" */
export const shortGodown = (name: string) => /\(([^)]+)\)/.exec(name)?.[1] ?? name;

/**
 * A1: the book's main godown, the default for new orders, logs and counts: its first active one (the API lists them by
 * code), else its first. Empty while the godowns load.
 */
export const mainGodownOf = (godowns: readonly { id: string; active?: boolean }[]) => (godowns.find((g) => g.active !== false) ?? godowns[0])?.id ?? '';

/**
 * The godowns a picker offers for new work: the active ones, since an inactive godown keeps its history but takes no new
 * stock or documents (A1). `keep` adds any a record already names (a saved PO's godown that has since gone inactive), so
 * the picker still shows the value it holds. useGodowns lists inactive ones too, for history (U16, 19 Nov 2026).
 */
export const usableGodowns = <G extends { id: string; active?: boolean }>(godowns: readonly G[], keep: readonly (string | null | undefined)[] = []): G[] =>
  godowns.filter((g) => g.active !== false || keep.includes(g.id));

/** Short unit labels used in tight grid cells. */
export const shortUom = (uom: string) => ({ Pack: 'Pk', Nos: 'Nos', Kg: 'Kg', Tin: 'Tin', Roll: 'Roll' })[uom] ?? uom;
