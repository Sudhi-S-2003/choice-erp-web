// Which desk the top bar names: the desk whose group in the person's menu holds the open page, so the name and the highlighted
// item always agree. A page no menu item leads to (a phone desk's, a link from an e-mail) belongs to the desk that owns its address.
//
// Nothing is remembered. Until 23 Dec 2026 the desk was a state of its own (the last desk chosen, one per history entry) and the
// menu was arranged by it, so it could say "Supervisor" over the MD dashboard and moved the menu's groups about. Reports, the
// activity log, the staff audit and the fleet board stay with the MD dashboard (owner's report, 27 Nov 2026) because they are
// items of its group. Every page's own gate still checks permissions.
import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { DESKS, deskOf, type DeskKey } from '../auth/desks';
import { useSession } from '../auth/session';
import { menuFor, openItem, type NavGroup } from '../layouts/deskNav';

/** The desk of a page in this menu, or undefined for a page of no desk (Home, My account, the blog's posts). */
export function deskShown(menu: readonly NavGroup[], pathname: string): DeskKey | undefined {
  const group = openItem(menu, pathname)?.group.desk;
  return DESKS.find((d) => d.key === group)?.key ?? deskOf(pathname)?.key;
}

export function useShownDesk(): DeskKey | undefined {
  const held = useSession((s) => s.permissions);
  const { pathname } = useLocation();
  const menu = useMemo(() => menuFor(held), [held]);
  return deskShown(menu, pathname);
}
