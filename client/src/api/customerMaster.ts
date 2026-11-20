// The customer master (customer-receivables-service, customers.service.ts and customer-import.service.ts): add and edit a
// customer, and import a CSV of new and changed customers after a preview. customer:manage; per book. A GSTIN must be
// valid and from the customer's state. Channel, owner and outstanding are not edited here (their own screens). Paths
// from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { LiveCustomerSchema } from './masters';

export const CUSTOMER_TYPES = ['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = { HORECA: 'Hotel, restaurant, caterer', RETAIL: 'Retail', SUPERMARKET: 'Supermarket', WALKIN: 'Walk-in' };
export const PRICE_LEVELS = ['INSTITUTIONAL', 'CASH_AND_CARRY', 'RETAIL', 'LULU', 'MRP'] as const;
export type PriceLevel = (typeof PRICE_LEVELS)[number];
export const PRICE_LEVEL_LABEL: Record<PriceLevel, string> = { INSTITUTIONAL: 'Institutional', CASH_AND_CARRY: 'Cash & Carry', RETAIL: 'Retail', LULU: 'Lulu (S)', MRP: 'MRP' };

/** The fields a person edits; POST takes the code too. */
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
  creditLimit: number;
  creditDays: number;
  defaultPriceLevel: PriceLevel;
}

export const createCustomer = (body: CustomerBody & { code: string }) => request(ENDPOINTS.customers.list, { body, schema: LiveCustomerSchema });
/** PATCH: only the fields sent change; null clears the Tally name, GSTIN or e-mail. */
export const updateCustomer = (id: string, body: Partial<CustomerBody>) => request(pathOf(ENDPOINTS.customers.detail, { id }), { method: 'PATCH', body, schema: LiveCustomerSchema });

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
const ImportPreviewSchema = z.object({ valid: z.number(), invalid: z.number(), creates: z.number(), updates: z.number(), unchanged: z.number(), items: z.array(ImportRowSchema) });
export type CustomerImportPreview = z.infer<typeof ImportPreviewSchema>;

/** Nothing is saved; refused rows first (the first 100 rows of the answer). */
export const previewCustomerImport = (csv: string) => request(ENDPOINTS.customers.importPreview, { body: { csv }, query: { page: 1, limit: 100 }, schema: ImportPreviewSchema });
/** All or nothing: a refused row refuses the file (400 ROWS_REFUSED). */
export const importCustomers = (csv: string) => request(ENDPOINTS.customers.import, { body: { csv }, schema: z.object({ created: z.number(), updated: z.number() }) });
