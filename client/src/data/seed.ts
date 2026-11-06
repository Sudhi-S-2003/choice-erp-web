// Seed dataset transcribed from database-and-seed.md §2 (server/src/prisma/seed.ts), plus the
// Phase-1 MVP additions from its §3: company print details, place-of-supply state codes, one
// inter-state demo customer, bill-wise opening balances and credit-rule settings. Batch E adds DEMO
// suppliers with payables carried in from Tally, product groups and the purchase number series.
// IDs are deterministic so demo links and tests stay stable across resets.
// A1: one book per company (buildSeed(now, company)). CTL is Choice Trade Links: Main (Chackai) plus the new
// World Market godown, which holds the stock that sat in the second godown before A1, with the customers and
// numbering the demo script uses (CW / CR). FS is Food Solutions: Main (Pettah), a smaller DEMO book with its
// own customers, suppliers, stock and FW / FR numbering. Users are the same in both; each has the other as a ledger.
import { newSeries } from '../services/numbering';
import type { BankAccount, CollectionOwner, CompanyCode, Customer, CustomerBill, CustomerPrice, Database, DbMeta, EmailSettings, ExpenseHead, ItemBatch, ItemPrice, OfficeCashEntry, OpeningState, PurchaseBill, Settings, StockItem, Supplier, User } from '../types';
import { initialTally } from '../services/tally/mapping';

const DAY_MS = 24 * 60 * 60 * 1000;

interface SeedItem extends Omit<StockItem, 'id'> {
  prices: { level: ItemPrice['priceLevel']; price: number }[];
  batches: { godownId: string; batchNumber: string; expiryDate: string; qtyPhysical: number }[];
}

/** A1: storage schema of the per-company books (12 = A1, 13 = A2, 14 = A3, 15 = A4). A book saved under an older schema is rebuilt. */
export const SCHEMA_VERSION = 16;

/**
 * A3: the price guards and Tally ledgers per company. Billing may cut a rate up to 5% below the price that applies and
 * give a discount up to ₹500 and 2% of the invoice without approval; a margin under 3% warns. CTL posts the discount to
 * Trade Discount and freight to CARRIAGE OUTWARDS; FS has no CARRIAGE OUTWARDS ledger, so its freight goes to PACKING AND
 * FORWARDING (the research mapping) and its discount to DISCOUNT ALLOWED. The supervisor can change all of them.
 */
export const priceGuards = (company: CompanyCode): Pick<Settings, 'rateCutHoldPct' | 'minMarginPct' | 'discountLimitAmount' | 'discountLimitPct' | 'discountLedger' | 'freightLedger'> => ({
  rateCutHoldPct: 5,
  minMarginPct: 3,
  discountLimitAmount: 500,
  discountLimitPct: 2,
  discountLedger: company === 'FS' ? 'DISCOUNT ALLOWED' : 'Trade Discount',
  freightLedger: company === 'FS' ? 'PACKING AND FORWARDING' : 'CARRIAGE OUTWARDS',
});

/**
 * A4: billing's limits and the Tally ledgers of the cash vouchers. Billing issues a credit note alone up to ₹5,000 and pays a
 * petty cash voucher alone up to ₹2,000; above either the supervisor approves. Both companies use the same two ledgers.
 */
export const cashGuards = (): Pick<Settings, 'creditNoteLimit' | 'pettyCashLimit' | 'officeCashLedger' | 'mdCashLedger'> => ({
  creditNoteLimit: 5000,
  pettyCashLimit: 2000,
  officeCashLedger: 'CASH IN HAND - OFFICE',
  mdCashLedger: 'CASH TAKEN BY MD',
});

/** A4: DEMO banks (invented names and no account numbers); real mode takes them from the local dataset. */
export const defaultBanks = (company: CompanyCode): BankAccount[] =>
  (company === 'FS' ? ['Pettah Demo Bank', 'Kovalam Demo Co-op Bank'] : ['Anantha Demo Bank', 'Malabar Demo Bank', 'Kerala Demo Co-op Bank']).map((name, i) => ({ id: `bank-${i + 1}`, name, tallyName: null, active: true }));

/** A4: DEMO expense heads (generic); real mode takes them from the Tally ledgers under expense groups. */
export const defaultExpenseHeads = (): ExpenseHead[] =>
  ['Loading and unloading', 'Local conveyance', 'Delivery expenses', 'Travel', 'Tea and snacks', 'Office expenses', 'Staff welfare', 'Courier', 'Stationery', 'Miscellaneous'].map((name, i) => ({
    id: `head-${String(i + 1).padStart(2, '0')}`, name, tallyName: null, group: null, sampledCount: 0, active: true,
  }));

/** A1: one company's book. CTL is the default, so the tests' `buildSeed()` is the CTL demo book. */
export function buildSeed(now: Date = new Date(), company: CompanyCode = 'CTL'): Database {
  const base = baseSeed(now);
  return company === 'FS' ? fsBook(base, now) : ctlBook(base, now);
}

