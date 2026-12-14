// 0.2.0 9c (D2-48): the document buttons and dialogs show the owner service's PDF, never a sheet drawn by the web, and only
// to those its route lets through. Rendered on the server (no DOM), with the signed-in person's permissions set here: the
// PDF itself loads in an effect, so a dialog shows "Preparing the PDF…" where the file will be.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DESK_ACCESS } from '../auth/deskAccess';
import type { OrderView } from '../domain/views';
import { manifestDoc, purchaseOrderDoc, receiptDoc } from '../lib/documentRefs';
import { CollectionReceiptModal, InvoiceModal } from '../modules/billing/shared';
import { DocumentButton, DocumentDialog } from './DocumentButton';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};
// The receipt dialog reads the receipt's Tally state (0.2.0 piece 13a): a query client, with nothing fetched on the server
const client = new QueryClient();
const html = (el: ReactNode) => renderToStaticMarkup(<QueryClientProvider client={client}>{el}</QueryClientProvider>);

describe('a document button', () => {
  const receipt = <DocumentButton label="Receipt PDF" title="Receipt RCT-1" doc={receiptDoc('r1')} access={DESK_ACCESS.receiptPdf} />;

  it('shows nothing to someone the route would refuse', () => {
    holding('billing:invoices:read');
    expect(html(receipt)).toBe('');
  });

  it('shows to the ledger and to the collections desk alike (the receipt route takes either)', () => {
    holding('customer:ledger_view');
    expect(html(receipt)).toContain('Receipt PDF');
    holding('receivables:collect');
    expect(html(receipt)).toContain('aria-haspopup="dialog"');
  });

  it('a purchase order needs the cost view as well as the PO read, or no button (the route refuses its prices)', () => {
    const po = <DocumentButton label="PO PDF" title="PO-1" doc={purchaseOrderDoc('p1')} access={DESK_ACCESS.purchaseOrderPdf} alsoNeeds={DESK_ACCESS.purchaseOrderCost} />;
    holding('purchase:po_read');
    expect(html(po)).toBe('');
    holding('purchase:po_read', 'pricing:cost_view');
    expect(html(po)).toContain('PO PDF');
  });

  it('the dialog offers the copies to choose from, and the PDF view in place of any sheet', () => {
    holding('billing:invoices:read');
    const out = html(
      <DocumentDialog
        open
        onClose={() => undefined}
        title="Tax invoice CW-1"
        choices={[
          { label: 'All three', doc: receiptDoc('a') },
          { label: 'Original', doc: receiptDoc('b') },
        ]}
      />,
    );
    expect(out).toContain('aria-label="Copy"');
    expect(out).toContain('All three');
    expect(out).toContain('Preparing the PDF');
    expect(out).toContain('Download');
    expect(out).toContain('Print');
  });
});

describe('the receipt and invoice dialogs', () => {
  const order = { id: 'o1', invoiceNo: 'CW-00012', receipts: [{ id: 'r1', receiptNo: 'RCT-00001' }] } as unknown as OrderView;

  it('a receipt is the receipt PDF, for those the route lets through; others are told plainly', () => {
    holding('customer:ledger_view');
    const shown = html(<CollectionReceiptModal receipt={{ id: 'r1', receiptNo: 'RCT-00001' }} onClose={() => undefined} />);
    expect(shown).toContain('Preparing the PDF');
    expect(shown).not.toContain('print-area');
    holding('billing:invoices:read');
    expect(html(<CollectionReceiptModal receipt={{ id: 'r1', receiptNo: 'RCT-00001' }} onClose={() => undefined} />)).toContain('needs the customer ledger or collections access');
  });

  it('the invoice keeps its copy choice, and its receipts open from the footer', () => {
    holding('billing:invoices:read', 'receivables:collect');
    const out = html(<InvoiceModal order={order} onClose={() => undefined} />);
    for (const copy of ['All three', 'Original', 'Duplicate', 'Triplicate']) expect(out).toContain(copy);
    expect(out).toContain('Receipt RCT-00001');
    expect(out).toContain('Preparing the PDF');
  });

  it('opened on a receipt, it shows that receipt; without the receipt route, no receipt buttons', () => {
    holding('billing:invoices:read', 'customer:ledger_view');
    const onReceipt = html(<InvoiceModal order={order} receiptId="r1" onClose={() => undefined} />);
    expect(onReceipt).toContain('Back to invoice');
    expect(onReceipt).not.toContain('Triplicate');
    holding('billing:invoices:read');
    expect(html(<InvoiceModal order={order} receiptId="r1" onClose={() => undefined} />)).not.toContain('RCT-00001');
  });

  it('with neither route, no PDF is fetched and the dialog says why', () => {
    holding('order:create');
    const out = html(<InvoiceModal order={order} onClose={() => undefined} />);
    expect(out).toContain('needs invoice access');
    expect(out).not.toContain('Preparing the PDF');
  });
});


