// The screen search: one catalogue of every screen a person may open, and one search over it, for Go To and Switch To (Ctrl+K,
// Ctrl+G, ./shell.tsx) and the phone's More screens (layouts/DesktopFrame.tsx). The catalogue is data only: the main screens
// (./screens.ts SCREENS), the desks' menus (layouts/deskNav.tsx) and the phone desks' pages, each with the parts it names
// (`children`: a sub-page, a "new" page, a tab). A part shows only where its page shows and only to a person who also passes
// its own checks (rule.md, section 1: what a person may not open is never shown). Parts are found once something is typed,
// never in the browse list. Each address is listed once: a page in a menu wins over the same address as a part.
import { desksFor, type DeskKey } from '../auth/desks';
import { checksFor, childOpens, deskNav, NO_COUNTS, PHONE_NAV, type NavChild, type NavChecks, type PhoneDesk } from '../layouts/deskNav';
import { matches, type PickItem } from './PickerDialog';
import { screensFor } from './screens';

export interface ScreenEntry {
  /** Unique in the catalogue (the address). */
  key: string;
  /** A main screen (./screens.ts), a desk's page (its menu or phone bar), or a part of either. */
  kind: 'screen' | 'page' | 'part';
  label: string;
  /** Where it opens: a path, with ?tab= for a tab. */
  to: string;
  /** Its desk's menu group, or the main screens' group (You, Supervisor, Help, Blog). */
  group: string;
  keywords?: string;
  /** For a part: the label of the page it belongs to ("Tally sync" for Night check). */
  parent?: string;
  /** For a part: that page's address (its icon in the phone's list). */
  under?: string;
}

/** What the search reads of an entry (Go To's items carry the same fields). */
export type Searchable = Pick<ScreenEntry, 'label' | 'keywords' | 'parent'> & { group?: string };

/** The text a result shows: its path for a part ("Tally sync › Night check"), else its label. */
export const pathOf = (e: Pick<ScreenEntry, 'label' | 'parent'>) => (e.parent ? `${e.parent} › ${e.label}` : e.label);

/**
 * The search: nothing typed lists the pages alone (no parts); otherwise every entry where each word typed starts a word of its
 * label, its page's label, its keywords or its group (PickerDialog `matches`, as before), in catalogue order (pages before
 * parts), so Enter opens the first.
 */
export function searchScreens<T extends Searchable>(entries: readonly T[], query: string): T[] {
  if (!query.trim()) return entries.filter((e) => !e.parent);
  return entries.filter((e) => matches({ label: e.label, hint: e.parent, keywords: e.keywords, group: e.group }, query));
}

/** Go To's rows for catalogue entries: the same label, page, group and keywords, so its search finds what More screens finds. */
export const pickItemsOf = (entries: readonly ScreenEntry[], open: (to: string) => void): PickItem[] =>
  entries.map((e) => ({ key: `page-${e.key}`, label: e.label, group: e.group, keywords: e.keywords, parent: e.parent, onSelect: () => open(e.to) }));

/**
 * The screens a person may open, pages first (the main screens, then the desks' menus with `desk`'s group first, then the phone
 * desks' pages), then every part of them that also passes its own checks. Each address once.
 */
export function screenCatalogue(held: ReadonlySet<string>, desk: DeskKey = 'billing'): ScreenEntry[] {
  const checks: NavChecks = checksFor(held);
  const pages: ScreenEntry[] = [];
  const parts: { child: NavChild; parent: string; under: string; group: string }[] = [];
  const seen = new Set<string>();
  const page = (e: Omit<ScreenEntry, 'key' | 'kind'>, kind: 'screen' | 'page', children: readonly NavChild[] = []) => {
    if (!seen.has(e.to)) {
      seen.add(e.to);
      pages.push({ ...e, key: e.to, kind });
    }
    for (const child of children) if (childOpens(child, checks)) parts.push({ child, parent: e.label, under: e.to, group: e.group });
  };
  for (const s of screensFor(held)) page({ label: s.label, to: s.route, group: s.group, keywords: s.keywords }, 'screen', s.children);
  for (const g of deskNav(desk, checks, NO_COUNTS)) for (const i of g.items) page({ label: i.label, to: i.to, group: g.title, keywords: i.keywords }, 'page', i.children);
  for (const d of desksFor(held))
    if (d.phone && d.key in PHONE_NAV) for (const p of PHONE_NAV[d.key as PhoneDesk]) if (p.reads.some((r) => checks.reads(r))) page({ label: p.label, to: p.to, group: d.label }, 'page');
  const out = [...pages];
  for (const { child, parent, under, group } of parts) {
    if (seen.has(child.to)) continue;
    seen.add(child.to);
    out.push({ key: child.to, kind: 'part', label: child.label, to: child.to, group, keywords: child.keywords, parent, under });
  }
  return out;
}
