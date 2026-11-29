// Which desk the menu and the desk switcher show. Some pages sit in more than one desk's menu (Reports is the sales desk's and
// also the MD dashboard's), and the desktop menu shows every group the person may open, the open desk's group first.
//
// 27 Nov 2026 (owner's report): opening Reports from the MD dashboard switched the desk to the billing counter. 29 Nov 2026
// (navigation review): the same happened for any item of another group, so the clicked group jumped to the top of the menu,
// out from under the pointer; Back did not bring the desk back; a new tab or a bookmark lost the MD's desk.
//
// So, in order:
//  1. A desk chosen on purpose (the switcher passes it in the navigation's state), or the desk this history entry showed
//     (Back and Forward), when the person may still open it.
//  2. The desk you are in, for any page the desktop menu shows (a desktop desk), or its own pages (a phone desk).
//  3. Your home desk, when its menu shows the page (a new tab, a bookmark, a link from an e-mail).
//  4. The desk that owns the page.
// Only what is shown changes: every page's own gate still checks permissions.
import { useEffect, useMemo } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { allowedDesk, DESKS, deskOf, homeDeskKey, type DeskKey } from '../auth/desks';
import { menuOffers, sidebarOffers } from '../layouts/deskNav';
import { useSession } from '../auth/session';

const KEY = 'choice.currentDesk';
const BY_ENTRY = 'choice.deskByEntry';
/** History entries remembered for Back and Forward (the newest kept). */
const ENTRIES_KEPT = 60;
/** The key React Router gives the first entry of a page loaded fresh (every fresh load alike). */
const FRESH = 'default';

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // a private window or blocked storage: this tab still remembers it in memory
  }
};

let last: DeskKey | null = (() => {
  // Written as a plain string before 29 Nov 2026
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? ((raw.startsWith('"') ? JSON.parse(raw) : raw) as DeskKey) : null;
  } catch {
    return null;
  }
})();
// Entries of fresh loads remembered before 29 Nov 2026 (the shared key) are dropped
let byEntry: [string, DeskKey][] = read<[string, DeskKey][]>(BY_ENTRY, []).filter(([k]) => k !== FRESH);

const PHONE = new Set(DESKS.filter((d) => d.phone).map((d) => d.key));

/** Whether `desk`'s menu shows the page: every group for a desktop desk, its own pages for a phone desk. */
export const deskShows = (desk: DeskKey, pathname: string) => (PHONE.has(desk) ? menuOffers(desk, pathname) : sidebarOffers(pathname) || menuOffers(desk, pathname));

export interface DeskHints {
  /** Chosen on purpose (the switcher), or the desk this history entry showed. */
  chosen?: DeskKey | null;
  /** The person's home desk. */
  home?: DeskKey | null;
  /** Whether the person may open a desk (their permissions); everything passes when not given. */
  allowed?: (desk: DeskKey) => boolean;
}

/** The desk to show for a page (the order is in the comment at the top). */
export function resolveDesk(owner: DeskKey | undefined, pathname: string, previous: DeskKey | null, shows: (desk: DeskKey, path: string) => boolean = deskShows, hints: DeskHints = {}): DeskKey | undefined {
  const ok = (d: DeskKey | null | undefined): d is DeskKey => !!d && (hints.allowed?.(d) ?? true);
  if (ok(hints.chosen)) return hints.chosen;
  if (ok(previous) && (previous === owner || shows(previous, pathname))) return previous;
  if (ok(hints.home) && !previous && shows(hints.home, pathname)) return hints.home;
  return owner;
}

function remember(desk: DeskKey | undefined, entry: string) {
  if (!desk) return;
  if (desk !== last) {
    last = desk;
    write(KEY, desk);
  }
  // Every page loaded fresh shares the key 'default': it names no one history entry, so it is never remembered
  if (entry === FRESH || byEntry.find(([k]) => k === entry)?.[1] === desk) return;
  byEntry = [...byEntry.filter(([k]) => k !== entry), [entry, desk] as [string, DeskKey]].slice(-ENTRIES_KEPT);
  write(BY_ENTRY, byEntry);
}

/** The desk shown for the current page. `owner` is the desk the route belongs to, when the caller knows it. */
export function useShownDesk(owner?: DeskKey): DeskKey | undefined {
  const location = useLocation();
  const type = useNavigationType();
  const held = useSession((s) => s.permissions);
  const { pathname, key } = location;
  const asked = (location.state as { desk?: DeskKey } | null)?.desk ?? null;
  const desk = useMemo(() => {
    const allowed = (d: DeskKey) => !!allowedDesk(held, d);
    // The desk an entry showed counts on Back and Forward only (a POP), and never for a fresh load's shared key
    const returned = type === 'POP' && key !== FRESH ? (byEntry.find(([k]) => k === key)?.[1] ?? null) : null;
    return resolveDesk(owner ?? deskOf(pathname)?.key, pathname, last, deskShows, { chosen: asked ?? returned, home: homeDeskKey(held), allowed });
  }, [owner, pathname, key, asked, held, type]);
  useEffect(() => remember(desk, key), [desk, key]);
  return desk;
}
