// No key the app shows may be one the browser keeps (web walk, 14 Dec 2026: the sidebar said Alt+G for Go To, and in Chrome
// Alt+G opens the Gemini panel before the page sees it; Ctrl+G worked)
import { describe, expect, it } from 'vitest';
import { _handleForTests, _resetForTests, pushScope } from './engine';
import { BROWSER_KEEPS, KEYS, keyHint, type KeyId } from './keys';

describe('keys the browser keeps', () => {
  it('no action is shown with one, and every action has a key that reaches the page', () => {
    for (const id of Object.keys(KEYS) as KeyId[]) {
      expect(BROWSER_KEEPS, id).not.toContain(keyHint(id));
      expect(KEYS[id].keys.some((k) => !BROWSER_KEEPS.includes(k)), id).toBe(true);
    }
  });

  it('Go To is shown as Ctrl+K, and Ctrl+K opens it', () => {
    expect(keyHint('goTo')).toBe('Ctrl+K');
    const open = { called: 0 };
    pushScope('shell', [{ id: 'goTo', run: () => void open.called++ }], false, true);
    const e = { key: 'k', code: 'KeyK', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, defaultPrevented: false, target: null, preventDefault: () => {}, stopPropagation: () => {} };
    _handleForTests(e as unknown as KeyboardEvent);
    expect(open.called).toBe(1);
    _resetForTests();
  });
});
