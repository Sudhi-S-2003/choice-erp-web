// The short-list control: the native select's letter jump on the closed field, the app's own list with a mouse, and a
// native select in the field's look under a finger.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { NativeSelect, Select, typeaheadMatch, type SelectChoice } from './Select';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const PLACES: SelectChoice[] = [
  { value: 'TVM', label: 'Thiruvananthapuram' },
  { value: 'KNR', label: 'Kannur' },
  { value: 'KTM', label: 'Kottayam' },
  { value: 'KZD', label: 'Kozhikode', disabled: true },
  { value: 'KLM', label: 'Kollam' },
  { value: 'EKM', label: 'Ernakulam' },
];

describe('letter jump', () => {
  it('moves to the next option starting with the letter, wrapping, as a native select does', () => {
    expect(typeaheadMatch(PLACES, 'TVM', 'k')).toBe('KNR');
    expect(typeaheadMatch(PLACES, 'KNR', 'k')).toBe('KTM');
    expect(typeaheadMatch(PLACES, 'KTM', 'K')).toBe('KLM'); // Kozhikode is off
    expect(typeaheadMatch(PLACES, 'KLM', 'k')).toBe('KNR');
    expect(typeaheadMatch(PLACES, '', 'e')).toBe('EKM');
  });

  it('cycles on the same letter typed again', () => {
    expect(typeaheadMatch(PLACES, 'KNR', 'kk')).toBe('KTM');
  });

  it('finds a word typed quickly, staying on the current option when it fits', () => {
    expect(typeaheadMatch(PLACES, 'TVM', 'kol')).toBe('KLM');
    expect(typeaheadMatch(PLACES, 'KLM', 'kol')).toBe('KLM');
    expect(typeaheadMatch(PLACES, 'TVM', 'ko')).toBe('KTM');
  });

  it('finds nothing for a letter no option starts with', () => {
    expect(typeaheadMatch(PLACES, 'TVM', 'z')).toBeNull();
    expect(typeaheadMatch(PLACES, 'TVM', 'kozh')).toBeNull(); // only a disabled option
    expect(typeaheadMatch([], '', 'a')).toBeNull();
  });
});

describe('Select', () => {
  it('with a mouse, is the app’s own select-only list field', () => {
    const html = renderToStaticMarkup(<Select id="place" name="place" value="KNR" onChange={() => undefined} options={PLACES} />);
    expect(html).toContain('id="place"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('Kannur');
    expect(html).not.toContain('type="search"'); // no search box for a short list
    expect(html).toContain('<input type="hidden" name="place" value="KNR"/>');
    expect(html).toMatch(/^<span class="contents">/);
  });

  it('under a finger, is a native select in the field’s look', () => {
    const html = renderToStaticMarkup(<NativeSelect id="place" value="KNR" onChange={() => undefined} options={PLACES} large />);
    expect(html).toMatch(/^<select id="place"/);
    expect(html).toContain('class="input-lg pr-9"');
    expect(html).toContain('<option value="KZD" disabled="" class="text-slate-900">Kozhikode</option>');
    expect(html).not.toContain('Choose…');
  });

  it('shows the placeholder for a value no option has', () => {
    const html = renderToStaticMarkup(<NativeSelect value="" onChange={() => undefined} options={PLACES} placeholder="Choose a district" />);
    expect(html).toMatch(/<option value="" disabled=""[^>]*>Choose a district<\/option>/);
    expect(html).toContain('text-slate-400');
  });
});
