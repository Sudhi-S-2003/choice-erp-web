// A customer's credit terms (release 0.1.0, S2; choice-doc plans/0.1.0/S2-BUILD-CONTRACT.md sections 1, 2 and 8): the terms in
// words, the same wording as analytics' Credit terms column (analytics-reporting report-labels.ts creditTermsLabel), and the
// credit terms form's fields, limits and body for PUT /customers/:id/credit-terms. Pure: no data access.
//
// - Days (no cycle): each bill is due `creditDays` after its date, 0 to 365.
// - Monthly: `payDay` 1 to 31. Half-monthly: `firstPayDay` 16 to 31, `secondPayDay` 1 to 15.
// - Weekly: `periodEndDay` and `payDay`, 0 (Sunday) to 6 (Saturday).
// - Custom: `periodDays` 1 to 92, `payAfterDays` 0 to 120, `startDate` not more than one period after today (D-C7).
import { addDays, formatDay, isRealDate, businessToday } from '../lib/time';
import type { CreditCycle } from '../types';

export type { CreditCycle };
export type CreditCycleKind = CreditCycle['kind'];
/** The form's choice: Days (no cycle) or one of the cycles. */
export type CreditTermsKind = 'DAYS' | CreditCycleKind;

export const CREDIT_TERMS_KINDS: readonly CreditTermsKind[] = ['DAYS', 'MONTHLY', 'HALF_MONTHLY', 'WEEKLY', 'CUSTOM'];
export const CREDIT_TERMS_KIND_LABEL: Record<CreditTermsKind, string> = { DAYS: 'Days', MONTHLY: 'Monthly', HALF_MONTHLY: 'Half-monthly', WEEKLY: 'Weekly', CUSTOM: 'Custom' };

/** A cycle's weekday: 0 is Sunday, 6 is Saturday (the service's numbering, not the calendar's Monday-first columns). */
export const WEEKDAY_LABEL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** Each whole-number field's limits, as the service checks them (customer-receivables credit-terms.rules.ts). */
export const TERMS_LIMITS = {
  creditDays: { min: 0, max: 365 },
  payDay: { min: 1, max: 31 },
  firstPayDay: { min: 16, max: 31 },
  secondPayDay: { min: 1, max: 15 },
  periodEndDay: { min: 0, max: 6 },
  weeklyPayDay: { min: 0, max: 6 },
  periodDays: { min: 1, max: 92 },
  payAfterDays: { min: 0, max: 120 },
} as const;

/** The largest credit limit the service takes (₹99,99,99,999.99 is below it; its column holds 10 digits before the point). */
export const CREDIT_LIMIT_MAX = 9_999_999_999;

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st, 22nd, 23rd ... 31st. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
}

const dayCount = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * The terms in words, on every screen that shows a customer's credit: "21 days", "1 day", "Monthly, due 5th",
 * "Half-monthly, due 25th and 10th", "Weekly to Saturday, due Monday", "Every 14 days from 01 Nov 2026, due 3 days after".
 * The same wording as analytics' Credit terms column. A null cycle is Days.
 */
export function termsLabel(creditDays: number, creditCycle: CreditCycle | null): string {
  const t = creditCycle;
  switch (t?.kind) {
    case 'MONTHLY':
      return `Monthly, due ${ordinal(t.payDay)}`;
    case 'HALF_MONTHLY':
      return `Half-monthly, due ${ordinal(t.firstPayDay)} and ${ordinal(t.secondPayDay)}`;
    case 'WEEKLY':
      return `Weekly to ${WEEKDAY_LABEL[t.periodEndDay] ?? t.periodEndDay}, due ${WEEKDAY_LABEL[t.payDay] ?? t.payDay}`;
    case 'CUSTOM':
      return `Every ${dayCount(t.periodDays)} from ${formatDay(t.startDate) || t.startDate}, due ${dayCount(t.payAfterDays)} after`;
    default:
      return dayCount(creditDays);
  }
}

/** A customer's terms in words: termsLabel of its credit days and cycle. */
export const termsOf = (c: { creditDays: number; creditCycle: CreditCycle | null }) => termsLabel(c.creditDays, c.creditCycle);

