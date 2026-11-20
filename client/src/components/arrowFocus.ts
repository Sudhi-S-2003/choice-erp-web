import type { KeyboardEvent } from 'react';

const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

/**
 * A row of tabs (`role="tablist"`): Left and Right (Up and Down too), Home and End move to the previous, next, first and
 * last tab and choose it, as screen readers announce for tabs. Tab still moves through them one by one. Put it on the
 * list's onKeyDown.
 */
export function arrowFocus(e: KeyboardEvent<HTMLElement>, selector = '[role="tab"]') {
  if (!MOVE_KEYS.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.hasAttribute('disabled'));
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (at < 0 || items.length < 2) return;
  e.preventDefault();
  const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (back ? -1 : 1) + items.length) % items.length;
  items[next].focus();
  items[next].click();
}
