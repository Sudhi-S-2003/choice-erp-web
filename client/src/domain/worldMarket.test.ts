import { describe, expect, it } from 'vitest';
import { goesBackTo, takesBack } from './worldMarket';

const main = { id: 'main', tallyPosting: 'MAIN_LOCATION' as const };
const market = { id: 'wm', tallyPosting: 'WM_ITEMS' as const };

describe('where returned goods may go back to', () => {
  it('an item both godowns keep: any godown open now', () => {
    expect([takesBack({ wmLink: 'EXACT' }, main), takesBack({ wmLink: 'EXACT' }, market), takesBack({ wmLink: null }, main)]).toEqual([true, true, true]);
  });

  it('an item only World Market keeps: World Market, or nowhere while the other godown is open', () => {
    expect([takesBack({ wmLink: 'WM_ONLY' }, market), takesBack({ wmLink: 'WM_ONLY' }, main)]).toEqual([true, false]);
  });

  it('one return with goods of both: each item goes where it is kept, when the person works there', () => {
    const at = (wmLink: 'EXACT' | 'WM_ONLY', theirs: (typeof main | typeof market)[]) => goesBackTo<typeof main | typeof market>({ wmLink }, main, theirs)?.id ?? null;
    expect([at('EXACT', [main, market]), at('WM_ONLY', [main, market]), at('WM_ONLY', [main])]).toEqual(['main', 'wm', null]);
  });
});
