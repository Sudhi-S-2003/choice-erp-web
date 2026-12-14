// The toolbar's marks (blog redesign, 13 Dec 2026): what each puts round the words chosen, and what is selected after.
import { describe, expect, it } from 'vitest';
import { applyMark } from './textMarks';

const chosen = (r: { value: string; start: number; end: number }) => r.value.slice(r.start, r.end);

describe('the editor toolbar marks', () => {
  it('puts bold and code round the words chosen, keeping them chosen', () => {
    const b = applyMark('Close Tally first.', 6, 11, 'bold');
    expect(b.value).toBe('Close **Tally** first.');
    expect(chosen(b)).toBe('Tally');
    const c = applyMark('Run setup.exe now', 4, 13, 'code');
    expect(c.value).toBe('Run `setup.exe` now');
    expect(chosen(c)).toBe('setup.exe');
  });

  it('takes the mark off words already in it', () => {
    const off = applyMark('Close **Tally** first.', 8, 13, 'bold');
    expect(off.value).toBe('Close Tally first.');
    expect(chosen(off)).toBe('Tally');
    expect(applyMark('a `b` c', 3, 4, 'code').value).toBe('a b c');
  });

  it('with nothing chosen, puts a placeholder in the mark, selected to type over', () => {
    const b = applyMark('Hello ', 6, 6, 'bold');
    expect(b.value).toBe('Hello **bold words**');
    expect(chosen(b)).toBe('bold words');
  });

  it('makes a link of the words and selects the address to type', () => {
    const l = applyMark('See the setup guide.', 8, 19, 'link');
    expect(l.value).toBe('See the [setup guide](https://).');
    expect(chosen(l)).toBe('https://');
    const empty = applyMark('', 0, 0, 'link');
    expect(empty.value).toBe('[words](https://)');
    expect(chosen(empty)).toBe('words');
  });

  it('keeps a selection made backwards or past the end inside the text', () => {
    expect(applyMark('abc', 3, 1, 'bold').value).toBe('a**bc**');
    expect(applyMark('abc', 2, 99, 'code').value).toBe('ab`c`');
  });
});
