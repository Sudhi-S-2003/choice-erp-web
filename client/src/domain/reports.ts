// Reports (blueprint Module K): the report ids and the report shape the reports screen renders (columns, rows,
// totals, summary tiles, notes, totals per collection owner).

export type ReportId = 'SALES' | 'HSN' | 'COLLECTIONS' | 'AGEING' | 'STOCK' | 'DAMAGE' | 'PO_LEDGER' | 'PURCHASES' | 'PAYABLES' | 'SUPPLIER_PAYMENTS' | 'STOCK_VARIANCE' | 'MARGIN' | 'CREDIT_NOTES' | 'OFFICE_CASH' | 'PETTY_CASH' | 'STOCK_DOCS';

/** money = ₹ to 2 places; rate = a price per unit, 2 to 4 places; qty = item quantity (3 places at most); int = counts and days. */
export type ColumnKind = 'text' | 'date' | 'money' | 'rate' | 'qty' | 'int' | 'pct';

export interface ReportColumn<R> {
  key: keyof R & string;
  label: string;
  kind?: ColumnKind;
  /** Summed into the totals row. */
  total?: boolean;
  /** Exported but left off the on-screen table to keep it readable. */
  csvOnly?: boolean;
}

export interface ReportSummary {
  label: string;
  value: number;
  kind: 'money' | 'int';
  hint?: string;
}

/** A2: one line of a report's totals by collection owner. */
export interface OwnerTotalRow {
  owner: string;
  count: number;
  amount: number;
  overdue: number | null;
}

export interface Report<R = Record<string, unknown>> {
  id: ReportId;
  title: string;
  description: string;
  /** Live position as of now (ageing, stock); the date range does not apply. */
  snapshot: boolean;
  from: string;
  to: string;
  asOf: string;
  columns: ReportColumn<R>[];
  rows: R[];
  totals: Partial<Record<keyof R & string, number>>;
  summary: ReportSummary[];
  notes: string[];
  /** A2 (collections register, receivables ageing): totals per collection owner, with their column labels. */
  byOwner?: { labels: [string, string, string | null]; rows: OwnerTotalRow[] };
}
