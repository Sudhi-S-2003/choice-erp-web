// A5: "someone enters a voucher directly in Tally", for the simulated Tally: the console's buttons make a believable entry from
// the book's own parties and items, in Tally's own shape. It sits in the simulated Tally with no ERP reference until the
// regular read finds it. Only the console's demonstration buttons use this; a real Tally would be read instead.
import { lineAmounts, orderTotals, round2 } from '../../lib/calc';
import type { Database, ItemBatch, ParsedVoucher, SimVoucher, StockItem, TallyDirectKind } from '../../types';
import { formatNo, fiscalYear, istDate } from '../numbering';
import { customerLedger, headLedger, bankLedger, isWmGodown, stockItemAt, supplierLedger } from './mapping';
import { newSimVoucher } from './simulator';

export class DirectEntryUnavailable extends Error {}

const available = (b: ItemBatch) => round2(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);

function saleableStock(db: Readonly<Database>): { item: StockItem; batch: ItemBatch; name: string } | null {
  for (const batch of db.batches) {
    if (available(batch) < 1) continue;
    const item = db.items.find((i) => i.id === batch.itemId);
    if (!item) continue;
    const name = stockItemAt(db, item, db.godowns.find((g) => g.id === batch.godownId));
    if (name && !isWmGodown(db.godowns.find((g) => g.id === batch.godownId))) return { item, batch, name };
  }
  return null;
}

const rateOf = (db: Readonly<Database>, it: StockItem) => db.prices.find((p) => p.itemId === it.id && p.priceLevel === 'Cash & Carry')?.unitPrice ?? round2(Math.max(it.lastPurchaseRate, 1) * 1.1);

function plainCustomer(db: Readonly<Database>) {
  const c = db.customers.find((x) => !x.sisterCompany && x.stateCode === db.settings.companyStateCode && x.customerType !== 'WALKIN' && customerLedger(x));
  if (!c) throw new DirectEntryUnavailable('There is no customer to enter a voucher for.');
  return c;
}
function plainSupplier(db: Readonly<Database>) {
  const s = db.suppliers.find((x) => !x.sisterCompany && x.stateCode === db.settings.companyStateCode && supplierLedger(x));
  if (!s) throw new DirectEntryUnavailable('There is no supplier to enter a voucher for.');
  return s;
}

const taxLines = (db: Readonly<Database>, t: { cgstAmount: number; sgstAmount: number; igstAmount: number }, sign: 1 | -1) =>
  [
    { ledger: db.tally.mapping.ledgers.cgst, amount: t.cgstAmount },
    { ledger: db.tally.mapping.ledgers.sgst, amount: t.sgstAmount },
    { ledger: db.tally.mapping.ledgers.igst, amount: t.igstAmount },
  ]
    .filter((l) => l.amount)
    .map((l) => ({ ledger: l.ledger, amount: round2(sign * l.amount), party: false, bills: [] }));

/** The next number in a series that neither the app nor Tally holds. */
function nextFree(db: Readonly<Database>, key: 'INST' | 'CN', type: string, today: string) {
  const held = new Set(db.tally.sim.vouchers.filter((v) => !v.deleted && v.parsed.voucherType === type).map((v) => v.parsed.number));
  const fy = fiscalYear(new Date(`${today}T06:30:00Z`));
  let n = db.series[key];
  while (held.has(formatNo(db.series, key, n, fy))) n += 1;
  return formatNo(db.series, key, n, fy);
}

function saleVoucher(db: Readonly<Database>, today: string, opts: { party?: string; item?: string; qty?: number; stock: { item: StockItem; name: string } }): ParsedVoucher {
  const c = plainCustomer(db);
  const it = opts.stock.item;
  const qty = opts.qty ?? 1;
  const rate = rateOf(db, it);
  const l = lineAmounts(qty, rate, it.gstRate, false);
  const t = orderTotals([l]);
  const party = opts.party ?? customerLedger(c)!;
  const type = db.tally.mapping.voucherTypes.salesInstitutional;
  const number = nextFree(db, 'INST', type, today);
  return {
    voucherType: type, number, date: today, party, narration: 'Entered directly in Tally',
    stock: [{ item: opts.item ?? opts.stock.name, qty: -qty, unit: it.primaryUom, amount: t.subtotal, ledger: db.tally.mapping.ledgers.sales }],
    ledgers: [
      { ledger: party, amount: -t.grandTotal, party: true, bills: [{ name: number, type: 'New Ref', amount: -t.grandTotal }] },
      ...taxLines(db, t, 1),
      ...(t.roundOff ? [{ ledger: db.tally.mapping.ledgers.roundOff, amount: t.roundOff, party: false, bills: [] }] : []),
    ],
  };
}

