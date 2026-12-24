// 0.2.0 step 4-5: the one shared place a document number shows: the number, the amber "Number pending from Tally" chip, the
// "From Tally" badge, and "No number in Tally" for a voucher brought in without one. Rendered on the server.
import type { ReactElement } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { TallyChipView } from '../domain/tally';
import { DocNo, FromTallyBadge, NumberPendingChip } from './DocNo';

const chip = vi.hoisted(() => ({ data: null as TallyChipView | null }));
vi.mock('../hooks/useApi', () => ({ useTallyChip: () => chip }));

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

/** The markup without React's text separators (<!-- -->), so a sentence reads whole. */
const html = (el: ReactElement) => render(el).replace(/<!-- -->/g, '');

describe('NumberPendingChip', () => {
  it('is one amber chip saying the number is pending from Tally', () => {
    const out = html(<NumberPendingChip />);
    expect(out).toContain('data-number-pending');
    expect(out).toContain('Number pending from Tally');
    expect(out).toMatch(/amber/);
  });

  it('short, it says "Number pending" and still tells a screen reader "from Tally"', () => {
    const out = html(<NumberPendingChip short />);
    expect(out).toContain('Number pending');
    expect(out).toContain('<span class="sr-only"> from Tally</span>');
  });
});

describe('FromTallyBadge', () => {
  it('shows only for a document brought in from Tally', () => {
    expect(html(<FromTallyBadge origin="TALLY" />)).toContain('From Tally');
    expect(html(<FromTallyBadge origin="CHOICE_ERP" />)).toBe('');
    expect(html(<FromTallyBadge origin={null} />)).toBe('');
  });
});

describe('DocNo', () => {
  it('shows the number, with no chip', () => {
    const out = html(<DocNo no="CW-00012/26-27" />);
    expect(out).toContain('CW-00012/26-27');
    expect(out).toContain('font-mono');
    expect(out).not.toContain('data-number-pending');
  });

  it('shows the pending chip in place of a missing number, never a blank or "null"', () => {
    for (const no of [null, undefined, '']) {
      const out = html(<DocNo no={no} />);
      expect(out).toContain('data-number-pending');
      expect(out).not.toContain('null');
    }
  });

  it('beside a document from Tally, the "From Tally" badge', () => {
    const out = html(<DocNo no="CW-7" origin="TALLY" />);
    expect(out).toContain('CW-7');
    expect(out).toContain('From Tally');
  });

  it('a voucher from Tally with no number there says "No number in Tally", not pending', () => {
    const out = html(<DocNo no={null} origin="TALLY" />);
    expect(out).toContain('No number in Tally');
    expect(out).not.toContain('data-number-pending');
    expect(out).toContain('From Tally');
  });
});

describe('a document that is not sent to Tally (0.3.0)', () => {
  const tally = { kind: 'SALES', docId: 'o1' } as const;
  it('says "No number", never pending', () => {
    chip.data = { label: 'Not sent to Tally: before the sync start', tone: 'slate', notSent: true };
    const out = html(<DocNo no={null} tally={tally} short />);
    expect(out).toContain('No number');
    expect(out).not.toContain('data-number-pending');
  });

  it('is pending while its chip is not read, or says it is on its way; and its number shows once it has one', () => {
    for (const data of [null, { label: 'Queued', tone: 'slate' as const }]) {
      chip.data = data;
      expect(html(<DocNo no={null} tally={tally} short />)).toContain('data-number-pending');
    }
    expect(html(<DocNo no="CW-10171/26-27" tally={tally} />)).toContain('CW-10171/26-27');
  });
});
