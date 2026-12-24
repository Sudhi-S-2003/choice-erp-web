// Whether this browser shows the sidebar from 1024 px, or the one-line strip in its place: a wide register then has the sidebar's
// 256 px too (24 Dec 2026: at 1276 px, the owner's window, most registers were cut on the right). Kept per browser, not per
// person: it is about the size of this screen. Below 1024 px the strip always shows.
import { create } from 'zustand';

const KEY = 'choice.menuHidden';
const read = () => {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false; // no window (a test), or storage blocked: the sidebar shows
  }
};

interface MenuShown {
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
}

export const useMenuShown = create<MenuShown>((set) => ({
  hidden: read(),
  setHidden: (hidden) => {
    try {
      window.localStorage.setItem(KEY, hidden ? '1' : '0');
    } catch {
      // Not kept: it holds until the page is loaded again
    }
    set({ hidden });
    // The button pressed is gone with its menu: the keyboard goes on from its counterpart
    window.requestAnimationFrame(() => document.getElementById(MENU_TOGGLE)?.focus());
  },
}));

/** The id both buttons carry (only one is on the page): Hide menu in the sidebar, Menu in the strip. */
export const MENU_TOGGLE = 'menu-toggle';
