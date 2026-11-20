/** A footer action of a document dialog: `rank` 1 is the most important; `danger` cancels or undoes something. */
export interface RankedAction {
  key: string;
  rank: number;
  danger?: boolean;
}

/**
 * Below 640 px a dialog footer keeps its main actions as buttons and puts the rest under a More menu, so up to eight
 * buttons never wrap into a wall on a phone. With `keep` actions or fewer, all stay buttons (no More). Otherwise the
 * `keep` highest-ranked actions that are not dangerous stay buttons, and the rest go under More, most important first and
 * the dangerous ones last (a cancel is never one tap away by accident). From 640 px every action is a button, as before.
 */
export function splitPhoneActions<T extends RankedAction>(actions: readonly T[], keep = 2): { buttons: ReadonlySet<string>; more: T[] } {
  const byRank = [...actions].sort((a, b) => Number(!!a.danger) - Number(!!b.danger) || a.rank - b.rank);
  if (actions.length <= keep) return { buttons: new Set(actions.map((a) => a.key)), more: [] };
  const buttons = new Set(
    byRank
      .filter((a) => !a.danger)
      .slice(0, keep)
      .map((a) => a.key),
  );
  return { buttons, more: byRank.filter((a) => !buttons.has(a.key)) };
}
