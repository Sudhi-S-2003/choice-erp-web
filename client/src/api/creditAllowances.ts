// The supervisor's credit allowances on order-sales-service (release 0.1.0, S2; choice-doc plans/0.1.0/S2-BUILD-CONTRACT.md
// section 7). Shapes read from the service as built (credit-allowance.service.ts toView, list, left, change, revoke;
// dto/order.dto.ts). Every field the service always sends is required here. Paths come from ./endpoints.ts.
//
// | Route | Permission | Answer |
// | :--- | :--- | :--- |
// | GET /orders/credit-allowances?customerId=&status=&kind=&from=&to=&page=&limit= | order:credit_override or order:credit_allowance_view | a page of allowances, newest first, with the staff names |
// | GET /orders/credit-allowances/left?customerId= | order:create | what the customer's allowance has left today |
// | PUT /orders/credit-allowances/:id { amount?, endDate?, reason } | order:credit_override | the allowance changed |
// | POST /orders/credit-allowances/:id/revoke { reason } | order:credit_override | the allowance revoked |
//
// The list filters on one customer, the status, the kinds and the business days it was given on (from and to, inclusive);
// the service refuses any other key (400, forbidNonWhitelisted), so there is no text filter to send.
import { z } from 'zod';
import type { AllowanceChangeBody, AllowanceFilters } from '../domain/creditAllowance';
import { formatINR } from '../lib/format';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';
import { isApiError } from './errors';

/** One allowance with today's figures (the service's toView): the amount a day, what it used and has left today. */
export const CreditAllowanceSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  kind: z.enum(['TODAY', 'STANDING']),
  /** The service's words: "up to ₹5,000.00 for 22 Nov 2026", "₹3,000.00 a day until revoked". */
  label: z.string(),
  amountPerDay: z.number(),
  startDate: z.string(),
  /** TODAY: its start date. STANDING: the last day, or null until revoked. */
  endDate: z.string().nullable(),
  status: z.enum(['ACTIVE', 'ENDED', 'REVOKED']),
  usedToday: z.number(),
  leftToday: z.number(),
  /** The bill approved when it was given. */
  sourceOrderId: z.string(),
  sourceOrderNo: z.string(),
  /** Who gave it (a staff id) and the note on that approval. */
  grantedBy: z.string(),
  reason: z.string(),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
  changeReason: z.string().nullable(),
  revokedBy: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokeReason: z.string().nullable(),
  /** A newer allowance for the customer replaced it. */
  endedAt: z.string().nullable(),
  replacedById: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiCreditAllowance = z.infer<typeof CreditAllowanceSchema>;

/**
 * A row of the list: the allowance with who gave, changed and revoked it by name (the service reads the staff directory, as
 * the order list does), null where the directory has no name. Only the list carries the names.
 */
const CreditAllowanceRowSchema = CreditAllowanceSchema.extend({
  grantedByName: z.string().nullable(),
  changedByName: z.string().nullable(),
  revokedByName: z.string().nullable(),
});
export type CreditAllowanceView = z.infer<typeof CreditAllowanceRowSchema>;

const CreditAllowancePageSchema = z.object({ items: z.array(CreditAllowanceRowSchema), pagination: PageMetaSchema, nextCursor: z.string().nullable() });
export type ApiCreditAllowancePage = z.infer<typeof CreditAllowancePageSchema>;

/** What the customer's allowance has left today: no allowance (null) when none runs today or the customer has no credit facility. */
const AllowanceLeftSchema = z.object({ customerId: z.string(), creditFacility: z.boolean(), leftToday: z.number(), allowance: CreditAllowanceSchema.nullable() });
export type ApiAllowanceLeft = z.infer<typeof AllowanceLeftSchema>;

const limitOf = (n: number) => Math.min(Math.max(1, Math.floor(n)), 100);

/** What one page sends: the page, the size (at most 100), the filters the service has, newest first. */
export const allowancePageQuery = (f: AllowanceFilters, page: number, limit: number) => ({
  page: Math.max(1, Math.floor(page)),
  limit: limitOf(limit),
  customerId: f.customerId || undefined,
  status: f.status,
  kind: f.kind?.length ? f.kind.join(',') : undefined,
  from: f.from || undefined,
  to: f.to || undefined,
  sortBy: 'createdAt',
  sortOrder: 'desc',
});

/** GET /orders/credit-allowances: one page, newest first, with the count of every allowance the filters match. */
export const listCreditAllowances = (f: AllowanceFilters, page: number, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.orders.creditAllowances, { query: allowancePageQuery(f, page, limit), signal, schema: CreditAllowancePageSchema });

/** GET /orders/credit-allowances/left?customerId=: what the customer's allowance has left today. */
export const getAllowanceLeft = (customerId: string, signal?: AbortSignal) =>
  request(ENDPOINTS.orders.creditAllowanceLeft, { query: { customerId }, signal, schema: AllowanceLeftSchema });

/** PUT /orders/credit-allowances/:id: only what changes (domain/creditAllowance.ts allowanceChangeBody), with the reason trimmed. */
export const changeCreditAllowance = (id: string, body: AllowanceChangeBody) =>
  request(pathOf(ENDPOINTS.orders.creditAllowance, { id }), { method: 'PUT', body: { ...body, reason: body.reason.trim() }, schema: CreditAllowanceSchema });

/** POST /orders/credit-allowances/:id/revoke: ends it now. Bills already passed keep it. */
export const revokeCreditAllowance = (id: string, reason: string) =>
  request(pathOf(ENDPOINTS.orders.creditAllowanceRevoke, { id }), { body: { reason: reason.trim() }, schema: CreditAllowanceSchema });

// ---------------------------------------------------------------- refusals in plain words

/** The part of the bill not yet approved, when the service names it (ALLOWANCE_TOO_SMALL's `details.needed`). */
function neededOf(details: unknown): number | null {
  const needed = typeof details === 'object' && details !== null ? (details as { needed?: unknown }).needed : undefined;
  return typeof needed === 'number' && Number.isFinite(needed) ? needed : null;
}

/**
 * A refusal of an approval with an allowance, in plain words, for the approve dialog: NO_CREDIT_FACILITY and
 * ALLOWANCE_TOO_SMALL (with the amount it needs, when the service names it). Null for any other error: the dialog shows the
 * service's own sentence.
 */
export function approvalRefusal(e: unknown, customerName: string): string | null {
  if (!isApiError(e)) return null;
  if (e.code === 'NO_CREDIT_FACILITY') {
    return `${customerName} has no credit facility, so no allowance can be given. Approve this bill only, or give the customer a credit limit first.`;
  }
  if (e.code === 'ALLOWANCE_TOO_SMALL') {
    const needed = neededOf(e.details);
    return `The allowance is too small for this bill: it must cover ${needed !== null ? `at least ${formatINR(needed)}, ` : ''}the part of the bill not yet approved. Raise the amount, or approve this bill only.`;
  }
  return null;
}

/** A refusal of a change or a revoke in plain words (the allowance already ended, nothing changed); null for any other error. */
export function allowanceChangeRefusal(e: unknown): string | null {
  if (!isApiError(e)) return null;
  if (e.code === 'ALLOWANCE_ENDED') return 'This allowance has ended, was replaced by a newer one or was revoked meanwhile, so it can no longer change. The list now shows it as it is.';
  if (e.code === 'NO_CHANGES') return 'Nothing to save: change the amount a day or the last day first.';
  return null;
}
