// A4: stock documents: adjustments (signed), write-offs and releases from quarantine. The reason labels, which
// reasons each kind takes, and the document view (cost only for the supervisor, the MD and purchase).
import type { StockDoc, StockDocKind, StockDocLine, StockDocReason } from '../types';

export const STOCK_DOC_REASON_LABEL: Record<StockDocReason, string> = {
  PICK_SHORTAGE: 'Short at picking',
  COUNT_VARIANCE: 'Stock count variance',
  COUNTER_SHORTFALL: 'Sold at the counter beyond the book stock',
  SHORT_FOUND: 'Less on the rack than the books',
  EXCESS_FOUND: 'More on the rack than the books',
  BATCH_CORRECTION: 'Wrong batch entered',
  DAMAGED: 'Damaged beyond sale',
  EXPIRED: 'Expired',
  PEST: 'Pest damage',
  WRONGLY_QUARANTINED: 'Quarantined by mistake',
  REPACKED: 'Repacked, fit for sale',
  OTHER: 'Other (note required)',
};
export const REASONS_FOR: Record<StockDocKind, StockDocReason[]> = {
  ADJUSTMENT: ['SHORT_FOUND', 'EXCESS_FOUND', 'BATCH_CORRECTION', 'OTHER'],
  WRITE_OFF: ['DAMAGED', 'EXPIRED', 'PEST', 'OTHER'],
  RELEASE: ['WRONGLY_QUARANTINED', 'REPACKED', 'OTHER'],
};

/** A document line with its item, batch and what sits in quarantine now. */
export interface StockDocLineView extends StockDocLine {
  itemName: string;
  sku: string;
  uom: string;
  precision: number;
  batchNumber: string;
  /** S3 A6: the lot (1 for the first). */
  lot?: number | null;
  expiryDate: string;
  quarantinedNow: number;
}

/** A stock document with its labels and names, as the supervisor, the MD and purchase see it (with cost). */
export interface StockDocCostView extends Omit<StockDoc, 'lines'> {
  kindLabel: string;
  sourceLabel: string;
  statusLabel: string;
  reasonLabel: string;
  godownName: string;
  createdByName: string;
  decidedByName: string;
  orderNo: string | null;
  countNo: string | null;
  totalValue: number;
  lines: StockDocLineView[];
}

/** The same document for someone who may not see cost: no values anywhere. */
export interface StockDocNoCostView extends Omit<StockDocCostView, 'totalValue' | 'lines'> {
  totalValue: null;
  lines: (Omit<StockDocLineView, 'costRate' | 'value'> & { costRate: null; value: null })[];
}

/** GET /api/stock-docs — one document; cost only for the supervisor, the MD and purchase. */
export type StockDocView = StockDocCostView | StockDocNoCostView;
