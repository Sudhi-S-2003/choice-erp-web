// Length of service and the service badge (0.2.0 part 8; choice-doc plans/0.2.0/STAFF-RECORDS.md section 7). Worked out here,
// never stored: from the joining date of the person's current employment period (a rejoiner counts from the rejoining) and
// today's Indian business date (lib/time.ts businessToday). Calendar-exact without a date library: whole years, then whole
// months, then days, a month clamped to its end (31 Jan plus one month is the last day of February).
import { addMonths, daysBetween, fromIso, isRealDate, MONTHS } from '../lib/time';

/** The owner's decision (one line to change), not a user setting: under 6 months is a new joiner; the steps are whole years. */
export const SERVICE_BADGES = {
  NEW_JOINER_MONTHS: 6,
  STEPS: [1, 3, 5, 10, 15, 20, 25],
} as const;

export interface ServiceLength {
  years: number;
  months: number;
  days: number;
}

/** Whole years, months and days from `joinedOn` to `today` (both `YYYY-MM-DD`); null for a future or missing date. */
export function serviceLength(joinedOn: string | null | undefined, today: string): ServiceLength | null {
  const j = fromIso(joinedOn);
  const t = fromIso(today);
  if (!j || !t || !isRealDate(joinedOn) || joinedOn > today) return null;
  // The whole months: counted from the joining date each time (never month by month), so the clamp at a month's end never drifts
  let total = (t.year - j.year) * 12 + (t.month - j.month);
  if (addMonths(joinedOn, total) > today) total -= 1;
  return { years: Math.floor(total / 12), months: total % 12, days: daysBetween(addMonths(joinedOn, total), today) };
}

const unit = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "20 years 8 months 20 days", "3 months 10 days", "2 years 15 days" (no zero units); "Joined today" on the day. */
export function serviceText(length: ServiceLength): string {
  const parts = [length.years ? unit(length.years, 'year') : '', length.months ? unit(length.months, 'month') : '', length.days ? unit(length.days, 'day') : ''].filter(Boolean);
  return parts.length ? parts.join(' ') : 'Joined today';
}

/** "5 Dec" this year, "5 Jan 2027" another year: the start date on a "Starts" badge. */
export function startText(joinedOn: string, today: string): string {
  const d = fromIso(joinedOn);
  if (!d) return '';
  const short = `${d.day} ${MONTHS[d.month - 1]}`;
  return today.slice(0, 4) === joinedOn.slice(0, 4) ? short : `${short} ${d.year}`;
}

/** The badge component's tones (components/ui.tsx Badge): neutral, blue, green and gold. */
export type ServiceTone = 'slate' | 'blue' | 'emerald' | 'amber';

export interface ServiceBadge {
  text: string;
  tone: ServiceTone;
  /** The length of service, for the badge's tooltip; none on "Starts <date>". */
  tooltip: string | null;
}

/** The step's tone: 1 and 3 neutral, 5 and 10 green, 15 and more gold (STAFF-RECORDS.md section 7). */
const stepTone = (step: number): ServiceTone => (step >= 15 ? 'amber' : step >= 5 ? 'emerald' : 'slate');

/**
 * The badge for a person, or null: none for someone who left or has no joining date (the record shows "Left"), and none between
 * 6 and 12 months.
 */
export function serviceBadge(person: { joinedOn: string | null | undefined; employment?: 'WORKING' | 'LEFT' | null }, today: string): ServiceBadge | null {
  if (person.employment === 'LEFT' || !isRealDate(person.joinedOn)) return null;
  const joinedOn = person.joinedOn;
  if (joinedOn > today) return { text: `Starts ${startText(joinedOn, today)}`, tone: 'slate', tooltip: null };
  const length = serviceLength(joinedOn, today);
  if (!length) return null;
  const tooltip = serviceText(length);
  if (length.years * 12 + length.months < SERVICE_BADGES.NEW_JOINER_MONTHS) return { text: 'New joiner', tone: 'blue', tooltip };
  let step = 0;
  for (const s of SERVICE_BADGES.STEPS) if (length.years >= s) step = s;
  if (!step) return null;
  return { text: `${step}+ ${step === 1 ? 'year' : 'years'}`, tone: stepTone(step), tooltip };
}
