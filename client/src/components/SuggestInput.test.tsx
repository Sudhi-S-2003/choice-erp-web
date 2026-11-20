// The suggestion box: which suggestions show for the text (every word, those that start with it first, each once, never
// the text itself), its keys (Up, Down, Enter, Esc), and the combobox it draws.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { filterSuggestions, SUGGEST_LIMIT, suggestKey, SuggestInput } from './SuggestInput';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const GROUPS = ['Rice', 'Basmati rice', 'Sugar', 'Rice bran oil', 'Sunflower oil', 'rice', '  ', 'Atta'];

describe('which suggestions show', () => {
  it('offers them all, each once and none blank, for empty text', () => {
    expect(filterSuggestions(GROUPS, '')).toEqual(['Rice', 'Basmati rice', 'Sugar', 'Rice bran oil', 'Sunflower oil', 'Atta']);
  });

  it('puts those that start with the text first, then the rest that hold every word', () => {
    expect(filterSuggestions(GROUPS, 'ri')).toEqual(['Rice', 'Rice bran oil', 'Basmati rice']);
    expect(filterSuggestions(GROUPS, 'oil')).toEqual(['Rice bran oil', 'Sunflower oil']);
    expect(filterSuggestions(GROUPS, 'oil sun')).toEqual(['Sunflower oil']);
  });

  it('does not suggest what is already typed', () => {
    expect(filterSuggestions(GROUPS, 'rice')).toEqual(['Rice bran oil', 'Basmati rice']);
    expect(filterSuggestions(['Atta'], 'ATTA ')).toEqual([]);
  });

  it('shows at most the limit', () => {
    const many = Array.from({ length: 80 }, (_, i) => `Group ${i}`);
    expect(filterSuggestions(many, '')).toHaveLength(SUGGEST_LIMIT);
    expect(filterSuggestions(many, 'group', 5)).toHaveLength(5);
  });
});

describe('suggestion keys', () => {
  it('Down opens on the first and moves on, wrapping', () => {
    expect(suggestKey('ArrowDown', false, -1, 3)).toEqual({ move: 0 });
    expect(suggestKey('ArrowDown', true, 0, 3)).toEqual({ move: 1 });
    expect(suggestKey('ArrowDown', true, 2, 3)).toEqual({ move: 0 });
  });

  it('Up opens on the last and moves back, wrapping', () => {
    expect(suggestKey('ArrowUp', false, -1, 3)).toEqual({ move: 2 });
    expect(suggestKey('ArrowUp', true, 2, 3)).toEqual({ move: 1 });
    expect(suggestKey('ArrowUp', true, 0, 3)).toEqual({ move: 2 });
  });

  it('Enter takes the marked one, and otherwise goes on as Enter does', () => {
    expect(suggestKey('Enter', true, 1, 3)).toEqual({ pick: 1 });
    expect(suggestKey('Enter', true, -1, 3)).toBeNull();
    expect(suggestKey('Enter', false, 1, 3)).toBeNull();
  });

  it('Esc closes an open list, and is the dialog’s when the list is closed', () => {
    expect(suggestKey('Escape', true, 0, 3)).toEqual({ close: true });
    expect(suggestKey('Escape', false, -1, 3)).toBeNull();
  });

  it('does nothing with no suggestions, and leaves other keys to the box', () => {
    expect(suggestKey('ArrowDown', false, -1, 0)).toBeNull();
    expect(suggestKey('Tab', true, 0, 3)).toBeNull();
    expect(suggestKey('a', true, 0, 3)).toBeNull();
  });
});

describe('the suggestion box', () => {
  it('is a combobox with its list closed, named and passing input props on', () => {
    const html = renderToStaticMarkup(<SuggestInput id="group" value="Ri" onChange={() => undefined} suggestions={GROUPS} ariaLabel="Group" maxLength={40} name="group" />);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain('maxLength="40"');
    expect(html).toContain('name="group"');
    expect(html).toContain('role="listbox"');
    expect(html).toContain('aria-label="Group: suggestions"');
    expect(html).not.toContain('role="option"');
    expect(html).toMatch(/class="input"/);
  });
});