describe('waiting for the number from Tally (0.2.0 step 4-5)', () => {
  it('a document button that waits is shown disabled, saying why, and opens no dialog', () => {
    holding('customer:ledger_view');
    const out = html(<DocumentButton label="Receipt PDF" title="Receipt" doc={receiptDoc('r1')} access={DESK_ACCESS.receiptPdf} waitsFor="The print waits for the number from Tally." />);
    expect(out).toContain('disabled');
    expect(out).toContain('data-waits-for');
    expect(out).toContain('The print waits for the number from Tally.');
    expect(out).not.toContain('aria-haspopup="dialog"');
  });

  it('still shows nothing to someone the route would refuse', () => {
    holding('billing:invoices:read');
    expect(html(<DocumentButton label="Receipt PDF" title="Receipt" doc={receiptDoc('r1')} access={DESK_ACCESS.receiptPdf} waitsFor="waits" />)).toBe('');
  });

  it('an invoiced sale whose number has not come: no PDF yet, the pending chip, and it opens for printing once the number comes', () => {
    holding('billing:invoices:read');
    const pending = { id: 'o2', invoiceNo: null, invoicedAt: '2026-12-08T05:00:00Z', receipts: [] } as unknown as OrderView;
    const out = html(<InvoiceModal order={pending} onClose={() => undefined} />).replace(/<!-- -->/g, '');
    expect(out).toContain('data-number-pending');
    expect(out).toContain('The sale is invoiced.');
    expect(out).toContain('opens here for printing as soon as the number comes');
    expect(out).not.toContain('Preparing the PDF');
    expect(out).not.toContain('null');
  });

  it('a receipt saved before its number comes: no PDF, the receipt is saved and the print waits', () => {
    holding('customer:ledger_view');
    const out = html(<CollectionReceiptModal receipt={{ id: 'r9', receiptNo: null }} onClose={() => undefined} />).replace(/<!-- -->/g, '');
    expect(out).toContain('The receipt is saved.');
    expect(out).toContain('The print waits for the number from Tally.');
    expect(out).not.toContain('Preparing the PDF');
  });
});
describe("the driver's run sheet Manifest button (0.2.0 9d)", () => {
  // As RunSheet.tsx draws it: the trip manifest route, which lets a driver read the driver's own trip, and a 48 px touch target
  const manifest = <DocumentButton label="Manifest" title="Manifest TRIP-1" doc={manifestDoc('t1')} access={DESK_ACCESS.tripManifestPdf} size="lg" className="w-full" />;

  it('shows to the driver (trip:driver_run_view) and to dispatch, and to nobody else', () => {
    holding('trip:driver_run_view');
    expect(html(manifest)).toContain('Manifest');
    holding('dispatch:manifest_assign');
    expect(html(manifest)).toContain('aria-haspopup="dialog"');
    holding('billing:invoices:read');
    expect(html(manifest)).toBe('');
  });

  it('is a 48 px touch target, and its document is GET /logistics/trips/:id/manifest/pdf', () => {
    holding('trip:driver_run_view');
    expect(html(manifest)).toContain('min-h-[48px]');
    expect(manifestDoc('t1').path).toBe('/logistics/trips/t1/manifest/pdf');
  });
});
