// The date fields' arithmetic and reading of typed dates: whole days with no time zone, Indian day-first order, the
// calendar's Monday-first six-week month, and "today" as the day in India whatever zone the PC is set to.
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  addYears,
  clampDay,
  daysInMonth,
  endOfWeek,
  formatDay,
  formatDayLong,
  fromIso,
  inRange,
  isRealDate,
  isLeapYear,
  monthFromName,
  monthGrid,
  monthHasRoom,
  monthLabel,
  parseDateInput,
  rangeProblem,
  weekStart,
  businessToday,
  weekdayIndex,
} from './time';

const TODAY = '2026-11-20'; // a Friday

describe('days as YYYY-MM-DD', () => {
  it('reads only real days in the exact form', () => {
    expect(fromIso('2026-11-22')).toEqual({ year: 2026, month: 11, day: 22 });
    expect(fromIso('2026-02-29')).toBeNull();
    expect(fromIso('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
    expect(fromIso('2026-04-31')).toBeNull();
    expect(fromIso('2026-13-01')).toBeNull();
    expect(fromIso('2026-11-22T00:00:00Z')).toBeNull();
    expect(fromIso('22-11-2026')).toBeNull();
    expect(fromIso('')).toBeNull();
    expect(fromIso(undefined)).toBeNull();
    expect(isRealDate('2026-11-22')).toBe(true);
    expect(isRealDate('2026-11-2')).toBe(false);
  });

  it('knows leap years and month lengths', () => {
    expect([2024, 2028, 2000, 2400].map(isLeapYear)).toEqual([true, true, true, true]);
    expect([2026, 2100, 1900, 2027].map(isLeapYear)).toEqual([false, false, false, false]);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect([1, 3, 4, 6, 9, 11, 12].map((m) => daysInMonth(2026, m))).toEqual([31, 31, 30, 30, 30, 30, 31]);
  });

  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-11-20', 365)).toBe('2027-11-20');
    expect(addDays('2026-11-20', 0)).toBe('2026-11-20');
    expect(addDays('not a day', 1)).toBe('not a day');
  });

  it('adds months and years, kept inside the shorter month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-05-31', 13)).toBe('2027-06-30');
    expect(addYears('2028-02-29', 1)).toBe('2029-02-28');
    expect(addYears('2028-02-29', 4)).toBe('2032-02-29');
    expect(addYears('2026-11-22', -1)).toBe('2025-11-22');
  });

  it('runs weeks Monday to Sunday', () => {
    expect(weekdayIndex('2026-11-16')).toBe(0); // Monday
    expect(weekdayIndex('2026-11-22')).toBe(6); // Sunday
    expect(weekStart('2026-11-20')).toBe('2026-11-16');
    expect(endOfWeek('2026-11-20')).toBe('2026-11-22');
    expect(weekStart('2026-12-02')).toBe('2026-11-30'); // across the month
    expect(endOfWeek('2026-12-29')).toBe('2027-01-03'); // across the year
    expect(weekStart('2026-11-16')).toBe('2026-11-16');
  });
});

