// Dates and times in the web client: the one home (P9f; choice-doc plans/DATES-AND-TIME.md sections 7 and 12). Built on
// Intl.DateTimeFormat with an explicit time zone (Temporal is not in stable Safari, and godown and driver staff may use
// iPhones), with the backend date module's names where they apply. Nothing here reads the PC's own zone or clock for a
// day: the only `new Date()` in the app is `now()` below.
//
// Three kinds of value, never mixed:
// - **A business date**: a day on the company's calendar (invoice, due, expiry, bill dates), `YYYY-MM-DD` from the API to
//   the screen, never turned into a `Date` (that is midnight UTC, the previous day west of UTC). Shown "22 Nov 2026"
//   (`formatBusinessDate`, `formatDay`), the same for everyone.
// - **An instant**: a moment that happened (created, approved, delivered), an RFC 3339 string from the API. Shown only
//   through `formatInstant(value, displayZone, style)`, in the person's display zone, with the zone's name when it is not
//   the business zone.
// - **Today**: `businessToday()`, the day in the company's business zone, never the browser's.
//
// The zones come with the session (GET /auth/me `businessTimeZone` and `displayTimeZone`): auth/session.ts hands them to
// `setTimeZones`, and every function that depends on a zone takes it as its last argument, defaulting to them. Until a
// session is read (and in tests) both are Asia/Kolkata, the zone of both companies today.
//
// The date fields' calendar (components/DateField.tsx) and its reading of typed dates are here too: whole days in UTC
// arithmetic, Indian day-first order, a Monday-first six-week month.

// ---------------------------------------------------------------- zones

/** The zone of both companies today, and the business zone until a session says otherwise. */
export const DEFAULT_BUSINESS_ZONE = 'Asia/Kolkata';

const zoneChecks = new Map<string, string | null>();
/** The platform's own name for a zone (its canonical one: `Asia/Calcutta` for `Asia/Kolkata`), or null when it knows none. */
function canonicalZone(name: string): string | null {
  let known = zoneChecks.get(name);
  if (known === undefined) {
    try {
      known = new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone;
    } catch {
      known = null;
    }
    zoneChecks.set(name, known);
  }
  return known;
}

/**
 * An IANA zone name the platform knows (`Asia/Kolkata`, `UTC`): never an offset (`+05:30`) or a bare abbreviation (`IST`,
 * `EST`, `GMT`), which the platform would take but which mean different places. Not checked against
 * `Intl.supportedValuesOf`, which lists canonical names only (`Asia/Calcutta`) and leaves out `UTC`.
 */
export function isTimeZone(name: string | null | undefined): name is string {
  if (!name || /^[+-]?\d/.test(name)) return false;
  if (name !== 'UTC' && !name.includes('/')) return false;
  return canonicalZone(name) !== null;
}

/** Two names for the same zone (`Asia/Kolkata` and `Asia/Calcutta`). */
export const sameZone = (a: string, b: string) => a === b || (isTimeZone(a) && isTimeZone(b) && canonicalZone(a) === canonicalZone(b));

let zones = { business: DEFAULT_BUSINESS_ZONE, display: DEFAULT_BUSINESS_ZONE };

/**
 * The session's zones (auth/session.ts, from GET /auth/me). An unknown name falls back: the business zone to Asia/Kolkata,
 * the display zone to the business zone. Called with nothing (signed out), both go back to Asia/Kolkata.
 */
export function setTimeZones(next: { business?: string | null; display?: string | null } = {}) {
  const business = isTimeZone(next.business) ? next.business : DEFAULT_BUSINESS_ZONE;
  zones = { business, display: isTimeZone(next.display) ? next.display : business };
}

/** The company's business zone: it decides which day a record belongs to. */
export const businessZone = () => zones.business;
/** The person's display zone: it decides how an instant is shown, never which day a record belongs to. */
export const displayZone = () => zones.display;

const FALLBACK_ZONES = ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

/** The platform's old canonical names (CLDR) and the IANA names people know them by. */
const CURRENT_NAME: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Africa/Asmera': 'Africa/Asmara',
  'America/Godthab': 'America/Nuuk',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza',
};

