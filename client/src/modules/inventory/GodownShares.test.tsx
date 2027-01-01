import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GodownShare } from '../../domain/views';
import { GodownShares, stillToCheck } from './GodownShares';

const share = (over: Partial<GodownShare>): GodownShare => ({ godownId: 'g1', name: 'Chackai', linesToPick: 2, done: false, person: null, checkedAt: null, ...over });

describe('an order picked in several godowns', () => {
  const shares = [share({ done: true, linesToPick: 0, person: 'Manoj Kumar', checkedAt: '2026-12-31T05:00:00Z' }), share({ godownId: 'g2', name: 'World Market', linesToPick: 1 })];

  it('says who checked their part, and what is left in the other', () => {
    const html = renderToStaticMarkup(<GodownShares shares={shares} open="g1" />);
    expect(html).toContain('Checked by Manoj');
    expect(html).toContain('1 line to pick');
    expect(stillToCheck(shares)).toBe('World Market');
  });

  it('draws nothing for an order of one godown', () => {
    expect(renderToStaticMarkup(<GodownShares shares={shares.slice(0, 1)} open={null} />)).toBe('');
  });
});