describe('ranges', () => {
  it('includes both bounds and ignores a bound that is not a day', () => {
    expect(inRange('2026-11-20', '2026-11-20', '2026-11-20')).toBe(true);
    expect(inRange('2026-11-19', '2026-11-20')).toBe(false);
    expect(inRange('2026-11-21', undefined, '2026-11-20')).toBe(false);
    expect(inRange('2026-11-21', '', '')).toBe(true);
    expect(inRange('2026-11-21', null, null)).toBe(true);
  });

  it('clamps to the nearest allowed day', () => {
    expect(clampDay('2026-11-01', '2026-11-10', '2026-11-30')).toBe('2026-11-10');
    expect(clampDay('2026-12-25', '2026-11-10', '2026-11-30')).toBe('2026-11-30');
    expect(clampDay('2026-11-15', '2026-11-10', '2026-11-30')).toBe('2026-11-15');
    expect(clampDay('2026-11-15')).toBe('2026-11-15');
  });

  it('says what range is allowed, in plain words', () => {
    expect(rangeProblem('2026-11-15', '2026-11-10')).toBeNull();
    expect(rangeProblem('2026-11-01', '2026-11-10')).toBe('Choose 10 Nov 2026 or later.');
    expect(rangeProblem('2026-12-01', undefined, '2026-11-20')).toBe('Choose 20 Nov 2026 or earlier.');
    expect(rangeProblem('2026-12-01', '2026-11-01', '2026-11-30')).toBe('Choose a date from 01 Nov 2026 to 30 Nov 2026.');
  });

  it('knows whether a month has any day to choose', () => {
    expect(monthHasRoom(2026, 10, '2026-11-01')).toBe(false);
    expect(monthHasRoom(2026, 11, '2026-11-30')).toBe(true);
    expect(monthHasRoom(2026, 12, undefined, '2026-11-30')).toBe(false);
    expect(monthHasRoom(2026, 12, undefined, '2026-12-01')).toBe(true);
    expect(monthHasRoom(1999, 1)).toBe(true);
  });
});

