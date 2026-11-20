import { useEffect } from 'react';

const FIELDS = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled]), select:not([disabled]), textarea:not([disabled])';
const CONTROLS = 'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
const SECTIONS = 'form, fieldset, section, [role="group"], .card';

const shown = (el: HTMLElement) => el.getClientRects().length > 0 && !el.closest('[inert], [aria-hidden="true"]');
const first = (root: HTMLElement, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].find(shown) ?? null;
const pick = (root: HTMLElement) => first(root, FIELDS) ?? first(root, CONTROLS);

/**
 * Keyboard focus is never dropped on the page. When the control that has focus disappears or is switched off (a form
 * resets after a save and its button goes or turns disabled, a row is removed), the browser leaves focus on <body> and a
 * keyboard user loses their place. This
 * puts it back: on the first field (else the first control) of the nearest form, section or card still on the screen,
 * else on the screen's content (`<main id="main" tabIndex={-1}>`). A dialog returns focus itself, and a new screen
 * focuses its content (real/AppShell.tsx, real/Desks.tsx), so neither is touched here. Used once in each frame.
 */
export function useFocusRecovery() {
  useEffect(() => {
    let last: HTMLElement | null = null;
    let chain: HTMLElement[] = [];
    let path = '';
    let pending = false;
    // Only for keyboard use: after a tap, focusing a field would open a phone's on-screen keyboard
    let byKeyboard = false;
    const onKeyDown = () => (byKeyboard = true);
    const onPointerDown = () => (byKeyboard = false);

    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || t === document.body) return;
      last = t;
      path = location.pathname;
      chain = [];
      for (let p = t.parentElement; p; p = p.parentElement) chain.push(p);
    };

    // Gone from the page, switched off (the save button once the form is cleared) or hidden: focus has fallen to <body>
    const dropped = (el: HTMLElement) => !el.isConnected || (el as HTMLButtonElement).disabled || el.getClientRects().length === 0;

    const recover = () => {
      pending = false;
      const lost = last;
      if (!lost || !dropped(lost)) return;
      last = null;
      if (document.activeElement && document.activeElement !== document.body) return;
      if (document.querySelector('dialog[open]')) return;
      const main = document.querySelector<HTMLElement>('main[tabindex="-1"]');
      if (!main) return;
      // Another screen: its content takes focus (the frames do the same)
      if (location.pathname !== path) return main.focus({ preventScroll: true });
      const inside = chain.filter((p) => p.isConnected && p !== main && main.contains(p));
      const section = inside.find((p) => p.matches(SECTIONS) && pick(p));
      const near = section ?? inside.find((p) => pick(p));
      ((near && pick(near)) ?? main).focus({ preventScroll: true });
    };

    // A removal or a switch-off shows up as a DOM change; the check runs after React and a closing dialog have placed focus
    const observer = new MutationObserver(() => {
      if (!pending && byKeyboard && last && document.activeElement === document.body && dropped(last)) {
        pending = true;
        setTimeout(recover, 0);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'class'] });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);
}
