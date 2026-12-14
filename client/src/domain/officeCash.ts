// A4: the office cash book, cash to the MD, Contra, petty cash, banks and expense heads: the Contra labels and the
// shapes the office-cash screen reads.
import type { TallyRequestFields } from './tallyRequest';
import type { BankAccount, ContraType, ContraVoucher, ExpenseHead, MdCashVoucher, OfficeCashEntry, PettyVoucher } from '../types';

export const CONTRA_TYPE_LABEL: Record<ContraType, string> = { DEPOSIT: 'Cash deposited to bank', WITHDRAWAL: 'Cash withdrawn from bank', BANK_TO_BANK: 'Bank to bank' };

/** A line of the office cash book with the running balance. */
export interface OfficeCashRow extends OfficeCashEntry {
  balance: number;
  kindLabel: string;
  byName: string;
}

/**
 * Web 0.1.0: a reversed voucher (POST /office-cash/:id/reverse): who reversed it, when and why; null while it stands. 0.2.0
 * piece 13a: with the reversal waiting for Tally (the request columns).
 */
export interface VoucherReversal extends TallyRequestFields {
  reversedBy?: string | null;
  reversedAt?: string | null;
  reversalReason?: string | null;
}

export interface PettyView extends PettyVoucher, VoucherReversal {
  head: ExpenseHead;
  createdByName: string;
  decidedByName: string;
  statusLabel: string;
}

export interface ContraView extends ContraVoucher, VoucherReversal {
  fromName: string;
  toName: string;
  typeLabel: string;
  createdByName: string;
}

export interface MdCashView extends MdCashVoucher, VoucherReversal {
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