/** The pre-A1 seed: both godowns and every master in one place. The books are cut from it. */
function baseSeed(now: Date): Database {
  // Choice Trade Links carries its real company master. Sensitive values (GSTIN, PAN, bank
  // account number) are masked with `*` here and on the public demo; the supervisor can enter the
  // full values under Rules & settings → Company master, where they stay in that browser only.
  // Phone, e-mail, FSSAI and IFSC print on every invoice, so they are real.
  // Food Solutions is DEMO placeholders (its GSTIN only carries a valid check digit).
  const companies = [
    {
      id: 'co-fs', code: 'FS', name: 'Food Solutions', tallyName: 'FOOD SOLUTIONS', gstin: '32AAJFF1122K1ZT', pan: 'AAJFF1122K', stateCode: '32',
      address: 'Pettah Industrial Estate, Pettah', city: 'Thiruvananthapuram', phone: '0471 247 0100', email: 'accounts@foodsolutions.demo',
      fssai: '11326000000102', bankName: 'Demo Bank', bankBranch: 'Pettah', bankAccount: '0000 1200 0034 5678', bankIfsc: 'DEMO0000102',
    },
    {
      id: 'co-ctl', code: 'CTL', name: 'Choice Trade Links', tallyName: 'CHOICE TRADE LINKS', gstin: '32AAAPX****F1Z3', pan: 'AAAPX****F', stateCode: '32',
      address: 'Chackai Bypass Road, Chackai', city: 'Thiruvananthapuram', phone: '0471-2474799, 8590947470', email: 'ctltvm@gmail.com',
      fssai: '11318001001900', bankName: 'South Indian Bank', bankBranch: 'Kumarapuram', bankAccount: '************0007', bankIfsc: 'SIBL0000773',
    },
  ];

  const godowns = [
    { id: 'gdn-chk', companyId: 'co-ctl', code: 'GDN-CHK', name: 'Godown 1 (Chackai)', address: 'Chackai Bypass Road, Trivandrum', pincode: '695024' },
    { id: 'gdn-ptt', companyId: 'co-fs', code: 'GDN-PTT', name: 'Godown 2 (Pettah)', address: 'Pettah Industrial Estate, Trivandrum', pincode: '695024' },
  ];

  const users = [
    { id: 'usr-anjali', username: 'anjali.billing', fullName: 'Anjali M (Billing)', roles: ['BILLING'], phone: '9847011001' },
    { id: 'usr-manoj', username: 'manoj.godown', fullName: 'Manoj K (Inventory)', roles: ['INVENTORY'], phone: '9847022002' },
    { id: 'usr-suresh', username: 'suresh.driver', fullName: 'Suresh Kumar (Driver)', roles: ['DRIVER'], phone: '9847133003' },
    { id: 'usr-rajesh', username: 'rajesh.driver', fullName: 'Rajesh Nair (Driver)', roles: ['DRIVER'], phone: '9847244004' },
    { id: 'usr-arun', username: 'arun.admin', fullName: 'Arun Varma (Supervisor)', roles: ['ADMIN'], phone: '9847099999' },
    // Phase A demo staff: the MD persona (Module K dashboard) plus a second counter clerk and
    // godown checker so the staff tables compare people. Names are DEMO placeholders.
    { id: 'usr-mohan', username: 'mohan.md', fullName: 'Mohan Krishnan (MD)', roles: ['MANAGEMENT'], phone: '9847000001' },
    // E: Divya also does purchase work (suppliers, POs, bills, payments) — several roles, as Biju.
    { id: 'usr-divya', username: 'divya.counter', fullName: 'Divya R (Counter & Purchase)', roles: ['BILLING', 'PURCHASE'], phone: '9847011002' },
    // C2: Biju covers the gate as well as the godown (several roles per person); everyone else has one role.
    { id: 'usr-biju', username: 'biju.godown', fullName: 'Biju Thomas (Inventory)', roles: ['INVENTORY', 'SECURITY'], phone: '9847022003' },
    // C1: the gate's load check before billing releases a trip. DEMO placeholder name.
    { id: 'usr-security', username: 'vinod.security', fullName: 'Vinod S (Security)', roles: ['SECURITY'], phone: '9847055005' },
  ] satisfies User[];

  const vehicles = [
    { id: 'veh-tata-ace', regNumber: 'KL-01-BR-7567', model: 'Tata Ace Gold (Mini-truck)', payloadCapacity: 1000, currentOdometer: 48250, currentYardId: 'yard-2' },
    { id: 'veh-bolero', regNumber: 'KL-01-CD-4512', model: 'Mahindra Bolero Maxi-Truck', payloadCapacity: 1500, currentOdometer: 31410, currentYardId: 'yard-1' },
    { id: 'veh-dost', regNumber: 'KL-01-BW-8821', model: 'Ashok Leyland Dost', payloadCapacity: 1250, currentOdometer: 62890, currentYardId: 'yard-3' },
  ];

  // C1 (22 Oct): Cash & Carry is every customer's default price level; billing can still pick
  // another level on the order.
  // F: DEMO e-mail addresses (.demo domains, never real) for most customers. The Jade Wok, the
  // counter's cash account and Saatvik have none on purpose, so the outbox shows "no address" skips.
  const customers: Customer[] = [
    {
      id: 'cust-001', code: 'CUST-001', name: 'SEABREEZE CAFE - UD', customerType: 'HORECA', gstin: '32AAJFO9812K1Z4',
      address: 'Near Cafe Coffee Day, Kuravankonam', area: 'Kuravankonam', pincode: '695003', distanceKm: 7, phone: '9447102938', stateCode: '32',
      creditLimit: 300000, currentOutstanding: 286223, creditDays: 15, defaultPriceLevel: 'Cash & Carry', email: 'accounts@seabreezecafe.demo',
      channel: 'INSTITUTIONAL', ownerId: 'own-lekha', tallyGroup: 'LEKHA',
    },
    {
      id: 'cust-002', code: 'CUST-002', name: 'ABC Food Services', customerType: 'HORECA', gstin: '32AAJFA4521K1Z8',
      address: 'Technopark Phase 1, Kazhakkoottam', area: 'Kazhakkoottam', pincode: '695581', distanceKm: 11, phone: '9847123456', stateCode: '32',
      creditLimit: 500000, currentOutstanding: 492000, creditDays: 30, defaultPriceLevel: 'Cash & Carry', email: 'purchase@abcfoodservices.demo',
      channel: 'INSTITUTIONAL', ownerId: 'own-lekha', tallyGroup: 'LEKHA',
    },
    {
      id: 'cust-003', code: 'CUST-003', name: 'THE JADE WOK', customerType: 'RETAIL', gstin: '32BBBPK8821L1Z2',
      address: 'MG Road, Statue Junction', area: 'Trivandrum Central', pincode: '695001', distanceKm: 5, phone: '9744556677', stateCode: '32',
      creditLimit: 50000, currentOutstanding: 5835, creditDays: 7, defaultPriceLevel: 'Cash & Carry', email: null,
      channel: 'RETAIL', ownerId: null, tallyGroup: 'Sundry Debtors',
    },
    {
      id: 'cust-004', code: 'CUST-004', name: 'Lulu Hypermarket (Kottiyam)', customerType: 'SUPERMARKET', gstin: '32AACCL2341M1Z1',
      address: 'National Highway 66, Kottiyam', area: 'Kollam / Kottiyam', pincode: '691571', distanceKm: 62, phone: '9995123123', stateCode: '32',
      creditLimit: 2500000, currentOutstanding: 1420000, creditDays: 45, defaultPriceLevel: 'Cash & Carry', email: 'kottiyam.receiving@lulu-hyper.demo',
      channel: 'LULU', ownerId: 'own-vishnu', tallyGroup: 'VISHNU',
    },
    {
      id: 'cust-005', code: 'CUST-005', name: 'Hotel Sea Pearl', customerType: 'HORECA', gstin: '32AAEFH6612M1Z3',
      address: 'Lighthouse Beach Road, Kovalam', area: 'Kovalam', pincode: '695527', distanceKm: 14, phone: '9895001122', stateCode: '32',
      creditLimit: 300000, currentOutstanding: 120000, creditDays: 21, defaultPriceLevel: 'Cash & Carry', email: 'stores@hotelseapearl.demo',
      channel: 'INSTITUTIONAL', ownerId: 'own-divya', tallyGroup: 'DIVYA',
    },
    {
      id: 'cust-006', code: 'CUST-006', name: 'CASH SALES (Counter)', customerType: 'WALKIN', gstin: null,
      address: 'Retail Billing Counter', area: 'Local', pincode: '695024', distanceKm: 3, phone: '9000000000', stateCode: '32',
      creditLimit: 0, currentOutstanding: 0, creditDays: 0, defaultPriceLevel: 'Cash & Carry', email: null,
      channel: 'RETAIL', ownerId: 'own-counter', tallyGroup: 'BILLING',
    },
    {
      id: 'cust-007', code: 'CUST-007', name: 'Saatvik Foods (Blocked Overdue Demo)', customerType: 'HORECA', gstin: '32AADFS1122K1Z9',
      address: 'Pettah Junction', area: 'Pettah', pincode: '695024', distanceKm: 3, phone: '9846098765', stateCode: '32',
      creditLimit: 100000, currentOutstanding: 115400, creditDays: 15, defaultPriceLevel: 'Cash & Carry', email: null,
      channel: 'INSTITUTIONAL', ownerId: 'own-divya', tallyGroup: 'DIVYA',
    },
    {
      // MVP addition: an out-of-state buyer so the IGST / place-of-supply path can be demonstrated.
      id: 'cust-008', code: 'CUST-008', name: 'Cape Comorin Caterers (Inter-State IGST Demo)', customerType: 'HORECA', gstin: '33AAKFC4471M1Z6',
      address: 'Court Road, Nagercoil, Kanyakumari District', area: 'Nagercoil (Tamil Nadu)', pincode: '629001', distanceKm: 86, phone: '9443065512', stateCode: '33',
      creditLimit: 200000, currentOutstanding: 45000, creditDays: 21, defaultPriceLevel: 'Cash & Carry', email: 'accounts@capecomorincaterers.demo',
      channel: 'INSTITUTIONAL', ownerId: null, tallyGroup: 'Sundry Debtors',
    },
  ];

  // Bill-wise opening balances (Tally "Bill-wise Details"): each customer's bills sum to their
  // currentOutstanding. Dates are relative to seed time so ageing behaves the same on any demo day.
  // CUST-001's FW-05695 (₹16,924.00) is its most recent opening bill (DEMO).
  // Local calendar dates (the business day), so ageing reads the same just after midnight IST as at noon.
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * DAY_MS).toLocaleDateString('en-CA');
  const due = (daysAgo: number, creditDays: number) => new Date(now.getTime() - (daysAgo - creditDays) * DAY_MS).toLocaleDateString('en-CA');
  const openingBills: [string, number, [number, number, string][]][] = [
    ['cust-001', 15, [[3, 16924, 'FW-05695/26-27'], [9, 98450, 'FW-05612/26-27'], [20, 110849, 'FW-05488/26-27'], [27, 60000, 'FW-05391/26-27']]],
    ['cust-002', 30, [[6, 142000, 'FW-05640/26-27'], [18, 210000, 'FW-05502/26-27'], [38, 140000, 'FW-05233/26-27']]],
    ['cust-003', 7, [[4, 5835, 'FR-02961/26-27']]],
    ['cust-004', 45, [[12, 520000, 'FW-05560/26-27'], [33, 610000, 'FW-05301/26-27'], [52, 290000, 'FW-05098/26-27']]],
    ['cust-005', 21, [[5, 48000, 'FW-05651/26-27'], [14, 72000, 'FW-05540/26-27']]],
    ['cust-007', 15, [[24, 35400, 'FW-05420/26-27'], [62, 80000, 'FW-04987/26-27']]],
    ['cust-008', 21, [[8, 45000, 'FW-05601/26-27']]],
  ];
  const bills: CustomerBill[] = openingBills.flatMap(([customerId, creditDays, rows]) =>
    rows.map(([daysAgo, amount, ref]) => ({
      id: `bill-${ref.slice(0, 8).toLowerCase()}`,
      customerId,
      ref,
      billDate: iso(daysAgo),
      dueDate: due(daysAgo, creditDays),
      amount,
      pending: amount,
      orderId: null,
    })),
  );

  // lastPurchaseRate is a DEMO cost estimate (≈ 85–88% of the institutional rate) for gross
  // margin until Tally purchase rates sync; reorderLevel is per item across both godowns.
  // Chicken Breast (17 < 20) and the green peas (8 < 10) start below their reorder level.
  // C2: shortCode is the 3-letter billing shorthand (A–Z, unique) typed in the product search.
  // E: group is the product group a stock-take schedule can cover.
  const seedItems: SeedItem[] = [
    {
      sku: 'CTL1001', shortCode: 'CBB', group: 'Frozen chicken', brand: 'CHOICE FARMS', category: 'FROZEN MEAT PRODUCTS', name: 'Chicken Breast Boneless 2kg', primaryUom: 'Pack', uomPrecision: 0, hsnCode: '0207', gstRate: 5, mrp: 650, lastPurchaseRate: 512, reorderLevel: 20,
      prices: [{ level: 'INSTITUTIONAL', price: 580 }, { level: 'Cash & Carry', price: 620 }, { level: 'Retail', price: 640 }, { level: 'Lulu', price: 600 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'B-2610-CHK', expiryDate: '2027-08-31', qtyPhysical: 12 },
        { godownId: 'gdn-ptt', batchNumber: 'B-2610-PTT', expiryDate: '2027-08-31', qtyPhysical: 5 },
      ],
    },
    {
      sku: 'CTL1002', shortCode: 'CNG', group: 'Frozen chicken', brand: 'CHOICE FARMS', category: 'FROZEN MEAT PRODUCTS', name: 'Chicken Nuggets 1kg', primaryUom: 'Pack', uomPrecision: 0, hsnCode: '1602', gstRate: 5, mrp: 340, lastPurchaseRate: 252, reorderLevel: 25,
      prices: [{ level: 'INSTITUTIONAL', price: 290 }, { level: 'Cash & Carry', price: 310 }, { level: 'Retail', price: 325 }, { level: 'Lulu', price: 300 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'NGT-101', expiryDate: '2027-06-30', qtyPhysical: 26 },
        { godownId: 'gdn-ptt', batchNumber: 'NGT-102', expiryDate: '2027-06-30', qtyPhysical: 14 },
      ],
    },
    {
      sku: 'MCC-9MM', shortCode: 'MFF', group: 'Frozen fries & veg', brand: 'MCCAIN', category: 'FROZEN POTATO', wmTallyName: 'WM-MCCAIN FRENCH FRIES 9 MM-KG', wmLink: 'EXACT', name: 'MCCAIN FRENCH FRIES 9 MM-KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '2004', gstRate: 5, mrp: 155, lastPurchaseRate: 117.5, reorderLevel: 300,
      prices: [{ level: 'INSTITUTIONAL', price: 135 }, { level: 'Cash & Carry', price: 141 }, { level: 'Retail', price: 148 }, { level: 'Lulu', price: 138 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'MC-881', expiryDate: '2027-10-31', qtyPhysical: 600 },
        { godownId: 'gdn-ptt', batchNumber: 'MC-882', expiryDate: '2027-10-31', qtyPhysical: 340 },
      ],
    },
    {
      sku: 'MILK-UHT', shortCode: 'MMC', group: 'Dairy', brand: 'MILKY MIST', category: 'DAIRY PRODUCTS', name: 'MILKY MIST UHT CREAM 1LTR', primaryUom: 'Nos', uomPrecision: 0, hsnCode: '0401', gstRate: 5, mrp: 270, lastPurchaseRate: 214, reorderLevel: 60,
      prices: [{ level: 'INSTITUTIONAL', price: 245 }, { level: 'Cash & Carry', price: 259.2 }, { level: 'Retail', price: 265 }, { level: 'Lulu', price: 252 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'MM-551', expiryDate: '2027-04-30', qtyPhysical: 80 },
        { godownId: 'gdn-ptt', batchNumber: 'MM-552', expiryDate: '2027-04-30', qtyPhysical: 45 },
      ],
    },
    {
      sku: 'FORT-SUN', shortCode: 'FFS', group: 'Oils', brand: 'FORTUNE', category: null, wmTallyName: 'WM-FORTUNE FRYOLA SUN 1 LTR', wmLink: 'EXACT', name: 'FORTUNE FRYOLA SUN 1 LTR', primaryUom: 'Nos', uomPrecision: 0, hsnCode: '1512', gstRate: 5, mrp: 195, lastPurchaseRate: 151, reorderLevel: 80,
      prices: [{ level: 'INSTITUTIONAL', price: 172 }, { level: 'Cash & Carry', price: 180 }, { level: 'Retail', price: 190 }, { level: 'Lulu', price: 180 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'FT-901', expiryDate: '2027-07-31', qtyPhysical: 120 },
        { godownId: 'gdn-ptt', batchNumber: 'FT-902', expiryDate: '2027-07-31', qtyPhysical: 60 },
      ],
    },
    {
      sku: 'FRUIT-88', shortCode: 'FSC', group: 'Sauces & mayo', brand: 'FRUITOMAN', category: 'SAUCES', wmTallyName: "WM-FRUITOMAN'S 8X8 SAUCE - 200 GM", wmLink: 'NORMALISED', wmCheck: true, name: "FRUITOMAN'S 8X8 SAUCE-200 GM", primaryUom: 'Nos', uomPrecision: 0, hsnCode: '2103', gstRate: 12, mrp: 36, lastPurchaseRate: 22.4, reorderLevel: 100,
      prices: [{ level: 'INSTITUTIONAL', price: 26.5 }, { level: 'Cash & Carry', price: 28.8 }, { level: 'Retail', price: 32 }, { level: 'Lulu', price: 27.5 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'FM-110', expiryDate: '2027-05-15', qtyPhysical: 150 },
        { godownId: 'gdn-ptt', batchNumber: 'FM-111', expiryDate: '2027-05-15', qtyPhysical: 90 },
      ],
    },
    {
      sku: 'CUIS-MAYO', shortCode: 'CVM', group: 'Sauces & mayo', brand: 'CUISINARY', category: 'SAUCES', name: 'CUISINARY VALUE MAYO REGULAR 1KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '2103', gstRate: 12, mrp: 145, lastPurchaseRate: 103, reorderLevel: 40,
      prices: [{ level: 'INSTITUTIONAL', price: 120 }, { level: 'Cash & Carry', price: 126.68 }, { level: 'Retail', price: 135 }, { level: 'Lulu', price: 123 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'CS-441', expiryDate: '2027-03-31', qtyPhysical: 45 },
        { godownId: 'gdn-ptt', batchNumber: 'CS-442', expiryDate: '2027-03-31', qtyPhysical: 30 },
      ],
    },
    {
      sku: '2M-WHITE', shortCode: 'WCC', group: 'Bakery & confectionery', brand: '2 M', category: 'COCOA PRODUCTS', name: '2M WHITE COMPOUND CHIPS 1KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '1806', gstRate: 18, mrp: 290, lastPurchaseRate: 214, reorderLevel: 40,
      prices: [{ level: 'INSTITUTIONAL', price: 245 }, { level: 'Cash & Carry', price: 257.14 }, { level: 'Retail', price: 275 }, { level: 'Lulu', price: 250 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: '2M-771', expiryDate: '2027-09-30', qtyPhysical: 35 },
        { godownId: 'gdn-ptt', batchNumber: '2M-772', expiryDate: '2027-09-30', qtyPhysical: 20 },
      ],
    },
    {
      sku: 'EXP-TEST', shortCode: 'PGP', group: 'Frozen fries & veg', brand: 'PAGRO', category: 'VEGETABLES-PRESERVED', name: 'PAGRO GREEN PEAS-1KG (Near-Expiry Alert)', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '0710', gstRate: 5, mrp: 120, lastPurchaseRate: 84, reorderLevel: 10,
      prices: [{ level: 'INSTITUTIONAL', price: 100 }, { level: 'Cash & Carry', price: 107.95 }, { level: 'Retail', price: 115 }, { level: 'Lulu', price: 104 }],
      batches: [
        // Expiring in 10 days, relative to seed time
        { godownId: 'gdn-chk', batchNumber: 'EXP-BATCH-09', expiryDate: new Date(now.getTime() + 10 * DAY_MS).toISOString().slice(0, 10), qtyPhysical: 8 },
      ],
    },
    {
      // A2: a World Market-only product: Tally has only a WM- item, named differently from the main green peas (as in the
      // real data, where some twins differ beyond spacing). The supervisor links it by hand (World Market items).
      sku: 'WM-PEAS', shortCode: 'GPF', group: 'Frozen fries & veg', brand: 'PAGRO', category: 'VEGETABLES-PRESERVED', name: 'GREEN PEAS FROZEN/PAGRO/1KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '0710', gstRate: 5, mrp: 120, lastPurchaseRate: 84, reorderLevel: 0,
      tallyName: null, wmTallyName: 'WM-GREEN PEAS FROZEN/PAGRO/1KG', wmLink: 'WM_ONLY',
      prices: [{ level: 'INSTITUTIONAL', price: 100 }, { level: 'Cash & Carry', price: 107.95 }, { level: 'Retail', price: 115 }, { level: 'Lulu', price: 104 }],
      batches: [{ godownId: 'gdn-ptt', batchNumber: 'GPW-301', expiryDate: '2027-06-30', qtyPhysical: 24 }],
    },
    {
      // A3: list prices close to cost (₹190), so the margin warning and the below-cost hold can be shown: 2.6% margin at
      // Institutional (under the 3% minimum), 3.6% at Cash & Carry; any rate under ₹190 is below cost. Invented item.
      sku: 'SAUS-500', shortCode: 'CSG', group: 'Frozen chicken', brand: 'CHOICE FARMS', category: 'FROZEN MEAT PRODUCTS', name: 'Chicken Sausages 500g', primaryUom: 'Pack', uomPrecision: 0, hsnCode: '1601', gstRate: 12, mrp: 230, lastPurchaseRate: 190, reorderLevel: 10,
      prices: [{ level: 'INSTITUTIONAL', price: 195 }, { level: 'Cash & Carry', price: 197 }, { level: 'Retail', price: 210 }, { level: 'Lulu', price: 194 }],
      batches: [{ godownId: 'gdn-chk', batchNumber: 'SSG-201', expiryDate: '2027-02-28', qtyPhysical: 30 }],
    },
  ];

  const items: StockItem[] = [];
  const prices: ItemPrice[] = [];
  const batches: ItemBatch[] = [];
  for (const { prices: p, batches: b, ...item } of seedItems) {
    const id = `item-${item.sku.toLowerCase()}`;
    items.push({ id, ...item });
    for (const price of p) {
      prices.push({ id: `${id}-${price.level}`, itemId: id, priceLevel: price.level, unitPrice: price.price, source: 'SEED' });
    }
    for (const batch of b) {
      batches.push({
        id: `batch-${batch.batchNumber.toLowerCase()}`,
        itemId: id,
        godownId: batch.godownId,
        batchNumber: batch.batchNumber,
        expiryDate: batch.expiryDate,
        qtyPhysical: batch.qtyPhysical,
        qtyReservedInProgress: 0,
        qtyQuarantinedDamaged: 0,
      });
    }
  }

  // E: DEMO suppliers for the product lines (names, addresses and GSTINs are synthetic; the GSTINs only
  // carry a valid check digit). Coimbatore Sauces is in Tamil Nadu, so its bills carry input IGST.
  // Opening balances are payables carried in from Tally, dated so the payables ageing fills every bucket.
  const at = (daysAgo: number) => `${iso(daysAgo)}T04:30:00.000Z`;
  const suppliers: Supplier[] = [
    {
      id: 'sup-001', code: 'SUP-001', name: 'Kerala Cold Chain Poultry (DEMO)', gstin: '32AAKFK7701Q1ZY', stateCode: '32', address: 'Cold Storage Yard, Kazhakkoottam', city: 'Thiruvananthapuram',
      phone: '9847300101', email: 'orders@kcc-poultry.demo', paymentTermsDays: 15, openingBalance: 48600, openingAsOf: iso(22), createdBy: 'usr-arun', createdAt: at(30),
    },
    {
      id: 'sup-002', code: 'SUP-002', name: 'Southern Edible Oils Agency (DEMO)', gstin: '32AAGFS7702Q1ZT', stateCode: '32', address: 'Chalai Bazaar Road, Chalai', city: 'Thiruvananthapuram',
      phone: '9847300202', email: 'sales@southern-oils.demo', paymentTermsDays: 21, openingBalance: 36250, openingAsOf: iso(12), createdBy: 'usr-arun', createdAt: at(30),
    },
    {
      id: 'sup-003', code: 'SUP-003', name: 'Frozen Fries Distributors (DEMO)', gstin: '32AAHFF7703Q1Z4', stateCode: '32', address: 'Industrial Estate, Aakkulam', city: 'Thiruvananthapuram',
      phone: '9847300303', email: 'dispatch@frozenfries.demo', paymentTermsDays: 30, openingBalance: 0, openingAsOf: iso(30), createdBy: 'usr-arun', createdAt: at(30),
    },
    {
      id: 'sup-004', code: 'SUP-004', name: 'Coimbatore Sauces & Spreads (DEMO, inter-state)', gstin: '33AAEFC7704Q1Z7', stateCode: '33', address: 'SIDCO Industrial Estate, Kurichi', city: 'Coimbatore',
      phone: '9443300404', email: 'accounts@cbe-sauces.demo', paymentTermsDays: 30, openingBalance: 22480, openingAsOf: iso(48), createdBy: 'usr-arun', createdAt: at(30),
    },
    {
      id: 'sup-005', code: 'SUP-005', name: 'Travancore Dairy Distributors (DEMO)', gstin: '32AAJFT7705Q1ZM', stateCode: '32', address: 'Milk Society Road, Pattom', city: 'Thiruvananthapuram',
      phone: '9847300505', email: 'billing@travancore-dairy.demo', paymentTermsDays: 7, openingBalance: 14900, openingAsOf: iso(45), createdBy: 'usr-arun', createdAt: at(30),
    },
  ];
  const purchaseBills: PurchaseBill[] = suppliers.filter((s) => s.openingBalance > 0).map(openingBill);

  return {
    companies,
    godowns,
    users,
    customers,
    owners: CTL_OWNERS.map((o) => ({ ...o })),
    bills,
    items,
    prices,
    // A3: DEMO customer prices on pairs the scripted scenarios do not bill (so their figures stay as they were).
    customerPrices: CTL_CUSTOMER_PRICES.map(([customerId, itemId, unitPrice]): CustomerPrice => ({
      id: `cpr-${customerId}-${itemId}`, customerId, itemId, unitPrice, source: 'SEED', sampleCount: null, lastDate: null, levelLabel: null, updatedBy: null, updatedAt: at(30),
    })),
    priceChanges: [],
    batches,
    vehicles,
    // D: parking yards with placeholder names (the supervisor renames them); Yard 4 starts empty.
    yards: [1, 2, 3, 4].map((n) => ({ id: `yard-${n}`, name: `Yard ${n}`, active: true, createdAt: at(30) })),
    yardCorrections: [],
    orders: [],
    receipts: [],
    trips: [],
    damageLogs: [],
    discrepancies: [],
    cashHandovers: [],
    counterOpenings: [],
    counterClosings: [],
    handoverRequests: [],
    transfers: [],
    suppliers,
    purchaseOrders: [],
    goodsReceipts: [],
    purchaseBills,
    supplierPayments: [],
    countSchedules: [],
    stockCounts: [],
    scannedDocuments: [],
    productRequests: [],
    emailSettings: defaultEmailSettings(),
    emailTemplates: [],
    notices: [],
    emailOutbox: [],
    creditNotes: [],
    returnInspections: [],
    stockDocs: [],
    officeCash: [],
    mdCashVouchers: [],
    contraVouchers: [],
    pettyVouchers: [],
    bankAccounts: defaultBanks('CTL'),
    expenseHeads: defaultExpenseHeads(),
    audit: [],
    // Blueprint Module M rules. 80% matches the UI spec's red-balance threshold; 30 days is the
    // grace shown in frontend-ui-spec.md §4.9. e-Way Bill threshold 0: every dispatched bill gets one
    // (business decision 14 Oct, replacing the ₹50,000 statutory limit).
    // All invoices are issued by Choice Trade Links for now, whichever godown the stock ships from.
    // C2: the counter keeps a ₹4,000 change float outside the books (business decision, 22 Oct).
    // E: purchase orders above ₹50,000 need the supervisor's approval before they are sent.
    settings: {
      creditWarnPct: 80, overdueGraceDays: 30, ewayThreshold: 0, companyStateCode: '32', invoicingCompanyCode: 'CTL', nearExpiryDays: 30,
      changeFloat: 4000, poApprovalLimit: 50000, ...priceGuards('CTL'), ...cashGuards(),
    },
    // Next numbers to mint: ORD-2026-0001, TRIP-2026-0045, CW-05696/26-27, CR-03009/26-27, RCT-00001/26-27,
    // DC-00001/26-27; e-Invoice Ack and e-Way Bill numbers are DEMO series. The supervisor raises the series
    // under Rules & settings → Document numbering while Tally keeps billing until cut-over.
    // E: PO-00001, GRN-00001, PB-00001 and PAY-00001 (/26-27) are minted next; stock counts SC-00001.
    // F: scanned documents SCN-00001/26-27, new-product requests NPR-0001, customer notices NTC-0001.
    // A1: per company and financial year; the FS book starts at its own demo numbers (fsBook).
    series: newSeries('CTL', { INST: 5696, RET: 3009, tripNo: 45 }, now),
    meta: demoMeta('CTL'),
    opening: emptyOpening(),
    tally: initialTally('CTL', now, { firstBankId: 'bank-1' }),
  };
}

