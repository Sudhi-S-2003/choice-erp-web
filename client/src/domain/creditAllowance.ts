// The supervisor's credit allowance (release 0.1.0, S2; choice-doc plans/0.1.0/S2-CREDIT.md 3.7, S2-BUILD-CONTRACT.md sections
// 7 and 8), as order-sales-service built it (credit-allowance.service.ts, dto/order.dto.ts): the approve dialog's three
// choices and the `allowance` they send, the change form's fields and body for PUT /orders/credit-allowances/:id, and the
// list's filters as the address bar holds them. Pure: no data access.
//
// - Given while approving a credit hold: "this bill only" (no allowance), for today (TODAY: it ends today) or standing
//   (STANDING: a day at a time until an optional last day, today or later, or until revoked).
// - The amount is per day: at least 0.01 and at most what the column holds; the service checks that it covers the part of
//   the bill not yet approved (ALLOWANCE_TOO_SMALL) and that the customer has a credit facility (NO_CREDIT_FACILITY).
// - One live allowance per customer: a new one ends the old (D-C5).
import { formatDay, isRealDate, businessToday } from '../lib/time';
import { formatINR } from '../lib/format';
import type { CreditAllowanceKind, CreditAllowanceStatus } from '../types';
import { amountOf } from './creditTerms';

export type { CreditAllowanceKind, CreditAllowanceStatus };

export const ALLOWANCE_KINDS: readonly CreditAllowanceKind[] = ['TODAY', 'STANDING'];
export const ALLOWANCE_STATUSES: readonly CreditAllowanceStatus[] = ['ACTIVE', 'ENDED', 'REVOKED'];
export const ALLOWANCE_KIND_LABEL: Record<CreditAllowanceKind, string> = { TODAY: 'For today', STANDING: 'Standing' };
export const ALLOWANCE_STATUS_LABEL: Record<CreditAllowanceStatus, string> = { ACTIVE: 'Active', ENDED: 'Ended', REVOKED: 'Revoked' };

/** The most an allowance can be a day: what credit_allowances.amountPerDay holds (the service's MAX_ALLOWANCE). */
export const ALLOWANCE_MAX = 9_999_999_999.99;
/** The longest reason the service keeps for a change or a revoke. */
export const ALLOWANCE_REASON_MAX = 500;

/** An amount a day typed (with or without ₹ and commas), as a problem in words; null when the service would take it. */
function amountProblem(raw: string): string | null {
  const n = amountOf(raw);
  if (!raw.trim()) return 'Give the amount a day, in rupees.';
  if (!(n > 0)) return 'An amount in rupees, more than ₹0.00, with at most two decimals.';
  if (n > ALLOWANCE_MAX) return 'That is more than an allowance can be.';
  return null;
}

/** A last day typed: empty (until revoked), or a day today or later in India. */
function endDateProblem(endDate: string, today: string): string | null {
  if (!endDate) return null;
  if (!isRealDate(endDate)) return 'Choose the last day, or leave it empty to run until revoked.';
  if (endDate < today) return `The last day cannot be before today (${formatDay(today)}).`;
  return null;
}

/**
 * An allowance in words, with the app's dates: "Up to ₹5,000.00 for today (22 Nov 2026)" while it runs today, "Up to
 * ₹5,000.00 on 21 Nov 2026" after, "₹3,000.00 a day until 30 Nov 2026", "₹3,000.00 a day until revoked".
 */
export function allowanceWords(a: AllowanceTerms & { startDate: string }, today: string = businessToday()): string {
  const amount = formatINR(a.amountPerDay);
  if (a.kind === 'TODAY') return a.startDate === today ? `Up to ${amount} for today (${formatDay(today)})` : `Up to ${amount} on ${formatDay(a.startDate)}`;
  return `${amount} a day ${a.endDate ? `until ${formatDay(a.endDate)}` : 'until revoked'}`;
}

// ---------------------------------------------------------------- the approve dialog (Credit approvals)

/** The approve dialog's choice: this bill only (no allowance), an allowance for today, or a standing one. */
export type ApprovalChoice = 'BILL_ONLY' | CreditAllowanceKind;
export const APPROVAL_CHOICES: readonly ApprovalChoice[] = ['BILL_ONLY', 'TODAY', 'STANDING'];
export const APPROVAL_CHOICE_LABEL: Record<ApprovalChoice, string> = {
  BILL_ONLY: 'Approve this bill only',
  TODAY: 'Allow for today',
  STANDING: 'Standing allowance',
};