/**
 * Every zone the platform knows, for the display time zone setting: `Intl.supportedValuesOf('timeZone')` plus `UTC`, with
 * each old name shown as the one people know (`Asia/Kolkata`, not `Asia/Calcutta`), so the value saved is the name chosen.
 * A short list where the platform cannot say.
 */
export function timeZoneNames(): string[] {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  try {
    const all = (supported?.('timeZone') ?? []).map((z) => CURRENT_NAME[z] ?? z).filter((z) => isTimeZone(z));
    if (all.length > 0) return ['UTC', ...[...new Set(all)].filter((z) => z !== 'UTC').sort()];
  } catch {
    // An older engine: the short list below
  }
  return FALLBACK_ZONES;
}

// ---------------------------------------------------------------- the clock

/** The one place the web reads the clock. Every "today" goes through `businessToday`, never this. */
export const now = () => new Date();
/** Now as an RFC 3339 instant in UTC (`2026-11-22T10:05:00.000Z`). */
export const nowIso = () => now().toISOString();

/** An instant as a `Date`, from a `Date`, an RFC 3339 string or epoch milliseconds; null for anything else. */
export function toInstant(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  // A business date alone is not an instant: `new Date('2026-11-22')` is midnight UTC, the previous day west of UTC
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const partFormats = new Map<string, Intl.DateTimeFormat>();
/** The wall clock of an instant in a zone, as numbers (hour 0 to 23). */
function wallParts(at: Date, zone: string) {
  let f = partFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    partFormats.set(zone, f);
  }
  const parts = f.formatToParts(at);
  const n = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: n('year'), month: n('month'), day: n('day'), hour: n('hour') % 24, minute: n('minute'), second: n('second') };
}

// ---------------------------------------------------------------- business dates: YYYY-MM-DD

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
/** Monday first, as the calendar's columns run. */
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const WEEKDAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
const WEEKDAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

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

/** Strict `YYYY-MM-DD` and a real day (the backend's `isRealDate`). */
export const isRealDate = (s: string | null | undefined): s is string => fromIso(s) !== null;

/** A business date, strictly: the day itself, or null (never a timestamp, never `22/11/2026`). */
export const parseBusinessDate = (s: string | null | undefined): string | null => (isRealDate(s) ? s : null);

