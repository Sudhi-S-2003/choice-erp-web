// The shared date cases (P9; choice-doc plans/DATES-AND-TIME.md section 12): src/test/fixtures/dates.golden.json is a
// byte-for-byte copy of choice-order-sales-service/test/fixtures/dates.golden.json (the same file in every service), checked
// here by its SHA-256. lib/time.ts must give exactly its answers, in every process zone (npm run test:zones).
//
// Run here: businessDateOf, businessToday, daysBetween, addDays, addMonths, weekStart, monthStart, financialYearOf, wallClock,
// formatBusinessDate, formatInstant, isRealDate and the zone names. Not the web's: startOfBusinessDay, dayRange and its
// errors, parseInstant and dbDate, which build database filters and read requests on the services; the web shows what
// the API sends and sends business dates as they are.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  businessDateOf,
  businessToday,
  daysBetween,
  financialYearOf,
  formatBusinessDate,
  formatInstant,
  isRealDate,
  isTimeZone,
  monthStart,
  setTimeZones,
  wallClock,
  weekStart,
} from './time';

/** The file's SHA-256 as the order-sales helper published it with version 1 (13,079 bytes, LF). */
const GOLDEN_SHA256 = 'f97e786d8f210315b5e278b51272ffb29bbd3a26ba537310c6043b4abd30ac25';

const bytes = readFileSync(fileURLToPath(new URL('../test/fixtures/dates.golden.json', import.meta.url)));

interface Golden {
  version: number;
  businessDateOf: { instant: string; dates: Record<string, string>; note?: string }[];
  businessToday: { now: string; zone: string; date: string }[];
  daysBetween: { from: string; to: string; days: number }[];
  addDays: { date: string; days: number; result: string }[];
  addMonths: { date: string; months: number; result: string }[];
  weekStart: { date: string; result: string }[];
  monthStart: { date: string; result: string }[];
  financialYearOf: { date: string; label: string; start: string; end: string }[];
  wallClock: { now: string; zone: string; date: string; minutes: number }[];
  formatBusinessDate: { date: string; text: string }[];
  formatInstant: { instant: string; zone: string; text: string }[];
  isRealDate: { valid: string[]; invalid: string[] };
  timeZones: { valid: string[]; invalid: string[] };
}
const golden = JSON.parse(bytes.toString('utf8')) as Golden;

afterEach(() => setTimeZones());

describe('the shared case file', () => {
  it('is the byte-identical copy of the services’ file (LF line endings)', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(GOLDEN_SHA256);
    expect(bytes.includes(0x0d)).toBe(false);
    expect(golden.version).toBe(1);
  });
});

describe('golden: business dates of instants and today', () => {
  it.each(golden.businessDateOf)('$instant ($note)', (c) => {
    for (const [zone, date] of Object.entries(c.dates)) expect([zone, businessDateOf(c.instant, zone)]).toEqual([zone, date]);
  });

  it.each(golden.businessToday)('today at $now in $zone', (c) => {
    expect(businessToday(c.zone, new Date(c.now))).toBe(c.date);
  });

  it.each(golden.wallClock)('the wall clock at $now in $zone', (c) => {
    expect(wallClock(c.zone, new Date(c.now))).toEqual({ date: c.date, minutes: c.minutes });
  });
});

describe('golden: calendar arithmetic and periods', () => {
  it.each(golden.daysBetween)('$from to $to', (c) => expect(daysBetween(c.from, c.to)).toBe(c.days));
  it.each(golden.addDays)('$date + $days days', (c) => expect(addDays(c.date, c.days)).toBe(c.result));
  it.each(golden.addMonths)('$date + $months months', (c) => expect(addMonths(c.date, c.months)).toBe(c.result));
  it.each(golden.weekStart)('the week of $date', (c) => expect(weekStart(c.date)).toBe(c.result));
  it.each(golden.monthStart)('the month of $date', (c) => expect(monthStart(c.date)).toBe(c.result));
  it.each(golden.financialYearOf)('the financial year of $date', (c) => expect(financialYearOf(c.date)).toEqual({ label: c.label, start: c.start, end: c.end }));
});

describe('golden: formats', () => {
  it.each(golden.formatBusinessDate)('$date', (c) => expect(formatBusinessDate(c.date)).toBe(c.text));

  // The backend's formatInstant always writes the year and never a zone name; the web's dateTimeYear style is the same text,
  // and adds the zone's name only when the zone shown is not the business zone, so each case runs with its zone as both
  it.each(golden.formatInstant)('$instant in $zone', (c) => {
    setTimeZones({ business: c.zone });
    expect(formatInstant(c.instant, c.zone, 'dateTimeYear')).toBe(c.text);
  });
});

describe('golden: strict dates and zone names', () => {
  it.each(golden.isRealDate.valid)('%s is a real date', (s) => expect(isRealDate(s)).toBe(true));
  it.each(golden.isRealDate.invalid)('"%s" is not', (s) => expect(isRealDate(s)).toBe(false));
  it.each(golden.timeZones.valid)('%s is a zone', (z) => expect(isTimeZone(z)).toBe(true));
  it.each(golden.timeZones.invalid)('"%s" is not a zone', (z) => expect(isTimeZone(z)).toBe(false));
});