/** What the dialog holds, as typed. The amount and the last day stay while the choice changes. */
export interface ApprovalForm {
  choice: ApprovalChoice;
  /** The amount a day, as typed. */
  amount: string;
  /** A standing allowance's last day (`YYYY-MM-DD`), or '' to run until revoked. */
  endDate: string;
}

export const NEW_APPROVAL: ApprovalForm = { choice: 'BILL_ONLY', amount: '', endDate: '' };

/** POST /orders/:id/credit/approve's `allowance`, exactly as the service takes it. Absent: this bill only. */
export type AllowanceGrant = { kind: 'TODAY'; amount: number } | { kind: 'STANDING'; amount: number; endDate?: string };

export type ApprovalField = 'amount' | 'endDate';

/** What is wrong with the fields the choice uses, in plain words; an empty object when it can be sent. */
export function approvalProblems(f: ApprovalForm, today: string = businessToday()): Partial<Record<ApprovalField, string>> {
  const out: Partial<Record<ApprovalField, string>> = {};
  if (f.choice === 'BILL_ONLY') return out;
  const amount = amountProblem(f.amount);
  if (amount) out.amount = amount;
  if (f.choice === 'STANDING') {
    const end = endDateProblem(f.endDate, today);
    if (end) out.endDate = end;
  }
  return out;
}

/**
 * The approval's `allowance`: nothing for this bill only; TODAY with the amount (it ends today, so no last day is sent);
 * STANDING with the amount and the last day when one is chosen (none runs it until revoked). Only for a form without problems.
 */
export function approvalAllowance(f: ApprovalForm): AllowanceGrant | undefined {
  if (f.choice === 'BILL_ONLY') return undefined;
  const amount = amountOf(f.amount);
  if (f.choice === 'TODAY') return { kind: 'TODAY', amount };
  return f.endDate ? { kind: 'STANDING', amount, endDate: f.endDate } : { kind: 'STANDING', amount };
}

/** Something typed that closing the dialog would lose: the amount or the last day (moving between the choices is not typing). */
export const approvalTyped = (f: ApprovalForm) => f.amount.trim() !== '' || f.endDate !== '';

/** The choices offered: a customer without a credit facility can have no allowance (NO_CREDIT_FACILITY), so this bill only. */
export const approvalChoicesFor = (creditFacility: boolean): readonly ApprovalChoice[] => (creditFacility ? APPROVAL_CHOICES : ['BILL_ONLY']);

/** The allowance the dialog would give, in the service's words ("up to ₹5,000.00 for 22 Nov 2026"); null for this bill only or while a field is wrong. */
export function approvalPreview(f: ApprovalForm, today: string = businessToday()): string | null {
  if (f.choice === 'BILL_ONLY' || Object.keys(approvalProblems(f, today)).length) return null;
  const amount = formatINR(amountOf(f.amount));
  if (f.choice === 'TODAY') return `up to ${amount} for ${formatDay(today)}`;
  return `${amount} a day ${f.endDate ? `until ${formatDay(f.endDate)}` : 'until revoked'}`;
}

// ---------------------------------------------------------------- change an allowance (Supervisor > Credit allowances)

/** An allowance as the change form reads it. */
export interface AllowanceTerms {
  kind: CreditAllowanceKind;
  amountPerDay: number;
  /** `YYYY-MM-DD`; null for a standing allowance that runs until revoked. */
  endDate: string | null;
}

export interface AllowanceChangeForm {
  amount: string;
  /** Standing only: the last day, or '' to run until revoked. An allowance for today ends today and has no such field. */
  endDate: string;
  reason: string;
}

export type AllowanceChangeField = keyof AllowanceChangeForm;

export const allowanceChangeFormOf = (a: AllowanceTerms): AllowanceChangeForm => ({ amount: String(a.amountPerDay), endDate: a.kind === 'STANDING' ? (a.endDate ?? '') : '', reason: '' });

