// lib/time.ts (P9f; choice-doc plans/DATES-AND-TIME.md sections 7, 8 and 12): today and the day of an instant in the
// business zone, calendar arithmetic and periods, and every named style of showing a business date and an instant, at the
// boundaries section 8 names (the IST midnight, 00:00 to 05:29 IST, 31 March to 1 April, a leap day, the US daylight-saving
// days). Every instant is given, so the answers are the same in every process zone (npm run test:zones runs five).
import { afterEach, describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  businessDateOf,
  businessToday,
  businessZone,
  dayPart,
  daysBetween,
  daysUntil,
  DEFAULT_BUSINESS_ZONE,
  displayZone,
  financialYearOf,
  formatBusinessDate,
  expiryDay,
  expiryText,
  formatExpiry,
  formatInstant,
  isExpired,
  isRealDate,
  isTimeZone,
  monthOf,
  monthStart,
  parseBusinessDate,
  setTimeZones,
  timeZoneNames,
  toInstant,
  utcText,
  wallClock,
  weekStart,
  zoneLabel,
} from './time';

afterEach(() => setTimeZones());

describe('zones', () => {
  it('takes IANA names only: never an offset or an abbreviation', () => {
    expect(isTimeZone('Asia/Kolkata')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('America/New_York')).toBe(true);
    expect(isTimeZone('+05:30')).toBe(false);
    expect(isTimeZone('330')).toBe(false);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone(null)).toBe(false);
  });

  it('are Asia/Kolkata until the session gives its own, and fall back when a name is unknown', () => {
    expect([businessZone(), displayZone()]).toEqual([DEFAULT_BUSINESS_ZONE, DEFAULT_BUSINESS_ZONE]);
    setTimeZones({ business: 'Asia/Kolkata', display: 'Asia/Dubai' });
    expect([businessZone(), displayZone()]).toEqual(['Asia/Kolkata', 'Asia/Dubai']);
    // A display zone left unset (or unknown) follows the business zone
    setTimeZones({ business: 'UTC', display: null });
    expect([businessZone(), displayZone()]).toEqual(['UTC', 'UTC']);
    setTimeZones({ business: 'IST', display: 'GMT+4:00' });
    expect([businessZone(), displayZone()]).toEqual([DEFAULT_BUSINESS_ZONE, DEFAULT_BUSINESS_ZONE]);
  });

  it('lists the platform’s IANA zones for the setting, UTC among them', () => {
    const names = timeZoneNames();
    expect(names).toContain('UTC');
    expect(names).toContain('Asia/Kolkata');
    expect(names.length).toBeGreaterThan(5);
  });
});

