// The billing registers' fixed column widths (./columns.ts) add up: at each table's minimum width the one column without
// a width (the customer, the particulars) still gets its own minimum, so a column added later cannot squeeze it to nothing
// (a fixed-layout table gives a column without a width only what the others leave).
import { describe, expect, it } from 'vitest';
import {
  CASH_BOOK_COLUMNS,
  CONTRA_COLUMNS,
  CREDIT_NOTE_COLUMNS,
  CUSTOMER_COLUMNS,
  LEDGER_COLUMNS,
  MD_COLUMNS,
  ORDER_COLUMNS,
  PETTY_COLUMNS,
  PRODUCT_CODE_COLUMNS,
  RECEIPT_COLUMNS,
  flexRoom,
  minWidthPx,
  widthPx,
  type RegisterColumns,
} from './columns';

const REGISTERS: Record<string, RegisterColumns<string>> = {
  'Customers & dues': CUSTOMER_COLUMNS,
  Orders: ORDER_COLUMNS,
  'Credit notes': CREDIT_NOTE_COLUMNS,
  Receipts: RECEIPT_COLUMNS,
  'Customer ledger': LEDGER_COLUMNS,
  'Office cash book': CASH_BOOK_COLUMNS,
  'Petty cash vouchers': PETTY_COLUMNS,
  'Cash to MD vouchers': MD_COLUMNS,
  'Contra vouchers': CONTRA_COLUMNS,
  'Product codes': PRODUCT_CODE_COLUMNS,
};

describe('widths in px', () => {
  it('reads rem at the 16 px root and px as they are', () => {
    expect(widthPx('12rem')).toBe(192);
    expect(widthPx('2.75rem')).toBe(44);
    expect(widthPx('160px')).toBe(160);
  });

  it('refuses what it cannot add up (a percentage, nonsense)', () => {
    expect(widthPx('18%')).toBeNaN();
    expect(widthPx('wide')).toBeNaN();
  });

  it('reads the table’s minimum-width class', () => {
    expect(minWidthPx('min-w-[1300px]')).toBe(1300);
    expect(minWidthPx('min-w-full')).toBeNaN();
  });
});

describe('the room left for the column without a width', () => {
  it('is the minimum less every fixed column, a repeated column counted each time', () => {
    expect(flexRoom({ min: 'min-w-[1000px]', widths: { a: '10rem', bucket: '5rem' }, repeat: { bucket: 3 }, flexMin: '1rem' })).toBe(1000 - 160 - 3 * 80);
  });

  it.each(Object.entries(REGISTERS))('%s: at least its own minimum', (_name, register) => {
    for (const w of Object.values(register.widths)) expect(widthPx(w)).not.toBeNaN();
    expect(minWidthPx(register.min)).not.toBeNaN();
    expect(flexRoom(register)).toBeGreaterThanOrEqual(widthPx(register.flexMin));
  });

  it('gives the customer at least 15rem on Customers & dues, as the column always had', () => {
    expect(flexRoom(CUSTOMER_COLUMNS)).toBeGreaterThanOrEqual(240);
  });
});
