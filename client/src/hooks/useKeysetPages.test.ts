// Previous and Next over cursors: a page opens only once the page before it answered with its cursor.
import { describe, expect, it } from 'vitest';
import { learnCursor, reachable } from './useKeysetPages';

describe('the cursors of a list kept on a screen', () => {
  it('opens page 1 always, and the next page once its cursor is known', () => {
    expect(reachable({}, 1)).toBe(true);
    expect(reachable({}, 2)).toBe(false);
    const chain = learnCursor({}, 1, 'c2');
    expect(reachable(chain, 2)).toBe(true);
    expect(reachable(chain, 3)).toBe(false);
  });
  it('keeps every cursor seen, so Previous goes back exactly, and changes nothing on the last page', () => {
    const chain = learnCursor(learnCursor({}, 1, 'c2'), 2, 'c3');
    expect(chain).toEqual({ 2: 'c2', 3: 'c3' });
    expect(learnCursor(chain, 3, null)).toBe(chain);
    expect(learnCursor(chain, 1, 'c2')).toBe(chain);
  });
});
