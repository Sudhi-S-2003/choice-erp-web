// Whether a CSS media query matches now, kept in step as the window resizes or a phone turns. For a screen that must
// mount one layout or the other (order entry's line cards below 640 px, its grid from there), where hiding one with CSS
// would leave two copies of every field and its focus target. Plain CSS (`sm:hidden`) is the better tool everywhere else.
import { useCallback, useSyncExternalStore } from 'react';

/** `fallback` where there is no matchMedia (a test DOM): the desktop answer unless the screen says otherwise. */
export function useMediaQuery(query: string, fallback = true): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  const read = () => (typeof window === 'undefined' || !window.matchMedia ? fallback : window.matchMedia(query).matches);
  return useSyncExternalStore(subscribe, read, () => fallback);
}

/** Tailwind's `sm` breakpoint (640 px) and up. */
export const SM_UP = '(min-width: 640px)';
/** From 1024 px (Tailwind `lg`): the sidebar shows. */
export const LG_UP = '(min-width: 1024px)';
