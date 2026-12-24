// The screen search (./screenSearch.ts): one catalogue for Go To and the phone's More screens, parts of pages found only once
// something is typed and only for a person who may open them, and a guard that no route of the app is left out of search.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DESK_ACCESS, DESK_BY_NAME } from '../auth/deskAccess';
import { ROUTES } from '../auth/routes.generated';
import { isStatutoryTab } from '../domain/statutory';
import { everyMenuGroup, PHONE_NAV } from '../layouts/deskNav';
import { PRICE_TAB_VALUES } from '../modules/admin/prices/priceTabs';
import { TALLY_TABS } from '../modules/admin/tally/tallyTabs';
import { OUTBOX_TABS } from '../modules/email/emailSections';
import { pathOf, pickItemsOf, screenCatalogue, searchScreens, type ScreenEntry } from './screenSearch';
import { SCREENS } from './screens';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL = new Set(['*']);
const shown = (entries: readonly Pick<ScreenEntry, 'label' | 'parent'>[]) => entries.map(pathOf);
const find = (held: ReadonlySet<string>, query: string) => shown(searchScreens(screenCatalogue(held), query));
/** The permission a route needs (the first of its list), so the tests follow auth/routes.generated.ts. */
const perm = (route: keyof typeof ROUTES): string => {
  const p = ROUTES[route].anyOf[0];
  if (!p) throw new Error(`no permission for ${route}`);
  return p;
};

// The supervisor desk and its own menu (Rules & settings, Tally sync), and viewing Tally; not running it, not the settings view
const SUPERVISOR_TALLY_VIEW: ReadonlySet<string> = new Set([perm('GET /orders/credit-overrides'), perm('PUT /orders/price-settings'), perm('GET /tally/console')]);

describe('one catalogue, parts only when typed', () => {
  it('lists the pages alone while nothing is typed, as Go To and More screens did', () => {
    const browse = searchScreens(screenCatalogue(ALL), '');
    expect(browse.every((e) => !e.parent)).toBe(true);
    expect(shown(browse)).toEqual(expect.arrayContaining(['Overview', 'Rules & settings', 'Tally sync', 'Purchase orders', 'Pick queue']));
    expect(shown(browse)).not.toContain('Rules & settings › Godowns');
    // Each address once
    const all = screenCatalogue(ALL);
    expect(new Set(all.map((e) => e.to)).size).toBe(all.length);
  });

  it('"god" finds Rules & settings › Godowns, "night" finds Tally sync › Night check, first, so Enter opens it', () => {
    expect(find(ALL, 'god')).toContain('Rules & settings › Godowns');
    expect(find(ALL, 'night')[0]).toBe('Tally sync › Night check');
    expect(searchScreens(screenCatalogue(ALL), 'night')[0].to).toBe('/admin/settings/tally?tab=night');
    // Its page's name finds it too, and every word must match
    expect(find(ALL, 'tally night')).toEqual(['Tally sync › Night check']);
    expect(find(ALL, 'night godowns')).toEqual([]);
  });

  it('keeps today\'s word-start matching: "cred appr" finds Credit approvals, "pprov" finds nothing', () => {
    expect(find(ALL, 'cred appr')).toContain('Credit approvals');
    expect(find(ALL, 'pprov')).toEqual([]);
  });

  it('lists a page before its parts, and a page in a menu once (never again as a part)', () => {
    const tally = searchScreens(screenCatalogue(ALL), 'tally sync');
    expect(pathOf(tally[0])).toBe('Tally sync');
    expect(tally.slice(1).every((e) => e.parent === 'Tally sync')).toBe(true);
    // Tally sync is also a settings section: as a menu page it is listed, not as "Rules & settings › Tally sync"
    expect(find(ALL, 'tally')).not.toContain('Rules & settings › Tally sync');
  });

  it('opens each tab on its own screen: every ?tab= is one its screen knows', () => {
    const parts = screenCatalogue(ALL).filter((e) => e.kind === 'part');
    // The supervisor's wildcard: Tally sync 7, Price lists 3, the statutory register 4, the discrepancy log 1. The sales desk's
    // E-mail outbox gives way to the supervisor's E-mail (notWith), so its tabs come from a sales person who reads the outbox
    const salesMail = new Set([...DESK_ACCESS.billingDesk, ...DESK_ACCESS.emailOutbox, ...DESK_ACCESS.emailSuppressionsView, ...DESK_ACCESS.emailOptOuts, ...DESK_ACCESS.noticesView]);
    const outbox = screenCatalogue(salesMail).filter((e) => e.kind === 'part' && e.to.startsWith('/billing/email?'));
    expect(parts.filter((e) => e.to.includes('?'))).toHaveLength(15);
    expect(outbox.map((e) => e.label)).toEqual(OUTBOX_TABS.map((t) => t.label));
    const tabbed = [...parts.filter((e) => e.to.includes('?')), ...outbox];
    for (const e of tabbed) {
      const [pathname, query] = e.to.split('?');
      const params = new URLSearchParams(query);
      const tab = params.get('tab');
      if (pathname === '/admin/settings/tally') expect(TALLY_TABS.map((t) => t.value)).toContain(tab);
      else if (pathname === '/purchase/prices') expect(PRICE_TAB_VALUES).toContain(tab);
      else if (pathname === '/billing/email') expect(OUTBOX_TABS.map((t) => t.value)).toContain(tab);
      else if (pathname === '/billing/statutory') expect(isStatutoryTab(tab)).toBe(true);
      else if (pathname === '/billing/discrepancies') expect(params.get('view')).toBe('log');
      else throw new Error(`a tab part on a screen this test does not know: ${e.to}`);
    }
    // Every Tally tab but the overview (the page itself) is a part, with the screen's own label
    for (const t of TALLY_TABS.filter((x) => x.value !== 'overview')) expect(parts).toContainEqual(expect.objectContaining({ to: `/admin/settings/tally?tab=${t.value}`, label: t.label, parent: 'Tally sync' }));
  });
});

