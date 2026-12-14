// The Rules & settings sections, as data: the settings' own tabs (SettingsPage.tsx) and the screen search's sub-pages of
// Rules & settings (layouts/deskNav.tsx) both read this one list, so a section added here is found by search too. Each shows
// for the permissions it needs (auth/deskAccess.ts): the supervisor edits, the MD views some.
import { Building2, Hash, Landmark, PlugZap, RefreshCw, SlidersHorizontal, Store, Tags, Upload, UsersRound, Warehouse, type LucideIcon } from 'lucide-react';
import type { Permission } from '../../auth/permissions.generated';
import { DESK_ACCESS } from '../../auth/deskAccess';

export interface SettingsSection {
  to: string;
  label: string;
  icon: LucideIcon;
  need: readonly Permission[];
  /** Other words people type in the screen search. */
  keywords?: string;
}

export const SETTINGS_HOME = '/admin/settings';

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { to: SETTINGS_HOME, label: 'Credit & compliance', icon: SlidersHorizontal, need: DESK_ACCESS.rulesSettings, keywords: 'limits warning overdue discount margin ledger' },
  { to: '/admin/settings/company', label: 'Company master', icon: Building2, need: DESK_ACCESS.settingsView, keywords: 'gstin address bank seller' },
  { to: '/admin/settings/godowns', label: 'Godowns', icon: Warehouse, need: DESK_ACCESS.settingsView, keywords: 'warehouse bins racks stores' },
  { to: '/admin/settings/numbering', label: 'Document numbering', icon: Hash, need: DESK_ACCESS.numbering, keywords: 'series numbers invoice prefix' },
  { to: '/admin/settings/opening', label: 'Opening balances', icon: Upload, need: DESK_ACCESS.openingBalances, keywords: 'import csv stock bills cut over' },
  // A2: WM- links (CTL; the tab says when a company has no World Market) and collection owners.
  { to: '/admin/settings/world-market', label: 'World Market items', icon: Store, need: DESK_ACCESS.worldMarketView, keywords: 'wm links' },
  { to: '/admin/settings/owners', label: 'Collection owners', icon: UsersRound, need: DESK_ACCESS.settingsView, keywords: 'collectors dues customers' },
  // A3: price lists per level and customer prices (purchase edits them from its own desk).
  { to: '/admin/settings/prices', label: 'Price lists', icon: Tags, need: DESK_ACCESS.settingsView, keywords: 'rates levels customer prices' },
  // A4: per-company banks (Contra) and expense heads (petty cash).
  { to: '/admin/settings/cash', label: 'Banks & expense heads', icon: Landmark, need: DESK_ACCESS.settingsView, keywords: 'petty cash contra' },
  // A5: the Tally sync (the supervisor runs it, the MD views it).
  { to: '/admin/settings/tally', label: 'Tally sync', icon: RefreshCw, need: DESK_ACCESS.tallyView },
  // 0.1.0 (P6b): the connector of each Tally PC
  { to: '/admin/settings/external-apps', label: 'External apps', icon: PlugZap, need: DESK_ACCESS.externalApps, keywords: 'connector tally pc keys' },
];
