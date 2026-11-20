// Calendar days as the API and the date fields hold them: `YYYY-MM-DD` strings, with no time and no time zone, so a day
// never shifts by one when the PC's clock is set to another zone. Everything here is pure (no Date.now inside, except
// `todayIso`'s default), works on whole days in UTC arithmetic, and is what components/DateField.tsx is built on.
//
// - Shown as the business writes dates: `22 Nov 2026` (`formatDay`), and in full for screen readers:
//   `Sunday, 22 November 2026` (`formatDayLong`).
// - Typed dates (`parseDateInput`): `22 Nov 2026`, `22 nov`, `22/11/2026`, `22-11-26`, `22.11.2026`, `2026-11-22`,
//   `22112026`, `221126`, `2211`, `22`, `Nov 22`, `t` or `today`, and `+N` / `-N` days from today. Day first, as in India.
// - "Today" is the day in India (Asia/Kolkata), whatever zone the PC is set to (`todayIso`).
// - The calendar's month is six weeks of seven days, Monday first (`monthGrid`), so it never changes height.

/** The business's own day: a bill raised at 00:30 IST is that day's, even on a PC set to UTC. */
export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
/** Monday first, as the calendar's columns run. */
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const WEEKDAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;

/** A typed four-digit year outside these is taken as a slip of the finger (`22/11/2206`), not a date. */
export const TYPED_YEAR_MIN = 1900;
export const TYPED_YEAR_MAX = 2199;

export interface Ymd {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

const DAY_MS = 86_400_000;
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

export const daysInMonth = (year: number, month: number) => (month === 2 ? (isLeapYear(year) ? 29 : 28) : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31);

/** A real calendar day with a four-digit year (no 31 April, no 29 February 2026). */
export const isValidYmd = ({ year, month, day }: Ymd) =>
  Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day) && year >= 1000 && year <= 9999 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);

export const toIso = ({ year, month, day }: Ymd) => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

/** The parts of a `YYYY-MM-DD` day; null for anything else (a timestamp, '', 2026-02-30). */
export function fromIso(iso: string | null | undefined): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return isValidYmd(d) ? d : null;
}

export const isIsoDay = (s: string | null | undefined): s is string => fromIso(s) !== null;