describe('today and the day of an instant, in the business zone', () => {
  it('turns at the IST midnight, 18:30 UTC, not at the UTC one', () => {
    expect(businessToday('Asia/Kolkata', new Date('2026-11-21T18:29:59.999Z'))).toBe('2026-11-21');
    expect(businessToday('Asia/Kolkata', new Date('2026-11-21T18:30:00.000Z'))).toBe('2026-11-22');
    // 00:00 to 05:29 IST is the previous day in UTC
    expect(businessDateOf('2026-11-21T23:59:00.000Z', 'Asia/Kolkata')).toBe('2026-11-22');
    expect(businessDateOf('2026-11-21T23:59:00.000Z', 'UTC')).toBe('2026-11-21');
  });

  it('defaults to the session’s business zone', () => {
    expect(businessDateOf('2026-11-21T20:00:00.000Z')).toBe('2026-11-22');
    setTimeZones({ business: 'America/Los_Angeles' });
    expect(businessDateOf('2026-11-21T20:00:00.000Z')).toBe('2026-11-21');
    expect(businessToday(undefined, new Date('2026-11-22T07:00:00.000Z'))).toBe('2026-11-21');
  });

  it('keeps a business date as it is, and reads nothing else as a day', () => {
    expect(businessDateOf('2026-11-22')).toBe('2026-11-22');
    expect(businessDateOf('not a date')).toBe('');
    expect(businessDateOf(null)).toBe('');
    // A date alone is never an instant: new Date('2026-11-22') would be midnight UTC
    expect(toInstant('2026-11-22')).toBeNull();
    expect(toInstant('2026-11-22T10:05:00.000Z')?.toISOString()).toBe('2026-11-22T10:05:00.000Z');
  });

  it('follows a zone with daylight saving across its 23-hour and 25-hour days', () => {
    // New York on 8 Mar 2026 (clocks forward) and 1 Nov 2026 (clocks back)
    expect(businessDateOf('2026-03-08T04:59:00.000Z', 'America/New_York')).toBe('2026-03-07');
    expect(businessDateOf('2026-03-08T05:00:00.000Z', 'America/New_York')).toBe('2026-03-08');
    expect(businessDateOf('2026-03-09T03:59:00.000Z', 'America/New_York')).toBe('2026-03-08');
    expect(businessDateOf('2026-03-09T04:00:00.000Z', 'America/New_York')).toBe('2026-03-09');
    expect(businessDateOf('2026-11-01T03:59:00.000Z', 'America/New_York')).toBe('2026-10-31');
    expect(businessDateOf('2026-11-02T04:59:00.000Z', 'America/New_York')).toBe('2026-11-01');
    expect(businessDateOf('2026-11-02T05:00:00.000Z', 'America/New_York')).toBe('2026-11-02');
  });

  it('gives the zone’s wall clock, and the part of the day for a greeting', () => {
    expect(wallClock('Asia/Kolkata', new Date('2026-11-22T03:35:00.000Z'))).toEqual({ date: '2026-11-22', minutes: 9 * 60 + 5 });
    expect(wallClock('UTC', new Date('2026-11-22T00:00:00.000Z'))).toEqual({ date: '2026-11-22', minutes: 0 });
    expect(dayPart('Asia/Kolkata', new Date('2026-11-22T03:35:00.000Z'))).toBe('morning');
    expect(dayPart('Asia/Kolkata', new Date('2026-11-22T08:00:00.000Z'))).toBe('afternoon');
    expect(dayPart('Asia/Kolkata', new Date('2026-11-22T13:00:00.000Z'))).toBe('evening');
  });
});

describe('calendar arithmetic and periods', () => {
  it('adds calendar days and months, never 24-hour blocks', () => {
    expect(addDays('2026-03-31', 1)).toBe('2026-04-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-22', -3)).toBe('2026-08-22');
  });

  it('counts whole calendar days from one day to another', () => {
    expect(daysBetween('2026-11-22', '2026-11-22')).toBe(0);
    expect(daysBetween('2026-11-22', '2026-11-25')).toBe(3);
    expect(daysBetween('2026-11-25', '2026-11-22')).toBe(-3);
    expect(daysBetween('2026-03-31', '2026-04-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-11-22', 'soon')).toBeNaN();
  });

  it('starts weeks on Monday and months on the 1st', () => {
    expect(weekStart('2026-11-22')).toBe('2026-11-16'); // a Sunday
    expect(weekStart('2026-11-16')).toBe('2026-11-16');
    expect(monthStart('2026-11-22')).toBe('2026-11-01');
    expect(monthOf('2026-11-22')).toBe('2026-11');
  });

  it('names the Indian financial year, 1 April to 31 March', () => {
    expect(financialYearOf('2026-03-31')).toEqual({ label: '2025-26', start: '2025-04-01', end: '2026-03-31' });
    expect(financialYearOf('2026-04-01')).toEqual({ label: '2026-27', start: '2026-04-01', end: '2027-03-31' });
    expect(financialYearOf('2099-12-31').label).toBe('2099-00');
  });

  it('reads a business date strictly', () => {
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(parseBusinessDate('2026-11-22')).toBe('2026-11-22');
    expect(parseBusinessDate('22/11/2026')).toBeNull();
    expect(parseBusinessDate('2026-11-22T10:00:00Z')).toBeNull();
  });
});

