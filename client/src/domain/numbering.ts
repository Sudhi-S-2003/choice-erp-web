// A1: document numbering per company and financial year (gap G5): how a document number is printed (CW-10171/26-27;
// credit notes not zero-filled). The counters themselves are kept by the API.
import type { InvoiceSeriesKey, NumberSeries } from '../types';

/** Counters that restart every financial year (they carry the /yy-yy suffix). */
export const FY_KEYS = ['INST', 'RET', 'LULU', 'CN', 'RCT', 'DC', 'PO', 'GRN', 'PB', 'PAY', 'SC', 'SCN', 'ADJ', 'WO', 'REL', 'CMD', 'CTR', 'PCV', 'NPR', 'NTC'] as const;
export type FyKey = (typeof FY_KEYS)[number];

/** Prefix as printed: CW, FR, CLU… for invoices, the key itself (RCT, DC, PO…) for the rest. */
export const prefixOf = (series: Pick<NumberSeries, 'prefix'>, key: FyKey) => (key in series.prefix ? series.prefix[key as InvoiceSeriesKey | 'CN'] : key);

/** CW-10171/26-27; credit notes are not zero-filled (CTL/CN-281/26-27). */
export function formatNo(series: Pick<NumberSeries, 'prefix'>, key: FyKey, n: number, fy: string) {
  return key === 'CN' ? `${prefixOf(series, key)}-${n}/${fy}` : `${prefixOf(series, key)}-${String(n).padStart(5, '0')}/${fy}`;
}
