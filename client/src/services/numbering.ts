// A1: document numbering per company and financial year (gap G5). Each company's book has its own
// counters, so CTL and FS never share a number. The yearly counters belong to `series.fy`; a document
// dated (Indian business date) in a later financial year restarts them at 1, as Tally's automatic series do.
import type { CompanyCode, Database, InvoiceSeriesKey, NumberSeries } from '../types';

/** Tally's sales series per company (tally-mapping.md §2). CN is issued from A4. */
export const COMPANY_PREFIXES: Record<CompanyCode, NumberSeries['prefix']> = {
  CTL: { INST: 'CW', RET: 'CR', LULU: 'CLU', CN: 'CTL/CN' },
  FS: { INST: 'FW', RET: 'FR', LULU: 'FLU', CN: 'FS/CN' },
};

/** Counters that restart every financial year (they carry the /yy-yy suffix). */
export const FY_KEYS = ['INST', 'RET', 'LULU', 'CN', 'RCT', 'DC', 'PO', 'GRN', 'PB', 'PAY', 'SC', 'SCN', 'ADJ', 'WO', 'REL', 'CMD', 'CTR', 'PCV'] as const;
export type FyKey = (typeof FY_KEYS)[number];

/** The Indian business date (YYYY-MM-DD) of a moment: 00:30 IST belongs to the new day. */
export const istDate = (d: Date = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** "26-27" for any date from 1 April 2026 to 31 March 2027 (Indian business date). */
export function fiscalYear(d: Date = new Date()) {
  const [y, m] = istDate(d).split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const fyStart = (fy: string) => Number(fy.slice(0, 2));

/** A document dated in a later financial year than the counters restarts them at 1. */
export function rollFinancialYear(db: Database, d: Date = new Date()) {
  const fy = fiscalYear(d);
  if (!db.series.fy || fyStart(fy) > fyStart(db.series.fy)) {
    for (const k of FY_KEYS) db.series[k] = 1;
    db.series.fy = fy;
  }
  return db.series.fy === fy ? fy : fiscalYear(d);
}

/** Prefix as printed: CW, FR, CLU… for invoices, the key itself (RCT, DC, PO…) for the rest. */
export const prefixOf = (series: Pick<NumberSeries, 'prefix'>, key: FyKey) => (key in series.prefix ? series.prefix[key as InvoiceSeriesKey | 'CN'] : key);

/** CW-10171/26-27; credit notes are not zero-filled (CTL/CN-281/26-27). */
export function formatNo(series: Pick<NumberSeries, 'prefix'>, key: FyKey, n: number, fy: string) {
  return key === 'CN' ? `${prefixOf(series, key)}-${n}/${fy}` : `${prefixOf(series, key)}-${String(n).padStart(5, '0')}/${fy}`;
}

/** Takes the next number of a yearly series for a document dated `d` (default now). */
export function mintNo(db: Database, key: FyKey, d: Date = new Date()) {
  const fy = rollFinancialYear(db, d);
  return formatNo(db.series, key, db.series[key]++, fy);
}

/** Fresh counters for a company: demo starts, or (real data) Tally's last numbers + 1. */
export function newSeries(company: CompanyCode, next: Partial<Record<FyKey, number>> & Partial<Pick<NumberSeries, 'orderNo' | 'tripNo'>>, now: Date = new Date()): NumberSeries {
  const base = Object.fromEntries(FY_KEYS.map((k) => [k, 1])) as Record<FyKey, number>;
  return { fy: fiscalYear(now), prefix: { ...COMPANY_PREFIXES[company] }, orderNo: 1, tripNo: 1, ACK: 1, EWB: 1, NPR: 1, NTC: 1, ...base, ...next };
}
