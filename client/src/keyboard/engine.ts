// The keyboard engine: one keydown listener on the window and a stack of scopes (the shell, then a screen, then an open
// dialog). The innermost scope that has the key handles it; a dialog blocks every scope below it, as the page behind it is
// inert. Letters with Ctrl or Alt are matched on the physical key (`KeyG`), so the keys work on any keyboard layout. Keys
// are ignored while an IME composes, and a held key acts once unless the catalogue says it repeats.
import { KEYS, type KeyId } from './keys';

export interface Binding {
  id: KeyId;
  /** Return false to let a scope below handle the key after all. */
  run: (e: KeyboardEvent) => void | boolean;
}

interface Scope {
  name: string;
  bindings: readonly Binding[];
  blocking: boolean;
}

const scopes: Scope[] = [];
const listeners = new Set<() => void>();
let installed = false;

/** How a key press is written in the catalogue: `Alt+G`, `Ctrl+F8`, `Shift+Enter`, `Esc`, `Down`, `?`. */
export function comboOf(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string | null {
  const { key, code } = e;
  // The browser's autofill sends a keydown with no key at all (26 Dec 2026)
  if (!key) return null;
  if (key === 'Control' || key === 'Alt' || key === 'Shift' || key === 'Meta' || key === 'AltGraph') return null;
  let name: string;
  let shiftCounts = true;
  if (/^Key[A-Z]$/.test(code)) name = code.slice(3);
  else if (/^Digit\d$/.test(code)) name = code.slice(5);
  else if (/^F\d{1,2}$/.test(key)) name = key;
  else if (key === 'Enter') name = 'Enter'; // the numpad's Enter too
  else if (key === 'Escape' || key === 'Esc') name = 'Esc';
  else if (key.startsWith('Arrow')) name = key.slice(5);
  else if (key === 'PageDown') name = 'PgDn';
  else if (key === 'PageUp') name = 'PgUp';
  else if (key === ' ') name = 'Space';
  else if (key.length === 1) {
    name = key; // a symbol such as `?`: Shift is part of typing it, so it is not written
    shiftCounts = false;
  } else name = key; // Tab, Home, End, Delete, Backspace
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey && shiftCounts) parts.push('Shift');
  parts.push(name);
  return parts.join('+');
}

/** Typing in a field: plain keys belong to the field. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(target.type);
  return false;
}

export function worksInField(id: KeyId, combo: string): boolean {
  const inFields = KEYS[id].inFields;
  return inFields === true || (Array.isArray(inFields) && inFields.includes(combo));
}

function onKeyDown(e: KeyboardEvent) {
  if (e.isComposing || e.defaultPrevented) return;
  const combo = comboOf(e);
  if (!combo) return;
  const typing = isTypingTarget(e.target);
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    for (const binding of scope.bindings) {
      const def = KEYS[binding.id];
      if (!(def.keys as readonly string[]).includes(combo)) continue;
      if (typing && !worksInField(binding.id, combo)) continue;
      if (e.repeat && !('repeat' in def && def.repeat)) {
        e.preventDefault(); // holding F4 submits once
        return;
      }
      if (binding.run(e) === false) continue;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (scope.blocking) return;
  }
}

/** The keys that work now, rebuilt only when the stack changes: a stable value for React between changes. */
let snapshot: readonly { scope: string; id: KeyId }[] = [];

function changed() {
  snapshot = activeKeys();
  listeners.forEach((l) => l());
}

export const activeKeysSnapshot = () => snapshot;

/**
 * Adds a scope; the returned function removes it. A `base` scope (the shell's keys that work everywhere) goes to the bottom
 * of the stack, under every screen and dialog: React registers a screen's keys before those of the frame around it, so on a
 * fresh page load the frame's would otherwise land on top and take keys the screen claims (F4 opened Contra on order
 * entry and scan review after a reload).
 */
export function pushScope(name: string, bindings: readonly Binding[], blocking = false, base = false): () => void {
  if (!installed && typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
    installed = true;
  }
  const scope: Scope = { name, bindings, blocking };
  if (base) scopes.unshift(scope);
  else scopes.push(scope);
  changed();
  return () => {
    const at = scopes.indexOf(scope);
    if (at >= 0) scopes.splice(at, 1);
    changed();
  };
}

/** An open dialog: nothing below it answers keys until it closes. */
export const blockKeysBelow = () => pushScope('dialog', [], true);

/** The keys that work right now, innermost first, stopping at a dialog: for the help overlay. */
export function activeKeys(): { scope: string; id: KeyId }[] {
  const out: { scope: string; id: KeyId }[] = [];
  const seen = new Set<KeyId>();
  for (let i = scopes.length - 1; i >= 0; i--) {
    for (const b of scopes[i].bindings) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      out.push({ scope: scopes[i].name, id: b.id });
    }
    if (scopes[i].blocking) break;
  }
  return out;
}

/** For tests: the engine's own handler, without a window. */
export const _handleForTests = onKeyDown;
export const _resetForTests = () => scopes.splice(0, scopes.length);
