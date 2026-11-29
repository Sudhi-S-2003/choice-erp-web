// The searched product field of the godown forms and scan review (29 Nov 2026: each read the whole catalogue and every batch
// before): what a search offers, the godown's shelf stock, a scanned line's ranked choices, and the field as drawn on the server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ItemView } from '../domain/views';
import { ItemSearchField, itemChoices, physicalAt, rankedItemChoices } from './ItemSearchField';

vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const state = { me: null, activeCompany: 'CTL', permissions: new Set<string>(['inventory:stock_read']) };
  const useSession = Object.assign(<T,>(select: (s: typeof state) => T) => select(state), { getState: () => state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const item = (id: string, name: string, extra: Partial<ItemView> = {}) =>
  ({ id, sku: `SKU-${id}`, name, shortCode: null, stock: [{ godownId: 'g1', physical: 4, reserved: 1, quarantined: 0, available: 3 }], ...extra }) as unknown as ItemView;

describe('itemChoices', () => {
  it('lists each product by name with its SKU, and greys one out with the reason', () => {
    const rows = [item('a', 'Mayo'), item('b', 'Ketchup', { stock: [] })];
    const out = itemChoices(rows, (i) => (physicalAt(i, 'g1') > 0 ? null : 'No stock in this godown'));
    expect(out).toEqual([
      { value: 'a', label: 'Mayo', hint: 'SKU-a', disabled: false },
      { value: 'b', label: 'Ketchup', hint: 'SKU-b · No stock in this godown', disabled: true },
    ]);
    expect(itemChoices(rows).every((o) => !o.disabled)).toBe(true);
  });

  it("reads the godown's shelf stock, none for a godown it is not in", () => {
    expect(physicalAt(item('a', 'Mayo'), 'g1')).toBe(4);
    expect(physicalAt(item('a', 'Mayo'), 'g2')).toBe(0);
  });
});

describe('rankedItemChoices', () => {
  it("puts a scanned line's candidates first, best match first, each with how well it matched", () => {
    const rows = [item('x', 'Other'), item('a', 'Mayo', { shortCode: 'MAY' }), item('b', 'Mayo lite')];
    const out = rankedItemChoices(rows, [
      { itemId: 'b', score: 0.42 },
      { itemId: 'a', score: 0.91 },
    ]);
    expect(out.map((o) => o.value)).toEqual(['a', 'b', 'x']);
    expect(out[0]).toEqual({ value: 'a', label: 'MAY · Mayo', hint: 'SKU-a · 91% match' });
    expect(out[2].hint).toBe('SKU-x');
  });
});

describe('ItemSearchField', () => {
  it('shows the chosen product by name and asks the server nothing until it is opened', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ItemSearchField value="a" selectedName="Mayo" onChange={() => undefined} large />
      </QueryClientProvider>,
    );
    expect(html).toContain('Mayo');
    expect(html).toContain('input-lg');
    // The search's query is there but not asked: it waits for the list to open
    expect(qc.getQueryCache().getAll().every((q) => q.isDisabled())).toBe(true);
  });
});
