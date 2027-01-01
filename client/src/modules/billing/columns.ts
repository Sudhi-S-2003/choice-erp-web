// Column widths of the billing registers that search, filter or page (20 Nov 2026). A table given widths lays out from
// them (components/Table.tsx: a <colgroup> and a fixed layout), so the rows a search, a filter or a page turn brings can
// never reshuffle its columns (the owner's report on /billing/customers).
//
// Each width holds its column's longest usual content: a document number with its Tally chip ("Failed: see supervisor"),
// an amount up to ₹99,99,999.99, a date and time; a status column works its own out. Names and notes wrap inside their column. The one
// column without a width (the customer, the particulars) takes what is left, and each table's minimum width leaves it at
// least its own minimum (`flexMin`), so it is never squeezed to nothing. The minimum width is the table's `min-w-[…]`
// class, written out whole here so Tailwind finds it. columns.test.ts checks every register adds up.
//
// A register that can fit a 1280 px laptop (957 px of content beside the sidebar) is held to 940 px, so no column hides
// behind a sideways scroll there; its name column wraps instead. Customers, orders, credit notes and the cash book carry
// too many figures for that and scroll sideways, the first column pinned.

import { CREDIT_STAGE, CREDIT_STATUS, ORDER_STATUS } from '../../components/ui';
import { statusWidth } from '../../components/statusWidth';

export interface RegisterColumns<K extends string> {
  /** The table's minimum width, as its class (`min-w-[1300px]`). */
  min: string;
  /** The fixed columns' widths (rem), by column. A column listed more than once counts `repeat` times. */
  widths: Record<K, string>;
  /** How many of each column there are, where more than one (the five ageing buckets). */
  repeat?: Partial<Record<K, number>>;
  /** The least the column without a width may get (rem). */
  flexMin: string;
}

/** Customers & dues: the customer takes the rest; five ageing buckets of one width. */
export const CUSTOMER_COLUMNS = {
  min: 'min-w-[1300px]',
  widths: { owner: '6.5rem', standing: statusWidth(CREDIT_STAGE, 'icon'), outstanding: '8.5rem', bucket: '7rem', lastPayment: '6.5rem', open: '2.75rem' },
  repeat: { bucket: 5 },
  flexMin: '15rem',
} as const satisfies RegisterColumns<string>;

/** Orders: the customer takes the rest. */
export const ORDER_COLUMNS = {
  min: 'min-w-[1220px]',
  widths: { order: '11rem', status: statusWidth(ORDER_STATUS, 'dot'), wantedBy: '7.5rem', credit: statusWidth(CREDIT_STATUS), total: '8.5rem', payment: '8rem', updated: '8.5rem' },
  flexMin: '12rem',
} as const satisfies RegisterColumns<string>;

/** Credit notes: the customer takes the rest. */
export const CREDIT_NOTE_COLUMNS = {
  min: 'min-w-[1232px]',
  widths: { note: '11rem', date: '9.5rem', kind: '9.5rem', reason: '9rem', total: '8rem', onAccount: '7.25rem', status: '11.5rem' },
  flexMin: '11rem',
} as const satisfies RegisterColumns<string>;

/** Receipts: the customer takes the rest. */
export const RECEIPT_COLUMNS = {
  min: 'min-w-[940px]',
  widths: { receipt: '11rem', invoice: '9.5rem', modes: '12.5rem', amount: '8rem', by: '9rem' },
  flexMin: '8.5rem',
} as const satisfies RegisterColumns<string>;

/** A customer's ledger: the particulars take the rest. */
export const LEDGER_COLUMNS = {
  min: 'min-w-[784px]',
  widths: { date: '9.5rem', debit: '8rem', credit: '8rem', balance: '9.5rem' },
  flexMin: '12rem',
} as const satisfies RegisterColumns<string>;

/** The office cash book: the details take the rest. */
export const CASH_BOOK_COLUMNS = {
  min: 'min-w-[1104px]',
  widths: { date: '7rem', document: '8.5rem', entry: '9rem', cashIn: '8rem', cashOut: '8rem', balance: '8.5rem', by: '8rem' },
  flexMin: '12rem',
} as const satisfies RegisterColumns<string>;

/** Petty cash vouchers: who was paid takes the rest. */
export const PETTY_COLUMNS = {
  min: 'min-w-[1020px]',
  widths: { voucher: '11rem', date: '7.5rem', head: '9rem', amount: '8rem', status: '10rem', by: '8rem' },
  flexMin: '10rem',
} as const satisfies RegisterColumns<string>;

/** Cash to MD vouchers: the posting takes the rest. */
export const MD_COLUMNS = {
  min: 'min-w-[780px]',
  widths: { voucher: '11rem', date: '7.5rem', amount: '8rem', by: '8rem' },
  flexMin: '14rem',
} as const satisfies RegisterColumns<string>;

/** Contra vouchers: from and to take the rest. */
export const CONTRA_COLUMNS = {
  min: 'min-w-[880px]',
  widths: { voucher: '11rem', date: '7.5rem', type: '8rem', amount: '8rem', by: '8rem' },
  flexMin: '12rem',
} as const satisfies RegisterColumns<string>;

/** Product codes: the product takes the rest; the actions column is there only for those who set codes. */
export const PRODUCT_CODE_COLUMNS = {
  min: 'min-w-[560px]',
  widths: { code: '7rem', actions: '16.5rem' },
  flexMin: '11rem',
} as const satisfies RegisterColumns<string>;

/** A width in px at the app's 16 px root: `12rem` → 192, `160px` → 160; NaN for anything else (a percentage). */
export function widthPx(width: string): number {
  const m = /^(\d+(?:\.\d+)?)(rem|px)$/.exec(width.trim());
  if (!m) return Number.NaN;
  return m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
}

/** The px of a `min-w-[1300px]` class; NaN when it is not one. */
export function minWidthPx(cls: string): number {
  const m = /^min-w-\[(\d+)px\]$/.exec(cls.trim());
  return m ? Number(m[1]) : Number.NaN;
}

/** What the column without a width gets at the table's minimum width: the minimum less every fixed column. */
export function flexRoom<K extends string>(r: RegisterColumns<K>): number {
  const fixed = (Object.keys(r.widths) as K[]).reduce((sum, k) => sum + widthPx(r.widths[k]) * (r.repeat?.[k] ?? 1), 0);
  return minWidthPx(r.min) - fixed;
}