describe('never shows a part the person cannot open', () => {
  it('hides a part whose own rule is not held, while its page shows', () => {
    const found = find(SUPERVISOR_TALLY_VIEW, 'tally');
    expect(found).toContain('Tally sync');
    expect(found).toContain('Tally sync › Night check');
    // Connections is for whoever runs the sync (tally:manage)
    expect(found).not.toContain('Tally sync › Connections');
    expect(find(new Set([...SUPERVISOR_TALLY_VIEW, perm('POST /tally/send-next')]), 'tally')).toContain('Tally sync › Connections');
    // Godowns needs the settings view
    expect(find(SUPERVISOR_TALLY_VIEW, 'god')).toEqual([]);
    expect(find(new Set([...SUPERVISOR_TALLY_VIEW, perm('GET /compliance/companies')]), 'god')).toEqual(['Rules & settings › Godowns']);
  });

  it('hides every part of a page the person is not offered, even when the part\'s own rule is held', () => {
    // The settings view and the discrepancy log, but neither the supervisor's menu nor the sales desk
    const held = new Set([perm('GET /compliance/companies'), perm('GET /inventory/discrepancies')]);
    const entries = screenCatalogue(held);
    expect(entries.some((e) => e.parent === 'Rules & settings' || e.parent === 'Discrepancies')).toBe(false);
    // ("god" still finds the godown desk's own pages, by its name)
    expect(find(held, 'god')).not.toContain('Rules & settings › Godowns');
    expect(find(held, 'night')).toEqual([]);
  });

  it('finds Tally sync and its tabs for whoever runs it, without the supervisor\'s menu (the Accountant, 16 Dec 2026)', () => {
    const entries = screenCatalogue(new Set([perm('GET /tally/console'), perm('POST /tally/send-next')]));
    expect(entries.some((e) => e.parent === 'Tally sync')).toBe(true);
    expect(entries.some((e) => e.parent === 'Rules & settings')).toBe(false);
  });

  it('a "new" page follows its own rule: New purchase order for those who raise them, New credit note by name', () => {
    expect(find(ALL, 'new purchase order')).toEqual(['Purchase orders › New purchase order']);
    // The purchase desk (suppliers) and reading purchase orders, not raising them
    const purchaseReader = new Set([...DESK_ACCESS.purchaseDesk, perm('GET /purchase/orders')]);
    expect(find(new Set([...purchaseReader, perm('POST /purchase/orders')]), 'new purchase order')).toEqual(['Purchase orders › New purchase order']);
    expect(find(purchaseReader, 'purchase orders')).toEqual(['Purchase orders']);
    // The wildcard does not raise credit notes (held by name)
    expect(find(ALL, 'new credit')).toEqual([]);
    expect(find(new Set([...DESK_ACCESS.billingDesk, ...DESK_BY_NAME.creditNoteRaise, perm('GET /receivables/credit-notes')]), 'new credit')).toEqual(['Credit notes › New credit note']);
  });
});

