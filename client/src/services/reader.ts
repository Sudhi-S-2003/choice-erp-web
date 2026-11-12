// F (point 13): reading a document (photo, screenshot or PDF → fields). This is the only SIMULATED part
// of Scan & identify (decision 26 Oct 2026: "fake it"). Everything downstream works on the Extraction
// alone, so a real OCR / vision provider drops in by implementing DocumentReader and replacing
// `documentReader` below — the matching engine, review screens and conversions stay as they are.
//
// The simulated reader returns each built-in sample's fixture (what is written on it). For any other
// file it makes up a plausible extraction from the masters, and says so (`reader.simulated`), so the
// screens can label it: "Reading is simulated in this build".
import { findSample } from '../data/scanSamples';
import type { Database, Extraction, ExtractedLine, ScanKind } from '../types';
import { getDb } from './db';
import { localDate } from './orders';

export interface ReadInput {
  kind: ScanKind;
  /** The uploaded file (null for a built-in sample). */
  file: File | null;
  sampleId: string | null;
  fileName: string;
  /** File size in bytes, or 0 for a sample. */
  size: number;
}

export interface DocumentReader {
  readonly name: string;
  /** True while the fields are not really read from the file. */
  readonly simulated: boolean;
  read(input: ReadInput): Promise<Extraction>;
}

/** A small deterministic generator, so the same file always "reads" the same way. */
function seeded(text: string) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const blankLine = (lineNo: number, raw: string, description: string): ExtractedLine => ({
  lineNo, raw, description, code: null, qty: null, unit: null, rate: null, gstRate: null, hsn: null, amount: null, legibility: 0.9,
});

/** A plausible customer order from the masters: a credit customer and a few stocked products, one written unclearly. */
export function plausibleOrder(db: Readonly<Database>, key: string): Extraction {
  const rnd = seeded(key);
  const customers = db.customers.filter((c) => c.creditLimit > 0);
  const c = customers[Math.floor(rnd() * customers.length)];
  const items = [...db.items].sort(() => rnd() - 0.5).slice(0, 4);
  const lines = items.map((it, i) => {
    const qty = it.uomPrecision ? Math.round(2 + rnd() * 20) : Math.round(2 + rnd() * 18);
    const unit = it.primaryUom === 'Kg' ? 'kg' : it.primaryUom === 'Pack' ? 'pkt' : 'nos';
    const byCode = i % 2 === 0 && it.shortCode;
    const desc = byCode ? it.shortCode! : it.name.replace(/\s*\(.*?\)/g, '').toLowerCase().split(/\s+/).slice(0, 3).join(' ');
    return { ...blankLine(i + 1, `${desc} - ${qty} ${unit}`, desc), code: byCode ? it.shortCode : null, qty, unit, legibility: i === 3 ? 0.5 : 0.92 };
  });
  return {
    kind: 'CUSTOMER_ORDER',
    reader: { name: 'Simulated reader', simulated: true },
    sampleId: null,
    party: { name: c.name.replace(/\s*\(.*?\)/g, ''), phone: rnd() < 0.5 ? c.phone : null, gstin: null, address: null },
    docNo: null,
    docDate: localDate(),
    lines,
    totals: null,
    notes: [],
  };
}

/** A plausible supplier bill: an unbilled receiving note's goods at PO rates, else the supplier's latest PO. */
export function plausibleBill(db: Readonly<Database>, key: string): Extraction {
  const rnd = seeded(key);
  const open = db.goodsReceipts.filter((g) => g.status === 'INSPECTED' && !g.billId);
  const grn = open.length ? open[Math.floor(rnd() * open.length)] : null;
  const po = grn ? db.purchaseOrders.find((p) => p.id === grn.poId) : [...db.purchaseOrders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const supplier = db.suppliers.find((s) => s.id === (po?.supplierId ?? grn?.supplierId)) ?? db.suppliers[0];
  const source = grn
    ? grn.lines.filter((l) => (l.acceptedQty ?? 0) > 0).map((l) => ({ itemId: l.itemId, qty: l.acceptedQty!, poLine: po?.lines.find((x) => x.id === l.poLineId) }))
    : (po?.lines ?? []).map((l) => ({ itemId: l.itemId, qty: l.qty, poLine: l }));
  const lines = source.map((s, i) => {
    const it = db.items.find((x) => x.id === s.itemId)!;
    const rate = s.poLine?.rate ?? it.lastPurchaseRate;
    const amount = Math.round(rate * s.qty * 100) / 100;
    return { ...blankLine(i + 1, `${it.name} | ${it.hsnCode} | ${s.qty} ${it.primaryUom} | ${rate} | ${it.gstRate}% | ${amount}`, it.name), qty: s.qty, unit: it.primaryUom, rate, gstRate: it.gstRate, hsn: it.hsnCode, amount, legibility: 0.97 };
  });
  const taxable = Math.round(lines.reduce((t, l) => t + (l.amount ?? 0), 0) * 100) / 100;
  const tax = Math.round(lines.reduce((t, l) => t + ((l.amount ?? 0) * (l.gstRate ?? 0)) / 100, 0) * 100) / 100;
  return {
    kind: 'SUPPLIER_BILL',
    reader: { name: 'Simulated reader', simulated: true },
    sampleId: null,
    party: { name: supplier.name, phone: supplier.phone, gstin: supplier.gstin, address: supplier.address },
    docNo: grn?.supplierDocNo ?? `SIM/${1000 + Math.floor(rnd() * 9000)}`,
    docDate: localDate(),
    lines: lines.length ? lines : [blankLine(1, '(nothing legible)', '')],
    totals: { taxable, tax, total: Math.round(taxable + tax) },
    notes: [],
  };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const simulatedReader: DocumentReader = {
  name: 'Simulated reader',
  simulated: true,
  async read(input) {
    await pause(900); // the "Reading…" step a real provider takes a few seconds over
    const sample = input.sampleId ? findSample(input.sampleId) : null;
    if (sample) {
      if (sample.kind !== input.kind) throw new Error(`“${sample.title}” is a ${sample.kind === 'CUSTOMER_ORDER' ? 'customer order' : 'supplier bill'}: scan it on that desk.`);
      return structuredClone(sample.extraction);
    }
    const key = `${input.fileName}:${input.size}`;
    return input.kind === 'CUSTOMER_ORDER' ? plausibleOrder(getDb(), key) : plausibleBill(getDb(), key);
  },
};

/** The reader the app uses. Phase 2: an OCR / vision provider implementing DocumentReader. */
export const documentReader: DocumentReader = simulatedReader;
