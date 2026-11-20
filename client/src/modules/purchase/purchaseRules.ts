// The purchase screens' pure rules (review 19 Nov 2026: U6, U9): what a form starts from and when it starts again, and the
// words of the payment confirmation. No React here, so the tests read them without a screen.
import type { ExpectedLine } from '../../domain/payables';
import type { ReorderSuggestion } from '../../domain/reorder';
import { GST_RATES } from '../../domain/schemas';
import { formatINR } from '../../lib/format';

/** The GST rate pickers' choices (PO lines, bill lines, the item form): every rate in GST_RATES, as `18` → "18%". */
export const GST_RATE_CHOICES: readonly { value: string; label: string }[] = GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }));

/** What a PO form starts from: the saved PO, or a new one pre-filled from the reorder list or a supplier link. */
export interface PoSource {
  po: { id: string; updatedAt: string; supplierId: string; godownId: string; expectedDate: string; notes: string | null; lines: { itemId: string; qty: number; rate: number; gstRate: number }[] } | null;
  reorder: readonly Pick<ReorderSuggestion, 'itemId' | 'suggestedQty' | 'rate' | 'gstRate' | 'supplierId'>[];
  supplierId: string;
}

export interface PoForm {
  supplierId: string;
  godownId: string;
  expectedDate: string;
  notes: string;
  lines: { itemId: string; qty: string; rate: string; gstRate: number }[];
}

/**
 * When the form starts again: a new record or a new save of it (its id and `updatedAt`), or other reorder figures. A
 * refresh of the shared lookups gives the same record a new object, and must never wipe what is being typed.
 */
export function poSourceKey({ po, reorder, supplierId }: PoSource): string {
  if (po) return `po:${po.id}:${po.updatedAt}`;
  return `new:${supplierId}:${reorder.map((r) => `${r.itemId}=${r.suggestedQty}@${r.rate}/${r.gstRate}`).join(',')}`;
}

/** The form a PO starts from. `expectedDate` is the default for a new PO (a few days out). */
export function poFormOf({ po, reorder, supplierId }: PoSource, expectedDate: string): PoForm {
  if (po) {
    return {
      supplierId: po.supplierId,
      godownId: po.godownId,
      expectedDate: po.expectedDate,
      notes: po.notes ?? '',
      lines: po.lines.map((l) => ({ itemId: l.itemId, qty: String(l.qty), rate: String(l.rate), gstRate: l.gstRate })),
    };
  }
  return {
    supplierId: supplierId || reorder.find((r) => r.supplierId)?.supplierId || '',
    godownId: '',
    expectedDate,
    notes: reorder.length ? 'Reorder: stock at or below reorder level.' : '',
    lines: reorder.length
      ? reorder.map((r) => ({ itemId: r.itemId, qty: r.suggestedQty > 0 ? String(r.suggestedQty) : '', rate: String(r.rate), gstRate: r.gstRate }))
      : [{ itemId: '', qty: '', rate: '', gstRate: 5 }],
  };
}

/** The billed lines start again only when the expected set itself changes (other notes ticked, other figures), never on a refresh. */
export const expectedLinesKey = (expected: readonly ExpectedLine[]) =>
  expected.map((e) => `${e.poLineId}=${e.expectedQty}@${e.expectedRate}/${e.expectedGstRate}`).join(',');

/** The billed lines as the expected set gives them: the accepted quantity at the PO rate and GST. */
export const linesFromExpected = (expected: readonly ExpectedLine[]) =>
  Object.fromEntries(expected.map((e) => [e.poLineId, { qty: String(e.expectedQty), rate: String(e.expectedRate), gstRate: e.expectedGstRate }]));

const MODE_WORDS = { BANK: 'by bank transfer', CHEQUE: 'by cheque', CASH: 'in cash from the billing counter drawer' } as const;

/** The confirmation before a supplier payment: it cannot be undone (there is no reversal route), so it names all of it. */
export function paymentConfirmation(p: { amount: number; supplierName: string; mode: keyof typeof MODE_WORDS; reference?: string; billCount: number }) {
  const ref = p.mode === 'CASH' ? '' : p.reference?.trim() ? ` (${p.mode === 'CHEQUE' ? 'cheque no.' : 'reference'} ${p.reference.trim()})` : '';
  return {
    title: `Pay ${formatINR(p.amount)} to ${p.supplierName}?`,
    message: `${formatINR(p.amount)} is paid ${MODE_WORDS[p.mode]}${ref}, against ${p.billCount === 1 ? '1 bill' : `${p.billCount} bills`}. A payment cannot be cancelled or reversed here once it is saved.`,
    confirmLabel: `Pay ${formatINR(p.amount)}`,
  };
}