// ---------------------------------------------------------------- the credit terms form (the customer page)

/** What the form holds, as typed (strings, as the inputs keep them). Every kind's fields are kept while the kind changes. */
export interface CreditTermsForm {
  kind: CreditTermsKind;
  creditDays: string;
  payDay: string;
  firstPayDay: string;
  secondPayDay: string;
  /** '0' to '6'. */
  periodEndDay: string;
  /** '0' to '6'. */
  weeklyPayDay: string;
  periodDays: string;
  payAfterDays: string;
  /** `YYYY-MM-DD`, or '' while not chosen. */
  startDate: string;
  creditLimit: string;
  reason: string;
}

export type CreditTermsField = Exclude<keyof CreditTermsForm, 'kind'>;

/** The terms a customer has now, the form's starting point and what a save is compared with. */
export interface CurrentTerms {
  creditDays: number;
  creditCycle: CreditCycle | null;
  creditLimit: number;
}

/** The form opened on the customer's terms: their kind and fields, the other kinds at sensible starting values. */
export function creditTermsFormOf(c: CurrentTerms, today: string = businessToday()): CreditTermsForm {
  const t = c.creditCycle;
  return {
    kind: t?.kind ?? 'DAYS',
    creditDays: String(c.creditDays),
    payDay: t?.kind === 'MONTHLY' ? String(t.payDay) : '5',
    firstPayDay: t?.kind === 'HALF_MONTHLY' ? String(t.firstPayDay) : '25',
    secondPayDay: t?.kind === 'HALF_MONTHLY' ? String(t.secondPayDay) : '10',
    // Weeks to Saturday, paid on Monday, unless the customer has another week
    periodEndDay: t?.kind === 'WEEKLY' ? String(t.periodEndDay) : '6',
    weeklyPayDay: t?.kind === 'WEEKLY' ? String(t.payDay) : '1',
    periodDays: t?.kind === 'CUSTOM' ? String(t.periodDays) : '14',
    payAfterDays: t?.kind === 'CUSTOM' ? String(t.payAfterDays) : '0',
    startDate: t?.kind === 'CUSTOM' ? t.startDate : today,
    creditLimit: String(c.creditLimit),
    reason: '',
  };
}

