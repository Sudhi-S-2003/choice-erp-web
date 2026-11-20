// A1: opening balances (stock, customer outstandings, supplier payables, cash and bank) imported from a file before
// go-live: the kind labels. The preview is the live answer's own shape (api/opening.ts ApiOpeningPreview).
import type { OpeningKind } from '../types';

export const OPENING_KIND_LABEL: Record<OpeningKind, string> = {
  STOCK: 'Opening stock',
  CUSTOMER_BILLS: 'Customer outstandings',
  SUPPLIER_BILLS: 'Supplier payables',
  CASH_BANK: 'Cash and bank balances',
};
