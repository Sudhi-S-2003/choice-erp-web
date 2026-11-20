// A4: the office cash book, cash to the MD, Contra, petty cash, banks and expense heads: the Contra labels and the
// shapes the office-cash screen reads.
import type { BankAccount, ContraType, ContraVoucher, ExpenseHead, MdCashVoucher, OfficeCashEntry, PettyVoucher } from '../types';

export const CONTRA_TYPE_LABEL: Record<ContraType, string> = { DEPOSIT: 'Cash deposited to bank', WITHDRAWAL: 'Cash withdrawn from bank', BANK_TO_BANK: 'Bank to bank' };

/** A line of the office cash book with the running balance. */
export interface OfficeCashRow extends OfficeCashEntry {
  balance: number;
  kindLabel: string;
  byName: string;
}

export interface PettyView extends PettyVoucher {
  head: ExpenseHead;
  createdByName: string;
  decidedByName: string;
  statusLabel: string;
}

export interface ContraView extends ContraVoucher {
  fromName: string;
  toName: string;
  typeLabel: string;
  createdByName: string;
}

export interface MdCashView extends MdCashVoucher {
  createdByName: string;
}

/** GET /api/office-cash — the balance, the latest lines of the book, the day's movements and the vouchers. */
export interface OfficeCashOverview {
  balance: number;
  today: string;
  inToday: number;
  outToday: number;
  pettyLimit: number;
  ledgers: { office: string; md: string };
  rows: OfficeCashRow[];
  entries: number;
  petty: PettyView[];
  pettyWaiting: PettyView[];
  mdVouchers: MdCashView[];
  contras: ContraView[];
  banks: BankAccount[];
  heads: ExpenseHead[];
}
