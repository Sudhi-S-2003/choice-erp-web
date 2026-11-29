// A4: credit notes (goods returned, price correction, on account) and the godown's inspection of returned goods:
// the kind and reason labels, and the note, invoice and return views billing and the godown read (no cost anywhere).
import type { OrderTotals } from '../lib/calc';
import type { Company, CompanyCode, CreditNote, CreditNoteKind, CreditNoteLine, CreditNoteReason, Customer, ReturnInspection, ReturnInspectionLine, StockItem } from '../types';

export const CREDIT_NOTE_KIND_LABEL: Record<CreditNoteKind, string> = {
  GOODS_RETURN: 'Goods returned',
  PRICE_CORRECTION: 'Price correction',
  ON_ACCOUNT: 'On account',
};

export const CREDIT_NOTE_REASONS: CreditNoteReason[] = ['GOODS_RETURNED', 'DAMAGED_IN_TRANSIT', 'NEAR_EXPIRY', 'WRONG_ITEM', 'SHORT_SUPPLY', 'RATE_CORRECTION', 'SCHEME', 'OTHER'];
export const CREDIT_NOTE_REASON_LABEL: Record<CreditNoteReason, string> = {
  GOODS_RETURNED: 'Goods returned by the customer',
  DAMAGED_IN_TRANSIT: 'Damaged on the way or on arrival',
  NEAR_EXPIRY: 'Near expiry or expired',
  WRONG_ITEM: 'Wrong item supplied',
  SHORT_SUPPLY: 'Short supply',
  RATE_CORRECTION: 'Rate billed too high',
  SCHEME: 'Scheme or promotion',
  OTHER: 'Other (note required)',
};

/** What a note would come to and whether it needs the supervisor (the form's live check; no writes). A note has no freight. */
export interface CreditNotePreview extends Omit<OrderTotals, 'extraCharges'> {
  approvalReasons: string[];
  isInterState: boolean;
  invoiceNo: string | null;
}

/** A credit-note line with its item (no cost) and the batch the goods went back to. */
export interface CreditNoteLineView extends CreditNoteLine {
  item: Pick<StockItem, 'id' | 'sku' | 'name' | 'primaryUom' | 'uomPrecision' | 'hsnCode'>;
  batchNumber: string | null;
}

export interface CreditNoteView extends Omit<CreditNote, 'lines'> {
  company: Company;
  customer: Customer;
  kindLabel: string;
  reasonLabel: string;
  createdByName: string;
  decidedByName: string;
  hasGoods: boolean;
  /** Whether credit on account has any bill to go against. */
  customerHasOpenBills: boolean;
  /** The godown's inspection of the goods, in brief (null until goods are inspected or flagged short). */
  inspection: Pick<ReturnInspection, 'id' | 'status' | 'notReceivedQty' | 'inspectedAt' | 'flagAckAt' | 'flagAckNote'> | null;
  inspectedByName: string;
  /** The stage of the goods, for the list: none, with the godown, signed off, or short. */
  goodsStage: string;
  lines: CreditNoteLineView[];
}

/** An invoice line with what is left to credit on it. */
export interface InvoiceForCreditLine {
  id: string;
  itemId: string;
  name: string;
  uom: string;
  precision: number;
  qty: number;
  rate: number;
  gstRate: number;
  taxable: number;
  qtyLeft: number;
  valueLeft: number;
}

/** An invoice that can take a credit note, with what is left on each line. */
export interface InvoiceForCredit {
  id: string;
  invoiceNo: string;
  orderNo: string;
  invoicedAt: string;
  grandTotal: number;
  roomLeft: number;
  customer: { id: string; name: string; gstin: string | null; sisterCompany: CompanyCode | null };
  isCashSale: boolean;
  refundable: number;
  openOnBill: number;
  discountAmount: number;
  lines: InvoiceForCreditLine[];
}

/** A returned-goods line with its item, the batch it went to, and the item's batches to choose from. */
export interface ReturnLineView extends ReturnInspectionLine {
  item: Pick<StockItem, 'id' | 'sku' | 'name' | 'primaryUom' | 'uomPrecision'> & { wmLink: NonNullable<StockItem['wmLink']> | null };
  batchNumber: string | null;
  /** S3 A6: the lot of the batch the goods went to (1 for the first). */
  lot?: number | null;
  batches: { id: string; godownId: string; batchNumber: string; lot?: number | null; expiryDate: string }[];
}

export interface ReturnView extends Omit<ReturnInspection, 'lines' | 'status'> {
  /** A note reversed after inspection is REVERSED. */
  status: ReturnInspection['status'] | 'REVERSED';
  customer: Pick<Customer, 'id' | 'name'>;
  invoiceNo: string | null;
  reasonLabel: string;
  noteText: string | null;
  inspectedByName: string;
  flagAckByName: string;
  lines: ReturnLineView[];
}