describe('showing a business date (never converted)', () => {
  it('in each named style', () => {
    expect(formatBusinessDate('2026-11-22')).toBe('22 Nov 2026');
    expect(formatBusinessDate('2026-09-05')).toBe('05 Sep 2026');
    expect(formatBusinessDate('2026-11-22', 'dayMonth')).toBe('22 Nov');
    expect(formatBusinessDate('2026-11-22', 'weekdayDayMonth')).toBe('Sun 22 Nov');
    expect(formatBusinessDate('2026-11-22', 'long')).toBe('Sunday, 22 November 2026');
    expect(formatBusinessDate(null)).toBe('—');
  });

  it('shows an instant as the day it belongs to in the business zone', () => {
    expect(formatBusinessDate('2026-12-31T20:00:00.000Z')).toBe('01 Jan 2027');
  });

  it('the expiry as printed on the pack, from the day itself (B7: never the month before west of UTC)', () => {
    expect(formatExpiry('2027-08-01')).toBe('08/2027');
    expect(formatExpiry('2027-01-01')).toBe('01/2027');
    expect(formatExpiry(null)).toBe('—');
  });

  it('stock brought in without an expiry date says so, never the 2099 date kept in its place', () => {
    expect([expiryText('2027-08-31'), expiryDay('2027-08-31')]).toEqual(['Exp 08/2027', '31 Aug 2027']);
    for (const none of ['2099-12-31', '2099-12-31T00:00:00.000Z', null, undefined]) expect([expiryText(none), expiryDay(none)]).toEqual(['No expiry date', 'No expiry date']);
  });

  it('days left and expired by today in the business zone', () => {
    const midnight = new Date('2026-11-21T18:30:00.000Z');
    expect([daysUntil('2026-11-22', midnight), isExpired('2026-11-22', midnight)]).toEqual([0, true]);
    expect([daysUntil('2026-11-23', midnight), isExpired('2026-11-23', midnight)]).toEqual([1, false]);
  });
});

describe('showing an instant (formatInstant)', () => {
  const at = '2026-11-22T10:05:00.000Z'; // 3:35 pm in India
  const thisYear = new Date('2026-12-01T00:00:00.000Z');
  const nextYear = new Date('2027-02-01T00:00:00.000Z');

  it('in each named style, in the business zone, with no zone name', () => {
    expect(formatInstant(at, 'Asia/Kolkata', 'date', thisYear)).toBe('22 Nov 2026');
    expect(formatInstant(at, 'Asia/Kolkata', 'time', thisYear)).toBe('3:35 pm');
    expect(formatInstant(at, 'Asia/Kolkata', 'dateTime', thisYear)).toBe('22 Nov, 3:35 pm');
    expect(formatInstant(at, 'Asia/Kolkata', 'dateTimeYear', thisYear)).toBe('22 Nov 2026, 3:35 pm');
  });

  it('adds the year when the instant is not in the current year', () => {
    expect(formatInstant(at, 'Asia/Kolkata', 'dateTime', nextYear)).toBe('22 Nov 2026, 3:35 pm');
  });

  it('adds the zone’s name when it is not the business zone (B6: never the browser’s zone unnamed)', () => {
    expect(formatInstant(at, 'Asia/Dubai', 'dateTime', thisYear)).toBe(`22 Nov, 2:05 pm ${zoneLabel('Asia/Dubai')}`);
    expect(formatInstant(at, 'UTC', 'time', thisYear)).toBe('10:05 am UTC');
    expect(formatInstant('2026-11-22T00:30:00.000Z', 'America/Los_Angeles', 'dateTimeYear', thisYear)).toMatch(/^21 Nov 2026, 4:30 pm GMT-8$/);
  });

  it('defaults to the session’s display zone and to dateTime', () => {
    setTimeZones({ business: 'Asia/Kolkata', display: 'UTC' });
    expect(formatInstant(at, undefined, undefined, thisYear)).toBe('22 Nov, 10:05 am UTC');
  });

  it('midnight and noon on a 12-hour clock, and a dash for nothing', () => {
    expect(formatInstant('2026-11-21T18:30:00.000Z', 'Asia/Kolkata', 'time')).toBe('12:00 am');
    expect(formatInstant('2026-11-22T06:30:00.000Z', 'Asia/Kolkata', 'time')).toBe('12:00 pm');
    expect(formatInstant(null)).toBe('—');
    expect(formatInstant('2026-11-22')).toBe('—');
    expect(formatInstant('later')).toBe('—');
  });

  it('the exact moment for a title', () => {
    expect(utcText(at)).toBe('2026-11-22 10:05:00 UTC');
  });
});