describe('the calendar month', () => {
  it('is always six Monday-first weeks', () => {
    const nov = monthGrid(2026, 11); // 1 Nov 2026 is a Sunday
    expect(nov).toHaveLength(6);
    nov.forEach((w) => expect(w).toHaveLength(7));
    expect(nov[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(nov[1][0]).toBe('2026-11-02');
    expect(nov[4][6]).toBe('2026-11-29');
    expect(nov[5]).toEqual(['2026-11-30', null, null, null, null, null, null]);
  });

  it('draws February in a leap year and a month that starts on Monday', () => {
    const feb = monthGrid(2027, 2); // 1 Feb 2027 is a Monday, 28 days
    expect(feb[0][0]).toBe('2027-02-01');
    expect(feb[3][6]).toBe('2027-02-28');
    expect(feb[4].every((d) => d === null)).toBe(true);
    const leap = monthGrid(2028, 2).flat().filter(Boolean);
    expect(leap).toHaveLength(29);
    expect(leap[28]).toBe('2028-02-29');
  });
});

describe('dates on screen', () => {
  it('writes dates as the business does', () => {
    expect(formatDay('2026-11-22')).toBe('22 Nov 2026');
    expect(formatDay('2026-09-05')).toBe('05 Sep 2026');
    expect(formatDay('2026-02-30')).toBe('');
    expect(formatDay('')).toBe('');
    expect(formatDayLong('2026-11-22')).toBe('Sunday, 22 November 2026');
    expect(formatDayLong('2028-02-29')).toBe('Tuesday, 29 February 2028');
    expect(monthLabel(2026, 11)).toBe('November 2026');
  });
});

describe('today in India', () => {
  it('is the day in Asia/Kolkata, not in UTC', () => {
    // 20:00 UTC on 20 Nov is 01:30 on 21 Nov in India
    expect(businessToday('Asia/Kolkata', new Date('2026-11-20T20:00:00Z'))).toBe('2026-11-21');
    // 18:29 UTC is still 23:59 in India
    expect(businessToday('Asia/Kolkata', new Date('2026-11-20T18:29:00Z'))).toBe('2026-11-20');
    expect(businessToday('Asia/Kolkata', new Date('2026-11-20T18:30:00Z'))).toBe('2026-11-21');
    // New Year's Eve and a leap day
    expect(businessToday('Asia/Kolkata', new Date('2026-12-31T19:00:00Z'))).toBe('2027-01-01');
    expect(businessToday('Asia/Kolkata', new Date('2028-02-28T20:00:00Z'))).toBe('2028-02-29');
  });

  it('can be asked for another zone', () => {
    expect(businessToday('UTC', new Date('2026-11-20T20:00:00Z'))).toBe('2026-11-20');
  });
});

describe('reading a typed date', () => {
  const read = (text: string) => parseDateInput(text, TODAY);

  it('reads the month in words, with or without the year', () => {
    expect(read('22 Nov 2026')).toBe('2026-11-22');
    expect(read('22 nov')).toBe('2026-11-22');
    expect(read('22 november 2026')).toBe('2026-11-22');
    expect(read('22-Nov-26')).toBe('2026-11-22');
    expect(read('22nov2026')).toBe('2026-11-22');
    expect(read('22nd Nov')).toBe('2026-11-22');
    expect(read('5 sept 2026')).toBe('2026-09-05');
    expect(read('05 Sep 2026')).toBe('2026-09-05');
    expect(read('Nov 22, 2026')).toBe('2026-11-22');
    expect(read('nov 22')).toBe('2026-11-22');
    expect(read('  22   NOV   2026  ')).toBe('2026-11-22');
  });

  it('reads day-first numbers with any separator', () => {
    expect(read('22/11/2026')).toBe('2026-11-22');
    expect(read('22-11-26')).toBe('2026-11-22');
    expect(read('22.11.2026')).toBe('2026-11-22');
    expect(read('22 11 2026')).toBe('2026-11-22');
    expect(read('22 / 11 / 2026')).toBe('2026-11-22');
    expect(read('1/2')).toBe('2026-02-01');
    expect(read('22/11')).toBe('2026-11-22');
  });

  it('reads the API form, year first', () => {
    expect(read('2026-11-22')).toBe('2026-11-22');
    expect(read('2026/1/5')).toBe('2026-01-05');
  });

  it('reads digits alone', () => {
    expect(read('22112026')).toBe('2026-11-22');
    expect(read('20261122')).toBe('2026-11-22'); // not a day-first date, so year first
    expect(read('221126')).toBe('2026-11-22');
    expect(read('2211')).toBe('2026-11-22');
    expect(read('5')).toBe('2026-11-05');
    expect(read('30')).toBe('2026-11-30');
  });

  it('reads today and days from today', () => {
    expect(read('t')).toBe(TODAY);
    expect(read('Today')).toBe(TODAY);
    expect(read('+1')).toBe('2026-11-21');
    expect(read('+ 11')).toBe('2026-12-01');
    expect(read('-20')).toBe('2026-10-31');
    expect(read('+0')).toBe(TODAY);
  });

  it('checks leap days and month ends', () => {
    expect(read('29/02/2028')).toBe('2028-02-29');
    expect(read('29/02/2026')).toBeNull();
    expect(read('31/04/2026')).toBeNull();
    expect(read('31 dec 2026')).toBe('2026-12-31');
    expect(parseDateInput('29 feb', '2028-01-10')).toBe('2028-02-29');
    expect(parseDateInput('29 feb', '2027-01-10')).toBeNull();
  });

  it('refuses what is not a date', () => {
    expect(read('')).toBeNull();
    expect(read('   ')).toBeNull();
    expect(read('32/11/2026')).toBeNull();
    expect(read('22/13/2026')).toBeNull();
    expect(read('0/11/2026')).toBeNull();
    expect(read('2026')).toBeNull();
    expect(read('123')).toBeNull();
    expect(read('hello')).toBeNull();
    expect(read('22 ma')).toBeNull(); // March or May: too short to tell
    expect(read('22 novx')).toBeNull();
    expect(read('22/11/2206')).toBeNull(); // a slip, not a year
    expect(read('22/11/202')).toBeNull();
    expect(parseDateInput('22 nov', 'not a day')).toBeNull();
  });

  it('reads a month name from its first three letters on', () => {
    expect(monthFromName('jan')).toBe(1);
    expect(monthFromName('SEPT')).toBe(9);
    expect(monthFromName('september')).toBe(9);
    expect(monthFromName('ju')).toBeNull();
    expect(monthFromName('jux')).toBeNull();
  });
});
