// A5: per-company names in Tally (tally-mapping.md §2, §3, §5): exact spelling and spacing matter (`Sales ( I ) Instituitions`).
// These names are the client's own voucher types and system ledgers, already public on the demo. Bank ledgers are not here:
// their names can hold account numbers, so real ones live only in the git-ignored dataset (`bankAccounts`).
// Real mode takes the names from the dataset (the builder checks them against the master export); the demo uses these defaults.
// This file must stay free of the app's stateful services: db.ts imports it.
import type { BankAccount, CompanyCode, Customer, Database, ExpenseHead, Godown, SimTally, StockItem, Supplier, TallyMapping, TallyState } from '../../types';

export function defaultMapping(company: CompanyCode): TallyMapping {
  const shared = {
    tenderBanks: { UPI: null, BANK: null, CARD: null, CHEQUE: null },
    batch: 'Primary Batch',
    godown: 'Main Location',
    wmPrefix: 'WM-',
    wmStockGroup: 'WOLRD MARKET', // spelled so in Tally
    priceUdf: { tag: '_UDF_788535242', index: 6089, lulu: 'S' },
    debtorsGroup: 'Sundry Debtors',
    creditorsGroup: 'Sundry Creditors for Purchases',
  };
  const common = { creditNote: 'Credit Note', purchase: 'Purchase', receipt: 'Receipt', payment: 'Payment', contra: 'Contra', stockJournal: 'Stock Journal' };
  const taxes = { sales: 'GST SALES', cgst: 'CGST', sgst: 'SGST', igst: 'IGST', roundOff: 'ROUNDED OFF' };
  return company === 'FS'
    ? {
        ...shared,
        company: 'FOOD SOLUTIONS',
        voucherTypes: { salesInstitutional: 'Sales ( I ) Instituitions', salesRetail: 'Sales (R) Retailers', salesLulu: 'Sales - Lulu', ...common },
        ledgers: { ...taxes, purchaseLocal: 'Purchase', purchaseInterstate: 'Purchase' },
      }
    : {
        ...shared,
        company: 'CHOICE TRADE LINKS',
        voucherTypes: { salesInstitutional: 'Sales (I) Institutions', salesRetail: 'Sales (R) Retail', salesLulu: 'Sales - Lulu', ...common },
        ledgers: { ...taxes, purchaseLocal: 'LOCAL PURCHASE', purchaseInterstate: 'INTERSTATE PURCHASE' },
      };
}

export const emptySim = (): SimTally => ({
  closed: false,
  companyClosed: false,
  backup: false,
  lockedUpTo: null,
  renameNextLedger: false,
  duplicateNext: false,
  loseNextReply: false,
  renamed: {},
  renameHistory: {},
  vouchers: [],
  masters: [],
  openingDelta: [],
  nextMasterId: 90001,
  nextAlterId: 500001,
});

/**
 * A book's sync state when it is first built. The sync starts now, so demo history and imported opening balances are never
 * queued. In the demo every way of being paid goes to the first (invented) bank; real mode starts from the bank the sampled
 * receipts show (dataset `tallyMap.tenderBanks`). Where the samples show no single bank, a job that needs one goes to the
 * needs-a-person list until the supervisor chooses.
 */
export function initialTally(company: CompanyCode, now: Date, opts: { mapping?: Partial<TallyMapping>; firstBankId?: string | null } = {}): TallyState {
  const base = defaultMapping(company);
  const bank = opts.firstBankId ?? null;
  return {
    syncStart: now.toISOString(),
    baselineAt: now.toISOString(),
    paused: false,
    mapping: { ...base, ...opts.mapping, tenderBanks: opts.mapping?.tenderBanks ?? { UPI: bank, BANK: bank, CARD: bank, CHEQUE: bank } },
    jobs: [],
    nextSeq: 1,
    sim: emptySim(),
    differences: [],
    nightly: [],
    readWatermark: 0,
    lastSendAt: null,
    lastReadAt: null,
  };
}

export const isWmGodown = (g: Pick<Godown, 'tallyPosting'> | undefined | null) => g?.tallyPosting === 'WM_ITEMS';

// ---------------------------------------------------------------------------
// Names: a master's Tally name, or null when it has none (the pre-flight check sends the job to a person)
// ---------------------------------------------------------------------------

export const customerLedger = (c: Pick<Customer, 'name' | 'tallyName'>) => (c.tallyName === null ? null : c.tallyName ?? c.name);
export const supplierLedger = (s: Pick<Supplier, 'name' | 'tallyName'>) => (s.tallyName === null ? null : s.tallyName ?? s.name);

/** The stock item a quantity at a godown posts to: the WM- item at World Market, else the plain item. */
export function stockItemAt(d: Pick<Database, 'tally'>, item: Pick<StockItem, 'name' | 'tallyName' | 'wmTallyName' | 'wmLink'>, godown: Pick<Godown, 'tallyPosting'> | undefined | null): string | null {
  if (isWmGodown(godown)) return item.wmTallyName ?? `${d.tally.mapping.wmPrefix}${item.tallyName ?? item.name}`;
  if (item.wmLink === 'WM_ONLY') return null;
  return item.tallyName === null ? null : item.tallyName ?? item.name;
}

/** A bank's or expense head's ledger. The demo's invented ones go by their names; a real one added in the app has no Tally ledger until it is set. */
export const bankLedger = (d: Pick<Database, 'meta'>, b: Pick<BankAccount, 'name' | 'tallyName'> | undefined) => (b ? b.tallyName ?? (d.meta.mode === 'demo' ? b.name : null) : null);
export const headLedger = (d: Pick<Database, 'meta'>, h: Pick<ExpenseHead, 'name' | 'tallyName'> | undefined) => (h ? h.tallyName ?? (d.meta.mode === 'demo' ? h.name : null) : null);