/**
 * A2: DEMO collection owners (invented names, standing in for the Tally Sundry Debtors sub-groups). Divya is
 * linked to the demo persona Divya R, who gets "My customers"; customers without an owner are Unassigned.
 */
/** A3: DEMO customer prices (CTL): ABC Food Services' mayo, Cape Comorin's cream and Lulu's compound chips. */
const CTL_CUSTOMER_PRICES: [string, string, number][] = [
  ['cust-002', 'item-cuis-mayo', 122],
  ['cust-008', 'item-milk-uht', 250],
  ['cust-004', 'item-2m-white', 248],
];

const CTL_OWNERS: CollectionOwner[] = [
  { id: 'own-counter', name: 'Billing counter', title: null, tallyGroup: 'BILLING', staffUserId: null },
  { id: 'own-divya', name: 'Divya', title: null, tallyGroup: 'DIVYA', staffUserId: 'usr-divya' },
  { id: 'own-lekha', name: 'Lekha', title: null, tallyGroup: 'LEKHA', staffUserId: null },
  { id: 'own-vishnu', name: 'Vishnu', title: 'Sales', tallyGroup: 'VISHNU', staffUserId: null },
];
const FS_OWNERS: CollectionOwner[] = [
  { id: 'own-counter', name: 'Billing counter', title: null, tallyGroup: 'BILLING COUNTER', staffUserId: null },
  { id: 'own-asha', name: 'Asha', title: 'Accountant', tallyGroup: 'Accountant ASHA', staffUserId: null },
  { id: 'own-vishnu', name: 'Vishnu', title: 'Sales', tallyGroup: 'VISHNU', staffUserId: null },
];

