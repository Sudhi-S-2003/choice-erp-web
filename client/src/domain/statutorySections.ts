// The statutory register's sections, as data: its tabs (modules/billing/StatutoryRegister.tsx statutorySections) and the
// screen search's sub-pages of e-Invoices & e-Way Bills (layouts/deskNav.tsx) read this one list. Each shows to whoever may
// read its route. In the address: ?tab=einvoices, ?tab=eway, and each retry queue ?tab=queue&queue=einvoice|eway.
import type { RouteKey } from '../auth/routes.generated';
import type { StatutoryTab } from './statutory';

export interface StatutorySectionDef {
  tab: StatutoryTab;
  /** The queue tab shows one retry queue at a time. */
  queue?: 'einvoice' | 'eway';
  label: string;
  reads: RouteKey;
  keywords?: string;
}

export const STATUTORY_SECTIONS: readonly StatutorySectionDef[] = [
  { tab: 'einvoices', label: 'e-Invoices', reads: 'GET /compliance/einvoices', keywords: 'irn einvoice register' },
  { tab: 'eway', label: 'e-Way Bills', reads: 'GET /compliance/eway-bills', keywords: 'ewb eway register' },
  { tab: 'queue', queue: 'einvoice', label: 'e-Invoices to register', reads: 'GET /compliance/einvoices/queue', keywords: 'retry failed irn queue' },
  { tab: 'queue', queue: 'eway', label: 'e-Way Bills to generate', reads: 'GET /compliance/eway-bills/queue', keywords: 'retry failed ewb queue' },
];

/** A section's address on the register's page. */
export const statutorySectionTo = (base: string, s: Pick<StatutorySectionDef, 'tab' | 'queue'>) => (s.queue ? `${base}?tab=queue&queue=${s.queue}` : `${base}?tab=${s.tab}`);
