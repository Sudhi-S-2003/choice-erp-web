// Seed dataset transcribed from database-and-seed.md §2 (server/src/prisma/seed.ts), plus the
// Phase-1 MVP additions from its §3: company print details, place-of-supply state codes, one
// inter-state demo customer, bill-wise opening balances and credit-rule settings.
// IDs are deterministic so demo links and tests stay stable across resets.
import type { Customer, CustomerBill, Database, ItemBatch, ItemPrice, StockItem, User } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

interface SeedItem extends Omit<StockItem, 'id'> {
  prices: { level: ItemPrice['priceLevel']; price: number }[];
  batches: { godownId: string; batchNumber: string; expiryDate: string; qtyPhysical: number }[];
}

export function buildSeed(now: Date = new Date()): Database {
  // Choice Trade Links carries its real company master. Sensitive values (GSTIN, PAN, bank
  // account number) are masked with `*` here and on the public demo; the supervisor can enter the
  // full values under Rules & settings → Company master, where they stay in that browser only.
  // Phone, e-mail, FSSAI and IFSC print on every invoice, so they are real.
  // Food Solutions is still DEMO placeholders (its GSTIN only carries a valid check digit).
  const companies = [
    {
      id: 'co-fs', code: 'FS', name: 'Food Solutions', gstin: '32AAJFF1122K1ZT', pan: 'AAJFF1122K', stateCode: '32',
      address: 'Pettah Industrial Estate, Pettah', city: 'Thiruvananthapuram', phone: '0471 247 0100', email: 'accounts@foodsolutions.demo',
      fssai: '11326000000102', bankName: 'Demo Bank', bankBranch: 'Pettah', bankAccount: '0000 1200 0034 5678', bankIfsc: 'DEMO0000102',
    },
    {
      id: 'co-ctl', code: 'CTL', name: 'Choice Trade Links', gstin: '32AAAPX****F1Z3', pan: 'AAAPX****F', stateCode: '32',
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
    { id: 'usr-divya', username: 'divya.counter', fullName: 'Divya R (Counter)', roles: ['BILLING'], phone: '9847011002' },
    // C2: Biju covers the gate as well as the godown (several roles per person); everyone else has one role.
    { id: 'usr-biju', username: 'biju.godown', fullName: 'Biju Thomas (Inventory)', roles: ['INVENTORY', 'SECURITY'], phone: '9847022003' },
    // C1: the gate's load check before billing releases a trip. DEMO placeholder name.
    { id: 'usr-security', username: 'vinod.security', fullName: 'Vinod S (Security)', roles: ['SECURITY'], phone: '9847055005' },
  ] satisfies User[];

  const vehicles = [
    { id: 'veh-tata-ace', regNumber: 'KL-01-BR-7567', model: 'Tata Ace Gold (Mini-truck)', payloadCapacity: 1000, currentOdometer: 48250 },
    { id: 'veh-bolero', regNumber: 'KL-01-CD-4512', model: 'Mahindra Bolero Maxi-Truck', payloadCapacity: 1500, currentOdometer: 31410 },
    { id: 'veh-dost', regNumber: 'KL-01-BW-8821', model: 'Ashok Leyland Dost', payloadCapacity: 1250, currentOdometer: 62890 },
  ];

  // C1 (22 Oct): Cash & Carry is every customer's default price level; billing can still pick
  // another level on the order.
  const customers: Customer[] = [
    {
      id: 'cust-001', code: 'CUST-001', name: 'OLDSKOOL CAFE - UD', customerType: 'HORECA', gstin: '32AAJFO9812K1Z4',
      address: 'Near Cafe Coffee Day, Kuravankonam', area: 'Kuravankonam', pincode: '695003', distanceKm: 7, phone: '9447102938', stateCode: '32',
      creditLimit: 300000, currentOutstanding: 286223, creditDays: 15, defaultPriceLevel: 'Cash & Carry',
    },
    {
      id: 'cust-002', code: 'CUST-002', name: 'ABC Food Services', customerType: 'HORECA', gstin: '32AAJFA4521K1Z8',
      address: 'Technopark Phase 1, Kazhakkoottam', area: 'Kazhakkoottam', pincode: '695581', distanceKm: 11, phone: '9847123456', stateCode: '32',
      creditLimit: 500000, currentOutstanding: 492000, creditDays: 30, defaultPriceLevel: 'Cash & Carry',
    },
    {
      id: 'cust-003', code: 'CUST-003', name: 'THE CHINESE BOX', customerType: 'RETAIL', gstin: '32BBBPK8821L1Z2',
      address: 'MG Road, Statue Junction', area: 'Trivandrum Central', pincode: '695001', distanceKm: 5, phone: '9744556677', stateCode: '32',
      creditLimit: 50000, currentOutstanding: 5835, creditDays: 7, defaultPriceLevel: 'Cash & Carry',
    },
    {
      id: 'cust-004', code: 'CUST-004', name: 'Lulu Hypermarket (Kottiyam)', customerType: 'SUPERMARKET', gstin: '32AACCL2341M1Z1',
      address: 'National Highway 66, Kottiyam', area: 'Kollam / Kottiyam', pincode: '691571', distanceKm: 62, phone: '9995123123', stateCode: '32',
      creditLimit: 2500000, currentOutstanding: 1420000, creditDays: 45, defaultPriceLevel: 'Cash & Carry',
    },
    {
      id: 'cust-005', code: 'CUST-005', name: 'Hotel Sea Pearl', customerType: 'HORECA', gstin: '32AAEFH6612M1Z3',
      address: 'Lighthouse Beach Road, Kovalam', area: 'Kovalam', pincode: '695527', distanceKm: 14, phone: '9895001122', stateCode: '32',
      creditLimit: 300000, currentOutstanding: 120000, creditDays: 21, defaultPriceLevel: 'Cash & Carry',
    },
    {
      id: 'cust-006', code: 'CUST-006', name: 'CASH SALES (Counter)', customerType: 'WALKIN', gstin: null,
      address: 'Retail Billing Counter', area: 'Local', pincode: '695024', distanceKm: 3, phone: '9000000000', stateCode: '32',
      creditLimit: 0, currentOutstanding: 0, creditDays: 0, defaultPriceLevel: 'Cash & Carry',
    },
    {
      id: 'cust-007', code: 'CUST-007', name: 'Saatvik Foods (Blocked Overdue Demo)', customerType: 'HORECA', gstin: '32AADFS1122K1Z9',
      address: 'Pettah Junction', area: 'Pettah', pincode: '695024', distanceKm: 3, phone: '9846098765', stateCode: '32',
      creditLimit: 100000, currentOutstanding: 115400, creditDays: 15, defaultPriceLevel: 'Cash & Carry',
    },
    {
      // MVP addition: an out-of-state buyer so the IGST / place-of-supply path can be demonstrated.
      id: 'cust-008', code: 'CUST-008', name: 'Cape Comorin Caterers (Inter-State IGST Demo)', customerType: 'HORECA', gstin: '33AAKFC4471M1Z6',
      address: 'Court Road, Nagercoil, Kanyakumari District', area: 'Nagercoil (Tamil Nadu)', pincode: '629001', distanceKm: 86, phone: '9443065512', stateCode: '33',
      creditLimit: 200000, currentOutstanding: 45000, creditDays: 21, defaultPriceLevel: 'Cash & Carry',
    },
  ];

  // Bill-wise opening balances (Tally "Bill-wise Details"): each customer's bills sum to their
  // currentOutstanding. Dates are relative to seed time so ageing behaves the same on any demo day.
  // OLDSKOOL's FW-05695 is the real 16,924.00 bill from the Tally extract.
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * DAY_MS).toISOString().slice(0, 10);
  const due = (daysAgo: number, creditDays: number) => new Date(now.getTime() - (daysAgo - creditDays) * DAY_MS).toISOString().slice(0, 10);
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
  const seedItems: SeedItem[] = [
    {
      sku: 'CTL1001', shortCode: 'CBB', name: 'Chicken Breast Boneless 2kg', primaryUom: 'Pack', uomPrecision: 0, hsnCode: '0207', gstRate: 5, mrp: 650, lastPurchaseRate: 512, reorderLevel: 20,
      prices: [{ level: 'INSTITUTIONAL', price: 580 }, { level: 'Cash & Carry', price: 620 }, { level: 'Retail', price: 640 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'B-2610-CHK', expiryDate: '2027-08-31', qtyPhysical: 12 },
        { godownId: 'gdn-ptt', batchNumber: 'B-2610-PTT', expiryDate: '2027-08-31', qtyPhysical: 5 },
      ],
    },
    {
      sku: 'CTL1002', shortCode: 'CNG', name: 'Chicken Nuggets 1kg', primaryUom: 'Pack', uomPrecision: 0, hsnCode: '1602', gstRate: 5, mrp: 340, lastPurchaseRate: 252, reorderLevel: 25,
      prices: [{ level: 'INSTITUTIONAL', price: 290 }, { level: 'Cash & Carry', price: 310 }, { level: 'Retail', price: 325 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'NGT-101', expiryDate: '2027-06-30', qtyPhysical: 26 },
        { godownId: 'gdn-ptt', batchNumber: 'NGT-102', expiryDate: '2027-06-30', qtyPhysical: 14 },
      ],
    },
    {
      sku: 'MCC-9MM', shortCode: 'MFF', name: 'MCCAIN FRENCH FRIES 9 MM-KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '2004', gstRate: 5, mrp: 155, lastPurchaseRate: 117.5, reorderLevel: 300,
      prices: [{ level: 'INSTITUTIONAL', price: 135 }, { level: 'Cash & Carry', price: 141 }, { level: 'Retail', price: 148 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'MC-881', expiryDate: '2027-10-31', qtyPhysical: 600 },
        { godownId: 'gdn-ptt', batchNumber: 'MC-882', expiryDate: '2027-10-31', qtyPhysical: 340 },
      ],
    },
    {
      sku: 'MILK-UHT', shortCode: 'MMC', name: 'MILKY MIST UHT CREAM 1LTR', primaryUom: 'Nos', uomPrecision: 0, hsnCode: '0401', gstRate: 5, mrp: 270, lastPurchaseRate: 214, reorderLevel: 60,
      prices: [{ level: 'INSTITUTIONAL', price: 245 }, { level: 'Cash & Carry', price: 259.2 }, { level: 'Retail', price: 265 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'MM-551', expiryDate: '2027-04-30', qtyPhysical: 80 },
        { godownId: 'gdn-ptt', batchNumber: 'MM-552', expiryDate: '2027-04-30', qtyPhysical: 45 },
      ],
    },
    {
      sku: 'FORT-SUN', shortCode: 'FFS', name: 'FORTUNE FRYOLA SUN 1 LTR', primaryUom: 'Nos', uomPrecision: 0, hsnCode: '1512', gstRate: 5, mrp: 195, lastPurchaseRate: 151, reorderLevel: 80,
      prices: [{ level: 'INSTITUTIONAL', price: 172 }, { level: 'Cash & Carry', price: 180 }, { level: 'Retail', price: 190 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'FT-901', expiryDate: '2027-07-31', qtyPhysical: 120 },
        { godownId: 'gdn-ptt', batchNumber: 'FT-902', expiryDate: '2027-07-31', qtyPhysical: 60 },
      ],
    },
    {
      sku: 'FRUIT-88', shortCode: 'FSC', name: "FRUITOMAN'S 8X8 SAUCE-200 GM", primaryUom: 'Nos', uomPrecision: 0, hsnCode: '2103', gstRate: 12, mrp: 36, lastPurchaseRate: 22.4, reorderLevel: 100,
      prices: [{ level: 'INSTITUTIONAL', price: 26.5 }, { level: 'Cash & Carry', price: 28.8 }, { level: 'Retail', price: 32 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'FM-110', expiryDate: '2027-05-15', qtyPhysical: 150 },
        { godownId: 'gdn-ptt', batchNumber: 'FM-111', expiryDate: '2027-05-15', qtyPhysical: 90 },
      ],
    },
    {
      sku: 'CUIS-MAYO', shortCode: 'CVM', name: 'CUISINARY VALUE MAYO REGULAR 1KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '2103', gstRate: 12, mrp: 145, lastPurchaseRate: 103, reorderLevel: 40,
      prices: [{ level: 'INSTITUTIONAL', price: 120 }, { level: 'Cash & Carry', price: 126.68 }, { level: 'Retail', price: 135 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: 'CS-441', expiryDate: '2027-03-31', qtyPhysical: 45 },
        { godownId: 'gdn-ptt', batchNumber: 'CS-442', expiryDate: '2027-03-31', qtyPhysical: 30 },
      ],
    },
    {
      sku: '2M-WHITE', shortCode: 'WCC', name: '2M WHITE COMPOUND CHIPS 1KG', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '1806', gstRate: 18, mrp: 290, lastPurchaseRate: 214, reorderLevel: 40,
      prices: [{ level: 'INSTITUTIONAL', price: 245 }, { level: 'Cash & Carry', price: 257.14 }, { level: 'Retail', price: 275 }],
      batches: [
        { godownId: 'gdn-chk', batchNumber: '2M-771', expiryDate: '2027-09-30', qtyPhysical: 35 },
        { godownId: 'gdn-ptt', batchNumber: '2M-772', expiryDate: '2027-09-30', qtyPhysical: 20 },
      ],
    },
    {
      sku: 'EXP-TEST', shortCode: 'PGP', name: 'PAGRO GREEN PEAS-1KG (Near-Expiry Alert)', primaryUom: 'Kg', uomPrecision: 3, hsnCode: '0710', gstRate: 5, mrp: 120, lastPurchaseRate: 84, reorderLevel: 10,
      prices: [{ level: 'INSTITUTIONAL', price: 100 }, { level: 'Cash & Carry', price: 107.95 }, { level: 'Retail', price: 115 }],
      batches: [
        // Expiring in 10 days, relative to seed time
        { godownId: 'gdn-chk', batchNumber: 'EXP-BATCH-09', expiryDate: new Date(now.getTime() + 10 * DAY_MS).toISOString().slice(0, 10), qtyPhysical: 8 },
      ],
    },
  ];

  const items: StockItem[] = [];
  const prices: ItemPrice[] = [];
  const batches: ItemBatch[] = [];
  for (const { prices: p, batches: b, ...item } of seedItems) {
    const id = `item-${item.sku.toLowerCase()}`;
    items.push({ id, ...item });
    for (const price of p) {
      prices.push({ id: `${id}-${price.level}`, itemId: id, priceLevel: price.level, unitPrice: price.price });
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

  return {
    companies,
    godowns,
    users,
    customers,
    bills,
    items,
    prices,
    batches,
    vehicles,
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
    audit: [],
    // Blueprint Module M rules. 80% matches the UI spec's red-balance threshold; 30 days is the
    // grace shown in frontend-ui-spec.md §4.9. e-Way Bill threshold 0: every dispatched bill gets one
    // (business decision 14 Oct, replacing the ₹50,000 statutory limit).
    // All invoices are issued by Choice Trade Links for now, whichever godown the stock ships from.
    // C2: the counter keeps a ₹4,000 change float outside the books (business decision, 22 Oct).
    settings: {
      creditWarnPct: 80, overdueGraceDays: 30, ewayThreshold: 0, companyStateCode: '32', invoicingCompanyCode: 'CTL', nearExpiryDays: 30,
      changeFloat: 4000,
    },
    // Next numbers to mint: ORD-2026-0001, TRIP-2026-0045, FW-05696/26-27, FR-03009/26-27, RCT-00001/26-27,
    // DC-00001/26-27; e-Invoice Ack and e-Way Bill numbers are DEMO series. Tally's last vouchers
    // before go-live are FW-05695 and FR-03008 (8 Oct); the supervisor raises FW / FR / RCT / DC
    // under Rules & settings → Document numbering while Tally keeps billing until cut-over.
    series: { orderNo: 1, tripNo: 45, FW: 5696, FR: 3009, RCT: 1, ACK: 1, EWB: 1, DC: 1 },
  };
}
