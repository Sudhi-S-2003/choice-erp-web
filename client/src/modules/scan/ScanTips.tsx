// How to write and photograph a document so the reader gets it right, with examples: closed on the upload card, open where a
// document could not be read. The examples are the reader's own behaviour, not advice: every order example is a case in
// document-scan-service's test/exercise.ts ("The web's writing examples"), so change the two together.
import { Check, X } from 'lucide-react';
import { memo } from 'react';
import { Disclosure } from '../../components/Disclosure';
import { Table, TBody, TD, TH, THead, TR } from '../../components/Table';
import type { ScanKind } from '../../types';

interface Example {
  written: string;
  result: string;
  /** False: what goes wrong, and what to write instead. */
  good: boolean;
}

export const ORDER_EXAMPLES: readonly Example[] = [
  { written: 'Mayonnaise 5 kg', result: 'Mayonnaise, 5 kg', good: true },
  { written: '2 kg Mayonnaise', result: 'Mayonnaise, 2 kg', good: true },
  { written: 'Butter 500gm 2 nos', result: 'Butter 500gm, 2 nos', good: true },
  { written: 'Mayonnaise 5 kg @ 120', result: '5 kg. The order still uses the customer’s own price and shows you the difference', good: true },
  { written: 'A table with the headings Item and Qty', result: 'Each number is read by its heading: quantity, unit and rate', good: true },
  { written: 'Mayonnaise 5 kg 120', result: 'Asks you for the quantity. Write @ before a price, without the ₹ sign', good: false },
  { written: 'Sunflower oil 1L 10', result: 'Asks you for the quantity. Write 10 nos', good: false },
  { written: 'Mayonnaise five kg', result: 'Not read. Write the number: 5 kg', good: false },
  { written: 'Mayonnaise 5 kg, Butter 2 nos', result: 'Read as one product. Write each on its own line', good: false },
];

export const BILL_EXAMPLES: readonly Example[] = [
  { written: 'Chicken Nuggets 1kg  1602  12 Pkt  252.00  5%  3,024.00', result: 'HSN 1602, 12 Pkt at 252.00, GST 5%, amount 3,024.00', good: true },
  { written: 'Chicken Nuggets 1kg  1602  12 Pkt  252.00  3,024.00', result: 'Read the same without a GST column', good: true },
  { written: 'Chicken Nuggets 1kg  12 Pkt  252.00  3,024.00', result: 'Read without an HSN code too, because 12 × 252.00 is 3,024.00', good: true },
  { written: 'Chicken Nuggets 1kg  12 Pkt  252.00  3,042.00', result: 'Not read: no HSN code, and the figures do not multiply', good: false },
];

const PHOTO = [
  'Lay the page flat in good light, with no shadow or fold over the words.',
  'Hold the phone straight above it, the right way up, with the whole page in the picture.',
  'One page in each photo. A PDF is read up to its first 10 pages.',
  'A PDF must have real text in it. If it is only a scanned picture, upload a photo instead.',
];

const TIPS: Record<ScanKind, { rules: readonly string[]; heading: string; examples: readonly Example[] }> = {
  CUSTOMER_ORDER: {
    rules: [...PHOTO, 'English letters only. Typed lists, tables and chat screenshots read best; check every line of handwriting.'],
    heading: 'How to write each product',
    examples: ORDER_EXAMPLES,
  },
  SUPPLIER_BILL: {
    rules: [
      ...PHOTO,
      'Printed bills in English read best, Tally invoices and e-Invoices too. Keep the bill number, the date, the GSTIN, the headings of the table and the total in the picture.',
      'Scan the tax invoice, not its e-Way Bill.',
    ],
    heading: 'What a product row needs',
    examples: BILL_EXAMPLES,
  },
};

/** Memoised: the upload card redraws while the list below it loads and polls. */
export const ScanTips = memo(function ScanTips({ kind, defaultOpen, className }: { kind: ScanKind; defaultOpen?: boolean; className?: string }) {
  const { rules, heading, examples } = TIPS[kind];
  return (
    <Disclosure
      summary="Reading rules, with examples"
      defaultOpen={defaultOpen}
      className={className}
      summaryClassName="min-h-[32px] text-sm font-semibold text-brand-700"
      panelClassName="pt-3"
    >
      <div className="grid gap-5 text-sm text-slate-700 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <h3 className="font-semibold text-slate-900">The photo or PDF</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 marker:text-slate-400">
            {rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-slate-900">{heading}</h3>
          <Table aria-label={heading} density="compact" className="mt-2">
            <THead>
              <TH>Written</TH>
              <TH>Result</TH>
            </THead>
            <TBody>
              {examples.map((e) => (
                <TR key={e.written} hover={false} className="align-top">
                  <TD className="break-words font-medium text-slate-900">{e.written}</TD>
                  <TD>
                    <span className="flex items-start gap-1.5">
                      {e.good ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />}
                      <span className="min-w-0 break-words">
                        <span className="sr-only">{e.good ? 'Good: ' : 'Avoid: '}</span>
                        {e.result}
                      </span>
                    </span>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </div>
    </Disclosure>
  );
});
