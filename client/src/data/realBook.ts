// A1: a company's book built from the LOCAL real dataset (scripts/build-real-data.py). Masters are the client's
// own (company, godowns, units, items, customers, suppliers, the sister ledgers) and numbering continues from
// Tally's last numbers.
// A2 (dataset version 2): WM- twins are merged into their main product by the builder (World Market stock of X,
// Tally names per godown; normalised matches flagged for the supervisor to check; WM-only items stocked only at
// World Market); items carry brand, category and a dormant flag; customers carry a channel (and its source) and a
// collection owner from the Tally Sundry Debtors sub-groups.
// A3 (dataset version 3): Tally keeps no price lists, so each list starts from the latest sampled rate for its level
// (Tally's price-level label: INSTITUTIONAL, Cash & Carry, S = Lulu; Retail has none), else the latest sampled rate at
// any level; items never sampled stay blank and billing types a rate (with a reason). A customer's price for an item
// starts from their most frequent sampled rate (with its count and last date).
// A4 (dataset version 4): banks (Tally bank ledgers, whose names can hold account numbers: local only) and expense heads
// (the ledgers under Tally's expense groups, most-used in the sampled cash payments first). Office cash starts at zero until the
// opening balances import brings the cash balance; the credit-note series continues from Tally (CN-281, CN-49).
// Interim rules — the screens and docs label each one:
//  - Customer type and price level = what the sampled invoices show; credit limits only where Tally has one.
//  - Opening stock is ESTIMATED (about 10 days of sampled sales), one batch per item without expiry.
//  - Balances are zero: Opening balances (Rules & settings) imports the real ones and replaces the estimates.
// Users, vehicles and yards are the demo ones (shared users; the fleet is not in Tally).
import { newSeries } from '../services/numbering';
import { defaultMapping, initialTally } from '../services/tally/mapping';
import type { Channel, ChannelSource, CollectionOwner, CompanyCode, Customer, CustomerPrice, Database, Godown, ItemBatch, ItemPrice, ListLevel, PriceLevel, StockItem, Supplier, TallyMapping } from '../types';
import { realDataFiles } from './realDataFiles';
import { SCHEMA_VERSION, buildSeed, cashGuards, emptyOpening, priceGuards } from './seed';

/** Written into every dataset file; the production-build check looks for it in `dist` (spelled in two parts so the app never contains it). */
export const REAL_MARKER = ['CHOICE-REAL-DATA', 'LOCAL-ONLY'].join('/');

/** Expiry used for estimated and imported stock without a batch expiry (Tally tracks none). */
export const NO_EXPIRY = '2099-12-31';

interface RealParty {
  tallyName: string;
  name: string;
  group: string;
  gstin: string;
  stateCode: string;
  address: string;
  area: string;
  pincode: string;
  phone: string;
  email: string;
  creditDays: number | null;
  creditLimit: number;
}

export interface RealDataset {
  marker: string;
  version: number;
  builtAt: string;
  company: { code: CompanyCode; tallyName: string; name: string; gstin: string; pan: string; stateCode: string; address: string; city: string; pincode: string; phone: string; email: string; bankName: string; bankBranch: string; bankAccount: string; bankIfsc: string };
  sister: { code: CompanyCode; ledger: RealParty | null };
  godowns: { code: string; name: string; tallyName: string; tallyPosting: Godown['tallyPosting'] }[];
  series: Record<'INST' | 'RET' | 'LULU' | 'CN', { voucherType: string; last: number; lastNo: string | null; lastDate: string | null }>;
  units: { name: string; decimals: number }[];
  items: {
    tallyName: string | null; name: string; unit: string; decimals: number; hsn: string; gstRate: number; group: string; rate: number | null; purchaseRate: number | null; mrp: number;
    /** A3: the date of `rate` (the latest sampled rate at any level) and the latest per Tally price-level label. */
    rateDate?: string | null;
    levelRates?: Partial<Record<'INSTITUTIONAL' | 'Cash & Carry' | 'S', [number, string | null]>>;
    /** Estimated opening stock at Main (the plain item) and at World Market (the WM- item). */
    estQty: number; estQtyWm: number;
    wmTallyName: string | null; wmLink: 'EXACT' | 'NORMALISED' | 'WM_ONLY' | null; wmNote: string | null;
    brand: string | null; category: string | null; dormant: boolean;
  }[];
  customers: (RealParty & {
    customerType: Customer['customerType']; priceLevel: Exclude<PriceLevel, 'MRP'>; seenInSamples: boolean;
    channel: Channel; channelSource: Exclude<ChannelSource, 'MANUAL'>; ownerGroup: string | null;
    /** A3: most frequent sampled rate per product: [product index, rate, count, last date, price-level label]. */
    rates?: [number, number, number, string | null, string | null][];
  })[];
  suppliers: RealParty[];
  /** Collection owners: the Sundry Debtors sub-groups with tidied names. */
  owners: { tallyGroup: string; name: string; title: string | null }[];
  /** A4: Tally's bank ledgers, and the ledgers under its expense groups with how often sampled cash payments used them. */
  banks: { tallyName: string }[];
  expenseHeads: { tallyName: string; group: string; sampledCount: number }[];
  /** A5: voucher-type and system-ledger names for the Tally sync, checked against the master export. */
  /** `tenderBanks` (version 6): the one bank ledger the sampled receipts show for a way of being paid, where there is exactly one. */
  tallyMap?: { voucherTypes: Partial<TallyMapping['voucherTypes']>; ledgers: Partial<TallyMapping['ledgers']>; tenderBanks?: Partial<Record<keyof TallyMapping['tenderBanks'], string>> };
  samples: { days: number; from: string | null; to: string | null; salesVouchers: number; estimateDays: number };
}