const demoMeta = (company: CompanyCode): DbMeta => ({
  company, mode: 'demo', schema: SCHEMA_VERSION, source: 'DEMO_SEED', builtAt: null,
  units: [{ name: 'Kg', decimals: 3 }, { name: 'Nos', decimals: 0 }, { name: 'Pack', decimals: 0 }],
});

export const emptyOpening = (): OpeningState => ({ goLiveAt: null, goLiveBy: null, stockEstimated: false, imports: [], cashBank: [] });

/** A1: the sister company as a ledger in this book: a customer (sales to it) and a supplier (purchases from it). */
export function sisterLedgers(sister: { code: CompanyCode; name: string; gstin: string; stateCode: string; address: string; city: string; phone: string; email: string }, at: string) {
  const code = sister.code.toLowerCase();
  const name = `${sister.name} (sister company)`;
  // Institutional series (CW / FW): sister sales carry IRN + e-Way Bill like any B2B invoice (tally-mapping.md §2).
  const customer: Customer = {
    id: `cust-sister-${code}`, code: `SIS-${sister.code}`, name, customerType: 'HORECA', gstin: sister.gstin, address: sister.address, area: 'Sister company',
    pincode: '695024', distanceKm: 4, phone: sister.phone, stateCode: sister.stateCode, creditLimit: 1000000, currentOutstanding: 0, creditDays: 30,
    defaultPriceLevel: 'Cash & Carry', email: null, sisterCompany: sister.code, channel: 'INSTITUTIONAL', ownerId: null,
  };
  const supplier: Supplier = {
    id: `sup-sister-${code}`, code: `SIS-${sister.code}`, name, gstin: sister.gstin, stateCode: sister.stateCode, address: sister.address, city: sister.city,
    phone: sister.phone, email: sister.email, paymentTermsDays: 30, openingBalance: 0, openingAsOf: at.slice(0, 10), createdBy: 'usr-arun', createdAt: at, sisterCompany: sister.code,
  };
  return { customer, supplier };
}

