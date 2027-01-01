// Why an invoice has no e-Invoice or no e-Way Bill, from compliance's own row: not needed at all, or still to come (2 Jan 2027).
import { isFromTally } from '../../lib/docNo';

/** A paper there is none of. `why` follows "has no e-Invoice: ". */
export interface NoPaper {
  why: string;
  /** It should have one: waiting or failed, so someone may have to act */
  due: boolean;
}

interface Row {
  status: string;
  errorText?: string | null;
  lastError?: string | null;
}

/** Why an e-Invoice is not needed (NOT_APPLICABLE): `short` for the register's status, `why` for a sentence. */
export function notNeeded(e: { origin?: string | null; billOfSupply?: boolean | null }): { short: string; why: string } {
  if (isFromTally(e.origin)) return { short: 'from Tally', why: 'the invoice was brought in from Tally, so the ERP does not register it' };
  if (e.billOfSupply) return { short: 'bill of supply', why: 'not needed for a Bill of Supply' };
  return { short: 'no buyer GSTIN', why: 'not needed, the customer has no GSTIN' };
}

const due = (why: string): NoPaper => ({ why, due: true });

/** Waiting or failed, with the last answer in plain words. */
function unfinished(row: Row, waits: string, failed: string): NoPaper {
  const error = (row.errorText ?? row.lastError)?.replace(/\.$/, '');
  const reason = error ? ` (${error})` : '';
  return due(row.status === 'DEAD_LETTER' ? `${failed}${reason}; try again in e-Invoices & e-Way Bills` : `${waits}${reason}`);
}

export function whyNoEInvoice(e: (Row & Parameters<typeof notNeeded>[0]) | null | undefined): NoPaper {
  if (!e) return due('it has not been prepared yet');
  if (e.status === 'NOT_APPLICABLE') return { why: notNeeded(e).why, due: false };
  if (e.status === 'CANCELLED') return { why: 'it was cancelled', due: false };
  return unfinished(e, 'waiting to register with the GST portal', 'the registration failed');
}

/** No row: compliance makes one for every delivery over the limit, except an invoice brought in from Tally. */
export function whyNoEwayBill(w: (Row & { waitingFor?: 'NUMBER' | 'IRN' | null }) | null | undefined): NoPaper {
  if (!w) return { why: 'not needed (under the value that needs one, or brought in from Tally)', due: false };
  if (w.status === 'CANCELLED') return { why: 'it was cancelled', due: false };
  if (w.waitingFor) return due(w.waitingFor === 'NUMBER' ? 'waiting for the invoice number from Tally' : 'waiting for the e-Invoice, which comes first');
  return unfinished(w, 'waiting to be generated on the e-Way Bill portal', 'it could not be generated');
}