const toUtc = ({ year, month, day }: Ymd) => Date.UTC(year, month - 1, day);
const fromUtc = (t: number): Ymd => {
  const d = new Date(t);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/** `n` days later (earlier when negative). A string that is not a day comes back as it was. */
export function addDays(iso: string, n: number): string {
  const d = fromIso(iso);
  return d ? toIso(fromUtc(toUtc(d) + n * DAY_MS)) : iso;
}

/** `n` months later, kept inside the month: 31 Jan + 1 month is 28 Feb (29 in a leap year). */
export function addMonths(iso: string, n: number): string {
  const d = fromIso(iso);
  if (!d) return iso;
  const index = d.year * 12 + (d.month - 1) + n;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return toIso({ year, month, day: Math.min(d.day, daysInMonth(year, month)) });
}

/** `n` years later: 29 Feb 2028 + 1 year is 28 Feb 2029. */
export const addYears = (iso: string, n: number) => addMonths(iso, n * 12);

/** 0 for Monday to 6 for Sunday. */
export function weekdayIndex(iso: string): number {
  const d = fromIso(iso);
  return d ? (new Date(toUtc(d)).getUTCDay() + 6) % 7 : 0;
}

/** The Monday of the day's week. */
export const startOfWeek = (iso: string) => addDays(iso, -weekdayIndex(iso));
/** The Sunday of the day's week. */
export const endOfWeek = (iso: string) => addDays(iso, 6 - weekdayIndex(iso));

/** A bound that is not a day (`''`, undefined) is no bound. */
const bound = (b: string | null | undefined) => (isIsoDay(b) ? b : undefined);

/** Inside `min` and `max`, both included; a missing bound is open. */
export function inRange(iso: string, min?: string | null, max?: string | null): boolean {
  const lo = bound(min);
  const hi = bound(max);
  return !(lo && iso < lo) && !(hi && iso > hi);
}

/** The nearest day inside `min` and `max`. */
export function clampDay(iso: string, min?: string | null, max?: string | null): string {
  const lo = bound(min);
  const hi = bound(max);
  if (lo && iso < lo) return lo;
  if (hi && iso > hi) return hi;
  return iso;
}

/** What to say when a day is outside the range, in the field's own words; null when it is inside. */
export function rangeProblem(iso: string, min?: string | null, max?: string | null): string | null {
  if (inRange(iso, min, max)) return null;
  const lo = bound(min);
  const hi = bound(max);
  if (lo && hi) return `Choose a date from ${formatDay(lo)} to ${formatDay(hi)}.`;
  return lo ? `Choose ${formatDay(lo)} or later.` : `Choose ${formatDay(hi)} or earlier.`;
}

/** Whether any day of the month can be chosen (the calendar's month buttons are off when none can). */
export function monthHasRoom(year: number, month: number, min?: string | null, max?: string | null): boolean {
  const first = toIso({ year, month, day: 1 });
  const last = toIso({ year, month, day: daysInMonth(year, month) });
  const lo = bound(min);
  const hi = bound(max);
  return !(lo && last < lo) && !(hi && first > hi);
}

/**
 * The month as the calendar draws it: six weeks of seven days, Monday first, the month's days as `YYYY-MM-DD` and the
 * cells before and after it null. Always six rows, so the calendar keeps its height from month to month.
 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const lead = weekdayIndex(toIso({ year, month, day: 1 }));
  const length = daysInMonth(year, month);
  const weeks: (string | null)[][] = [];
  for (let w = 0; w < 6; w++) {
    const week: (string | null)[] = [];
    for (let c = 0; c < 7; c++) {
      const day = w * 7 + c - lead + 1;
      week.push(day >= 1 && day <= length ? toIso({ year, month, day }) : null);
    }
    weeks.push(week);
  }
  return weeks;
}

/** `22 Nov 2026`; '' for anything that is not a day. */
export function formatDay(iso: string | null | undefined): string {
  const d = fromIso(iso);
  return d ? `${pad(d.day)} ${MONTHS[d.month - 1]} ${d.year}` : '';
}

/** `Sunday, 22 November 2026`: the calendar's names for screen readers. */
export function formatDayLong(iso: string): string {
  const d = fromIso(iso);
  return d ? `${WEEKDAY_NAMES[weekdayIndex(iso)]}, ${d.day} ${MONTH_NAMES[d.month - 1]} ${d.year}` : '';
}

/** `November 2026`. */
export const monthLabel = (year: number, month: number) => `${MONTH_NAMES[month - 1]} ${year}`;

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** Today as `YYYY-MM-DD` in India (or `timeZone`), from `now`. Falls back to the PC's own day where the zone is unknown. */
export function todayIso(now: Date = new Date(), timeZone: string = BUSINESS_TIME_ZONE): string {
  try {
    let f = dayFormats.get(timeZone);
    if (!f) {
      f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
      dayFormats.set(timeZone, f);
    }
    const parts = f.formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
    return toIso({ year: part('year'), month: part('month'), day: part('day') });
  } catch {
    return toIso({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
  }
}

/** A month typed as a word: three letters at least, and the start of its name (`nov`, `novem`, `november`, `sept`). */
export function monthFromName(word: string): number | null {
  const w = word.toLowerCase();
  if (w.length < 3) return null;
  const at = MONTH_NAMES.findIndex((name) => name.toLowerCase().startsWith(w));
  return at >= 0 ? at + 1 : null;
}

/**
 * The day a person typed, as `YYYY-MM-DD`, or null when it cannot be read as one. Day first (Indian order). Parts left
 * out come from today: `22 nov` is this year's, `2211` too, and `22` is the 22nd of this month. A two-digit year is in
 * this century (`26` is 2026). `t` or `today` is today; `+3` is three days from today and `-1` yesterday. Empty text is
 * null too: the field decides what an empty entry means.
 */
export function parseDateInput(text: string, today: string): string | null {
  const base = fromIso(today);
  if (!base) return null;
  const t = text
    .trim()
    .toLowerCase()
    .replace(/,/g, ' ')
    .replace(/\s*([-/.])\s*/g, '$1')
    .replace(/\s+/g, ' ');
  if (!t) return null;

  const build = (year: number, month: number, day: number) => {
    const d = { year, month, day };
    return year >= TYPED_YEAR_MIN && year <= TYPED_YEAR_MAX && isValidYmd(d) ? toIso(d) : null;
  };
  const yearOf = (s: string | undefined) => (s === undefined ? base.year : s.length === 2 ? 2000 + Number(s) : Number(s));

  if (t === 't' || t === 'today') return today;

  // +3, -1, + 7: days from today
  let m = /^([+-]) ?(\d{1,4})$/.exec(t);
  if (m) return addDays(today, (m[1] === '-' ? -1 : 1) * Number(m[2]));

  // Year first: 2026-11-22, 2026/11/22, 2026.11.22
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));

  // Day first in numbers: 22/11/2026, 22-11-26, 22.11.2026, 22 11 2026, 22/11
  m = /^(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](\d{2}|\d{4}))?$/.exec(t);
  if (m) return build(yearOf(m[3]), Number(m[2]), Number(m[1]));

  // Digits alone: 22112026 (or 20261122), 221126, 2211, 22
  if (/^\d+$/.test(t)) {
    if (t.length === 8) return build(Number(t.slice(4)), Number(t.slice(2, 4)), Number(t.slice(0, 2))) ?? build(Number(t.slice(0, 4)), Number(t.slice(4, 6)), Number(t.slice(6)));
    if (t.length === 6) return build(2000 + Number(t.slice(4)), Number(t.slice(2, 4)), Number(t.slice(0, 2)));
    if (t.length === 4) return build(base.year, Number(t.slice(2)), Number(t.slice(0, 2)));
    if (t.length <= 2) return build(base.year, base.month, Number(t));
    return null;
  }

  // The day, then the month in words: 22 nov, 22 Nov 2026, 22-nov-26, 22nov2026, 22nd November 2026
  m = /^(\d{1,2})(?:st|nd|rd|th)?[-/. ]?([a-z]+)\.?(?:[-/. ]?(\d{2}|\d{4}))?$/.exec(t);
  if (m) {
    const month = monthFromName(m[2]);
    return month ? build(yearOf(m[3]), month, Number(m[1])) : null;
  }

  // The month in words, then the day: nov 22, Nov 22 2026, November 22, 2026
  m = /^([a-z]+)\.?[-/. ]?(\d{1,2})(?:st|nd|rd|th)?(?:[-/. ](\d{2}|\d{4}))?$/.exec(t);
  if (m) {
    const month = monthFromName(m[1]);
    return month ? build(yearOf(m[3]), month, Number(m[2])) : null;
  }

  return null;
}
