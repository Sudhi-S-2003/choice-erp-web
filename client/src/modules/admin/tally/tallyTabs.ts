// The Tally sync page's parts, as data: its tabs (../TallySync.tsx) and the screen search's sub-pages of Tally sync
// (layouts/deskNav.tsx) read this one list, so the two cannot drift. Each part but the first is ?tab=<part> on the page.
export const TALLY_BASE = '/admin/settings/tally';

export type TallyTab = 'overview' | 'jobs' | 'differences' | 'night' | 'numbers' | 'reading' | 'names' | 'connections';

export interface TallyTabDef {
  value: TallyTab;
  label: string;
  /** Only for whoever runs the sync (DESK_ACCESS.tallyRun); the others view. */
  run?: boolean;
  /** Other words people type in the screen search. */
  keywords?: string;
}

export const TALLY_TABS: readonly TallyTabDef[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'jobs', label: 'Jobs', keywords: 'queue failed sent vouchers' },
  { value: 'differences', label: 'Differences', keywords: 'mismatch compare' },
  { value: 'night', label: 'Night check', keywords: 'nightly compare' },
  // 0.2.0 step 4-5: the number gaps (Look again) and the opening-bills read at cut-over
  { value: 'numbers', label: 'Numbers', keywords: 'gaps voucher numbers' },
  { value: 'reading', label: 'Reading', keywords: 'opening bills ledger balances read' },
  { value: 'names', label: 'Names', keywords: 'name fixes ledgers items' },
  { value: 'connections', label: 'Connections', run: true, keywords: 'setup connector company' },
];

/** A part's address: the page itself for the first part, else ?tab=<part>. */
export const tallyTabTo = (tab: TallyTab) => (tab === 'overview' ? TALLY_BASE : `${TALLY_BASE}?tab=${tab}`);