/** The dataset format this app reads (2 = A2: WM- twins merged, brands, categories, channels, owners; 3 = A3: sampled rates per level and per customer; 4 = A4: banks and expense heads; 5 = A5: Tally names; 6: the bank per way of being paid). */
export const DATASET_VERSION = 6;

/** A5: the dataset's names over the company's defaults (a name the export lacks keeps the default). */
const tallyMappingFrom = (ds: RealDataset, code: CompanyCode): Partial<TallyMapping> => {
  const base = defaultMapping(code);
  const bankId = (mode: keyof TallyMapping['tenderBanks']) => {
    const i = (ds.banks ?? []).findIndex((b) => b.tallyName === ds.tallyMap?.tenderBanks?.[mode]);
    return i < 0 ? null : `bank-r${pad(i + 1, 2)}`;
  };
  return {
    company: ds.company.tallyName || base.company,
    voucherTypes: { ...base.voucherTypes, ...ds.tallyMap?.voucherTypes },
    ledgers: { ...base.ledgers, ...ds.tallyMap?.ledgers },
    tenderBanks: { UPI: bankId('UPI'), BANK: bankId('BANK'), CARD: bankId('CARD'), CHEQUE: bankId('CHEQUE') },
  };
};

/** A3: the Tally price-level label each list starts from (Retail has none: it takes the latest at any level). */
const LIST_SOURCE: Record<ListLevel, 'INSTITUTIONAL' | 'Cash & Carry' | 'S' | null> = { INSTITUTIONAL: 'INSTITUTIONAL', 'Cash & Carry': 'Cash & Carry', Retail: null, Lulu: 'S' };

const fileFor = (company: CompanyCode) => `./real/${company.toLowerCase()}.json`;

/** True when this checkout has the real dataset for the company (never in production builds). */
export const hasRealData = (company: CompanyCode) => fileFor(company) in realDataFiles;
export const anyRealData = () => Object.keys(realDataFiles).length > 0;

/** Dataset facts the sign-in screen and the real-data banner show (samples, build date). */
export async function loadRealDataset(company: CompanyCode): Promise<RealDataset> {
  const load = realDataFiles[fileFor(company)];
  if (!load) throw new Error(`No real dataset for ${company}: run scripts/build-real-data.py first.`);
  return checkDataset((await load()) as RealDataset, company);
}

/** Refuses a file that is not this company's dataset, or one built before the current format (see DATASET_VERSION). */
export function checkDataset(ds: RealDataset, company: CompanyCode): RealDataset {
  if (ds?.marker !== REAL_MARKER || ds.company?.code !== company) throw new Error(`src/data/real/${company.toLowerCase()}.json is not a real dataset for ${company}: rebuild it.`);
  if ((ds.version ?? 1) < DATASET_VERSION) throw new Error(`src/data/real/${company.toLowerCase()}.json was built for an older version of the app: rebuild it (npm run build:real-data).`);
  return ds;
}

export async function loadRealBook(company: CompanyCode, now: Date = new Date()): Promise<Database> {
  return buildRealBook(await loadRealDataset(company), now);
}