const toUtc = ({ year, month, day }: Ymd) => Date.UTC(year, month - 1, day);
const fromUtc = (t: number): Ymd => {
  const d = new Date(t);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/** Today's business date, `YYYY-MM-DD`, in the business zone (or `zone`), whatever zone the PC is set to. */
export function businessToday(zone: string = businessZone(), at: Date = now()): string {
  return businessDateOf(at, zone);
}

/** The business date of an instant in the business zone (or `zone`): a bill at 00:30 IST is that day's, on any PC. '' for nothing. */
export function businessDateOf(instant: string | number | Date | null | undefined, zone: string = businessZone()): string {
  const at = toInstant(instant);
  if (!at) return typeof instant === 'string' && isRealDate(instant) ? instant : '';
  const p = wallParts(at, isTimeZone(zone) ? zone : DEFAULT_BUSINESS_ZONE);
  return toIso({ year: p.year, month: p.month, day: p.day });
}

/** The zone's wall clock now: its date and the minutes since its midnight (the greeting; the backend's sweeps). */
export function wallClock(zone: string = businessZone(), at: Date = now()): { date: string; minutes: number } {
  const p = wallParts(at, isTimeZone(zone) ? zone : DEFAULT_BUSINESS_ZONE);
  return { date: toIso({ year: p.year, month: p.month, day: p.day }), minutes: p.hour * 60 + p.minute };
}

/** "morning", "afternoon" or "evening" by the zone's clock: the person's display zone, for a greeting. */
export function dayPart(zone: string = displayZone(), at: Date = now()): 'morning' | 'afternoon' | 'evening' {
  const hour = Math.floor(wallClock(zone, at).minutes / 60);
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

/** `n` calendar days later (earlier when negative), never 24-hour blocks. A string that is not a day comes back as it was. */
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

/** Whole calendar days from `a` to `b` (negative when `b` is earlier); NaN when either is not a day. */
export function daysBetween(a: string, b: string): number {
  const x = fromIso(a);
  const y = fromIso(b);
  return x && y ? Math.round((toUtc(y) - toUtc(x)) / DAY_MS) : NaN;
}

/** 0 for Monday to 6 for Sunday. */
export function weekdayIndex(iso: string): number {
  const d = fromIso(iso);
  return d ? (new Date(toUtc(d)).getUTCDay() + 6) % 7 : 0;
}

/** The Monday of the day's week. */
export const weekStart = (iso: string) => addDays(iso, -weekdayIndex(iso));
/** The Sunday of the day's week. */
export const endOfWeek = (iso: string) => addDays(iso, 6 - weekdayIndex(iso));
/** The first of the day's month. */
export const monthStart = (iso: string) => (isRealDate(iso) ? `${iso.slice(0, 8)}01` : iso);
/** The day's month, `YYYY-MM`. */
export const monthOf = (iso: string) => (isRealDate(iso) ? iso.slice(0, 7) : '');

/** The Indian financial year a day falls in, 1 April to 31 March: `{ label: '2026-27', start: '2026-04-01', end: '2027-03-31' }`. */
export function financialYearOf(iso: string): { label: string; start: string; end: string } {
  const d = fromIso(iso);
  if (!d) throw new Error(`financialYearOf: ${iso} is not a YYYY-MM-DD day`);
  const first = d.month >= 4 ? d.year : d.year - 1;
  return { label: `${first}-${pad((first + 1) % 100)}`, start: `${pad(first, 4)}-04-01`, end: `${pad(first + 1, 4)}-03-31` };
}

/** A bound that is not a day (`''`, undefined) is no bound. */
const bound = (b: string | null | undefined) => (isRealDate(b) ? b : undefined);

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

// ---------------------------------------------------------------- showing business dates

/** `22 Nov 2026`; '' for anything that is not a `YYYY-MM-DD` day (the date fields' own text). */
export function formatDay(iso: string | null | undefined): string {
  const d = fromIso(iso);
  return d ? `${pad(d.day)} ${MONTHS[d.month - 1]} ${d.year}` : '';
}

/** `Sunday, 22 November 2026`: the calendar's names for screen readers, and the day at the top of the home screens. */
export function formatDayLong(iso: string): string {
  const d = fromIso(iso);
  return d ? `${WEEKDAY_NAMES[weekdayIndex(iso)]}, ${d.day} ${MONTH_NAMES[d.month - 1]} ${d.year}` : '';
}

/** `November 2026`. */
export const monthLabel = (year: number, month: number) => `${MONTH_NAMES[month - 1]} ${year}`;

/** How a business date is written: `date` 22 Nov 2026, `dayMonth` 22 Nov, `weekdayDayMonth` Sun 22 Nov, `long` Sunday, 22 November 2026. */
export type BusinessDateStyle = 'date' | 'dayMonth' | 'weekdayDayMonth' | 'long';

/**
 * A business date as the business writes it ("22 Nov 2026"), never converted: the same day for everyone. An instant given
 * here is shown as its business date (the day it belongs to, in the business zone). A dash for nothing or for what is not a date.
 */
export function formatBusinessDate(value: string | null | undefined, style: BusinessDateStyle = 'date'): string {
  const iso = isRealDate(value) ? value : businessDateOf(value);
  const d = fromIso(iso);
  if (!d) return '—';
  if (style === 'dayMonth') return `${pad(d.day)} ${MONTHS[d.month - 1]}`;
  if (style === 'weekdayDayMonth') return `${WEEKDAY_ABBR[weekdayIndex(iso)]} ${pad(d.day)} ${MONTHS[d.month - 1]}`;
  if (style === 'long') return formatDayLong(iso);
  return formatDay(iso);
}

/** A batch's expiry as printed on the pack, `Exp: 08/2027`, from its `YYYY-MM-DD` day (never through a `Date`). */
export function formatExpiry(value: string | null | undefined): string {
  const d = fromIso(isRealDate(value) ? value : businessDateOf(value));
  return d ? `${pad(d.month)}/${d.year}` : '—';
}

/** The date the services keep for stock brought in without an expiry date (the opening import's blank): never a real expiry. */
export const NO_EXPIRY_DATE = '2099-12-31';
export const hasExpiry = (value: string | null | undefined): value is string => !!value && value.slice(0, 10) !== NO_EXPIRY_DATE;

/** A batch's expiry in words beside its number: "Exp 08/2027" as the pack prints it, or "No expiry date". */
export const expiryText = (value: string | null | undefined) => (hasExpiry(value) ? `Exp ${formatExpiry(value)}` : 'No expiry date');
/** The same in a column or a sentence that writes the whole day: "31 Aug 2027", or "No expiry date". */
export const expiryDay = (value: string | null | undefined) => (hasExpiry(value) ? formatBusinessDate(value) : 'No expiry date');

/**
 * Whole days from today in the business zone until a day (`YYYY-MM-DD`, or an instant read as its business date): 0 on the
 * day itself, negative once past, whatever zone the PC is set to. NaN for anything else.
 */
export const daysUntil = (value: string, at: Date = now()) => daysBetween(businessToday(businessZone(), at), isRealDate(value) ? value : businessDateOf(value));

/** A batch is expired from its expiry date on, by today in the business zone (the owner's rule for 0.1.0): it is not sold that day. */
export const isExpired = (expiry: string, at: Date = now()) => daysUntil(expiry, at) <= 0;

// ---------------------------------------------------------------- showing instants

/**
 * The named ways to show an instant (section 7: a screen asks for a style, not a pattern):
 * - `date`: 22 Nov 2026;
 * - `time`: 3:35 pm;
 * - `dateTime`: 22 Nov, 3:35 pm in the current year, 22 Nov 2025, 3:35 pm otherwise;
 * - `dateTimeYear`: 22 Nov 2026, 3:35 pm, always with the year (printed documents).
 * A style with a time adds the zone's name ("3:35 pm GMT+4") when the zone shown is not the business zone.
 */
export type InstantStyle = 'date' | 'time' | 'dateTime' | 'dateTimeYear';

const nameFormats = new Map<string, Intl.DateTimeFormat>();
/** A zone's short name at an instant, as the platform writes it in India ("GMT+4", "GMT-5"); UTC as "UTC". */
export function zoneLabel(zone: string, at: Date = now()): string {
  if (zone === 'UTC' || zone === 'Etc/UTC') return 'UTC';
  let f = nameFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-IN', { timeZone: zone, timeZoneName: 'short' });
    nameFormats.set(zone, f);
  }
  return f.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? zone;
}

/**
 * An instant in the person's display zone (or `zone`), in one of the named styles. A dash for nothing or for what is not an
 * instant (a business date alone is not one: show it with formatBusinessDate). `at` is now, for the current-year rule.
 */
export function formatInstant(value: string | number | Date | null | undefined, zone: string = displayZone(), style: InstantStyle = 'dateTime', at: Date = now()): string {
  const instant = toInstant(value);
  if (!instant) return '—';
  const shownZone = isTimeZone(zone) ? zone : businessZone();
  const p = wallParts(instant, shownZone);
  const date = `${pad(p.day)} ${MONTHS[p.month - 1]}`;
  const time = `${p.hour % 12 || 12}:${pad(p.minute)} ${p.hour < 12 ? 'am' : 'pm'}${sameZone(shownZone, businessZone()) ? '' : ` ${zoneLabel(shownZone, instant)}`}`;
  if (style === 'date') return `${date} ${p.year}`;
  if (style === 'time') return time;
  const withYear = style === 'dateTimeYear' || p.year !== wallParts(at, shownZone).year;
  return `${withYear ? `${date} ${p.year}` : date}, ${time}`;
}

/** The exact moment in UTC, for a title or a tooltip: `2026-11-22 10:05:00 UTC`. */
export function utcText(value: string | number | Date | null | undefined): string {
  const instant = toInstant(value);
  return instant ? `${instant.toISOString().slice(0, 19).replace('T', ' ')} UTC` : '';
}

// ---------------------------------------------------------------- typed dates (the date fields)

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
