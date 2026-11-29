// Company master (Rules & settings → Company master): the editable fields in screen order, their labels, and the
// field-level messages for the edit form (the same rules the API enforces). GSTIN, PAN and the bank account are
// sensitive: a masked value (with `*`) can only be saved back unchanged.
import type { Company } from '../types';
import { companyInputSchema } from './schemas';

/** Editable company fields, in screen order. `id` and `code` are keys other records point at. */
export const COMPANY_FIELDS = [
  'name', 'tallyName', 'gstin', 'pan', 'stateCode', 'address', 'city', 'pincode', 'phone', 'email', 'fssai', 'bankName', 'bankBranch', 'bankAccount', 'bankIfsc',
] as const satisfies readonly (keyof Company)[];

export const COMPANY_FIELD_LABELS: Record<(typeof COMPANY_FIELDS)[number], string> = {
  name: 'Name', tallyName: 'Name in Tally', gstin: 'GSTIN', pan: 'PAN', stateCode: 'State code', address: 'Address', city: 'City', pincode: 'PIN code', phone: 'Phone', email: 'E-mail',
  fssai: 'FSSAI licence', bankName: 'Bank', bankBranch: 'Bank branch', bankAccount: 'Bank account no.', bankIfsc: 'IFSC',
};

/** Field-level messages for the edit form (same rules the service enforces). */
export function companyFieldErrors(current: Company, input: unknown): Partial<Record<keyof Company, string>> {
  const r = companyInputSchema(current).safeParse(input);
  if (r.success) return {};
  const out: Partial<Record<keyof Company, string>> = {};
  for (const i of r.error.issues) {
    const k = i.path[0] as keyof Company;
    if (k && !out[k]) out[k] = i.message;
  }
  return out;
}
