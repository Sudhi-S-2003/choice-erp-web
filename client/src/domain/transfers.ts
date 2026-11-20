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