describe('Go To and More screens give the same results', () => {
  const queries = ['god', 'night', 'tally', 'cred appr', 'new', 'stock', 'e-mail', 'price', 'zzz', ''];
  it('the same screens, in the same order, for one query and one person', () => {
    for (const held of [ALL, SUPERVISOR_TALLY_VIEW, new Set(DESK_ACCESS.purchaseDesk)]) {
      const catalogue = screenCatalogue(held);
      const items = pickItemsOf(catalogue, () => undefined);
      for (const q of queries) expect(shown(searchScreens(items, q))).toEqual(shown(searchScreens(catalogue, q)));
    }
  });

  it('the open desk only changes the order, never what is found', () => {
    for (const q of queries) {
      const goTo = shown(searchScreens(screenCatalogue(ALL), q)).sort();
      expect(shown(searchScreens(screenCatalogue(ALL, 'purchase'), q)).sort()).toEqual(goTo);
    }
  });
});

describe('every route can be found (guard)', () => {
  /** Routes no search lists, each with its reason. A new screen goes in a menu, in SCREENS or as a part, not here. */
  const NOT_SEARCHED: Readonly<Record<string, string>> = {
    '/billing': 'a desk root: redirects to the desk’s first page',
    '/purchase': 'a desk root: redirects to the desk’s first page',
    '/management': 'a desk root: redirects to the desk’s first page',
    '/inventory': 'a desk root: redirects to the desk’s first page',
    '/security': 'a desk root: redirects to the desk’s first page',
    '/driver': 'a desk root: redirects to the desk’s first page',
    '/admin': 'a desk root: redirects to the supervisor’s first page',
    '/near-expiry': 'a link target resolved per person to billing’s or the godown’s Near expiry',
    '/licence': 'the licence reminder’s link, resolved to the person’s staff page',
    '/driver/trip-end': 'a step of the driver’s trip, opened from the run sheet once the stops are done',
    '/sign-in': 'before sign-in',
    '/set-password': 'before sign-in',
    '/forgot-password': 'before sign-in',
    '/reset-password': 'before sign-in',
  };
  const routesIn = (file: string) => [...readFileSync(path.join(SRC, file), 'utf8').matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
  const staticRoutes = [...new Set([...routesIn('desks/deskRoutes.tsx'), ...routesIn('real/mainRoutes.tsx'), ...routesIn('real/RealApp.tsx')])].filter((r) => !r.includes(':') && r !== '*');
  const bare = (to: string) => to.split('?')[0];
  // Every address the catalogue can list, for anyone: the main screens, every menu page, the phone pages, and every part
  const searchable = new Set<string>();
  for (const s of SCREENS) {
    searchable.add(s.route);
    for (const c of s.children ?? []) searchable.add(bare(c.to));
  }
  for (const g of everyMenuGroup())
    for (const i of g.items) {
      searchable.add(i.to);
      for (const c of i.children ?? []) searchable.add(bare(c.to));
    }
  for (const pages of Object.values(PHONE_NAV)) for (const p of pages) searchable.add(p.to);

  it('reads the route tables (the test is looking at the real files)', () => {
    expect(staticRoutes.length).toBeGreaterThan(80);
    expect(staticRoutes).toContain('/admin/settings/godowns');
  });

  it('lists every static route in a menu, in SCREENS or as a part, unless it is excused with a reason', () => {
    const missing = staticRoutes.filter((r) => !searchable.has(r) && !(r in NOT_SEARCHED));
    expect(missing).toEqual([]);
  });

  it('excuses only routes that exist and that search does not list, and lists no address the app does not have', () => {
    for (const r of Object.keys(NOT_SEARCHED)) {
      expect(staticRoutes).toContain(r);
      expect(searchable.has(r)).toBe(false);
    }
    expect([...searchable].filter((to) => !staticRoutes.includes(to))).toEqual([]);
  });
});
