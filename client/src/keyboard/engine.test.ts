import { afterEach, describe, expect, it, vi } from 'vitest';
import { _handleForTests, _resetForTests, activeKeys, comboOf, pushScope } from './engine';
import { KEYS } from './keys';

type FakeKey = Partial<KeyboardEvent> & { key: string; code: string };
const press = (k: FakeKey) => {
  const e = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, defaultPrevented: false, target: null, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...k };
  _handleForTests(e as unknown as KeyboardEvent);
  return e;
};

afterEach(() => _resetForTests());

describe('comboOf', () => {
  it('is nothing for the keydown a browser sends when it fills in a password: it has no key', () => {
    expect(comboOf({ ctrlKey: false } as KeyboardEvent)).toBeNull();
  });

  it('matches letters on the physical key, so any layout works', () => {
    expect(comboOf({ key: 'g', code: 'KeyG', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('Alt+G');
    expect(comboOf({ key: 'п', code: 'KeyG', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('Alt+G');
  });
  it('writes function keys, Esc, arrows and pages as the catalogue does', () => {
    const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(comboOf({ ...base, key: 'F8', code: 'F8', ctrlKey: true })).toBe('Ctrl+F8');
    expect(comboOf({ ...base, key: 'Escape', code: 'Escape' })).toBe('Esc');
    expect(comboOf({ ...base, key: 'ArrowDown', code: 'ArrowDown' })).toBe('Down');
    expect(comboOf({ ...base, key: 'PageDown', code: 'PageDown' })).toBe('PgDn');
    expect(comboOf({ ...base, key: 'Enter', code: 'NumpadEnter' })).toBe('Enter');
    expect(comboOf({ ...base, key: 'Enter', code: 'Enter', shiftKey: true })).toBe('Shift+Enter');
  });
  it('does not write Shift for a symbol typed with it', () => {
    expect(comboOf({ key: '?', code: 'Slash', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false })).toBe('?');
  });
  it('ignores a modifier pressed alone', () => {
    expect(comboOf({ key: 'Alt', code: 'AltLeft', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBeNull();
  });
});

describe('the scope stack', () => {
  it('the innermost scope with the key handles it', () => {
    const shell = vi.fn();
    const screen = vi.fn();
    pushScope('shell', [{ id: 'goTo', run: shell }]);
    pushScope('screen', [{ id: 'goTo', run: screen }]);
    const e = press({ key: 'g', code: 'KeyG', altKey: true });
    expect(screen).toHaveBeenCalledOnce();
    expect(shell).not.toHaveBeenCalled();
    expect(e.preventDefault).toHaveBeenCalled();
  });
  it('the shell (a base scope) stays under a screen that registered first, as on a fresh page load', () => {
    // React runs a screen's effects before its frame's: on a reload the screen registers F4 first, then the shell
    const contra = vi.fn();
    const submit = vi.fn();
    pushScope('screen', [{ id: 'orderSubmit', run: submit }]);
    pushScope('shell', [{ id: 'contra', run: contra }], false, true);
    press({ key: 'F4', code: 'F4' });
    expect(submit).toHaveBeenCalledOnce();
    expect(contra).not.toHaveBeenCalled();
  });
  it('a handler returning false lets the scope below have it', () => {
    const shell = vi.fn();
    pushScope('shell', [{ id: 'goTo', run: shell }]);
    pushScope('screen', [{ id: 'goTo', run: () => false }]);
    press({ key: 'g', code: 'KeyG', altKey: true });
    expect(shell).toHaveBeenCalledOnce();
  });
  it('an open dialog blocks every scope below it', () => {
    const shell = vi.fn();
    pushScope('shell', [{ id: 'switchBook', run: shell }]);
    const unblock = pushScope('dialog', [], true);
    press({ key: 'F3', code: 'F3' });
    expect(shell).not.toHaveBeenCalled();
    expect(activeKeys()).toEqual([]);
    unblock();
    press({ key: 'F3', code: 'F3' });
    expect(shell).toHaveBeenCalledOnce();
  });
  it('a held key acts once', () => {
    const run = vi.fn();
    pushScope('screen', [{ id: 'contra', run }]);
    press({ key: 'F4', code: 'F4' });
    const held = press({ key: 'F4', code: 'F4', repeat: true });
    expect(run).toHaveBeenCalledOnce();
    expect(held.preventDefault).toHaveBeenCalled();
  });
  it('nothing happens while an IME composes', () => {
    const run = vi.fn();
    pushScope('screen', [{ id: 'switchBook', run }]);
    press({ key: 'F3', code: 'F3', isComposing: true });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('the catalogue', () => {
  it('never takes a key the browser or the system keeps', () => {
    const reserved = ['Ctrl+N', 'Ctrl+T', 'Ctrl+W', 'Ctrl+Tab', 'Alt+F4', 'F11', 'F12', 'Ctrl+R', ...Array.from({ length: 9 }, (_, i) => `Ctrl+${i + 1}`)];
    const used = Object.values(KEYS).flatMap((k) => k.keys as readonly string[]);
    expect(used.filter((k) => reserved.includes(k))).toEqual([]);
  });
  it('gives no global key two meanings', () => {
    const global = Object.values(KEYS).filter((k) => k.group === 'Everywhere' || k.group === 'Vouchers' || k.group === 'Messages');
    const keys = global.flatMap((k) => k.keys as readonly string[]);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
