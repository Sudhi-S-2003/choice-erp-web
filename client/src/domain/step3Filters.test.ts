// Release 0.1.0, step 3 web round (builder W2): the filters kept in the address bar (rate changes, Possible claims, the jobs
// page's service, the godown alerts' stage), the keyset pages' cursor chain, and the words the pages show.
import { describe, expect, it } from 'vitest';
import { learnCursor, reachable } from '../hooks/useKeysetPages';
import { cursorBar } from '../hooks/useServerList';
import { daysLeftWords } from './batchChoice';
import { claimsFiltered, claimsFiltersOf, clearClaimsFilters, taggedBetween, withClaimsFilter } from './claimsReport';
import { jobServiceOf, lagWords } from './jobs';
import { nearExpiryFiltersOf } from './nearExpiry';
import { pctWords, rateChangeFiltersOf, rateChangesFiltered, withRateChangeFilter } from './rateChanges';

const q = (s: string) => new URLSearchParams(s);

describe('rate changes: the address bar', () => {
  it('reads kind, item, customer, big, seen and the dates; drops what it does not know', () => {
    expect(rateChangeFiltersOf(q('kind=LIST,csv,NOPE&item=itm-1&customer=cus-1&big=yes&seen=no&from=2026-11-01&to=2026-11-23'))).toEqual({
      kinds: ['LIST', 'CSV'],
      itemId: 'itm-1',
      customerId: 'cus-1',
      big: true,
      seen: false,
      from: '2026-11-01',
      to: '2026-11-23',
    });
    expect(rateChangeFiltersOf(q('big=maybe&seen=&from=2026-02-30&to=2026-11-01'))).toEqual({ to: '2026-11-01' });
    // A last day before the first is dropped, never sent backwards
    expect(rateChangeFiltersOf(q('from=2026-11-10&to=2026-11-01'))).toEqual({ from: '2026-11-10' });
    // Every kind is no filter
    expect(rateChangeFiltersOf(q('kind=LIST,SCHEDULED,SCHEDULE_CANCELLED,CSV,CUSTOMER,PURCHASE_COST,INVOICE_RATE'))).toEqual({});
  });

  it('changes one filter and keeps the others', () => {
    const next = withRateChangeFilter(q('kind=LIST&seen=no'), 'seen', null);
    expect(next.toString()).toBe('kind=LIST');
    expect(withRateChangeFilter(next, 'big', 'yes').toString()).toBe('kind=LIST&big=yes');
    expect(rateChangesFiltered(rateChangeFiltersOf(q('')))).toBe(false);
    expect(rateChangesFiltered(rateChangeFiltersOf(q('seen=yes')))).toBe(true);
  });

  it('writes a change with its sign', () => {
    expect(pctWords(12.5)).toBe('+12.5%');
    expect(pctWords(-8)).toBe('−8%');
    expect(pctWords(null)).toBe('');
  });
});

