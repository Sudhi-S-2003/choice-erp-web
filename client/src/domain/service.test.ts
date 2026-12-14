// Length of service and the service badge: every edge of choice-doc plans/0.2.0/STAFF-RECORDS.md section 7, with today fixed.
import { describe, expect, it } from 'vitest';
import { SERVICE_BADGES, serviceBadge, serviceLength, serviceText } from './service';

const TODAY = '2026-11-04';
const badge = (joinedOn: string | null, today = TODAY, employment: 'WORKING' | 'LEFT' = 'WORKING') => serviceBadge({ joinedOn, employment }, today);
const length = (joinedOn: string, today = TODAY) => serviceLength(joinedOn, today);

describe('serviceLength, calendar-exact', () => {
  it('counts years, then months, then days', () => {
    expect(length('2025-05-25')).toEqual({ years: 1, months: 5, days: 10 });
    expect(length('2006-02-15')).toEqual({ years: 20, months: 8, days: 20 });
  });
  it('clamps a month to its end: 31 Jan plus one month is the last day of February', () => {
    expect(length('2026-01-31', '2026-02-28')).toEqual({ years: 0, months: 1, days: 0 });
    expect(length('2028-01-31', '2028-02-29')).toEqual({ years: 0, months: 1, days: 0 });
    expect(length('2026-01-31', '2026-02-27')).toEqual({ years: 0, months: 0, days: 27 });
  });
  it('29 Feb to 28 Feb the next year is one year', () => {
    expect(length('2028-02-29', '2029-02-28')).toEqual({ years: 1, months: 0, days: 0 });
  });
  it('is null for a date after today or no date', () => {
    expect(length('2026-11-05')).toBeNull();
    expect(serviceLength(null, TODAY)).toBeNull();
    expect(serviceLength('2026-02-30', TODAY)).toBeNull();
  });
});

describe('serviceText', () => {
  it('leaves zero units out, singular and plural, and says "Joined today" on the day', () => {
    expect(serviceText({ years: 0, months: 3, days: 10 })).toBe('3 months 10 days');
    expect(serviceText({ years: 2, months: 0, days: 15 })).toBe('2 years 15 days');
    expect(serviceText({ years: 1, months: 1, days: 1 })).toBe('1 year 1 month 1 day');
    expect(serviceText({ years: 0, months: 0, days: 0 })).toBe('Joined today');
  });
});

describe('serviceBadge, every edge', () => {
  it('keeps the owner’s numbers in one constant', () => {
    expect(SERVICE_BADGES.NEW_JOINER_MONTHS).toBe(6);
    expect(SERVICE_BADGES.STEPS).toEqual([1, 3, 5, 10, 15, 20, 25]);
  });
  it('a new joiner under 6 months (5 months 30 days), blue, the length as its tooltip', () => {
    expect(badge('2026-05-04', '2026-11-03')).toEqual({ text: 'New joiner', tone: 'blue', tooltip: '5 months 30 days' });
  });
  it('none at exactly 6 months, nor at 11 months', () => {
    expect(badge('2026-05-04')).toBeNull();
    expect(badge('2025-12-04')).toBeNull();
  });
  it('joined today, yesterday and exactly one month ago: a new joiner', () => {
    expect(badge(TODAY)).toEqual({ text: 'New joiner', tone: 'blue', tooltip: 'Joined today' });
    expect(badge('2026-11-03')?.tooltip).toBe('1 day');
    expect(badge('2026-10-04')?.tooltip).toBe('1 month');
  });
  it('exactly 1, 3, 5, 10 and 25 years, each with its tone', () => {
    expect(badge('2025-11-04')).toEqual({ text: '1+ year', tone: 'slate', tooltip: '1 year' });
    expect(badge('2023-11-04')).toEqual({ text: '3+ years', tone: 'slate', tooltip: '3 years' });
    expect(badge('2021-11-04')).toEqual({ text: '5+ years', tone: 'emerald', tooltip: '5 years' });
    expect(badge('2016-11-04')).toEqual({ text: '10+ years', tone: 'emerald', tooltip: '10 years' });
    expect(badge('2001-11-04')).toEqual({ text: '25+ years', tone: 'amber', tooltip: '25 years' });
  });
  it('one day short of 5 years is still 3+ years', () => {
    expect(badge('2021-11-05')).toEqual({ text: '3+ years', tone: 'slate', tooltip: '4 years 11 months 30 days' });
  });
  it('1 year 5 months 10 days and 20 years 8 months 20 days', () => {
    expect(badge('2025-05-25')).toEqual({ text: '1+ year', tone: 'slate', tooltip: '1 year 5 months 10 days' });
    expect(badge('2006-02-15')).toEqual({ text: '20+ years', tone: 'amber', tooltip: '20 years 8 months 20 days' });
  });
  it('a future date starts: "Starts 5 Dec", the year when it is not this one, no tooltip', () => {
    expect(badge('2026-12-05')).toEqual({ text: 'Starts 5 Dec', tone: 'slate', tooltip: null });
    expect(badge('2027-01-05')?.text).toBe('Starts 5 Jan 2027');
  });
  it('none for a person who left, or with no joining date', () => {
    expect(badge('2001-11-04', TODAY, 'LEFT')).toBeNull();
    expect(badge(null)).toBeNull();
  });
  it('a rejoiner counts from the current period (the record’s joinedOn), never the first', () => {
    // First period 2001 to 2020, rejoined 1 Sep 2026: the API's employment.joinedOn is the rejoining
    expect(badge('2026-09-01')).toEqual({ text: 'New joiner', tone: 'blue', tooltip: '2 months 3 days' });
  });
});