const thirtyDaysAgo = (now: Date) => `${new Date(now.getTime() - 30 * DAY_MS).toLocaleDateString('en-CA')}T04:30:00.000Z`;
const asSister = (c: Database['companies'][number]) => ({ ...c, code: c.code as CompanyCode });

/** Re-dates a bill-wise ref into this company's series (FW-05695/26-27 → CW-05695/26-27). */
const reSeries = (ref: string, inst: string, ret: string) => ref.replace(/^FW-/, `${inst}-`).replace(/^FR-/, `${ret}-`);

/** CTL: Main (Chackai) and World Market, the pre-A1 customers and suppliers, CW / CR numbering. */
function ctlBook(base: Database, now: Date): Database {
  const fs = base.companies.find((c) => c.code === 'FS')!;
  const sister = sisterLedgers(asSister(fs), thirtyDaysAgo(now));
  const wmBatch = (n: string) => n.replace(/-PTT$/, '-WM');
  return {
    ...base,
    companies: base.companies.filter((c) => c.code === 'CTL'),
    godowns: [
      { id: 'gdn-chk', companyId: 'co-ctl', code: 'GDN-CHK', name: 'Main (Chackai)', address: 'Chackai Bypass Road, Trivandrum', pincode: '695024', active: true, tallyPosting: 'MAIN_LOCATION' },
      { id: 'gdn-wm', companyId: 'co-ctl', code: 'GDN-WM', name: 'World Market', address: 'World Market Road, Anayara, Trivandrum', pincode: '695029', active: true, tallyPosting: 'WM_ITEMS' },
    ],
    batches: base.batches.map((b) =>
      b.godownId === 'gdn-ptt' ? { ...b, godownId: 'gdn-wm', batchNumber: wmBatch(b.batchNumber), id: `batch-${wmBatch(b.batchNumber).toLowerCase()}` } : b,
    ),
    customers: [...base.customers, sister.customer],
    bills: base.bills.map((b) => {
      const ref = reSeries(b.ref, 'CW', 'CR');
      return { ...b, ref, id: `bill-${ref.slice(0, 8).toLowerCase()}`, opening: true };
    }),
    suppliers: [...base.suppliers, sister.supplier],
    officeCash: [demoOpeningCash(now)],
    settings: { ...base.settings, invoicingCompanyCode: 'CTL' },
  };
}

