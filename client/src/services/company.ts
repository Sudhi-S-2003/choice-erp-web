// Company master (Rules & settings → Company master). The supervisor keeps the print details
// every invoice, receipt, e-Invoice / e-Way Bill and challan reads. GSTIN, PAN and the bank
// account are sensitive: the seed holds them masked with `*`, full values typed here live only
// in this browser's storage, and the audit trail records which fields changed — never values.
import type { Permission } from '../auth/permissions.generated';
import { DEMO_ACCESS } from '../data/demoAccess';
import type { Company, Database } from '../types';
import { getDb, transact } from './db';
import { notFound } from './errors';
import { audit } from './orders';
import { requirePermission } from './roles';
import { companyInputSchema, parse } from './schemas';

/** Editable company fields, in screen order. `id` and `code` are keys other records point at. */
export const COMPANY_FIELDS = [
  'name', 'gstin', 'pan', 'stateCode', 'address', 'city', 'phone', 'email', 'fssai', 'bankName', 'bankBranch', 'bankAccount', 'bankIfsc',
] as const satisfies readonly (keyof Company)[];

export const COMPANY_FIELD_LABELS: Record<(typeof COMPANY_FIELDS)[number], string> = {
  name: 'Name', gstin: 'GSTIN', pan: 'PAN', stateCode: 'State code', address: 'Address', city: 'City', phone: 'Phone', email: 'E-mail',
  fssai: 'FSSAI licence', bankName: 'Bank', bankBranch: 'Bank branch', bankAccount: 'Bank account no.', bankIfsc: 'IFSC',
};

export const listCompanies = () => getDb().companies;

function findCompany(db: Database, id: string) {
  const c = db.companies.find((x) => x.id === id);
  if (!c) throw notFound(`Company ${id}`);
  return c;
}

/** Only the supervisor edits masters; the MD may view them. `need` is the master's set from data/demoAccess.ts. */
export function requireAdmin(db: Database, actorId: string, need: readonly Permission[], what: string) {
  requirePermission(db, actorId, need, `Only the supervisor can change ${what}`);
}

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

/** PUT /api/companies/:id */
export function updateCompany(id: string, input: unknown, actorId: string) {
  const current = findCompany(getDb(), id);
  const body = parse(companyInputSchema(current), input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.companyMaster, 'the company master');
    const c = findCompany(db, id);
    const changed = COMPANY_FIELDS.filter((k) => c[k] !== body[k]);
    if (!changed.length) return c;
    Object.assign(c, body);
    // The invoicing company's state drives place of supply (IGST vs CGST + SGST).
    if (c.code === db.settings.invoicingCompanyCode) db.settings.companyStateCode = c.stateCode;
    audit(db, actorId, null, 'COMPANY_UPDATED', `${c.name}: ${changed.map((k) => COMPANY_FIELD_LABELS[k]).join(', ')} updated`);
    return c;
  });
}
