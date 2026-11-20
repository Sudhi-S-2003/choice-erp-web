// The godowns a picker offers for new work (U16, 19 Nov 2026): the PO's "Receive into" offered inactive API test godowns.
import { describe, expect, it } from 'vitest';
import { mainGodownOf, usableGodowns } from './godown';

const godowns = [
  { id: 'gdn-old', active: false },
  { id: 'gdn-main', active: true },
  { id: 'gdn-tsta' },
  { id: 'gdn-moved', active: false },
];

describe('usableGodowns', () => {
  it('offers the active godowns only, in the order the API lists them', () => {
    expect(usableGodowns(godowns).map((g) => g.id)).toEqual(['gdn-main', 'gdn-tsta']);
  });

  it('keeps an inactive godown a saved record already names, in its place', () => {
    expect(usableGodowns(godowns, ['gdn-moved', null, undefined]).map((g) => g.id)).toEqual(['gdn-main', 'gdn-tsta', 'gdn-moved']);
  });

  it('adds nothing for a kept id the book does not have', () => {
    expect(usableGodowns(godowns, ['gdn-other-book']).map((g) => g.id)).toEqual(['gdn-main', 'gdn-tsta']);
  });

  it('gives an empty list while the godowns load', () => {
    expect(usableGodowns([], ['gdn-main'])).toEqual([]);
  });
});

describe('mainGodownOf', () => {
  it('takes the first active godown, not an inactive one listed before it', () => {
    expect(mainGodownOf(godowns)).toBe('gdn-main');
  });
});
