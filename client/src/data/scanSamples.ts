// F: the three built-in sample documents for Scan & identify (images in public/samples/, made by
// scripts outside the app). Each fixture is exactly what is written on its image, so the simulated
// reader returns what a real reader would. DEMO data: the parties are seed customers / suppliers; the
// supplier invoice carries the seed's synthetic GSTIN for SUP-001 and Choice Trade Links' masked GSTIN.
import type { Extraction, ExtractedLine, ScanKind } from '../types';

export interface ScanSample {
  id: string;
  kind: ScanKind;
  title: string;
  hint: string;
  url: string;
  fileName: string;
  extraction: Extraction;
}

const line = (lineNo: number, raw: string, l: Partial<ExtractedLine> & { description: string }): ExtractedLine => ({
  lineNo,
  raw,
  code: null,
  qty: null,
  unit: null,
  rate: null,
  gstRate: null,
  hsn: null,
  amount: null,
  legibility: 0.95,
  ...l,
});

const reader = { name: 'Simulated reader (sample fixture)', simulated: true };

export const SCAN_SAMPLES: ScanSample[] = [
  {
    id: 'order-notepad-seapearl',
    kind: 'CUSTOMER_ORDER',
    title: 'Handwritten order on a notepad',
    hint: 'Hotel Sea Pearl, Kovalam: names and 3-letter codes, one unclear line, one product we don’t stock',
    url: '/samples/order-notepad-seapearl.png',
    fileName: 'order-notepad-seapearl.png',
    extraction: {
      kind: 'CUSTOMER_ORDER',
      reader,
      sampleId: 'order-notepad-seapearl',
      party: { name: 'Hotel Sea Pearl, Kovalam', phone: null, gstin: null, address: 'Lighthouse Beach Road, Kovalam' },
      docNo: null,
      docDate: '2026-10-26',
      lines: [
        line(1, 'MFF - 25 kg', { description: 'MFF', code: 'MFF', qty: 25, unit: 'kg' }),
        line(2, 'Fortune sunflower oil 1L - 24 nos', { description: 'Fortune sunflower oil 1L', qty: 24, unit: 'nos', legibility: 0.95 }),
        line(3, 'CVM - 6 kg', { description: 'CVM', code: 'CVM', qty: 6, unit: 'kg' }),
        line(4, 'Milky Mist cream 1 ltr - 12', { description: 'Milky Mist cream 1 ltr', qty: 12, unit: null, legibility: 0.9 }),
        line(5, 'Chkn br.. ?? - 5 pkt', { description: 'Chkn br', qty: 5, unit: 'pkt', legibility: 0.4 }),
        line(6, 'Amul butter 500g - 10 nos', { description: 'Amul butter 500g', qty: 10, unit: 'nos', legibility: 0.92 }),
      ],
      totals: null,
      notes: ['Deliver tomorrow morning — Joseph (stores)'],
    },
  },
  {
    id: 'order-whatsapp-seabreeze',
    kind: 'CUSTOMER_ORDER',
    title: 'WhatsApp order (screenshot)',
    hint: 'SEABREEZE CAFE: codes and names in a chat, a dozen, a rate the customer typed',
    url: '/samples/order-whatsapp-seabreeze.png',
    fileName: 'order-whatsapp-seabreeze.png',
    extraction: {
      kind: 'CUSTOMER_ORDER',
      reader,
      sampleId: 'order-whatsapp-seabreeze',
      party: { name: 'Seabreeze Cafe UD', phone: '+91 94471 02938', gstin: null, address: null },
      docNo: null,
      docDate: '2026-10-26',
      lines: [
        line(1, 'MFF 20 kg @ 135', { description: 'MFF', code: 'MFF', qty: 20, unit: 'kg', rate: 135, legibility: 0.99 }),
        line(2, 'FSC 2 dozen', { description: 'FSC', code: 'FSC', qty: 2, unit: 'dozen', legibility: 0.99 }),
        line(3, 'Mayo 5 kg', { description: 'Mayo', qty: 5, unit: 'kg', legibility: 0.99 }),
        line(4, 'Chicken nuggets 8 pkt', { description: 'Chicken nuggets', qty: 8, unit: 'pkt', legibility: 0.99 }),
        line(5, '2M white chips 2.5 kg', { description: '2M white chips', qty: 2.5, unit: 'kg', legibility: 0.99 }),
      ],
      totals: null,
      notes: ['“Order for tomorrow pls” (chat, 9:42 am)'],
    },
  },
  {
    id: 'bill-kcc-0457',
    kind: 'SUPPLIER_BILL',
    title: 'Printed supplier tax invoice',
    hint: 'Kerala Cold Chain Poultry KCC/26-27/0457: one rate differs from the PO, one new item',
    url: '/samples/bill-kcc-0457.png',
    fileName: 'bill-kcc-0457.png',
    extraction: {
      kind: 'SUPPLIER_BILL',
      reader,
      sampleId: 'bill-kcc-0457',
      party: { name: 'Kerala Cold Chain Poultry (DEMO)', phone: '9847300101', gstin: '32AAKFK7701Q1ZY', address: 'Cold Storage Yard, Kazhakkoottam, Thiruvananthapuram' },
      docNo: 'KCC/26-27/0457',
      docDate: '2026-10-24',
      lines: [
        line(1, 'Chicken Nuggets 1kg | 1602 | 12 Pkt | 252.00 | 5% | 3,024.00', { description: 'Chicken Nuggets 1kg', qty: 12, unit: 'Pkt', rate: 252, gstRate: 5, hsn: '1602', amount: 3024, legibility: 0.99 }),
        line(2, 'Chicken Breast Boneless 2kg | 0207 | 4 Pkt | 525.00 | 5% | 2,100.00', { description: 'Chicken Breast Boneless 2kg', qty: 4, unit: 'Pkt', rate: 525, gstRate: 5, hsn: '0207', amount: 2100, legibility: 0.99 }),
        line(3, 'Chicken Drumstick (Skin-on) 1kg | 0207 | 10 Pkt | 238.00 | 5% | 2,380.00', { description: 'Chicken Drumstick (Skin-on) 1kg', qty: 10, unit: 'Pkt', rate: 238, gstRate: 5, hsn: '0207', amount: 2380, legibility: 0.99 }),
      ],
      totals: { taxable: 7504, tax: 375.2, total: 7879 },
      notes: ['Buyer: Choice Trade Links, GSTIN 32AAAPX****F1Z3 (masked); delivered to Godown 2 (Pettah)'],
    },
  },
];

export const findSample = (id: string) => SCAN_SAMPLES.find((s) => s.id === id) ?? null;