describe('Possible claims: the address bar, and tagged between never with kind LOSS', () => {
  it('reads every filter', () => {
    expect(claimsFiltersOf(q('report=CLAIMS&kind=TAGGED&brandId=brd-1&supplier=sup-1&from=2026-01-01&to=2026-11-23&taggedFrom=2026-11-01&taggedTo=2026-11-20'))).toEqual({
      kind: 'TAGGED',
      brandId: 'brd-1',
      supplierId: 'sup-1',
      from: '2026-01-01',
      to: '2026-11-23',
      taggedFrom: '2026-11-01',
      taggedTo: '2026-11-20',
    });
  });

  it('an address naming kind LOSS and tagged between keeps tagged between alone', () => {
    const f = claimsFiltersOf(q('kind=LOSS&taggedFrom=2026-11-01'));
    expect(f).toEqual({ taggedFrom: '2026-11-01' });
    expect(taggedBetween(f)).toBe(true);
  });

  it('choosing kind LOSS takes tagged between off; a tagged date takes kind LOSS off', () => {
    expect(withClaimsFilter(q('report=CLAIMS&taggedFrom=2026-11-01&taggedTo=2026-11-20'), 'kind', 'LOSS').toString()).toBe('report=CLAIMS&kind=LOSS');
    expect(withClaimsFilter(q('report=CLAIMS&kind=LOSS'), 'taggedFrom', '2026-11-01').toString()).toBe('report=CLAIMS&taggedFrom=2026-11-01');
    expect(withClaimsFilter(q('kind=TAGGED'), 'taggedTo', '2026-11-20').toString()).toBe('kind=TAGGED&taggedTo=2026-11-20');
  });

  it('accepts any range, however long (no range limit)', () => {
    expect(claimsFiltersOf(q('from=2020-01-01&to=2026-11-23'))).toEqual({ from: '2020-01-01', to: '2026-11-23' });
  });

  it('clears its own filters and keeps the report chosen', () => {
    const p = q('report=CLAIMS&kind=TAGGED&brandId=brd-1&supplier=s&from=2026-01-01&to=2026-02-01&taggedFrom=2026-01-05&taggedTo=2026-01-06');
    expect(clearClaimsFilters(p).toString()).toBe('report=CLAIMS');
    expect(claimsFiltered(claimsFiltersOf(clearClaimsFilters(p)))).toBe(false);
  });
});

describe('the godown alerts: the stage from a stock note\'s link (domain/nearExpiry.ts, shared with billing)', () => {
  it('opens on the stage, the godown and the item the address names', () => {
    expect(nearExpiryFiltersOf(q('stage=EXPIRED&godown=gd-1&item=itm-1'))).toEqual({ stages: ['EXPIRED'], godownId: 'gd-1', itemId: 'itm-1' });
    expect(nearExpiryFiltersOf(q('stage=SOON'))).toEqual({});
  });

  it('says a batch\'s days in words, expired from its expiry day itself', () => {
    expect(daysLeftWords(5)).toBe('5 days left');
    expect(daysLeftWords(1)).toBe('Last day: expires tomorrow');
    expect(daysLeftWords(0)).toBe('Expired today');
    expect(daysLeftWords(-2)).toBe('Expired 2 days ago');
  });
});

describe('the jobs page: ?service=', () => {
  it('takes the service as the park alert names it, or its first word', () => {
    expect(jobServiceOf('inventory-godown-service')).toBe('inventory-godown-service');
    expect(jobServiceOf('analytics')).toBe('analytics-reporting-service');
    expect(jobServiceOf('Notification')).toBe('notification-email-service');
    expect(jobServiceOf('tally-sync-service')).toBeNull();
    expect(jobServiceOf(null)).toBeNull();
  });

  it('says how far behind a job is', () => {
    expect(lagWords(40)).toBe('40 s');
    expect(lagWords(12 * 60)).toBe('12 min');
    expect(lagWords(3 * 3600 + 5 * 60)).toBe('3 h 5 min');
    expect(lagWords(3 * 86400)).toBe('3 days');
  });
});

describe('keyset pages (no total; the next page by the answer\'s cursor)', () => {
  it('learns the next page\'s cursor once, and only from a page that has one', () => {
    const one = learnCursor({}, 1, 'c2');
    expect(one).toEqual({ 2: 'c2' });
    expect(learnCursor(one, 1, 'c2')).toBe(one);
    expect(learnCursor(one, 2, null)).toBe(one);
    expect(learnCursor(one, 2, 'c3')).toEqual({ 2: 'c2', 3: 'c3' });
  });

  it('opens page 1 always, another only once its cursor is known (Prev and pages seen go back exactly)', () => {
    const chain = { 2: 'c2', 3: 'c3' };
    expect(reachable(chain, 1)).toBe(true);
    expect(reachable(chain, 3)).toBe(true);
    expect(reachable(chain, 4)).toBe(false);
  });

  it('counts the rows seen so far for the page bar, "and more" while a next cursor exists', () => {
    expect(cursorBar(1, 25, 25, 'c2', undefined)).toEqual({ page: 1, total: 26, more: true });
    expect(cursorBar(3, 25, 7, null, undefined)).toEqual({ page: 3, total: 57, more: false });
  });
});