/** PUT /orders/credit-allowances/:id: what changes (absent stays as it is; endDate null runs it until revoked), with the reason. */
export interface AllowanceChangeBody {
  amount?: number;
  endDate?: string | null;
  reason: string;
}

export function allowanceChangeProblems(f: AllowanceChangeForm, a: AllowanceTerms, today: string = businessToday()): Partial<Record<AllowanceChangeField, string>> {
  const out: Partial<Record<AllowanceChangeField, string>> = {};
  const amount = amountProblem(f.amount);
  if (amount) out.amount = amount;
  if (a.kind === 'STANDING') {
    const end = endDateProblem(f.endDate, today);
    if (end) out.endDate = end;
  }
  if (!f.reason.trim()) out.reason = 'Say why the allowance changes.';
  else if (f.reason.trim().length > ALLOWANCE_REASON_MAX) out.reason = `At most ${ALLOWANCE_REASON_MAX} characters.`;
  return out;
}

/**
 * What a save sends: the amount when it differs, a standing allowance's last day when it differs ('' is null: until revoked),
 * and the reason; null when nothing differs, so the form never sends an unchanged allowance (the service's NO_CHANGES).
 * Only for a form without problems.
 */
export function allowanceChangeBody(f: AllowanceChangeForm, a: AllowanceTerms): AllowanceChangeBody | null {
  const body: AllowanceChangeBody = { reason: f.reason.trim() };
  const amount = amountOf(f.amount);
  if (amount !== a.amountPerDay) body.amount = amount;
  if (a.kind === 'STANDING' && (f.endDate || null) !== a.endDate) body.endDate = f.endDate || null;
  return body.amount !== undefined || body.endDate !== undefined ? body : null;
}

// ---------------------------------------------------------------- the list's filters, in the address bar

/**
 * The list's filters as the service takes them (GET /orders/credit-allowances, ListCreditAllowancesQueryDto): one customer,
 * one status, the kinds, and the business days it was given on (`from` and `to`, inclusive, on createdAt).
 */
export interface AllowanceFilters {
  /** The customer's id (`?customer=`). */
  customerId?: string;
  /** `?status=`: ACTIVE, ENDED or REVOKED; absent for all. */
  status?: CreditAllowanceStatus;
  /** `?kind=`: TODAY or STANDING (the service takes both, comma-separated, which is the same as none); absent for both. */
  kind?: CreditAllowanceKind[];
  /** `?from=` and `?to=`: given on or after, on or before these days (`YYYY-MM-DD`). */
  from?: string;
  to?: string;
}

/** The address bar's keys for the list's filters. */
export type AllowanceFilterKey = 'customer' | 'status' | 'kind' | 'from' | 'to';

/**
 * The filters the address holds. What the list does not know is left out, never sent: a status or kind it does not have, a
 * day that is not a real `YYYY-MM-DD`, and a last day before the first (the service refuses that range: INVALID_DATE_RANGE),
 * which keeps the first. Both kinds are the same as none, so none is sent.
 */
export function allowanceFiltersOf(params: URLSearchParams): AllowanceFilters {
  const customerId = params.get('customer')?.trim() || undefined;
  const rawStatus = params.get('status');
  const status = ALLOWANCE_STATUSES.find((s) => s === rawStatus);
  const asked = (params.get('kind') ?? '').split(',').map((k) => k.trim());
  const kinds = ALLOWANCE_KINDS.filter((k) => asked.includes(k));
  const kind = kinds.length > 0 && kinds.length < ALLOWANCE_KINDS.length ? kinds : undefined;
  const day = (key: 'from' | 'to') => {
    const v = params.get(key)?.trim();
    return isRealDate(v) ? v : undefined;
  };
  const from = day('from');
  const to = day('to');
  return {
    ...(customerId ? { customerId } : {}),
    ...(status ? { status } : {}),
    ...(kind ? { kind } : {}),
    ...(from ? { from } : {}),
    ...(to && !(from && to < from) ? { to } : {}),
  };
}

/** Any filter in force (the "Clear filters" and the empty list's words). */
export const allowanceFiltered = (f: AllowanceFilters) => !!(f.customerId || f.status || f.kind || f.from || f.to);

/** The address for a change of one filter: the others kept, an emptied one removed. */
export function withAllowanceFilter(params: URLSearchParams, key: AllowanceFilterKey, value: string | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}