/** A whole number typed (digits only), or NaN. */
const whole = (raw: string) => (/^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN);
/** An amount typed with or without ₹ and commas, or NaN. */
export const amountOf = (raw: string) => {
  const t = raw.replace(/[₹,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
};

/** The latest Custom start the service takes: one period after today. Null while the period is not a valid number. */
export function latestCustomStart(periodDays: string, today: string = businessToday()): string | null {
  const n = whole(periodDays);
  return Number.isInteger(n) && n >= TERMS_LIMITS.periodDays.min && n <= TERMS_LIMITS.periodDays.max ? addDays(today, n) : null;
}

const range = (field: keyof typeof TERMS_LIMITS, raw: string, what: string): string | null => {
  const { min, max } = TERMS_LIMITS[field];
  const n = whole(raw);
  return Number.isInteger(n) && n >= min && n <= max ? null : `${what}: a whole number from ${min} to ${max}.`;
};
const weekday = (raw: string, what: string): string | null => (range('periodEndDay', raw, what) ? `Choose the ${what.toLowerCase()}.` : null);

/** What is wrong with each field the chosen kind uses, in plain words; an empty object when the form can be saved. */
export function creditTermsProblems(f: CreditTermsForm, today: string = businessToday()): Partial<Record<CreditTermsField, string>> {
  const out: Partial<Record<CreditTermsField, string>> = {};
  const put = (k: CreditTermsField, problem: string | null) => {
    if (problem) out[k] = problem;
  };
  if (f.kind === 'DAYS') put('creditDays', range('creditDays', f.creditDays, 'Credit days'));
  if (f.kind === 'MONTHLY') put('payDay', range('payDay', f.payDay, 'Pay day'));
  if (f.kind === 'HALF_MONTHLY') {
    put('firstPayDay', range('firstPayDay', f.firstPayDay, 'First pay day'));
    put('secondPayDay', range('secondPayDay', f.secondPayDay, 'Second pay day'));
  }
  if (f.kind === 'WEEKLY') {
    put('periodEndDay', weekday(f.periodEndDay, 'Day the week ends'));
    put('weeklyPayDay', weekday(f.weeklyPayDay, 'Pay day'));
  }
  if (f.kind === 'CUSTOM') {
    put('periodDays', range('periodDays', f.periodDays, 'Period'));
    put('payAfterDays', range('payAfterDays', f.payAfterDays, 'Pay after'));
    if (!isRealDate(f.startDate)) out.startDate = 'Choose the day the first period starts.';
    else {
      const latest = latestCustomStart(f.periodDays, today);
      if (latest && f.startDate > latest) out.startDate = `At most one period after today: ${formatDay(latest)} at the latest.`;
    }
  }
  const limit = amountOf(f.creditLimit);
  if (!(limit >= 0 && limit <= CREDIT_LIMIT_MAX)) out.creditLimit = 'An amount in rupees, 0 for cash only.';
  if (f.reason.trim().length < 3) out.reason = 'Say why the terms change (at least 3 characters).';
  return out;
}

/** The cycle the form describes (null for Days). Only for a form without problems. */
export function cycleOfForm(f: CreditTermsForm): CreditCycle | null {
  switch (f.kind) {
    case 'MONTHLY':
      return { kind: 'MONTHLY', payDay: whole(f.payDay) };
    case 'HALF_MONTHLY':
      return { kind: 'HALF_MONTHLY', firstPayDay: whole(f.firstPayDay), secondPayDay: whole(f.secondPayDay) };
    case 'WEEKLY':
      return { kind: 'WEEKLY', periodEndDay: whole(f.periodEndDay), payDay: whole(f.weeklyPayDay) };
    case 'CUSTOM':
      return { kind: 'CUSTOM', periodDays: whole(f.periodDays), payAfterDays: whole(f.payAfterDays), startDate: f.startDate };
    default:
      return null;
  }
}

/** Both Days, or the same kind with the same fields (in any order). */
export function sameCycle(a: CreditCycle | null, b: CreditCycle | null): boolean {
  if (!a || !b) return !a && !b;
  const fields = (c: CreditCycle) => JSON.stringify(Object.entries(c).sort(([x], [y]) => x.localeCompare(y)));
  return fields(a) === fields(b);
}

/** PUT /customers/:id/credit-terms: any of the three that change, and the reason. creditCycle null goes back to Days. */
export interface CreditTermsBody {
  creditDays?: number;
  creditCycle?: CreditCycle | null;
  creditLimit?: number;
  reason: string;
}

/**
 * What a save sends: only what differs from the customer's terms now (credit days only while the terms are Days), with the
 * reason; null when nothing differs, so the form never saves an unchanged set. Only for a form without problems.
 */
export function creditTermsBody(f: CreditTermsForm, current: CurrentTerms): CreditTermsBody | null {
  const body: CreditTermsBody = { reason: f.reason.trim() };
  const cycle = cycleOfForm(f);
  if (!sameCycle(cycle, current.creditCycle)) body.creditCycle = cycle;
  if (f.kind === 'DAYS' && whole(f.creditDays) !== current.creditDays) body.creditDays = whole(f.creditDays);
  const limit = amountOf(f.creditLimit);
  if (limit !== current.creditLimit) body.creditLimit = limit;
  return body.creditCycle !== undefined || body.creditDays !== undefined || body.creditLimit !== undefined ? body : null;
}

/** The terms the form would save, in words (the form's preview line); null while a field of the kind has a problem. */
export function formTermsLabel(f: CreditTermsForm, today: string = businessToday()): string | null {
  const problems = creditTermsProblems({ ...f, reason: 'ok!', creditLimit: '0' }, today);
  if (Object.keys(problems).length) return null;
  return termsLabel(whole(f.creditDays), cycleOfForm(f));
}
