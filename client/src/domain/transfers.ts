// Godown-to-godown stock transfers under a delivery challan (with an e-Way Bill): the transfer view the godown
// screens and the printed challan read.
import type { Company, Godown, ItemBatch, StockItem, StockTransfer, TransferLine, User, Vehicle } from '../types';

/** A transfer line with its item and batch. */
export interface TransferLineView extends TransferLine {
  item: StockItem;
  batch: ItemBatch;
}

export interface TransferView extends Omit<StockTransfer, 'lines'> {
  from: Godown;
  to: Godown;
  vehicle: Vehicle;
  company: Company;
  createdByUser: User | null;
  receivedByUser: User | null;
  /** D: the yard the vehicle was taken from, and where it was parked at the receiving end. */
  takenFromYard: string | null;
  parkedAtYard: string | null;
  lines: TransferLineView[];
}

/**
 * A transfer's e-Way Bill in words (0.2.0 D2-52, D5): compliance's real number and its state, or why there is none yet. Never a
 * number of inventory's own: it mints none. `ready` is when the e-Way Bill PDF can be opened (a number, not cancelled). `arrived`:
 * the goods are in, so what the vehicle needed on the road (valid today, Part B) no longer asks for anything.
 */
export function transferEwayWords(ewb: StockTransfer['ewayBill'], arrived = false): { text: string; tone: 'emerald' | 'amber' | 'rose' | 'slate'; ready: boolean } {
  if (!ewb) return { text: 'e-Way Bill pending', tone: 'amber', ready: false };
  const no = ewb.ewbNo ? groupNo(ewb.ewbNo) : null;
  if (arrived && no && ewb.status !== 'CANCELLED') return { text: `e-Way Bill ${no}`, tone: 'slate', ready: true };
  switch (ewb.status) {
    case 'ACTIVE':
      return { text: `e-Way Bill ${no}`, tone: 'emerald', ready: !!no };
    case 'PART_A':
      return { text: `e-Way Bill ${no} · Part B to enter`, tone: 'amber', ready: !!no };
    case 'EXPIRED':
      return { text: `e-Way Bill ${no} · expired`, tone: 'rose', ready: !!no };
    case 'CANCELLED':
      return { text: `e-Way Bill ${no ?? ''} cancelled`.replace('  ', ' '), tone: 'rose', ready: false };
    case 'DEAD_LETTER':
      return { text: 'e-Way Bill refused by the portal: the office looks into it', tone: 'rose', ready: false };
    default:
      // PENDING (compliance not answered yet) and PENDING_RETRY (the portal not answered yet)
      return no ? { text: `e-Way Bill ${no}`, tone: 'emerald', ready: true } : { text: 'e-Way Bill pending', tone: 'amber', ready: false };
  }
}

const groupNo = (n: string) => n.replace(/(\d{4})(?=\d)/g, '$1 ');
