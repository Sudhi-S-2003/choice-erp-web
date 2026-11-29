// The customer master (customer-receivables-service, customers.service.ts and customer-import.service.ts): add and edit a
// customer, and import a CSV of new and changed customers after a preview. customer:manage; per book. A GSTIN must be
// valid and from the customer's state. Channel, owner and outstanding are not edited here (their own screens). Paths
// from ./endpoints.ts. Release 0.1.0: the credit terms route (customer:credit_terms_manage), the minimum shelf life route
// (customer:shelf_life_manage, A7), and deactivate and reactivate (customer:manage), each with a reason.
import { z } from 'zod';
import type { CreditTermsBody } from '../domain/creditTerms';
import type { Channel } from '../types';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { isApiError } from './errors';
import { LiveCustomerSchema } from './masters';

export const CUSTOMER_TYPES = ['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = { HORECA: 'Hotel, restaurant, caterer', RETAIL: 'Retail', SUPERMARKET: 'Supermarket', WALKIN: 'Walk-in' };

/**
 * The fields a person edits; POST takes the code too. The credit limit and credit days go only from someone who holds
 * customer:credit_terms_manage (D-C2, release 0.1.0): the service refuses them from anyone else (403
 * CREDIT_TERMS_NOT_ALLOWED), and a new customer sent without them is a cash customer (limit 0, 0 days).
 */
export interface CustomerBody {
  name: string;
  tallyName?: string | null;
  customerType: CustomerType;
  gstin?: string | null;
  address: string;
  area: string;
  pincode: string;
  stateCode: string;
  distanceKm: number;
  phone: string;
  email?: string | null;
  creditLimit?: number;
  creditDays?: number;
  /** Null: its channel's level. Only from someone who holds customer:pricing_manage (403 PRICE_LEVEL_NOT_ALLOWED from anyone else). */
  priceLevelId?: string | null;
}

/** PUT /customers/:id/sister-company (admin:settings:manage, M3): the mark, or null to take it off, with a reason. Answers the customer. */
export const setSisterCompany = (id: string, sisterCompany: string | null, reason: string) =>
  request(pathOf(ENDPOINTS.customers.sisterCompany, { id }), { method: 'PUT', body: { sisterCompany, reason: reason.trim() }, schema: LiveCustomerSchema });

/** A new customer's channel is the form's choice (Institutional unless another is picked); the name is never read (P6 D-M2). */
export const createCustomer = (body: CustomerBody & { code: string; channel: Channel }) => request(ENDPOINTS.customers.list, { body, schema: LiveCustomerSchema });
/** PATCH: only the fields sent change; null clears the Tally name, GSTIN or e-mail. */
export const updateCustomer = (id: string, body: Partial<CustomerBody>) => request(pathOf(ENDPOINTS.customers.detail, { id }), { method: 'PATCH', body, schema: LiveCustomerSchema });

/**
 * PUT /customers/:id/credit-terms (customer:credit_terms_manage, release 0.1.0): the credit days, cycle (null back to Days) and
 * limit that change, with the reason (audited CREDIT_TERMS_CHANGED). Open bills keep their due dates. Answers the customer.
 */
export const setCreditTerms = (id: string, body: CreditTermsBody) =>
  request(pathOf(ENDPOINTS.customers.creditTerms, { id }), { method: 'PUT', body: { ...body, reason: body.reason.trim() }, schema: LiveCustomerSchema });

/**
 * PUT /customers/:id/shelf-life (customer:shelf_life_manage, release 0.1.0 A7): the fewest days of shelf life a batch must have
 * left to be sold to the customer, 0 (no minimum) to 365, with the reason (at least 3 characters, audited
 * CUSTOMER_SHELF_LIFE_CHANGED). The sister company's own ledger is refused (400 SISTER_SHELF_LIFE). The customer edit never
 * sends it: this route is the only way to change it. Answers the customer.
 */
export const setShelfLife = (id: string, body: { minShelfLifeDays: number; reason: string }) =>
  request(pathOf(ENDPOINTS.customers.shelfLife, { id }), { method: 'PUT', body: { minShelfLifeDays: body.minShelfLifeDays, reason: body.reason.trim() }, schema: LiveCustomerSchema });

/** A shelf-life refusal in plain words (SISTER_SHELF_LIFE); null for any other error, which shows the service's sentence. */
export function shelfLifeRefusal(e: unknown): string | null {
  if (!isApiError(e)) return null;
  if (e.code === 'SISTER_SHELF_LIFE') return "This is the sister company's own ledger: it takes no minimum shelf life, so none can be set here.";
  return null;
}

/** POST /customers/:id/deactivate (customer:manage, M3): left out of lists, pickers and new orders, history kept. Answers the customer. */
export const deactivateCustomer = (id: string, reason: string) => request(pathOf(ENDPOINTS.customers.deactivate, { id }), { body: { reason: reason.trim() }, schema: LiveCustomerSchema });
/** POST /customers/:id/reactivate (customer:manage, M3): back in lists and open to new orders. Answers the customer. */
export const reactivateCustomer = (id: string, reason: string) => request(pathOf(ENDPOINTS.customers.reactivate, { id }), { body: { reason: reason.trim() }, schema: LiveCustomerSchema });

/** The credit terms refusals the form says in its own words; any other refusal shows the service's sentence. */
const TERMS_REFUSAL: Readonly<Record<string, string>> = {
  SISTER_TERMS: "This is the sister company's own ledger: it keeps its own credit terms, which cannot be changed here.",
  NO_CHANGES: 'Nothing to save: change the terms, the credit days or the credit limit first.',
  CREDIT_TERMS_NOT_ALLOWED: 'Only someone allowed to manage credit terms can change them. Ask the supervisor.',
};

/** A refusal of a terms change in plain words (SISTER_TERMS, NO_CHANGES, CREDIT_TERMS_NOT_ALLOWED); null for any other error. */
export function creditTermsRefusal(e: unknown): string | null {
  return isApiError(e) ? (TERMS_REFUSAL[e.code] ?? null) : null;
}

export const exportCustomersCsv = () => request(ENDPOINTS.customers.exportCsv, { schema: z.string() });
export const customersSampleCsv = () => request(ENDPOINTS.customers.sampleCsv, { schema: z.string() });

const ImportRowSchema = z.object({
  line: z.number(),
  ok: z.boolean(),
  error: z.string().nullable(),
  code: z.string(),
  name: z.string(),
  action: z.enum(['NEW', 'UPDATE', 'UNCHANGED']).nullable(),
  changes: z.string().nullable(),
});
/** A master CSV's preview (customers, suppliers). */
export const ImportPreviewSchema = z.object({ valid: z.number(), invalid: z.number(), creates: z.number(), updates: z.number(), unchanged: z.number(), items: z.array(ImportRowSchema) });
export type CustomerImportPreview = z.infer<typeof ImportPreviewSchema>;

/** Nothing is saved; refused rows first (the first 100 rows of the answer). */
export const previewCustomerImport = (csv: string) => request(ENDPOINTS.customers.importPreview, { body: { csv }, query: { page: 1, limit: 100 }, schema: ImportPreviewSchema });
/** All or nothing: a refused row refuses the file (400 ROWS_REFUSED). */
export const importCustomers = (csv: string) => request(ENDPOINTS.customers.import, { body: { csv }, schema: z.object({ created: z.number(), updated: z.number() }) });
