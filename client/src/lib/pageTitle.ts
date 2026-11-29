// The browser tab's title for the open page: "Orders · Choice ERP" (29 Nov 2026, navigation review: every tab read
// "Choice ERP", so several open tabs could not be told apart and a screen reader heard no page name on arrival).
import { useEffect } from 'react';

export const APP_NAME = 'Choice ERP';

/** "<label> · Choice ERP", or the app's name alone. */
export const pageTitle = (label?: string | null) => (label ? `${label} · ${APP_NAME}` : APP_NAME);

/** The open page's own name, from the tab's title ("Rules & settings"), or null on a title with none. */
export const pageNameNow = () => {
  const name = typeof document === 'undefined' ? '' : document.title.split(' · ')[0]?.trim();
  return name && name !== APP_NAME ? name : null;
};

/**
 * Moves the focus to the page's main area after a change of page, named after the page first, so a screen reader says where
 * it arrived ("Rules & settings, main") instead of an unnamed region (29 Nov 2026, navigation review). The page's heading is
 * not used: a page drawn a moment later (a lazy screen, its data) would not have it yet.
 */
export function focusMain(main: HTMLElement | null) {
  if (!main) return;
  const name = pageNameNow();
  if (name) main.setAttribute('aria-label', name);
  else main.removeAttribute('aria-label');
  main.focus({ preventScroll: true });
}

/** Sets the tab's title while the page is open. A page that names itself more exactly (a blog post) sets its own. */
export function usePageTitle(label?: string | null) {
  useEffect(() => {
    document.title = pageTitle(label);
  }, [label]);
}
