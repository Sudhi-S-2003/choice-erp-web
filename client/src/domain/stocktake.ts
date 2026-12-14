// E: stock-take reminders and blind counts (point 11): the frequency, scope and status labels, the godown's count
// sheet (blind: never the system quantity), the counts due, and the supervisor's view of a count.
import type { CountFrequency, CountScope, CountStatus, StockCount, StockCountLine } from '../types';

export const FREQUENCY_LABEL: Record<CountFrequency, string> = { DAILY: 'Every day', WEEKLY: 'Every week', BIWEEKLY: 'Every 2 weeks', FOURWEEKLY: 'Every 4 weeks', MONTHLY: 'Every month' };
export const SCOPE_LABEL: Record<CountScope, string> = { ITEMS: 'Items', GROUP: 'Product group', GODOWN: 'Whole godown' };
export const COUNT_STATUS_LABEL: Record<CountStatus, string> = {
  OPEN: 'Counting',
  AWAITING_APPROVAL: 'Awaiting approval',
  APPROVING: 'Going into stock',
  APPROVED: 'Adjusted',
  REJECTED: 'Rejected',
  MATCHED: 'No variance',
};

/**
 * The counter's sheet (godown app). BLIND by construction: it carries item, batch, expiry and the counted
 * quantity, never the system quantity or the variance.
 */
export interface CountSheet {
  id: string;
  countNo: string;
  name: string;
  scope: string;
  godown: string;
  dueDate: string;
  status: CountStatus;
  assignedTo: string;
  assigneeName: string;
  submittedAt: string | null;
  /** The whole sheet's batches, and how many are counted (saved). */
  lineCount: number;
  countedLines: number;
  /** One page of the sheet, in its order; `id` is the batch. */
  lines: { id: string; lineNo: number; batchNumber: string; lot?: number | null; expiryDate: string; binCode: string | null; itemName: string; sku: string; uom: string; precision: number; countedQty: number | null }[];
  /** The lines of the page's filter. */
  total: number;
  capped: boolean;
}

/** A count line with its batch and item, and the variance's value at cost. */
export interface CountLineView extends StockCountLine {
  batchNumber: string;
  /** S3 A6: the lot (1 for the first). */
  lot?: number | null;
  expiryDate: string;
  itemName: string;
  uom: string;
  precision: number;
  value: number;
  /** Why it could not go into stock; null when it could. */
  heldReason: string | null;
  postedAt: string | null;
}

/** Supervisor's view of a count: system quantity and variance once it is submitted. */
export interface CountView extends Omit<StockCount, 'lines'> {
  name: string;
  scope: string;
  godown: string;
  assigneeName: string;
  decidedByName: string | null;
  /** Net variance at cost; null for those who do not see cost. */
  varianceValue: number | null;
  lineCount: number;
  countedLines: number;
  varianceLines: number;
  postedLines: number;
  heldLines: number;
  /** How far an approved count's posting is (null until it is approved, and in lists). */
  progress: { toPost: number; posted: number; held: number; stopped: boolean } | null;
  /** The ADJ- documents its approvals posted, the latest approval's first. */
  adjustments: { docId: string; docNo: string | null; run: number | null; lines: number | null }[];
  /** A page of its lines, or the first with a variance on a card. */
  lines: CountLineView[];
}

/** A scheduled count that is due (godown app). */
export interface CountDue {
  scheduleId: string;
  name: string;
  scope: string;
  dueDate: string;
  assignedTo: string;
  assigneeName: string;
  batches: number;
  /** More than the 1,000 counted. */
  batchesCapped?: boolean;
}

/** A count in progress (godown app). */
export interface CountOpen {
  countId: string;
  countNo: string;
  name: string;
  dueDate: string;
  assignedTo: string;
  assigneeName: string;
  lines: number;
  counted: number;
}

/** Godown app: counts due (with a badge) and counts in progress. */
export interface GodownCounts {
  due: CountDue[];
  open: CountOpen[];
  count: number;
}