/**
 * FS: Main (Pettah) with the stock that sat there before A1, its own DEMO customers (synthetic names,
 * GSTINs with a valid check digit only) and suppliers, and FW / FR numbering from its own demo starts.
 * No 30-day history: the MD dashboard fills as the FS book is used.
 */
function fsBook(base: Database, now: Date): Database {
  const ctl = base.companies.find((c) => c.code === 'CTL')!;
  const sister = sisterLedgers(asSister(ctl), thirtyDaysAgo(now));
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * DAY_MS).toLocaleDateString('en-CA');
  const due = (daysAgo: number, creditDays: number) => new Date(now.getTime() - (daysAgo - creditDays) * DAY_MS).toLocaleDateString('en-CA');
  const customers: Customer[] = [
    {
      id: 'cust-101', code: 'FSC-101', name: 'Hotel Kovalam Sands (DEMO)', customerType: 'HORECA', gstin: '32AAHFK5101M1ZJ', address: 'Beach Road, Kovalam', area: 'Kovalam',
      pincode: '695527', distanceKm: 16, phone: '9895101101', stateCode: '32', creditLimit: 250000, currentOutstanding: 64500, creditDays: 21, defaultPriceLevel: 'Cash & Carry', email: 'stores@kovalamsands.demo', channel: 'INSTITUTIONAL', ownerId: 'own-asha', tallyGroup: 'Accountant ASHA',
    },
    {
      id: 'cust-102', code: 'FSC-102', name: 'Pettah Bake House (DEMO)', customerType: 'HORECA', gstin: '32AAJFP5102M1ZB', address: 'Pettah Junction, Pettah', area: 'Pettah',
      pincode: '695024', distanceKm: 2, phone: '9895102102', stateCode: '32', creditLimit: 150000, currentOutstanding: 38200, creditDays: 15, defaultPriceLevel: 'Cash & Carry', email: 'orders@pettahbakehouse.demo', channel: 'INSTITUTIONAL', ownerId: null, tallyGroup: 'Sundry Debtors',
    },
    {
      id: 'cust-103', code: 'FSC-103', name: 'Ammu Stores (DEMO)', customerType: 'RETAIL', gstin: null, address: 'Chalai Bazaar, Chalai', area: 'Chalai',
      pincode: '695036', distanceKm: 3, phone: '9895103103', stateCode: '32', creditLimit: 30000, currentOutstanding: 4120, creditDays: 7, defaultPriceLevel: 'Cash & Carry', email: null, channel: 'RETAIL', ownerId: null, tallyGroup: 'Sundry Debtors',
    },
    {
      id: 'cust-104', code: 'FSC-104', name: 'CASH SALES (Counter)', customerType: 'WALKIN', gstin: null, address: 'Retail Billing Counter, Pettah', area: 'Local',
      pincode: '695024', distanceKm: 1, phone: '9000000001', stateCode: '32', creditLimit: 0, currentOutstanding: 0, creditDays: 0, defaultPriceLevel: 'Cash & Carry', email: null, channel: 'RETAIL', ownerId: 'own-counter', tallyGroup: 'BILLING COUNTER',
    },
    {
      id: 'cust-105', code: 'FSC-105', name: 'Technocity Food Court (DEMO)', customerType: 'HORECA', gstin: '32AAKFT5105M1Z3', address: 'Technocity, Pallippuram', area: 'Pallippuram',
      pincode: '695316', distanceKm: 21, phone: '9895105105', stateCode: '32', creditLimit: 400000, currentOutstanding: 0, creditDays: 30, defaultPriceLevel: 'Cash & Carry', email: 'accounts@technocityfoodcourt.demo', channel: 'INSTITUTIONAL', ownerId: 'own-vishnu', tallyGroup: 'VISHNU',
    },
    sister.customer,
  ];
  const openingBills: [string, number, [number, number, string][]][] = [
    ['cust-101', 21, [[6, 28500, 'FW-01188/26-27'], [19, 36000, 'FW-01154/26-27']]],
    ['cust-102', 15, [[4, 38200, 'FW-01192/26-27']]],
    ['cust-103', 7, [[3, 4120, 'FR-00796/26-27']]],
  ];
  const bills: CustomerBill[] = openingBills.flatMap(([customerId, creditDays, rows]) =>
    rows.map(([daysAgo, amount, ref]) => ({
      id: `bill-${ref.slice(0, 8).toLowerCase()}`, customerId, ref, billDate: iso(daysAgo), dueDate: due(daysAgo, creditDays), amount, pending: amount, orderId: null, opening: true,
    })),
  );
  const suppliers = [...base.suppliers.filter((s) => s.id === 'sup-001' || s.id === 'sup-005'), sister.supplier];
  // A2: FS has no World Market: no WM-only product and no WM- links on its copies of the items.
  const wmOnly = new Set(base.items.filter((i) => i.wmLink === 'WM_ONLY').map((i) => i.id));
  return {
    ...base,
    companies: base.companies.filter((c) => c.code === 'FS'),
    godowns: [{ id: 'gdn-ptt', companyId: 'co-fs', code: 'GDN-PTT', name: 'Main (Pettah)', address: 'Pettah Industrial Estate, Trivandrum', pincode: '695024', active: true, tallyPosting: 'MAIN_LOCATION' }],
    items: base.items.filter((i) => !wmOnly.has(i.id)).map(({ wmTallyName: _n, wmLink: _l, wmCheck: _c, ...i }) => i),
    prices: base.prices.filter((p) => !wmOnly.has(p.itemId)),
    batches: base.batches.filter((b) => b.godownId === 'gdn-ptt' && !wmOnly.has(b.itemId)),
    customers,
    owners: FS_OWNERS.map((o) => ({ ...o })),
    bills,
    suppliers,
    purchaseBills: base.purchaseBills.filter((b) => suppliers.some((s) => s.id === b.supplierId)),
    // A3: FS keeps the same demo lists; one customer price of its own (Hotel Kovalam Sands' cream).
    customerPrices: [{ id: 'cpr-cust-101-item-milk-uht', customerId: 'cust-101', itemId: 'item-milk-uht', unitPrice: 252, source: 'SEED', sampleCount: null, lastDate: null, levelLabel: null, updatedBy: null, updatedAt: thirtyDaysAgo(now) }],
    bankAccounts: defaultBanks('FS'),
    officeCash: [demoOpeningCash(now)],
    emailSettings: {
      ...base.emailSettings,
      senderName: 'Food Solutions',
      senderAddress: 'no-reply@foodsolutions.demo',
      replyTo: 'accounts@foodsolutions.demo',
      footer: 'This is an automated message from Food Solutions, Pettah, Thiruvananthapuram. Please do not reply to this address: write to the reply-to address or call 0471 247 0100.',
    },
    settings: { ...base.settings, invoicingCompanyCode: 'FS', ...priceGuards('FS') },
    // DEMO starts for FS (the real book continues from Tally's last numbers).
    series: newSeries('FS', { INST: 1201, RET: 801 }, now),
    meta: demoMeta('FS'),
    tally: initialTally('FS', now, { firstBankId: 'bank-1' }),
  };
}

