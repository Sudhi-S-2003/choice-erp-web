// Claim tags on an invoiced sale (release 0.1.0 A10; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.3 and 7.7): billing
// marks a sale, or one of its lines, as money to claim from a supplier or brand, and untags it. The tag form's fields, limits
// and body for POST /orders/:id/claim and /orders/:id/lines/:lineId/claim (order-sales ClaimTagDto), and its refusals in
// words. Pure: no data access, never a cost.
import type { ClaimTagBody } from '../api/orders';
import { isApiError } from '../api/errors';
import { formatINR } from '../lib/format';
import { isInvoiced } from '../lib/docNo';
import type { ClaimTag } from '../types';

/** ClaimTagDto's limits: the note 500 characters, the amount from ₹0.01 with two decimals at most. */
export const CLAIM_LIMITS = { note: 500, amountMax: 9_999_999_999 } as const;

/**
 * An order a claim tag can go on: an invoiced sale, not cancelled. The service also asks that it was released on a trip or
 * completed at the counter, which every invoiced order is (no invoice is minted before release); it refuses anything else
 * with 409 ORDER_NOT_INVOICED, which the dialog says in words. Invoiced is the moment (0.2.0): the number may still be
 * pending from Tally.
 */
export const claimable = (o: { invoiceNo: string | null; invoicedAt?: string | null; invoiceDate?: string | null; status: string }) => isInvoiced(o) && !!o.invoiceDate && o.status !== 'CANCELLED';

/** The tag in words: "₹1,200.00 expected from Fresh Farms / Amul". */
export function claimWords(c: Pick<ClaimTag, 'expectedAmount' | 'supplierName' | 'brand'>): string {
  const from = [c.supplierName, c.brand].filter(Boolean).join(' / ');
  return `${formatINR(c.expectedAmount)} expected${from ? ` from ${from}` : ''}`;
}

/** What the tag form holds, as typed. */
export interface ClaimForm {
  /** Of the brands list; '' for no brand. */
  brandId: string;
  /** '' for no supplier. */
  supplierId: string;
  expectedAmount: string;
  note: string;
}

export type ClaimField = keyof ClaimForm;

/** The line's prefill, from GET /orders/:id/lines/:lineId/claim-suggestion. */
export interface ClaimPrefill {
  brandId: string | null;
  /** Set when exactly one supplier was found. */
  supplier: { supplierId: string } | null;
}

/** The form opened on the tag as it is, else on the line's prefill (brand, and the supplier when there is only one). */
export function claimFormOf(tag: Pick<ClaimTag, 'brandId' | 'supplierId' | 'expectedAmount' | 'note'> | null | undefined, prefill?: ClaimPrefill | null): ClaimForm {
  if (tag) return { brandId: tag.brandId ?? '', supplierId: tag.supplierId ?? '', expectedAmount: String(tag.expectedAmount), note: tag.note ?? '' };
  return { brandId: prefill?.brandId ?? '', supplierId: prefill?.supplier?.supplierId ?? '', expectedAmount: '', note: '' };
}

/** An amount typed with or without ₹ and commas, or NaN (two decimals at most). */
export const claimAmountOf = (raw: string) => {
  const t = raw.replace(/[₹,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
};

/** What is wrong with each field, in plain words; an empty object when the form can be sent. */
export function claimProblems(f: ClaimForm): Partial<Record<ClaimField, string>> {
  const out: Partial<Record<ClaimField, string>> = {};
  const amount = claimAmountOf(f.expectedAmount);
  if (!(amount >= 0.01 && amount <= CLAIM_LIMITS.amountMax)) out.expectedAmount = 'The amount expected from the supplier, in rupees (above ₹0.00, paise at most).';
  if (f.note.trim().length > CLAIM_LIMITS.note) out.note = `At most ${CLAIM_LIMITS.note} characters.`;
  return out;
}

/** The body a save sends: only what has a value. Only for a form without problems. */
export function claimBody(f: ClaimForm): ClaimTagBody {
  return {
    ...(f.brandId ? { brandId: f.brandId } : {}),
    ...(f.supplierId ? { supplierId: f.supplierId } : {}),
    expectedAmount: claimAmountOf(f.expectedAmount),
    ...(f.note.trim() ? { note: f.note.trim() } : {}),
  };
}

/**
 * A tag or untag refusal in plain words; null for any other error, which shows the service's own sentence (it names the brand
 * merged or inactive and the one to choose, TAXON_MERGED and TAXON_INACTIVE, or the inactive supplier, SUPPLIER_INACTIVE).
 */
export function claimRefusal(e: unknown): string | null {
  if (!isApiError(e)) return null;
  switch (e.code) {
    case 'ORDER_NOT_INVOICED':
      return 'Only an invoiced sale can be tagged for a claim: this order is not invoiced yet, or it is cancelled.';
    case 'LINE_NOT_FOUND':
      return 'This line is no longer on the order. Close the order and open it again.';
    case 'SUPPLIER_NOT_FOUND':
      return "That supplier is not in this book's suppliers. Choose another one, or leave the supplier out.";
    case 'TAXON_NOT_FOUND':
      return 'That brand is not on the brands list. Choose another one, or leave the brand out.';
    case 'CLAIM_NOT_FOUND':
      return 'There is no claim tag to remove here: it may have been removed already.';
    default:
      return null;
  }
}
