// The godown a person works in (0.5.0): which is open, where it counts, and how the cache keeps two godowns apart.
import { describe, expect, it } from 'vitest';
import { chooseGodown, hashFor, inGodown, mayOpenGodown, PICKS, worksInGodown } from './godown';

describe('the godown open in a book', () => {
  it('is the one last used while it is still theirs, or their only one', () => {
    expect(chooseGodown(['a', 'b'], 'b')).toBe('b');
    expect(chooseGodown(['a'], 'b')).toBe('a');
    expect(chooseGodown('ALL', 'b')).toBe('b');
  });

  it('is asked for, never guessed, when several are theirs and none was used here', () => {
    expect([chooseGodown(['a', 'b'], null), chooseGodown(['a', 'b'], 'c'), chooseGodown('ALL', null)]).toEqual([null, null, null]);
  });

  it('is none for a person given none', () => {
    expect(chooseGodown([], 'a')).toBeNull();
    expect(chooseGodown(undefined, 'a')).toBeNull();
  });

  it('may be one they hold, never all of theirs at once', () => {
    expect([mayOpenGodown(['a'], 'a'), mayOpenGodown(['a'], 'b'), mayOpenGodown(['a', 'b'], 'ALL'), mayOpenGodown('ALL', 'b')]).toEqual([true, false, false, true]);
  });
});

describe('where the open godown counts', () => {
  it('everywhere for a godown person, only on the Godown desk for the office', () => {
    const godown = new Set([PICKS]);
    const office = new Set(['*']);
    expect([inGodown(godown, '/tasks'), inGodown(office, '/tasks')]).toEqual([true, false]);
    expect([inGodown(office, '/inventory'), inGodown(office, '/inventory/queue'), inGodown(office, '/inventory-report')]).toEqual([true, true, false]);
  });
});

describe('the APIs told the open godown', () => {
  const told = (calls: string[]) => calls.filter((call) => worksInGodown(...(call.split(' ') as [string, string])));

  it('are those that work in a godown', () => {
    const calls = ['GET /inventory/queue', 'POST /inventory/orders/o-1/verify', 'POST /inventory/returns/r-1/inspect', 'PUT /inventory/stocktake/counts/c-1/lines', 'POST /inventory/transfers', 'GET /inventory/items', 'GET /inventory/items/i-1', 'GET /inventory/items/i-1/movements', 'POST /stock-docs', 'POST /purchase/receiving/arrival', 'POST /purchase/incoming/in-1/receive', 'GET /staff/crew-board'];
    expect(told(calls)).toEqual(calls);
  });

  it('and never the company-level ones, which would refuse it', () => {
    expect(told(['POST /orders', 'GET /customers', 'GET /inventory/godowns', 'POST /inventory/items', 'GET /inventory/items/sample.csv', 'GET /inventory/price-lists', 'POST /stock-docs/d-1/approve', 'POST /inventory/stocktake/counts/c-1/approve', 'POST /purchase/orders', 'GET /purchase/suppliers', 'GET /auth/me', 'GET /staff/handovers/my'])).toEqual([]);
  });
});

describe('the cache', () => {
  it('keeps one godown apart from another and from the whole company', () => {
    const at = (id: string | null) => hashFor(() => id)(['live', 'stock']);
    expect(new Set([at('a'), at('b'), at(null)]).size).toBe(3);
  });
});
