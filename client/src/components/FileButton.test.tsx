// Choosing a file: which dropped files `accept` takes, the chosen files in a few words, what is said about files left
// out, and the button it draws (the file input hidden behind it).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { acceptsFile, chosenText, droppedProblem, FileButton } from './FileButton';

const file = (name: string, type = '') => ({ name, type });

describe('what accept takes', () => {
  it('takes anything without accept', () => {
    expect(acceptsFile(file('a.exe'), undefined)).toBe(true);
    expect(acceptsFile(file('a.exe'), ' ')).toBe(true);
  });

  it('matches name endings, exact types and type families, in any case', () => {
    expect(acceptsFile(file('Prices.CSV'), '.csv,text/csv')).toBe(true);
    expect(acceptsFile(file('prices', 'text/csv'), '.csv,text/csv')).toBe(true);
    expect(acceptsFile(file('prices.xlsx', 'application/vnd.ms-excel'), '.csv,text/csv')).toBe(false);
    expect(acceptsFile(file('cheque.jpg', 'image/jpeg'), 'image/*')).toBe(true);
    expect(acceptsFile(file('bill.pdf', 'application/pdf'), 'image/jpeg,image/png,image/webp,application/pdf')).toBe(true);
    expect(acceptsFile(file('notes.txt', 'text/plain'), 'image/*')).toBe(false);
  });
});

describe('the chosen files in words', () => {
  it('names up to three, then counts the rest', () => {
    expect(chosenText([file('prices.csv')])).toBe('prices.csv');
    expect(chosenText([file('a.pdf'), file('b.pdf')])).toBe('a.pdf and b.pdf');
    expect(chosenText([file('a.pdf'), file('b.pdf'), file('c.pdf')])).toBe('a.pdf, b.pdf and c.pdf');
    expect(chosenText([file('a.pdf'), file('b.pdf'), file('c.pdf'), file('d.pdf')])).toBe('a.pdf, b.pdf and 2 more files');
    expect(chosenText(['a', 'b', 'c', 'd', 'e'].map((n) => file(`${n}.pdf`)))).toBe('a.pdf, b.pdf and 3 more files');
    expect(chosenText([])).toBe('');
  });
});

describe('dropped files left out', () => {
  it('says nothing when every file was taken', () => {
    expect(droppedProblem(0, 0, false)).toBeNull();
    expect(droppedProblem(1, 1, false)).toBeNull();
    expect(droppedProblem(3, 3, true)).toBeNull();
  });

  it('says when no file was a kind taken here', () => {
    expect(droppedProblem(1, 0, false)).toBe('That kind of file is not taken here.');
    expect(droppedProblem(2, 0, true)).toBe('None of those files is a kind taken here.');
  });

  it('says when only one is taken, or how many were left out', () => {
    expect(droppedProblem(2, 2, false)).toBe('Only one file is taken here: the first that fits was used.');
    expect(droppedProblem(2, 1, false)).toBe('1 file left out: not a kind taken here.');
    expect(droppedProblem(5, 2, true)).toBe('3 files left out: not a kind taken here.');
  });
});

describe('FileButton', () => {
  it('draws the app’s button over a hidden file input that keeps accept, multiple and capture', () => {
    const html = renderToStaticMarkup(<FileButton label="Take a photo" accept="image/*" capture="environment" multiple onFiles={() => undefined} />);
    expect(html).toMatch(/<input type="file" accept="image\/\*" multiple="" capture="environment" tabindex="-1" class="hidden"\/>/);
    expect(html).toContain('data-variant="secondary"');
    expect(html).toContain('Take a photo');
  });

  it('shows a name the screen holds, with a button that removes it', () => {
    const html = renderToStaticMarkup(<FileButton label="Choose a CSV file" fileName="prices.csv" onFiles={() => undefined} />);
    expect(html).toContain('prices.csv');
    expect(html).toContain('aria-label="Remove prices.csv"');
    expect(renderToStaticMarkup(<FileButton label="Choose" fileName="prices.csv" showChosen={false} onFiles={() => undefined} />)).not.toContain('Remove');
    expect(renderToStaticMarkup(<FileButton label="Choose" onFiles={() => undefined} />)).not.toContain('Remove');
  });
});
