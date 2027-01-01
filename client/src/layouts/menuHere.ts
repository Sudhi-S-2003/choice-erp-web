// The frame's menu, with the work waiting on each item, for a page inside the frame (Home's "Waiting for you"): the counts are the
// ones the sidebar already reads, never asked for twice. Empty outside the frame.
import { createContext, useContext } from 'react';
import type { NavGroup, NavItem } from './deskNav';

const MenuHere = createContext<readonly NavGroup[]>([]);
export const MenuProvider = MenuHere.Provider;
export const useMenuHere = () => useContext(MenuHere);

export interface Waiting {
  item: NavItem;
  group: string;
}

/** The pages with work waiting, in the menu's order (the person's own desk first), but Home itself. A page listed on two desks counts once. */
export function waitingIn(menu: readonly NavGroup[]): Waiting[] {
  const seen = new Set<string>(['/']);
  return menu.flatMap((g) =>
    g.items.flatMap((item) => {
      if (!item.count || seen.has(item.to)) return [];
      seen.add(item.to);
      return [{ item, group: g.title }];
    }),
  );
}
