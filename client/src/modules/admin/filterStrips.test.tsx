// 29 Nov 2026, the owner's review (pages showing every filter, chip row and switch at once): each list keeps one filter strip,
// the shared SearchFilterBar, with its main view as chips. Rate changes (Seen as chips, the kind a dropdown, an old link's
// several kinds and small changes as pills), Background jobs (the service as chips), the Tally jobs (the four lists as chips,
// kept in view while searching), the blog's tags and groups (Active / Inactive / All as chips) and the World Market links (the
// tiles' figures folded into one line). Rendered on the server (no DOM); the reads stay loading, which is enough for the bar.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { TallyConsoleView } from '../../api/tallyViews';
import { rateChangeFiltersOf } from '../../domain/rateChanges';
import { clearShowAndSearch, showChips } from './guides/showChips';
import Jobs from './Jobs';
import RateChanges, { rateChangePills, rateSeenChips } from './RateChanges';
import { jobListChips } from './tally/JobsPanel';
import { wmLinkedLine } from './WorldMarketItems';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>(['*']) as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const render = (el: ReactNode, url: string) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const chipOn = (html: string, label: string) => new RegExp(`aria-pressed="true"[^>]*>${label}<`).test(html);
const q = (s: string) => new URLSearchParams(s);
const noop = () => undefined;

describe('Rate changes: one strip', () => {
  it('Seen is the chips; the unseen count shows only while nothing else narrows the list', () => {
    const plain = rateSeenChips({}, 12, noop);
    expect(plain.value).toBe('');
    expect(plain.options.map((o) => [o.label, o.count])).toEqual([
      ['Not seen yet', 12],
      ['Seen', null],
    ]);
    expect(rateSeenChips({}, 0, noop).options[0].count).toBeNull(); // a 0 would fold it under More while the count is read
    expect(rateSeenChips({ seen: false }, 12, noop).value).toBe('no');
    expect(rateSeenChips({ itemId: 'i-1' }, 12, noop).options[0].count).toBeNull();
  });

  it("an old link's several kinds and small changes are pills, each removing its own key", () => {
    const calls: [string, string | null][] = [];
    const pills = rateChangePills(rateChangeFiltersOf(q('kind=LIST,CSV&big=no')), (k, v) => calls.push([k, v]));
    expect(pills.map((p) => p.text)).toEqual(['Kind: Price list, Price list import', 'Small changes only']);
    pills.forEach((p) => p.onRemove());
    expect(calls).toEqual([
      ['kind', null],
      ['big', null],
    ]);
    expect(rateChangePills(rateChangeFiltersOf(q('kind=LIST&big=yes')), noop)).toEqual([]);
  });

  it('opens from a link with the Seen chip on, the kind and the big switch in the strip, and no filter card', () => {
    const html = render(<RateChanges />, '/admin/rate-changes?seen=no&kind=CUSTOMER&big=yes');
    expect(chipOn(html, 'Not seen yet')).toBe(true);
    expect(html).toContain('aria-label="Remove Kind: Customer price"');
    expect(html).toContain('aria-label="Remove Big changes only"');
    expect(html).toContain('Clear filters');
    expect(html).not.toContain('Small changes');
    expect(html).not.toContain('aria-label="Filters"');
  });

  it('has the item and the customer as filters of the bar, shown as pills and folding with the rest', () => {
    const html = render(<RateChanges />, '/admin/rate-changes?item=item-1&customer=cust-1');
    expect(html).toContain('aria-label="Remove Item: The chosen item"');
    expect(html).toContain('aria-label="Remove Customer: The chosen customer"');
    // Item, kind, customer, the days and the switch: past three, so some fold under More filters
    expect(html).toContain('More filters');
    expect(html).not.toContain('id="rate-item"');
    expect(html).toContain('Clear filters');
  });
});

describe('Background jobs: the service as chips', () => {
  it('Every service first, the linked service on', () => {
    const all = render(<Jobs />, '/admin/jobs');
    expect(chipOn(all, 'Every service')).toBe(true);
    const one = render(<Jobs />, '/admin/jobs?service=analytics-reporting-service');
    expect(chipOn(one, 'Reports and figures')).toBe(true);
    expect(one).toContain('Clear filters');
  });
});

describe('Tally jobs: the lists as chips', () => {
  const data = (more = false) =>
    ({
      needsPerson: [{}, {}],
      queue: [{}],
      notChecked: [],
      recent: [{}],
      more: { needsPerson: more, queue: false, notChecked: false, recent: false },
    }) as unknown as TallyConsoleView;

  it('Needs a person first (the list it opens on), counts only for whole lists, none for the latest in Tally', () => {
    const c = jobListChips(data(), 'queue', false, false, noop);
    expect([c.allLabel, c.allValue, c.allCount]).toEqual(['Needs a person', 'needs-person', 2]);
    expect(c.value).toBe('queue');
    expect(c.options.map((o) => [o.value, o.count])).toEqual([
      ['queue', 1],
      ['not-checked', 0],
      ['recent', null],
      ['numbers-waiting', null],
    ]);
    expect(jobListChips(data(true), 'needs-person', false, false, noop).allCount).toBeNull();
    // 0.2.0 step 4-5: the numbers waiting for Tally carry the console's own count, none once it stopped at its cap
    const waiting = (atLeast: boolean) => ({ ...data(), numbersWaiting: { count: 3, atLeast, oldestAgeMs: 60_000 } }) as TallyConsoleView;
    expect(jobListChips(waiting(false), 'queue', false, false, noop).options.find((o) => o.value === 'numbers-waiting')?.count).toBe(3);
    expect(jobListChips(waiting(true), 'queue', false, false, noop).options.find((o) => o.value === 'numbers-waiting')?.count).toBeNull();
  });

  it('no figures with document dates; while searching no list is on (the search spans them all)', () => {
    expect(jobListChips(data(), 'queue', false, true, noop).options.every((o) => o.count === null)).toBe(true);
    const searching = jobListChips(data(), 'queue', true, false, noop);
    expect([searching.allValue, ...searching.options.map((o) => o.value)]).not.toContain(searching.value);
  });
});

describe('the blog tags and staff groups: Active, Inactive, All as chips', () => {
  it('opens on Active (not a filter), All shows every row; the address drops show=active', () => {
    const shown: string[] = [];
    const c = showChips('active', (v) => shown.push(v));
    expect([c.allValue, c.defaultValue, c.value]).toEqual(['all', 'active', 'active']);
    c.onChange('active');
    c.onChange('inactive');
    expect(shown).toEqual(['', 'inactive']);
    expect(clearShowAndSearch(q('q=news&show=all&x=1')).toString()).toBe('x=1');
  });
});

describe('World Market links: the tiles folded into one line', () => {
  it('names the links the chips do not count, in Indian digits', () => {
    expect(wmLinkedLine({ EXACT: 1204, NORMALISED: 37, MANUAL: 1 })).toBe('Linked: 1,204 exact twins, 37 by normalised name, 1 by hand.');
    expect(wmLinkedLine({ EXACT: 1, NORMALISED: 0, MANUAL: 0 })).toBe('Linked: 1 exact twin, 0 by normalised name, 0 by hand.');
  });
});