/** A4: the DEMO office cash balance each book starts from (invented), so vouchers work before the first closing. */
export const DEMO_OFFICE_CASH = 10000;
const demoOpeningCash = (now: Date): OfficeCashEntry => {
  const at = new Date(now.getTime() - 40 * DAY_MS);
  return { id: 'ofc-opening', at: at.toISOString(), date: at.toLocaleDateString('en-CA'), kind: 'OPENING', ref: 'OPENING', cashIn: DEMO_OFFICE_CASH, cashOut: 0, narration: 'Opening balance (DEMO)', by: 'usr-arun' };
};

/**
 * F: customer e-mail settings. Every event is on; delivery itself is not configured yet (the outbox
 * records each e-mail as Not sent). The sender and reply-to are DEMO addresses until the client's
 * domain is set up with a mail provider in Phase 2.
 */
export function defaultEmailSettings(): EmailSettings {
  return {
    senderName: 'Choice Trade Links',
    senderAddress: 'no-reply@choicetradelinks.demo',
    replyTo: 'accounts@choicetradelinks.demo',
    footer: 'This is an automated message from Choice Trade Links, Chackai, Thiruvananthapuram. Please do not reply to this address: write to the reply-to address or call 0471-2474799.',
    events: { INVOICE: true, RECEIPT: true, CREDIT_WARNING: true, CREDIT_HOLD: true, OVERDUE: true, STATEMENT: true, DELIVERY: true, NOTICE: true },
    creditWarnPct: 80,
    overdueDays: [7, 15, 30],
  };
}

/** A supplier's opening balance as one open bill, due after the supplier's terms (E). */
export function openingBill(s: Supplier): PurchaseBill {
  const due = new Date(new Date(s.openingAsOf).getTime() + s.paymentTermsDays * DAY_MS).toISOString().slice(0, 10);
  return {
    id: `pb-open-${s.id}`, billRef: `OPENING/${s.code}`, supplierId: s.id, supplierBillNo: 'Opening balance (Tally)', billDate: s.openingAsOf, dueDate: due,
    grnIds: [], lines: [], isInterState: false, subtotal: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundOff: 0, total: s.openingBalance, supplierTotal: null,
    flags: [], status: 'OPENING', differenceNote: null, acceptedBy: null, acceptedAt: null, acceptedNote: null, pending: s.openingBalance, createdBy: s.createdBy, createdAt: s.createdAt,
  };
}
