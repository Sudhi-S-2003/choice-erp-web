// The "Tally" filter of a document list (?tally=, the services' own filter): where each document's voucher is in Tally now. A
// cancelled voucher keeps its number; a deleted one (Removed) gives it up, and Tally may use it again for another document.
import type { FilterFacet } from './SearchFilterBar';

export const TALLY_STANDINGS = ['IN_TALLY', 'CANCELLED', 'REMOVED'] as const;
export type TallyStanding = (typeof TALLY_STANDINGS)[number];

const LABEL: Record<TallyStanding, string> = { IN_TALLY: 'In Tally', CANCELLED: 'Cancelled in Tally', REMOVED: 'Removed in Tally' };
export const TALLY_OPTIONS = TALLY_STANDINGS.map((value) => ({ value, label: LABEL[value] }));
/** The choice that filters nothing. */
export const ANY_IN_TALLY = 'Any Tally status';

export const tallyFacet = (value: TallyStanding | '', onChange: (value: TallyStanding | '') => void): FilterFacet => ({
  id: 'tally',
  label: 'Tally',
  value,
  onChange: (v) => onChange(v as TallyStanding | ''),
  allLabel: ANY_IN_TALLY,
  options: TALLY_OPTIONS,
});