const DISPLAY_NAME: Record<CompanyCode, string> = { CTL: 'Choice Trade Links', FS: 'Food Solutions' };
const pad = (n: number, w = 5) => String(n).padStart(w, '0');
const emailOrNull = (s: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s.toLowerCase() : null);

export function buildRealBook(ds: RealDataset, now: Date = new Date()): Database {
  const code = ds.company.code;
  const base = buildSeed(now, code);
  const demoCompany = base.companies[0];
  const companyId = `co-${code.toLowerCase()}`;
  const at = now.toISOString();
  const today = now.toLocaleDateString('en-CA');

  const godowns: Godown[] = ds.godowns.map((g) => ({
    id: g.code === 'WM' ? 'gdn-wm' : 'gdn-main', companyId, code: `GDN-${g.code}`, name: g.name, address: demoCompany.address, pincode: ds.company.pincode || '695024', active: true, tallyPosting: g.tallyPosting,
  }));
  const main = godowns.find((g) => g.id === 'gdn-main')!;
  const wm = godowns.find((g) => g.id === 'gdn-wm');

  const items: StockItem[] = [];
  const prices: ItemPrice[] = [];
  const batches: ItemBatch[] = [];
  ds.items.forEach((r, i) => {
    const id = `item-r${pad(i + 1)}`;
    items.push({
      id, sku: `${code}-${pad(i + 1)}`, name: r.name, primaryUom: r.unit, uomPrecision: Math.min(3, r.decimals), hsnCode: r.hsn, gstRate: r.gstRate, mrp: r.mrp,
      lastPurchaseRate: r.purchaseRate ?? 0, reorderLevel: 0, shortCode: null, group: r.group, tallyName: r.tallyName,
      wmTallyName: r.wmTallyName, wmLink: r.wmLink, wmCheck: r.wmLink === 'NORMALISED', wmNote: r.wmNote, brand: r.brand, category: r.category, dormant: r.dormant,
    });
    // A3: each list from the latest sampled rate for its label, else the latest at any level; never sampled = blank.
    if (r.rate != null)
      for (const level of ['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'Lulu'] as const) {
        const label = LIST_SOURCE[level];
        const [unitPrice, sampledAt] = (label && r.levelRates?.[label]) || [r.rate, r.rateDate ?? null];
        prices.push({ id: `${id}-${level}`, itemId: id, priceLevel: level, unitPrice, source: 'SAMPLES', sampledAt });
      }
    // A2: the estimate is split per godown — the plain item's at Main, the WM- item's at World Market.
    const estimate = (godownId: string, qty: number, suffix: string) =>
      batches.push({
        id: `batch-est-${id}${suffix}`, itemId: id, godownId, batchNumber: 'EST-OPENING', expiryDate: NO_EXPIRY,
        qtyPhysical: qty, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0, source: 'ESTIMATE',
      });
    if (r.estQty > 0) estimate(main.id, r.estQty, '');
    if (r.estQtyWm > 0) estimate(wm?.id ?? main.id, r.estQtyWm, wm ? '-wm' : '');
  });

  // A2: collection owners (Sundry Debtors sub-groups); a customer under one belongs to it, else Unassigned.
  const owners: CollectionOwner[] = (ds.owners ?? []).map((o, i) => ({ id: `own-r${pad(i + 1, 2)}`, name: o.name, title: o.title, tallyGroup: o.tallyGroup, staffUserId: null }));
  const ownerOf = (group: string | null) => owners.find((o) => o.tallyGroup === group)?.id ?? null;

  const customer = (p: RealParty, i: number, extra: Partial<Customer>): Customer => ({
    id: `cust-r${pad(i)}`, code: `C${pad(i)}`, name: p.name, customerType: 'HORECA', gstin: p.gstin || null, address: p.address, area: p.area, pincode: p.pincode,
    distanceKm: 10, phone: p.phone, stateCode: p.stateCode, creditLimit: p.creditLimit, currentOutstanding: 0, creditDays: p.creditDays ?? 0,
    defaultPriceLevel: 'Cash & Carry', email: emailOrNull(p.email), tallyName: p.tallyName, tallyGroup: p.group, ...extra,
  });
  const supplier = (p: RealParty, i: number, extra: Partial<Supplier>): Supplier => ({
    id: `sup-r${pad(i)}`, code: `S${pad(i)}`, name: p.name, gstin: p.gstin, stateCode: p.stateCode, address: p.address, city: p.area, phone: p.phone, email: p.email,
    paymentTermsDays: p.creditDays ?? 30, openingBalance: 0, openingAsOf: today, createdBy: 'usr-arun', createdAt: at, tallyName: p.tallyName, ...extra,
  });

  const customers = ds.customers.map((c, i) =>
    customer(c, i + 1, { customerType: c.customerType, defaultPriceLevel: c.priceLevel, channel: c.channel, channelSource: c.channelSource, ownerId: ownerOf(c.ownerGroup) }),
  );
  // A3: a customer's price for an item starts from their most frequent sampled rate (count and last date kept).
  const customerPrices: CustomerPrice[] = ds.customers.flatMap((c, i) =>
    (c.rates ?? [])
      .filter(([idx]) => items[idx])
      .map(([idx, unitPrice, sampleCount, lastDate, levelLabel]) => ({
        id: `cpr-r${pad(i + 1)}-${pad(idx + 1)}`, customerId: `cust-r${pad(i + 1)}`, itemId: items[idx].id, unitPrice, source: 'SAMPLES' as const,
        sampleCount, lastDate, levelLabel, updatedBy: null, updatedAt: ds.builtAt,
      })),
  );
  const suppliers = ds.suppliers.map((s, i) => supplier(s, i + 1, {}));
  const sisterLedger = ds.sister.ledger;
  if (sisterLedger) {
    // One Tally ledger (under Sundry Creditors for Purchases) used for both sales and purchases.
    customers.push({ ...customer(sisterLedger, 0, { sisterCompany: ds.sister.code, creditDays: sisterLedger.creditDays ?? 30, area: 'Sister company', channel: 'INSTITUTIONAL', ownerId: null }), id: `cust-sister-${ds.sister.code.toLowerCase()}`, code: `SIS-${ds.sister.code}` });
    suppliers.push({ ...supplier(sisterLedger, 0, { sisterCompany: ds.sister.code }), id: `sup-sister-${ds.sister.code.toLowerCase()}`, code: `SIS-${ds.sister.code}` });
  }

  return {
    ...base,
    companies: [
      {
        id: companyId, code, name: DISPLAY_NAME[code], tallyName: ds.company.tallyName, gstin: ds.company.gstin, pan: ds.company.pan, stateCode: ds.company.stateCode,
        // The export has no company address: the demo one stands in until the supervisor sets it (Company master).
        address: ds.company.address || demoCompany.address, city: ds.company.city || demoCompany.city, phone: ds.company.phone, email: ds.company.email,
        fssai: '', bankName: ds.company.bankName, bankBranch: ds.company.bankBranch, bankAccount: ds.company.bankAccount, bankIfsc: ds.company.bankIfsc,
      },
    ],
    godowns,
    customers,
    owners,
    bills: [],
    items,
    prices,
    customerPrices,
    priceChanges: [],
    batches,
    suppliers,
    purchaseBills: [],
    officeCash: [],
    bankAccounts: (ds.banks ?? []).map((b, i) => ({ id: `bank-r${pad(i + 1, 2)}`, name: b.tallyName, tallyName: b.tallyName, active: true })),
    expenseHeads: (ds.expenseHeads ?? []).map((h, i) => ({ id: `head-r${pad(i + 1, 3)}`, name: h.tallyName, tallyName: h.tallyName, group: h.group, sampledCount: h.sampledCount, active: true })),
    emailSettings: { ...base.emailSettings, senderName: DISPLAY_NAME[code] },
    settings: { ...base.settings, invoicingCompanyCode: code, companyStateCode: ds.company.stateCode, ...priceGuards(code), ...cashGuards() },
    series: newSeries(code, { INST: ds.series.INST.last + 1, RET: ds.series.RET.last + 1, LULU: ds.series.LULU.last + 1, CN: ds.series.CN.last + 1 }, now),
    meta: { company: code, mode: 'real', schema: SCHEMA_VERSION, source: 'REAL_DATASET', builtAt: ds.builtAt, units: ds.units },
    opening: { ...emptyOpening(), stockEstimated: true },
    // A5: names from the dataset. Bank ledgers are not chosen for the supervisor: a job needing one waits on the needs-a-person list.
    tally: initialTally(code, now, { mapping: tallyMappingFrom(ds, code) }),
  };
}
