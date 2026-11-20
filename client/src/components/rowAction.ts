import type { KeyboardEvent } from 'react';

/**
 * A table row that opens something on a click opens it from the keyboard too: the row is a Tab stop, and Enter or Space
 * on it does what a click does. A key pressed on a control inside the row (a link, a tick box) is left to that control.
 * Spread it on the `<tr>` and add ROW_FOCUS to its classes. Mouse and touch work as before.
 */
export function rowAction(open: () => void) {
  return {
    tabIndex: 0,
    onClick: open,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); // Space would scroll the page
        open();
      }
    },
  };
}

/** Where the keyboard is: a ring just inside the row's edge and a tint, shown for keyboard focus only. */
export const ROW_FOCUS = 'focus-visible:bg-brand-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500';