function build(db: Readonly<Database>, kind: TallyDirectKind, today: string): ParsedVoucher {
  const m = db.tally.mapping;
  const cash = db.settings.officeCashLedger;
  const firstBank = db.bankAccounts.find((b) => bankLedger(db, b));
  const stock = saleableStock(db);
  const needStock = () => {
    if (!stock) throw new DirectEntryUnavailable('There is no stock available to enter a voucher for.');
    return stock;
  };
  switch (kind) {
    case 'SALE': return saleVoucher(db, today, { stock: needStock() });
    case 'SALE_UNKNOWN_PARTY': return saleVoucher(db, today, { stock: needStock(), party: 'PARTY ENTERED ONLY IN TALLY' });
    case 'SALE_UNKNOWN_ITEM': return saleVoucher(db, today, { stock: needStock(), item: 'ITEM ENTERED ONLY IN TALLY' });
    case 'SALE_NO_STOCK': {
      const s = needStock();
      const all = db.batches.filter((b) => b.itemId === s.item.id && b.godownId === s.batch.godownId).reduce((sum, b) => sum + available(b), 0);
      return saleVoucher(db, today, { stock: s, qty: Math.ceil(all) + 1000 });
    }
    case 'RECEIPT': {
      const bill = db.bills.find((b) => b.pending > 0 && !db.customers.find((c) => c.id === b.customerId)?.sisterCompany);
      if (!bill) throw new DirectEntryUnavailable('No customer has an open bill to receive money against.');
      const c = db.customers.find((x) => x.id === bill.customerId)!;
      const ledger = customerLedger(c)!;
      const amount = round2(Math.min(bill.pending, 500));
      return { voucherType: m.voucherTypes.receipt, number: null, date: today, party: ledger, narration: 'Entered directly in Tally', stock: [], ledgers: [{ ledger, amount, party: true, bills: [{ name: bill.ref, type: 'Agst Ref', amount }] }, { ledger: cash, amount: -amount, party: true, bills: [] }] };
    }
    case 'SUPPLIER_PAYMENT': {
      const bill = db.purchaseBills.find((b) => b.pending > 0 && (b.status === 'MATCHED' || b.status === 'NOTED' || b.status === 'ACCEPTED' || b.status === 'OPENING') && !db.suppliers.find((s) => s.id === b.supplierId)?.sisterCompany);
      if (!bill) throw new DirectEntryUnavailable('No supplier has an open bill to pay.');
      const s = db.suppliers.find((x) => x.id === bill.supplierId)!;
      const ledger = supplierLedger(s)!;
      const amount = round2(Math.min(bill.pending, 500));
      const from = firstBank ? bankLedger(db, firstBank)! : cash;
      return { voucherType: m.voucherTypes.payment, number: null, date: today, party: ledger, narration: 'Entered directly in Tally', stock: [], ledgers: [{ ledger, amount: -amount, party: true, bills: [{ name: bill.supplierBillNo, type: 'Agst Ref', amount: -amount }] }, { ledger: from, amount, party: true, bills: [] }] };
    }
    case 'SUPPLIER_BILL': {
      const s = plainSupplier(db);
      const ledger = supplierLedger(s)!;
      const { item } = needStock();
      const rate = round2(Math.max(item.lastPurchaseRate, 1));
      const t = orderTotals([lineAmounts(2, rate, item.gstRate, false)]);
      const billNo = `TALLY-BILL-${db.tally.sim.nextMasterId}`;
      return {
        voucherType: m.voucherTypes.purchase, number: null, date: today, party: ledger, narration: 'Entered directly in Tally',
        stock: [{ item: stockItemAt(db, item, db.godowns.find((g) => !isWmGodown(g)))!, qty: 2, unit: item.primaryUom, amount: -t.subtotal, ledger: m.ledgers.purchaseLocal }],
        ledgers: [{ ledger, amount: t.grandTotal, party: true, bills: [{ name: billNo, type: 'New Ref', amount: t.grandTotal }] }, ...taxLines(db, t, -1), ...(t.roundOff ? [{ ledger: m.ledgers.roundOff, amount: -t.roundOff, party: false, bills: [] }] : [])],
      };
    }
    case 'CREDIT_NOTE': {
      const number = nextFree(db, 'CN', m.voucherTypes.creditNote, today);
      const order = [...db.orders].reverse().find((o) => o.invoiceNo && (o.status === 'DELIVERED' || o.status === 'COMPLETED_COUNTER') && !db.customers.find((c) => c.id === o.customerId)?.sisterCompany && o.items.some((l) => l.requestedQty >= 1));
      if (order) {
        const line = order.items.find((l) => l.requestedQty >= 1)!;
        const it = db.items.find((i) => i.id === line.itemId)!;
        const c = db.customers.find((x) => x.id === order.customerId)!;
        const ledger = customerLedger(c)!;
        const t = orderTotals([lineAmounts(1, line.unitPrice, line.gstRate, order.isInterState)]);
        return {
          voucherType: m.voucherTypes.creditNote, number, date: today, party: ledger, narration: 'Entered directly in Tally',
          stock: [{ item: stockItemAt(db, it, db.godowns.find((g) => g.id === line.godownId))!, qty: 1, unit: it.primaryUom, amount: -t.subtotal, ledger: m.ledgers.sales }],
          ledgers: [{ ledger, amount: t.grandTotal, party: true, bills: [{ name: order.invoiceNo!, type: 'Agst Ref', amount: t.grandTotal }] }, ...taxLines(db, t, -1), ...(t.roundOff ? [{ ledger: m.ledgers.roundOff, amount: -t.roundOff, party: false, bills: [] }] : [])],
        };
      }
      const c = plainCustomer(db);
      const { item, name } = needStock();
      const ledger = customerLedger(c)!;
      const t = orderTotals([lineAmounts(1, rateOf(db, item), item.gstRate, false)]);
      return {
        voucherType: m.voucherTypes.creditNote, number, date: today, party: ledger, narration: 'Entered directly in Tally',
        stock: [{ item: name, qty: 1, unit: item.primaryUom, amount: -t.subtotal, ledger: m.ledgers.sales }],
        ledgers: [{ ledger, amount: t.grandTotal, party: true, bills: [{ name: number, type: 'New Ref', amount: t.grandTotal }] }, ...taxLines(db, t, -1), ...(t.roundOff ? [{ ledger: m.ledgers.roundOff, amount: -t.roundOff, party: false, bills: [] }] : [])],
      };
    }
    case 'PETTY_CASH': {
      const head = db.expenseHeads.find((h) => h.active && headLedger(db, h));
      if (!head) throw new DirectEntryUnavailable('There is no expense head with a Tally ledger.');
      return { voucherType: m.voucherTypes.payment, number: null, date: today, party: cash, narration: 'Entered directly in Tally', stock: [], ledgers: [{ ledger: headLedger(db, head)!, amount: -150, party: false, bills: [] }, { ledger: cash, amount: 150, party: true, bills: [] }] };
    }
    case 'CASH_TO_MD':
      return { voucherType: m.voucherTypes.payment, number: null, date: today, party: cash, narration: 'Entered directly in Tally', stock: [], ledgers: [{ ledger: db.settings.mdCashLedger, amount: -500, party: false, bills: [] }, { ledger: cash, amount: 500, party: true, bills: [] }] };
    case 'CONTRA': {
      if (!firstBank) throw new DirectEntryUnavailable('There is no bank with a Tally ledger.');
      return { voucherType: m.voucherTypes.contra, number: null, date: today, party: cash, narration: 'Entered directly in Tally', stock: [], ledgers: [{ ledger: bankLedger(db, firstBank)!, amount: -1000, party: true, bills: [] }, { ledger: cash, amount: 1000, party: true, bills: [] }] };
    }
    case 'STOCK_JOURNAL': {
      const { item, name } = needStock();
      const value = round2(Math.max(item.lastPurchaseRate, 1));
      return { voucherType: m.voucherTypes.stockJournal, number: null, date: today, party: null, narration: 'Entered directly in Tally', ledgers: [], stock: [{ item: name, qty: -1, unit: item.primaryUom, amount: value, ledger: null }] };
    }
  }
}

/** Puts an entry made "by hand in Tally" into the simulated Tally. */
export function simEnterDirect(db: Database, kind: TallyDirectKind, now: Date = new Date()): SimVoucher {
  return newSimVoucher(db.tally.sim, build(db, kind, istDate(now)), 'DIRECT', null, null, now);
}
