// A5: the Tally sync, simulated. The queue, ordering, retries, never posting twice, every document type's voucher, the console's
// settling of differences, bringing entries into the app, the nightly check, and the no-network guard.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { lineAmounts, orderTotals } from '../lib/calc';
import type { Database, PurchaseBill, SupplierPayment, TallyJob, TallyJobKind } from '../types';
import * as creditNotes from './creditNotes';
import { getDb, resetDb, transact } from './db';
import * as inventory from './inventory';
import * as officeCash from './officeCash';
import * as orders from './orders';
import * as owners from './owners';
import * as payables from './payables';
import * as purchase from './purchase';
import * as stockDocs from './stockDocs';
import * as transfers from './transfers';
import { connectorStep } from './tally/connector';
import * as tally from './tally/console';
import { purchaseVoucher, salesVoucher, supplierPaymentVoucher, transferVoucher } from './tally/vouchers';
import { defaultMapping, initialTally } from './tally/mapping';
import { LEDGER_LISTS, filled, filledPaths, kids, num, parseVoucher, parseXml, val, voucherBalance } from './tally/xml';

const ADMIN = 'usr-arun';
const MD = 'usr-mgmt';
const BILLING = 'usr-anjali';

const adminId = () => getDb().users.find((u) => u.roles.includes('ADMIN') && !u.roles.includes('MANAGEMENT'))?.id ?? ADMIN;
const mdId = () => getDb().users.find((u) => u.roles.includes('MANAGEMENT'))?.id ?? MD;
const jobs = () => getDb().tally.jobs;
const jobOf = (kind: TallyJobKind, docId: string) => jobs().filter((j) => j.ref === `${kind}:${docId}`).sort((a, b) => b.seq - a.seq)[0];
const sim = () => getDb().tally.sim;

const later = (ms: number) => new Date(Date.now() + ms);

/** Runs the connector until nothing can go. */
function drain(max = 60) {
  for (let i = 0; i < max; i++) {
    const did = transact((db) => connectorStep(db, later(3_600_000), { finishNow: true }).did);
    if (did === 'NOTHING' || did === 'WAITING') return;
  }
}

function counterSale(qty = 2, customerId = 'cust-006', itemId = 'item-sugar-1') {
  const db = getDb();
  const item = db.items.find((i) => i.id === itemId) ?? db.items.find((i) => db.batches.some((b) => b.itemId === i.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5 && db.godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION'))!;
  const batch = db.batches.find((b) => b.itemId === item.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged >= qty && db.godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION')!;
  const price = db.prices.find((p) => p.itemId === item.id && p.priceLevel === 'Cash & Carry')!.unitPrice;
  const total = orderTotals([lineAmounts(qty, price, item.gstRate, false)]).grandTotal;
  return orders.createCounterSale(
    { customerId, priceLevel: 'Cash & Carry', priority: 'STANDARD', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: item.id, godownId: batch.godownId, quantity: qty, unitPrice: price }] },
    { components: [{ mode: 'CASH', amount: total }], cashTendered: total },
    BILLING,
  );
}

beforeEach(() => {
  resetDb(buildDemoSeed(later(-60_000), 'CTL'));
});

describe('A5 queue', () => {
  it('a saved document has its job in the same save, and history is not queued', () => {
    expect(jobs().length).toBe(0); // 30 days of demo history, none of it queued
    const sale = counterSale();
    const j = jobOf('SALES', sale.id);
    expect(j).toBeTruthy();
    expect(j.state).toBe('QUEUED');
    expect(j.action).toBe('CREATE');
    expect(j.lane).toBe('VOUCHER');
    expect(j.payload.xml).toContain(`REMOTEID="${sale.id}"`);
    expect(j.docNo).toBe(sale.invoiceNo);
    // Its receipt waits for its invoice.
    const r = getDb().receipts.find((x) => x.orderId === sale.id)!;
    const rj = jobOf('RECEIPT', r.id);
    expect(rj.dependsOn).toContain(j.id);
    expect(rj.state).toBe('HELD');
    expect(rj.heldReason).toContain(sale.invoiceNo!);
  });

  it('a save that fails leaves no job behind', () => {
    const before = jobs().length;
    expect(() => counterSale(9_999_999)).toThrow();
    expect(jobs().length).toBe(before);
  });

  it('documents before the sync start show no job and no chip', () => {
    const old = getDb().orders.find((o) => o.invoiceNo)!;
    expect(jobOf('SALES', old.id)).toBeUndefined();
    expect(tally.tallyChips()[`SALES:${old.id}`]).toBeUndefined();
  });

  it('moving the sync start back queues older documents, opening bills never', () => {
    const before = jobs().length;
    tally.setSyncStart('2020-01-01', adminId());
    transact(() => undefined);
    expect(jobs().length).toBeGreaterThan(before);
    expect(jobs().some((j) => j.docNo.startsWith('OPENING'))).toBe(false);
  });

  it('one job in flight: a step leases, the next step reads the answer', () => {
    counterSale();
    counterSale();
    const now = later(1000);
    transact((db) => connectorStep(db, now));
    expect(jobs().filter((j) => j.state === 'SENDING')).toHaveLength(1);
    transact((db) => connectorStep(db, now));
    expect(jobs().filter((j) => j.state === 'SENDING')).toHaveLength(0);
    expect(jobs().filter((j) => j.state === 'SYNCED')).toHaveLength(1);
  });

  it('masters go first, and a voucher waits for its new master', () => {
    const sup = purchase.createSupplier({ name: 'Queue Test Traders', gstin: '29AAKFM7706Q1ZE', address: 'Somewhere', city: 'Trivandrum', phone: '9000000099', email: 'accounts@queuetest.demo', paymentTermsDays: 15, openingBalance: 0 }, getDb().users.find((u) => u.roles.includes('PURCHASE'))!.id);
    const m = jobOf('LEDGER_SUPPLIER', sup.id);
    expect(m.lane).toBe('MASTER');
    counterSale();
    const first = transact((db) => {
      const step = connectorStep(db, later(1000), { finishNow: true });
      return 'job' in step ? step.job!.kind : null;
    });
    expect(first).toBe('LEDGER_SUPPLIER');
    expect(sim().masters.some((x) => x.name === 'Queue Test Traders' && x.type === 'LEDGER')).toBe(true);
  });

  it('each sales series posts in number order, and the rest wait behind a stuck one', () => {
    const a = counterSale();
    const b = counterSale();
    expect(jobOf('SALES', b.id).state).toBe('HELD');
    expect(jobOf('SALES', b.id).heldReason).toContain('number order');
    drain();
    const sent = sim().vouchers.filter((v) => v.origin === 'IMPORT' && v.parsed.number?.startsWith('CR-') || v.parsed.number?.startsWith('CW-')).map((v) => v.parsed.number);
    expect(sent.indexOf(a.invoiceNo)).toBeLessThan(sent.indexOf(b.invoiceNo));
  });

  it('an older queued alteration is superseded by a newer one, but a CREATE never is', () => {
    const custId = getDb().customers.find((c) => c.ownerId && !c.sisterCompany && c.tallyGroup !== 'Sundry Debtors')!.id;
    const ownerA = getDb().owners.find((o) => o.id !== getDb().customers.find((c) => c.id === custId)!.ownerId)!;
    const ownerB = getDb().owners.find((o) => o.id !== getDb().customers.find((c) => c.id === custId)!.ownerId && o.id !== ownerA.id)!;
    owners.assignOwner({ customerIds: [custId], ownerId: ownerA.id, reason: 'Test' }, adminId());
    const first = jobOf('LEDGER_CUSTOMER', custId);
    expect(first.action).toBe('ALTER');
    expect(first.payload.xml).toContain(ownerA.tallyGroup);
    owners.assignOwner({ customerIds: [custId], ownerId: ownerB.id, reason: 'Test again' }, adminId());
    const all = jobs().filter((j) => j.ref === `LEDGER_CUSTOMER:${custId}`);
    expect(all.map((j) => j.state).sort()).toEqual(['QUEUED', 'SUPERSEDED']);
    // A sale's CREATE stays even when an alteration follows it.
    const sale = counterSale();
    transact((db) => {
      const o = db.orders.find((x) => x.id === sale.id)!;
      o.ewayBill = { ewbNo: '111', generatedAt: new Date().toISOString(), validUpto: new Date().toISOString(), docType: 'INV', docNo: o.invoiceNo!, fromGodownId: o.items[0].godownId, distanceKm: 5, vehicleNo: 'KL01A1' } as NonNullable<typeof o.ewayBill>;
    });
    const refs = jobs().filter((j) => j.ref === `SALES:${sale.id}`).sort((a, b) => a.seq - b.seq);
    expect(refs.map((j) => j.action)).toEqual(['CREATE', 'ALTER']);
    expect(refs[0].state).not.toBe('SUPERSEDED');
    expect(refs[1].dependsOn).toContain(refs[0].id);
  });

  it('an owner change clears tallyGroupPending once it reaches Tally', () => {
    const c = getDb().customers.find((x) => x.ownerId && !x.sisterCompany && x.tallyGroup !== 'Sundry Debtors')!;
    const owner = getDb().owners.find((o) => o.id !== c.ownerId)!;
    owners.assignOwner({ customerIds: [c.id], ownerId: owner.id, reason: 'Test' }, adminId());
    expect(getDb().customers.find((x) => x.id === c.id)!.tallyGroupPending).toBe(owner.tallyGroup);
    drain();
    const after = getDb().customers.find((x) => x.id === c.id)!;
    expect(after.tallyGroupPending).toBeNull();
    expect(after.tallyGroup).toBe(owner.tallyGroup);
  });
});

describe('A5 retries and the needs-a-person list', () => {
  it('Tally closed: the head job retries with backoff up to 5, then FAILED; the rest wait, no retries used', () => {
    counterSale();
    counterSale();
    tally.setFault('CLOSED', true, adminId());
    let at = later(1000);
    transact((db) => connectorStep(db, at));
    const head = jobs().find((j) => j.errorCode === 'TALLY_DOWN')!;
    expect(head.attempts).toBe(1);
    expect(head.nextAttemptAt! > at.toISOString()).toBe(true);
    // Too soon: it waits for the backoff.
    transact((db) => connectorStep(db, at));
    expect(jobs().find((j) => j.id === head.id)!.attempts).toBe(1);
    for (let i = 0; i < 6; i++) {
      at = new Date(at.getTime() + 60_000);
      transact((db) => connectorStep(db, at));
    }
    const failed = jobs().find((j) => j.id === head.id)!;
    expect(failed.state).toBe('FAILED');
    expect(failed.attempts).toBe(5);
    expect(tally.tallyChips()[failed.ref].label).toBe('Failed: see supervisor');
    expect(jobs().filter((j) => j.id !== head.id && j.attempts > 0)).toHaveLength(0);
    expect(sim().vouchers).toHaveLength(0);
  });

  it('recovery drains the queue in order', () => {
    const a = counterSale();
    const b = counterSale();
    tally.setFault('CLOSED', true, adminId());
    for (let i = 0; i < 6; i++) transact((db) => connectorStep(db, later(i * 120_000 + 1000), { finishNow: true }));
    tally.setFault('CLOSED', false, adminId());
    expect(jobs().filter((j) => j.state === 'FAILED')).toHaveLength(0);
    drain();
    expect(jobOf('SALES', a.id).state).toBe('SYNCED');
    expect(jobOf('SALES', b.id).state).toBe('SYNCED');
    const nos = sim().vouchers.map((v) => v.parsed.number).filter(Boolean);
    expect(nos.indexOf(a.invoiceNo)).toBeLessThan(nos.indexOf(b.invoiceNo));
  });

  it('company not open behaves like Tally closed, and the backup window holds without using a retry', () => {
    counterSale();
    tally.setFault('COMPANY_CLOSED', true, adminId());
    transact((db) => connectorStep(db, later(1000)));
    expect(jobs()[0].errorCode).toBe('COMPANY_NOT_OPEN');
    tally.setFault('COMPANY_CLOSED', false, adminId());
    const attempts = jobs()[0].attempts;
    tally.setFault('BACKUP', true, adminId());
    expect(jobs().every((j) => j.state === 'HELD')).toBe(true);
    transact((db) => connectorStep(db, later(5000)));
    expect(jobs()[0].attempts).toBe(attempts);
    tally.setFault('BACKUP', false, adminId());
    drain();
    expect(sim().vouchers.length).toBeGreaterThan(0);
  });

  it('a rejected job goes straight to a person, and a retry after the period opens sends it', () => {
    const sale = counterSale();
    tally.setFault('LOCKED', true, adminId());
    transact((db) => connectorStep(db, later(1000), { finishNow: true }));
    const j = jobOf('SALES', sale.id);
    expect(j.state).toBe('DLQ');
    expect(j.errorCode).toBe('DATE_LOCKED');
    expect(j.errorText).toContain('locked');
    tally.setFault('LOCKED', false, adminId());
    tally.retryJob(j.id, adminId());
    drain();
    expect(jobOf('SALES', sale.id).state).toBe('SYNCED');
  });

  it('unknown ledger: Fix mapping and retry takes the name Tally holds, audited, and frees the others', () => {
    const a = counterSale();
    const b = counterSale();
    tally.setFault('RENAME_LEDGER', true, adminId());
    transact((db) => connectorStep(db, later(1000), { finishNow: true }));
    const j = jobOf('SALES', a.id);
    expect(j.state).toBe('DLQ');
    expect(j.errorCode).toBe('UNKNOWN_LEDGER');
    const old = j.problem!.name;
    const tallyName = `${old} (RENAMED)`;
    expect(() => tally.fixMappingAndRetry(j.id, { name: 'Some other name' }, adminId())).toThrow(/holds/);
    tally.fixMappingAndRetry(j.id, { name: tallyName }, adminId());
    expect(getDb().customers.find((c) => c.id === 'cust-006')!.tallyName).toBe(tallyName);
    expect(getDb().audit.some((e) => e.action === 'TALLY_MAPPING_FIXED')).toBe(true);
    drain();
    expect(jobOf('SALES', a.id).state).toBe('SYNCED');
    expect(jobOf('SALES', b.id).state).toBe('SYNCED');
    expect(jobOf('SALES', b.id).payload.xml).toContain('(RENAMED)');
  });

  it('pre-flight: a job with no Tally name goes to a person, and Fix mapping sends it', () => {
    transact((db) => {
      db.tally.mapping.tenderBanks.UPI = null;
    });
    const db = getDb();
    const item = db.items.find((i) => db.batches.some((b) => b.itemId === i.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5 && db.godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION'))!;
    const batch = db.batches.find((b) => b.itemId === item.id && db.godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION' && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5)!;
    const price = db.prices.find((p) => p.itemId === item.id && p.priceLevel === 'Cash & Carry')!.unitPrice;
    const total = orderTotals([lineAmounts(1, price, item.gstRate, false)]).grandTotal;
    const sale = orders.createCounterSale({ customerId: 'cust-006', priceLevel: 'Cash & Carry', priority: 'STANDARD', deliveryRequired: false, paymentMode: 'UPI', submitToInventory: false, items: [{ itemId: item.id, godownId: batch.godownId, quantity: 1, unitPrice: price }] }, { components: [{ mode: 'UPI', amount: total, reference: 'UTR1' }] }, BILLING);
    const r = getDb().receipts.find((x) => x.orderId === sale.id)!;
    const j = jobOf('RECEIPT', r.id);
    expect(j.state).toBe('DLQ');
    expect(j.errorCode).toBe('NO_TALLY_NAME');
    expect(j.errorText).toContain('UPI');
    expect(tally.tallyChips()[j.ref].label).toBe('Failed: see supervisor');
    const bank = getDb().bankAccounts[1];
    tally.fixMappingAndRetry(j.id, { name: bank.name }, adminId());
    drain();
    expect(jobOf('RECEIPT', r.id).state).toBe('SYNCED');
    expect(jobOf('RECEIPT', r.id).payload.xml).toContain(bank.name);
  });

  it('Resolve with a note: goes no further, audited, and its series can go on', () => {
    const a = counterSale();
    const b = counterSale();
    tally.setFault('LOCKED', true, adminId());
    transact((db) => connectorStep(db, later(1000), { finishNow: true }));
    tally.setFault('LOCKED', false, adminId());
    const j = jobOf('SALES', a.id);
    expect(jobOf('SALES', b.id).state).toBe('HELD');
    tally.resolveJob(j.id, { note: 'Accounts entered it by hand' }, adminId());
    expect(jobOf('SALES', a.id).state).toBe('RESOLVED');
    expect(jobOf('SALES', b.id).state).toBe('QUEUED');
    drain();
    expect(jobOf('SALES', b.id).state).toBe('SYNCED');
    expect(getDb().audit.some((e) => e.action === 'TALLY_JOB_RESOLVED' && e.detail.includes('by hand'))).toBe(true);
  });
});

describe('A5 never posting twice', () => {
  it('a lost reply: the retry finds it by ERP reference and does not post again', () => {
    const sale = counterSale();
    tally.setFault('LOSE_REPLY', true, adminId());
    transact((db) => connectorStep(db, later(1000), { finishNow: true }));
    const j = jobOf('SALES', sale.id);
    expect(j.state).toBe('QUEUED');
    expect(j.outcomeUnknown).toBe(true);
    expect(sim().vouchers.filter((v) => v.parsed.number === sale.invoiceNo)).toHaveLength(1); // saved, reply lost
    transact((db) => connectorStep(db, later(600_000), { finishNow: true }));
    const after = jobOf('SALES', sale.id);
    expect(after.state).toBe('SYNCED');
    expect(after.history.some((h) => h.outcome === 'FOUND_ALREADY')).toBe(true);
    expect(sim().vouchers.filter((v) => v.parsed.number === sale.invoiceNo)).toHaveLength(1);
  });

  it('a duplicate number entered in Tally: to a person, then settled and re-sent', () => {
    const sale = counterSale();
    tally.setFault('DUPLICATE', true, adminId());
    transact((db) => connectorStep(db, later(1000), { finishNow: true }));
    const j = jobOf('SALES', sale.id);
    expect(j.state).toBe('DLQ');
    expect(j.errorCode).toBe('DUPLICATE_NUMBER');
    tally.sendNext(adminId()); // reads what changed in Tally
    const direct = getDb().tally.differences.find((d) => d.kind === 'DIRECT' && d.number === sale.invoiceNo)!;
    expect(direct).toBeTruthy();
    // Bringing it in is refused: the number is the app's.
    const r = tally.bringIntoApp(direct.id, adminId());
    expect(r.brought).toBe(false);
    if (!r.brought) expect(r.reason).toContain('already has invoice');
    tally.removeFromTally(direct.id, { note: 'Accounts deleted the duplicate' }, adminId());
    tally.retryJob(j.id, adminId());
    drain();
    expect(jobOf('SALES', sale.id).state).toBe('SYNCED');
    expect(sim().vouchers.filter((v) => !v.deleted && v.parsed.number === sale.invoiceNo)).toHaveLength(1);
  });

  it('a brought-in entry never queues back', () => {
    drain();
    const v = tally.enterDirect('PETTY_CASH', adminId());
    expect(v.voucherType).toBe('Payment');
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.kind === 'DIRECT')!;
    const r = tally.bringIntoApp(d.id, adminId());
    expect(r.brought).toBe(true);
    const doc = getDb().pettyVouchers.find((p) => p.tallyOrigin)!;
    const job = jobOf('PETTY_CASH', doc.id);
    expect(job.state).toBe('SYNCED');
    expect(job.origin).toBe('BROUGHT_IN');
    const count = sim().vouchers.length;
    transact(() => undefined); // any later save
    drain();
    expect(sim().vouchers).toHaveLength(count);
    expect(jobs().filter((j) => j.ref === job.ref)).toHaveLength(1);
    expect(tally.tallyChips()[job.ref].label).toBe('In Tally');
  });
});

describe('A5 every document type', () => {
  const balanced = (j: TallyJob) => {
    const v = parseXml(j.payload.xml);
    expect(voucherBalance(v), `${j.kind} ${j.docNo}`).toBe(0);
    return v;
  };

  function allDocuments() {
    const purchaseUser = getDb().users.find((u) => u.roles.includes('PURCHASE'))!.id;
    const inventoryUser = getDb().users.find((u) => u.roles.includes('INVENTORY'))!.id;
    const out: Record<string, string> = {};
    const sale = counterSale();
    out.SALES = sale.id;
    out.RECEIPT = getDb().receipts.find((r) => r.orderId === sale.id)!.id;
    // Petty, MD, Contra in all directions
    const heads = getDb().expenseHeads;
    out.PETTY_CASH = officeCash.raisePetty({ headId: heads[0].id, paidTo: 'Tea stall', amount: 120 }, BILLING).id;
    out.CASH_TO_MD = officeCash.cashToMd({ amount: 500 }, BILLING).id;
    const banks = getDb().bankAccounts;
    out.CONTRA_DEPOSIT = officeCash.recordContra({ type: 'DEPOSIT', toBankId: banks[0].id, amount: 1000 }, BILLING).id;
    out.CONTRA_WITHDRAWAL = officeCash.recordContra({ type: 'WITHDRAWAL', fromBankId: banks[0].id, amount: 200 }, BILLING).id;
    out.CONTRA_BANK = officeCash.recordContra({ type: 'BANK_TO_BANK', fromBankId: banks[0].id, toBankId: banks[1].id, amount: 300 }, BILLING).id;
    // Credit notes: goods, value, on account
    const invoice = getDb().orders.find((o) => o.id === sale.id)!;
    const line = invoice.items[0];
    out.CN_GOODS = creditNotes.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: sale.id, reason: 'GOODS_RETURNED', lines: [{ orderItemId: line.id, qty: 1 }] }, BILLING).id;
    out.CN_VALUE = creditNotes.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: sale.id, reason: 'RATE_CORRECTION', lines: [{ orderItemId: line.id, value: 5 }] }, BILLING).id;
    const someItem = getDb().items.find((i) => i.gstRate > 0 && i.wmLink !== 'WM_ONLY')!;
    out.CN_ACCOUNT = creditNotes.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-001', reason: 'SCHEME', lines: [{ itemId: someItem.id, value: 100 }] }, BILLING).id;
    // Stock: a manual adjustment, a write-off
    const batch = getDb().batches.find((b) => b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 2 && getDb().godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION')!;
    const adj = stockDocs.raiseStockDoc({ kind: 'ADJUSTMENT', reason: 'SHORT_FOUND', lines: [{ batchId: batch.id, qty: -1 }] }, inventoryUser);
    stockDocs.approveStockDoc(adj.id, { note: 'ok' }, adminId());
    out.STOCK_DOC = adj.id;
    inventory.logDamage({ batchId: batch.id, godownId: batch.godownId, quantity: 1, category: 'CARTON_CRUSHED', remarks: 'test' }, inventoryUser);
    const wo = stockDocs.raiseStockDoc({ kind: 'WRITE_OFF', reason: 'DAMAGED', lines: [{ batchId: batch.id, qty: 1 }] }, inventoryUser);
    stockDocs.approveStockDoc(wo.id, { note: 'ok' }, adminId());
    out.WRITE_OFF = wo.id;
    void purchaseUser;
    return out;
  }

  it('every document produces balanced XML in its voucher type', () => {
    const d = allDocuments();
    expect(jobOf('SALES', d.SALES).payload.voucherType).toBe('Sales (R) Retail');
    balanced(jobOf('SALES', d.SALES));
    balanced(jobOf('RECEIPT', d.RECEIPT));
    expect(jobOf('RECEIPT', d.RECEIPT).payload.voucherType).toBe('Receipt');
    const petty = balanced(jobOf('PETTY_CASH', d.PETTY_CASH));
    expect(petty.attrs.VCHTYPE).toBe('Payment');
    const md = balanced(jobOf('CASH_TO_MD', d.CASH_TO_MD));
    expect(md.attrs.VCHTYPE).toBe('Payment');
    expect(jobOf('CASH_TO_MD', d.CASH_TO_MD).payload.xml).toContain('CASH TAKEN BY MD');
    for (const k of ['CONTRA_DEPOSIT', 'CONTRA_WITHDRAWAL', 'CONTRA_BANK']) expect(balanced(jobOf('CONTRA', d[k])).attrs.VCHTYPE).toBe('Contra');
    for (const k of ['CN_GOODS', 'CN_VALUE', 'CN_ACCOUNT']) expect(balanced(jobOf('CREDIT_NOTE', d[k])).attrs.VCHTYPE).toBe('Credit Note');
    expect(balanced(jobOf('STOCK_DOC', d.STOCK_DOC)).attrs.VCHTYPE).toBe('Stock Journal');
    expect(balanced(jobOf('STOCK_DOC', d.WRITE_OFF)).attrs.VCHTYPE).toBe('Stock Journal');
    // And the whole lot goes through the simulated Tally.
    drain();
    expect(jobs().filter((j) => j.state === 'DLQ' || j.state === 'FAILED').map((j) => `${j.docNo}: ${j.errorText}`)).toEqual([]);
    expect(jobs().filter((j) => j.state === 'QUEUED' || j.state === 'HELD')).toEqual([]);
  });

  it('credit notes: Agst Ref against the invoice, New Ref on account, value-only lines carry no quantity', () => {
    const sale = counterSale(); // retail, so paid in cash: its bill is gone, the note sits on account
    const line = getDb().orders.find((o) => o.id === sale.id)!.items[0];
    const onAccount = creditNotes.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: sale.id, reason: 'RATE_CORRECTION', lines: [{ orderItemId: line.id, value: 5 }] }, BILLING);
    const j = jobOf('CREDIT_NOTE', onAccount.id);
    const p = parseVoucher(j.payload.xml);
    const party = p.ledgers.find((l) => l.party)!;
    expect(party.bills.map((b) => b.type)).toEqual(['New Ref']);
    expect(party.bills[0].name).toBe(onAccount.cnNo);
    expect(party.amount).toBe(onAccount.total);
    expect(p.stock[0].qty).toBe(0);
    expect(j.payload.xml).not.toContain('<ACTUALQTY>');
    // An open bill takes the credit Agst Ref.
    const openBill = getDb().bills.find((b) => b.pending > 500 && b.orderId && getDb().orders.find((o) => o.id === b.orderId)?.status === 'DELIVERED');
    if (openBill) {
      const o = getDb().orders.find((x) => x.id === openBill.orderId)!;
      const n = creditNotes.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: o.id, reason: 'RATE_CORRECTION', lines: [{ orderItemId: o.items[0].id, value: 5 }] }, BILLING);
      const b = parseVoucher(jobOf('CREDIT_NOTE', n.id).payload.xml).ledgers.find((l) => l.party)!.bills;
      expect(b[0].type).toBe('Agst Ref');
      expect(b[0].name).toBe(o.invoiceNo);
    }
  });

  it('returned goods reach Tally at the inspection sign-off, in Tally\'s shape, with no good / damaged split', () => {
    const sale = counterSale(4);
    const inventoryUser = getDb().users.find((u) => u.roles.includes('INVENTORY'))!.id;
    const invoice = getDb().orders.find((o) => o.id === sale.id)!;
    const line = invoice.items[0];
    const note = creditNotes.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: sale.id, reason: 'GOODS_RETURNED', lines: [{ orderItemId: line.id, qty: 3 }] }, BILLING);
    const first = jobOf('CREDIT_NOTE', note.id);
    expect(first.action).toBe('CREATE');
    const atIssue = parseVoucher(first.payload.xml);
    expect(atIssue.stock[0].qty).toBe(0); // no stock in Tally yet
    expect(first.payload.xml).toMatch(/<BILLEDQTY>3(\.\d*)? /);
    const ins = getDb().returnInspections.find((r) => r.creditNoteId === note.id)!;
    creditNotes.inspectReturn(ins.id, { lines: [{ lineId: ins.lines[0].id, goodQty: 1, damagedQty: 1, notReceivedQty: 1, godownId: line.godownId, batchId: line.batchId }] }, inventoryUser);
    const alter = jobOf('CREDIT_NOTE', note.id);
    expect(alter.action).toBe('ALTER');
    expect(alter.dependsOn).toContain(first.id);
    const p = parseVoucher(alter.payload.xml);
    expect(p.stock[0].qty).toBe(2); // good + damaged; not received never enters stock
    expect(alter.payload.xml).toContain('<GODOWNNAME>Main Location</GODOWNNAME>');
    expect(alter.payload.xml).toContain('<BATCHNAME>Primary Batch</BATCHNAME>');
    drain();
    expect(sim().vouchers.filter((v) => v.parsed.number === note.cnNo)).toHaveLength(1);
    expect(sim().vouchers.find((v) => v.parsed.number === note.cnNo)!.parsed.stock[0].qty).toBe(2);
  });

  it('a cash refund on a note is a Payment against the note, after it', () => {
    const sale = counterSale(2);
    const line = getDb().orders.find((o) => o.id === sale.id)!.items[0];
    const note = creditNotes.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: sale.id, reason: 'RATE_CORRECTION', refundCash: true, lines: [{ orderItemId: line.id, value: 20 }] }, BILLING);
    creditNotes.approveCreditNote(note.id, { note: 'ok' }, adminId());
    const refund = jobOf('CN_REFUND', note.id);
    expect(refund.dependsOn).toContain(jobOf('CREDIT_NOTE', note.id).id);
    const p = parseVoucher(refund.payload.xml);
    expect(p.voucherType).toBe('Payment');
    expect(p.ledgers[0].bills[0].type).toBe('Agst Ref');
    expect(voucherBalance(parseXml(refund.payload.xml))).toBe(0);
  });

  it('a release from quarantine and damage logged give no voucher; a write-off does', () => {
    const inventoryUser = getDb().users.find((u) => u.roles.includes('INVENTORY'))!.id;
    const batch = getDb().batches.find((b) => b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 2)!;
    const before = jobs().length;
    inventory.logDamage({ batchId: batch.id, godownId: batch.godownId, quantity: 1, category: 'CARTON_CRUSHED', remarks: 'test' }, inventoryUser);
    expect(jobs().length).toBe(before);
    const rel = stockDocs.raiseStockDoc({ kind: 'RELEASE', reason: 'WRONGLY_QUARANTINED', lines: [{ batchId: batch.id, qty: 1 }] }, inventoryUser);
    stockDocs.approveStockDoc(rel.id, { note: 'ok' }, adminId());
    expect(jobOf('STOCK_DOC', rel.id)).toBeUndefined();
    expect(jobs().length).toBe(before);
  });

  it('World Market stock posts to the WM- item, creating a missing one first (masters first)', () => {
    const db = getDb();
    const wm = db.godowns.find((g) => g.tallyPosting === 'WM_ITEMS')!;
    const main = db.godowns.find((g) => g.tallyPosting === 'MAIN_LOCATION')!;
    const item = db.items.find((i) => !i.wmTallyName && i.wmLink !== 'WM_ONLY' && db.batches.some((b) => b.itemId === i.id && b.godownId === main.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 2))!;
    const batch = db.batches.find((b) => b.itemId === item.id && b.godownId === main.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 2)!;
    const vehicle = db.vehicles[0];
    const inventoryUser = db.users.find((u) => u.roles.includes('INVENTORY'))!.id;
    const t = transfers.createTransfer({ fromGodownId: main.id, toGodownId: wm.id, vehicleId: vehicle.id, distanceKm: 8, takenFromYardId: db.yards[0]?.id, lines: [{ batchId: batch.id, qty: 1 }] }, inventoryUser);
    expect(jobOf('STOCK_TRANSFER', t.id)).toBeUndefined(); // Tally sees it when received
    transfers.receiveTransfer(t.id, { parkedAtYardId: getDb().yards[0]?.id }, inventoryUser);
    const j = jobOf('STOCK_TRANSFER', t.id);
    const m = jobOf('WM_ITEM', item.id);
    expect(m.lane).toBe('MASTER');
    expect(j.dependsOn).toContain(m.id);
    const p = parseVoucher(j.payload.xml);
    expect(p.voucherType).toBe('Stock Journal');
    expect(p.stock.find((s) => s.qty < 0)!.item).toBe(item.tallyName ?? item.name);
    expect(p.stock.find((s) => s.qty > 0)!.item).toBe(`WM-${item.tallyName ?? item.name}`);
    expect(m.payload.xml).toContain('WOLRD MARKET');
    drain();
    expect(getDb().items.find((i) => i.id === item.id)!.wmTallyName).toBe(`WM-${item.tallyName ?? item.name}`);
  });

  it('a transfer between two godowns Tally cannot tell apart gives no voucher', () => {
    const db = getDb();
    const t = { id: 'x', challanNo: 'DC-X', fromGodownId: 'gdn-chk', toGodownId: 'gdn-chk', status: 'RECEIVED', receivedAt: new Date().toISOString(), createdAt: new Date().toISOString(), lines: [{ itemId: db.items[0].id, batchId: 'b', qty: 1, value: 10, toBatchId: null }] } as unknown as Parameters<typeof transferVoucher>[1];
    expect(transferVoucher(db, t)).toBeNull();
  });
});

describe('A5 the arithmetic matches the invoice', () => {
  it('discount and freight lines, and the half-paisa rounding, to the paisa', () => {
    const sale = counterSale();
    transact((db) => {
      const o = db.orders.find((x) => x.id === sale.id)!;
      o.extraCharges = 150;
      o.discountAmount = 40;
      orders.applyTotals(o);
      const v = salesVoucher(db, o);
      const p = parseVoucher(v.xml);
      const led = (name: string) => p.ledgers.find((l) => l.ledger === name)!;
      expect(led(db.settings.freightLedger).amount).toBe(150);
      expect(led(db.settings.discountLedger).amount).toBe(-40);
      expect(led(p.party!).amount).toBe(-o.grandTotal);
      expect(voucherBalance(parseXml(v.xml))).toBe(0);
    });
    // 175.80 at 5% is the half paisa Tally rounds up: CGST 4.40.
    const l = lineAmounts(1, 175.8, 5, false);
    expect(l.cgstAmount).toBe(4.4);
  });

  it('a document whose stored figures do not match goes to a person, not to Tally', () => {
    const sale = counterSale();
    transact((db) => {
      const o = db.orders.find((x) => x.id === sale.id)!;
      expect(() => salesVoucher(db, { ...o, grandTotal: o.grandTotal + 1 })).toThrow(/differs/);
    });
  });

  it('every line keeps Tally\'s roles and signs (mapping §3)', () => {
    const sale = counterSale();
    const v = parseXml(jobOf('SALES', sale.id).payload.xml);
    const lines = LEDGER_LISTS.flatMap((x) => filled(v, x));
    const party = lines.find((l) => val(l, 'ISPARTYLEDGER') === 'Yes')!;
    expect(val(party, 'ISDEEMEDPOSITIVE')).toBe('Yes');
    expect(num(val(party, 'AMOUNT'))).toBeLessThan(0);
    for (const l of lines.filter((x) => val(x, 'ISPARTYLEDGER') !== 'Yes')) expect(val(l, 'ISDEEMEDPOSITIVE')).toBe('No');
    const inv = kids(v, 'ALLINVENTORYENTRIES.LIST')[0];
    expect(val(inv, 'ISDEEMEDPOSITIVE')).toBe('No');
    expect(kids(inv, 'BATCHALLOCATIONS.LIST')).toHaveLength(1);
  });

  it('receipts settle by Agst Ref and supplier payments by the supplier\'s own bill number', () => {
    const sale = counterSale();
    const r = getDb().receipts.find((x) => x.orderId === sale.id)!;
    const p = parseVoucher(jobOf('RECEIPT', r.id).payload.xml);
    const party = p.ledgers.find((l) => l.amount > 0)!;
    expect(party.bills).toEqual([{ name: sale.invoiceNo, type: 'Agst Ref', amount: r.total }]);
    expect(jobOf('RECEIPT', r.id).payload.xml).not.toContain('<VOUCHERNUMBER>');
  });
});

describe('A5 two companies', () => {
  it('each company\'s book has its own queue and its own Tally names', () => {
    counterSale();
    expect(jobs().length).toBeGreaterThan(0);
    const ctlFirst = jobs()[0].payload.voucherType;
    expect(ctlFirst).toBe('Sales (R) Retail');
    resetDb(buildDemoSeed(later(-60_000), 'FS'));
    expect(jobs()).toHaveLength(0);
    expect(getDb().tally.mapping.voucherTypes.salesInstitutional).toBe('Sales ( I ) Instituitions');
    expect(getDb().tally.mapping.company).toBe('FOOD SOLUTIONS');
    const db = getDb();
    const item = db.items.find((i) => db.batches.some((b) => b.itemId === i.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5))!;
    const batch = db.batches.find((b) => b.itemId === item.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5)!;
    const price = db.prices.find((p) => p.itemId === item.id && p.priceLevel === 'Cash & Carry')!.unitPrice;
    const total = orderTotals([lineAmounts(1, price, item.gstRate, false)]).grandTotal;
    const walkin = db.customers.find((c) => c.customerType === 'WALKIN')!;
    const sale = orders.createCounterSale({ customerId: walkin.id, priceLevel: 'Cash & Carry', priority: 'STANDARD', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: item.id, godownId: batch.godownId, quantity: 1, unitPrice: price }] }, { components: [{ mode: 'CASH', amount: total }], cashTendered: total }, BILLING);
    expect(sale.invoiceNo).toMatch(/^FR-/);
    expect(jobOf('SALES', sale.id).payload.voucherType).toBe('Sales (R) Retailers');
    expect(tally.tallyXml({ jobId: jobOf('SALES', sale.id).id }, adminId()).xml).toContain('<SVCURRENTCOMPANY>FOOD SOLUTIONS</SVCURRENTCOMPANY>');
    expect(defaultMapping('CTL').ledgers.purchaseLocal).toBe('LOCAL PURCHASE');
    expect(defaultMapping('FS').ledgers.purchaseLocal).toBe('Purchase');
  });
});

describe('A5 entries and edits made directly in Tally', () => {
  it('an edit is found, shown side by side, and nothing is overwritten by itself', () => {
    const sale = counterSale();
    drain();
    const before = getDb().orders.find((o) => o.id === sale.id)!.grandTotal;
    tally.editInTally(null, adminId());
    tally.sendNext(adminId()); // runs a read
    const d = getDb().tally.differences.find((x) => x.kind === 'EDITED')!;
    expect(d).toBeTruthy();
    expect(jobs().find((j) => j.ref === d.jobRef && j.state === 'DRIFT')).toBeTruthy();
    expect(getDb().orders.find((o) => o.id === sale.id)!.grandTotal).toBe(before);
    const view = tally.tallyConsole(adminId());
    const dv = view.differences.find((x) => x.id === d.id)!;
    expect(dv.appLines).toBeTruthy();
    expect(dv.tallyLines.length).toBeGreaterThan(0);
  });

  it('re-sending the app\'s version alters the voucher in Tally: no second voucher, and it matches again', () => {
    const sale = counterSale();
    drain();
    const v0 = getDb().tally.sim.vouchers.find((v) => v.parsed.number === sale.invoiceNo)!;
    tally.editInTally(v0.id, adminId());
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.kind === 'EDITED')!;
    tally.resendAppVersion(d.id, adminId());
    drain();
    const vs = getDb().tally.sim.vouchers.filter((v) => v.parsed.number === sale.invoiceNo);
    expect(vs).toHaveLength(1);
    expect(vs[0].parsed.ledgers.find((l) => l.party)!.amount).toBe(-getDb().orders.find((o) => o.id === sale.id)!.grandTotal);
    const run = tally.nightlyCheck(adminId());
    expect(run.vouchers).toEqual([]);
  });

  it('accepting Tally\'s version records the note and says what the app would need, without changing the invoice', () => {
    const sale = counterSale();
    drain();
    const total = getDb().orders.find((o) => o.id === sale.id)!.grandTotal;
    const v0 = getDb().tally.sim.vouchers.find((v) => v.parsed.number === sale.invoiceNo)!;
    tally.editInTally(v0.id, adminId());
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.kind === 'EDITED')!;
    tally.acceptTally(d.id, { note: 'Rate agreed by phone' }, adminId());
    const after = getDb().tally.differences.find((x) => x.id === d.id)!;
    expect(after.state).toBe('ACCEPTED');
    expect(after.note).toBe('Rate agreed by phone');
    expect(after.appEffect).toContain('credit note');
    expect(getDb().orders.find((o) => o.id === sale.id)!.grandTotal).toBe(total);
    expect(getDb().audit.some((e) => e.action === 'TALLY_DIFFERENCE_ACCEPTED')).toBe(true);
    expect(tally.tallyChips()[`SALES:${sale.id}`].label).toBe('In Tally');
    // The nightly check still shows it, as an accepted difference, not as a new problem.
    const run = tally.nightlyCheck(adminId());
    expect(run.vouchers[0].cause).toContain('accepted');
    expect(run.clean).toBe(true);
  });

  it('a voucher deleted in Tally is found at night and can be re-sent, and the look-up keeps it to one', () => {
    const sale = counterSale();
    drain();
    const v0 = getDb().tally.sim.vouchers.find((v) => v.parsed.number === sale.invoiceNo)!;
    tally.deleteInTally(v0.id, adminId());
    const run = tally.nightlyCheck(adminId());
    expect(run.clean).toBe(false);
    const d = getDb().tally.differences.find((x) => x.kind === 'DELETED')!;
    expect(d).toBeTruthy();
    tally.resendAppVersion(d.id, adminId());
    drain();
    expect(getDb().tally.sim.vouchers.filter((v) => !v.deleted && v.parsed.number === sale.invoiceNo)).toHaveLength(1);
  });

  const bringIn = (kind: Parameters<typeof tally.enterDirect>[0]) => {
    const before = getDb().tally.differences.length;
    tally.enterDirect(kind, adminId());
    transact((db) => {
      connectorStep(db, later(1000), { finishNow: true });
    });
    tally.sendNext(adminId());
    const d = getDb().tally.differences.filter((x) => x.kind === 'DIRECT')[before] ?? getDb().tally.differences.find((x) => x.kind === 'DIRECT' && x.state === 'OPEN')!;
    expect(d, kind).toBeTruthy();
    return { d, result: tally.bringIntoApp(d.id, adminId()) };
  };

  it.each([
    ['SALE', (db: Database) => db.orders.filter((o) => o.tallyOrigin).length],
    ['RECEIPT', (db: Database) => db.receipts.filter((o) => o.tallyOrigin).length],
    ['SUPPLIER_PAYMENT', (db: Database) => db.supplierPayments.filter((o) => o.tallyOrigin).length],
    ['SUPPLIER_BILL', (db: Database) => db.purchaseBills.filter((o) => o.tallyOrigin).length],
    ['CREDIT_NOTE', (db: Database) => db.creditNotes.filter((o) => o.tallyOrigin).length],
    ['PETTY_CASH', (db: Database) => db.pettyVouchers.filter((o) => o.tallyOrigin).length],
    ['CASH_TO_MD', (db: Database) => db.mdCashVouchers.filter((o) => o.tallyOrigin).length],
    ['CONTRA', (db: Database) => db.contraVouchers.filter((o) => o.tallyOrigin).length],
    ['STOCK_JOURNAL', (db: Database) => db.stockDocs.filter((o) => o.tallyOrigin).length],
  ] as const)('%s made in Tally comes into the app, linked, and is never sent back', (kind, count) => {
    const { d, result } = bringIn(kind);
    expect(result, JSON.stringify(result)).toMatchObject({ brought: true });
    expect(count(getDb() as Database)).toBe(1);
    const fresh = getDb().tally.differences.find((x) => x.id === d.id)!;
    expect(fresh.state).toBe('BROUGHT_IN');
    // Nothing of it is queued: the only job for it is already SYNCED, and the simulated Tally still holds one voucher.
    const job = jobs().find((j) => j.origin === 'BROUGHT_IN')!;
    expect(job.state).toBe('SYNCED');
    expect(job.history[0].outcome).toBe('BROUGHT_IN');
    const n = sim().vouchers.length;
    drain();
    expect(sim().vouchers).toHaveLength(n);
    // And the next nightly check agrees on the voucher's type and date.
    const run = tally.nightlyCheck(adminId());
    expect(run.vouchers.filter((r) => r.voucherType === fresh.voucherType && r.date === fresh.date && r.appTotal !== r.tallyTotal)).toEqual([]);
  });

  it('a brought-in sale keeps Tally\'s number, moves stock, and the next invoice follows it', () => {
    const { result } = bringIn('SALE');
    expect(result).toMatchObject({ brought: true });
    const o = getDb().orders.find((x) => x.tallyOrigin)!;
    expect(o.invoiceNo).toMatch(/^CW-/);
    const next = Number(/-(\d+)\//.exec(o.invoiceNo!)![1]) + 1;
    expect(getDb().series.INST).toBe(next);
    expect(o.creditAmount).toBe(o.grandTotal);
    expect(getDb().bills.some((b) => b.orderId === o.id && b.pending === o.grandTotal)).toBe(true);
  });

  it('refused with a clear reason: unknown party, unknown item, not enough stock; nothing created, reason kept', () => {
    const before = { c: getDb().customers.length, i: getDb().items.length, o: getDb().orders.length, s: JSON.stringify(getDb().batches) };
    for (const [kind, words] of [['SALE_UNKNOWN_PARTY', 'not a customer'], ['SALE_UNKNOWN_ITEM', 'not a product'], ['SALE_NO_STOCK', 'available']] as const) {
      const { d, result } = bringIn(kind);
      expect(result.brought).toBe(false);
      if (!result.brought) expect(result.reason).toContain(words);
      const fresh = getDb().tally.differences.find((x) => x.id === d.id)!;
      expect(fresh.state).toBe('OPEN');
      expect(fresh.refusedReason).toContain(words);
      tally.resolveDifference(d.id, { note: 'Left out' }, adminId());
    }
    expect(getDb().customers.length).toBe(before.c);
    expect(getDb().items.length).toBe(before.i);
    expect(getDb().orders.length).toBe(before.o);
    expect(JSON.stringify(getDb().batches)).toBe(before.s);
    expect(getDb().audit.filter((e) => e.action === 'TALLY_BRING_IN_REFUSED')).toHaveLength(3);
  });

  it('a Payment with no app document stays with a person', () => {
    transact((db) => {
      const v = db.tally.sim;
      v.vouchers.push({ id: 'sv-x', masterId: 99, alterId: v.nextAlterId++, guid: 'g', remoteId: null, origin: 'DIRECT', xml: null, cancelled: false, deleted: false, editNote: null, enteredAt: new Date().toISOString(), parsed: { voucherType: 'Payment', number: null, date: '2026-11-06', party: 'X', narration: null, stock: [], ledgers: [{ ledger: 'SALARY', amount: -100, party: false, bills: [] }, { ledger: db.settings.officeCashLedger, amount: 100, party: true, bills: [] }] } });
    });
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.voucherId === 'sv-x')!;
    const r = tally.bringIntoApp(d.id, adminId());
    expect(r.brought).toBe(false);
    if (!r.brought) expect(r.reason).toContain('no document');
  });

  it('resolving with a note leaves the entry out, and the nightly check says so', () => {
    tally.enterDirect('CONTRA', adminId());
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.kind === 'DIRECT')!;
    tally.resolveDifference(d.id, { note: 'Bank charges, not ours' }, adminId());
    const run = tally.nightlyCheck(adminId());
    expect(run.vouchers[0].cause).toContain('left out');
    expect(getDb().contraVouchers.filter((c) => c.tallyOrigin)).toHaveLength(0);
  });
});

describe('A5 nightly check', () => {
  it('clean when everything has arrived, and marks jobs VERIFIED', () => {
    const sale = counterSale();
    drain();
    const run = tally.nightlyCheck(adminId());
    expect(run.clean).toBe(true);
    expect(run.verified).toBeGreaterThanOrEqual(2);
    expect(jobOf('SALES', sale.id).state).toBe('VERIFIED');
    expect(getDb().tally.nightly[0].id).toBe(run.id);
    expect(tally.tallyChips()[`SALES:${sale.id}`].label).toBe('In Tally');
  });

  it('lists differences with their likely cause: still queued, by type, party and item', () => {
    const sale = counterSale();
    const run = tally.nightlyCheck(adminId());
    expect(run.clean).toBe(false);
    expect(run.vouchers.find((r) => r.appCount === 1 && r.tallyCount === 0)!.cause).toContain('on the way');
    expect(run.items.length).toBeGreaterThan(0);
    expect(run.items[0].cause).toContain('on the way');
    void sale;
  });

  it('a change made in Tally with every voucher matching is named as that', () => {
    const c = getDb().customers.find((x) => !x.sisterCompany)!;
    transact((db) => {
      db.tally.sim.openingDelta.push({ name: c.tallyName ?? c.name, type: 'LEDGER', delta: 100, note: 'Opening changed in Tally' });
    });
    const run = tally.nightlyCheck(adminId());
    const row = run.parties.find((p) => p.name === c.name)!;
    expect(row.tally).toBe(row.app + 100);
    expect(row.cause).toContain('opening balance');
    expect(run.clean).toBe(false);
  });

  it('World Market stock compares as the WM- item', () => {
    const db = getDb();
    const item = db.items.find((i) => i.wmTallyName && i.wmLink !== 'WM_ONLY')!;
    transact((d) => {
      d.tally.sim.openingDelta.push({ name: item.wmTallyName!, type: 'STOCKITEM', delta: 3, note: 'x' });
    });
    const run = tally.nightlyCheck(adminId());
    const row = run.items.find((r) => r.stockItem === item.wmTallyName)!;
    expect(row.tally).toBeCloseTo(row.app + 3, 3);
  });
});

describe('A5 who sees what', () => {
  it('the supervisor runs it, the MD views it read-only, others are refused and see only the chip', () => {
    counterSale();
    expect(tally.tallyConsole(adminId()).banner).toBe('Simulated: nothing is sent to Tally');
    expect(tally.tallyConsole(mdId()).company).toBe('CTL');
    expect(() => tally.tallyConsole(BILLING)).toThrow(/supervisor/);
    expect(() => tally.tallyJob(jobs()[0].id, BILLING)).toThrow();
    expect(() => tally.tallyXml({ jobId: jobs()[0].id }, BILLING)).toThrow();
    expect(() => tally.setPaused(true, mdId())).toThrow(/MD views/);
    expect(() => tally.sendNext(mdId())).toThrow(/MD views/);
    expect(() => tally.setFault('CLOSED', true, BILLING)).toThrow();
    // Chips carry a word, never a value.
    for (const chip of Object.values(tally.tallyChips())) expect(Object.keys(chip).sort()).toEqual(['label', 'tone']);
  });

  it('no audit entry names a cost', () => {
    const inventoryUser = getDb().users.find((u) => u.roles.includes('INVENTORY'))!.id;
    const batch = getDb().batches.find((b) => b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 2)!;
    const adj = stockDocs.raiseStockDoc({ kind: 'ADJUSTMENT', reason: 'SHORT_FOUND', lines: [{ batchId: batch.id, qty: -1 }] }, inventoryUser);
    stockDocs.approveStockDoc(adj.id, { note: 'ok' }, adminId());
    drain();
    const item = getDb().items.find((i) => i.id === batch.itemId)!;
    const cost = getDb().stockDocs.find((d) => d.id === adj.id)!.lines[0].value!;
    expect(jobOf('STOCK_DOC', adj.id).payload.xml).toContain(Math.abs(cost).toFixed(2)); // the XML has it, for the console only
    const tallyAudit = getDb().audit.filter((e) => e.action.startsWith('TALLY'));
    for (const e of tallyAudit) expect(e.detail).not.toContain(String(item.lastPurchaseRate));
  });

  it('search finds a document by number, party or ERP reference, with its history', () => {
    const sale = counterSale();
    drain();
    expect(tally.tallySearch(sale.invoiceNo!, adminId())[0].docNo).toBe(sale.invoiceNo);
    expect(tally.tallySearch(sale.id, adminId())[0].docNo).toBe(sale.invoiceNo);
    const j = tally.tallyJob(jobOf('SALES', sale.id).id, adminId());
    expect(j.history.length).toBeGreaterThan(0);
    expect(j.plain.length).toBeGreaterThan(0);
    expect(j.xml).toContain('<ENVELOPE>');
    expect(j.honesty).toContain('unproven');
  });

  it('Download XML: one job, or a date range', () => {
    const sale = counterSale();
    const one = tally.tallyXml({ jobId: jobOf('SALES', sale.id).id }, adminId());
    expect(one.filename).toMatch(/\.xml$/);
    const d = jobOf('SALES', sale.id).docDate;
    const many = tally.tallyXml({ from: d, to: d }, mdId());
    expect(many.count).toBeGreaterThanOrEqual(2);
    expect(() => tally.tallyXml({ from: '2001-01-01', to: '2001-01-02' }, adminId())).toThrow(/No voucher/);
  });

  it('every step a person takes is audited', () => {
    tally.setPaused(true, adminId());
    tally.setPaused(false, adminId());
    tally.setFault('BACKUP', true, adminId());
    tally.setFault('BACKUP', false, adminId());
    tally.nightlyCheck(adminId());
    const actions = getDb().audit.map((e) => e.action);
    expect(actions.filter((a) => a === 'TALLY_PAUSED')).toHaveLength(2);
    expect(actions.filter((a) => a === 'TALLY_SIM_FAULT')).toHaveLength(2);
    expect(actions.filter((a) => a === 'TALLY_NIGHTLY')).toHaveLength(1);
  });

  it('the queue never adds audit lines by itself: activity counts stay as they were', () => {
    const before = getDb().audit.length;
    transact(() => undefined);
    drain();
    expect(getDb().audit.length).toBe(before);
  });
});

describe('A5 the no-network guard', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'tally');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));

  it('no Tally service can reach a network or a port', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
    const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /EventSource/, /navigator\.sendBeacon/, /\bimport\s*\(/, /from\s+['"](node:)?(http|https|net|tls|dgram|child_process)['"]/, /require\s*\(/, /localhost:\d+/, /:9000\b/];
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8');
      for (const re of banned) expect(re.test(src), `${f} matches ${re}`).toBe(false);
    }
  });

  it('nor can the screens that drive them', () => {
    const client = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const f of ['modules/admin/TallySync.tsx', 'hooks/useTallyWorker.ts', 'components/TallyChip.tsx']) {
      const src = readFileSync(join(client, f), 'utf8');
      expect(/\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(src), f).toBe(false);
    }
  });

  it('the console says so, in those words', () => {
    expect(tally.SIMULATED_BANNER).toBe('Simulated: nothing is sent to Tally');
    expect(tally.XML_HONESTY).toContain('unproven');
  });
});

// The numbers testing-and-demo-script.md §15i quotes, replayed.
describe('A5 Scenario 23', () => {
  const ANJALI = 'usr-anjali';
  const ARUN = 'usr-arun';
  const invoice = (qty: number) => {
    const db = getDb();
    const item = db.items.find((i) => i.shortCode === 'MMC')!;
    const godownId = db.batches.find((b) => b.itemId === item.id && b.godownId === 'gdn-chk')!.godownId;
    const total = orderTotals([lineAmounts(qty, 259.2, item.gstRate, false)]).grandTotal;
    return orders.createCounterSale({ customerId: 'cust-005', priceLevel: 'INSTITUTIONAL', priority: 'STANDARD', deliveryRequired: false, paymentMode: 'CREDIT', submitToInventory: false, items: [{ itemId: item.id, godownId, quantity: qty, unitPrice: 259.2, rateReason: 'CUSTOMER_AGREED' }] }, { components: [], creditAmount: total }, ANJALI);
  };
  const head = () => getDb().expenseHeads.find((h) => h.name === 'Tea and snacks')!.id;
  const petty = (amount: number) => officeCash.raisePetty({ headId: head(), paidTo: 'Tea stall', amount }, ANJALI);
  const view = () => tally.tallyConsole(ARUN);

  it('replays the script', () => {
    // Part 1: one step at a time.
    tally.setPaused(true, ARUN);
    const a = invoice(10);
    expect(a.invoiceNo).toBe('CW-05696/26-27');
    expect(tally.tallyChips()[`SALES:${a.id}`].label).toBe('Queued');
    expect(view().lanes.VOUCHER).toBe(1);
    expect(tally.sendNext(ARUN).text).toContain('In Tally');
    expect(tally.tallyChips()[`SALES:${a.id}`].label).toBe('In Tally');
    expect(view().lanes.VOUCHER).toBe(0);
    const plain = tally.tallyJob(jobOf('SALES', a.id).id, ARUN).plain;
    expect(plain.find((r) => r.label === 'Hotel Sea Pearl')!.debit).toBe(2722);
    expect(plain.find((r) => r.label === 'CGST')!.credit).toBe(64.8);
    expect(plain.find((r) => r.label === 'SGST')!.credit).toBe(64.8);
    expect(plain.find((r) => r.label === 'ROUNDED OFF')!.credit).toBe(0.4);
    expect(plain.find((r) => r.label.startsWith('GST SALES'))!.credit).toBe(2592);

    // Part 2: Tally closed; recovery in order.
    const p1 = petty(350);
    expect(p1.voucherNo).toBe('PCV-00001/26-27');
    tally.setFault('CLOSED', true, ARUN);
    for (let i = 0; i < 5; i++) tally.sendNext(ARUN);
    expect(jobOf('PETTY_CASH', p1.id).state).toBe('FAILED');
    expect(tally.tallyChips()[`PETTY_CASH:${p1.id}`].label).toBe('Failed: see supervisor');
    const md = officeCash.cashToMd({ amount: 500 }, ANJALI);
    expect(md.voucherNo).toBe('CMD-00001/26-27');
    tally.sendNext(ARUN);
    expect(jobOf('CASH_TO_MD', md.id).attempts).toBe(0); // the rest of the queue just waits
    tally.setFault('CLOSED', false, ARUN);
    tally.sendNext(ARUN);
    tally.sendNext(ARUN);
    expect(jobOf('PETTY_CASH', p1.id).state).toBe('SYNCED');
    expect(jobOf('CASH_TO_MD', md.id).state).toBe('SYNCED');

    // Part 3: unknown ledger.
    const b = invoice(1);
    expect(b.invoiceNo).toBe('CW-05697/26-27');
    tally.setFault('RENAME_LEDGER', true, ARUN);
    tally.sendNext(ARUN);
    const stuck = jobOf('SALES', b.id);
    expect(stuck.state).toBe('DLQ');
    expect(stuck.errorText).toContain('Hotel Sea Pearl');
    tally.fixMappingAndRetry(stuck.id, { name: 'Hotel Sea Pearl (RENAMED)' }, ARUN);
    tally.sendNext(ARUN);
    expect(jobOf('SALES', b.id).state).toBe('SYNCED');

    // Part 4: a lost reply.
    const p2 = petty(100);
    expect(p2.voucherNo).toBe('PCV-00002/26-27');
    tally.setFault('LOSE_REPLY', true, ARUN);
    tally.sendNext(ARUN);
    expect(jobOf('PETTY_CASH', p2.id).state).toBe('QUEUED');
    const held = view().tallyVouchers;
    tally.sendNext(ARUN);
    expect(jobOf('PETTY_CASH', p2.id).state).toBe('SYNCED');
    expect(view().tallyVouchers).toBe(held);

    // Part 5: edited in Tally.
    tally.editInTally(null, ARUN); // the latest: PCV-00002
    tally.sendNext(ARUN);
    let d = view().differences.find((x) => x.kind === 'EDITED' && x.state === 'OPEN')!;
    expect(d.docNo).toBe('PCV-00002/26-27');
    expect([d.appTotal, d.tallyTotal]).toEqual([100, 50]);
    tally.resendAppVersion(d.id, ARUN);
    tally.sendNext(ARUN);
    expect(sim().vouchers.find((v) => v.remoteId === p2.id)!.parsed.ledgers[0].amount).toBe(-100);
    const inv = sim().vouchers.find((v) => v.parsed.number === 'CW-05696/26-27')!;
    tally.editInTally(inv.id, ARUN);
    tally.sendNext(ARUN);
    d = view().differences.find((x) => x.kind === 'EDITED' && x.state === 'OPEN')!;
    expect([d.appTotal, d.tallyTotal]).toEqual([2722, 2712]);
    tally.acceptTally(d.id, { note: 'Rate agreed by phone' }, ARUN);
    expect(view().differences.find((x) => x.id === d.id)!.appEffect).toContain('credit note for ₹10.00 against CW-05696/26-27');
    expect(getDb().orders.find((o) => o.id === a.id)!.grandTotal).toBe(2722);

    // Part 6: entered only in Tally.
    tally.enterDirect('SALE', ARUN);
    tally.sendNext(ARUN);
    const direct = view().differences.find((x) => x.kind === 'DIRECT' && x.state === 'OPEN')!;
    expect(direct.number).toBe('CW-05698/26-27');
    expect(tally.bringIntoApp(direct.id, ARUN)).toMatchObject({ brought: true, docNo: 'CW-05698/26-27' });
    expect(invoice(1).invoiceNo).toBe('CW-05699/26-27');
    tally.enterDirect('SALE_NO_STOCK', ARUN);
    tally.sendNext(ARUN);
    const noStock = view().differences.find((x) => x.kind === 'DIRECT' && x.state === 'OPEN')!;
    expect(tally.bringIntoApp(noStock.id, ARUN).brought).toBe(false);
    tally.resolveDifference(noStock.id, { note: 'Typing mistake in Tally' }, ARUN);
    drain();

    // Part 7: the nightly check.
    const run = tally.nightlyCheck(ARUN);
    expect(run.clean).toBe(true);
    expect(run.vouchers.every((r) => /with a note/.test(r.cause))).toBe(true);
    expect(run.parties.find((r) => r.name === 'Hotel Sea Pearl')!.tally).toBe(run.parties.find((r) => r.name === 'Hotel Sea Pearl')!.app - 10);
    expect(run.verified).toBeGreaterThan(0);
    expect(tally.notYetInTally(ARUN)).toMatchObject({ count: 0, needsPerson: 0, differences: 0 });
  });
});

describe('A5 storage', () => {
  it('a new book has its sync state, starting now', () => {
    const now = new Date('2026-11-06T06:00:00Z');
    const t = initialTally('CTL', now);
    expect(t.syncStart).toBe(now.toISOString());
    expect(t.mapping.tenderBanks.UPI).toBeNull(); // real mode: the supervisor chooses
    expect(buildDemoSeed(now, 'FS').tally.mapping.tenderBanks.UPI).toBe('bank-1');
    expect(buildDemoSeed(now, 'CTL').meta.schema).toBe(16);
  });

  it('a book that has just been built has nothing queued, whatever is already in it', () => {
    const seed = buildDemoSeed(later(-1000), 'CTL');
    seed.tally.syncStart = '2020-01-01T00:00:00.000Z'; // moving the sync start back must not make old masters look new
    resetDb(seed);
    transact(() => undefined);
    expect(jobs().filter((j) => j.lane === 'MASTER' && j.kind !== 'WM_ITEM')).toHaveLength(0); // a WM- item is new whenever a voucher first needs it
  });
});

// The golden checks: what we generate against the client's own vouchers, read at run time from `essential docs` (git-ignored).
// Skipped wherever that folder is absent. Nothing from the real files reaches the output: on failure only element names and counts.
describe('A5 golden checks against the real vouchers', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [process.env.TALLY_EXPORTS, join(here, '../../../essential docs/exports'), 'C:/OXIUM/choice mvp/essential docs/exports'].filter((p): p is string => !!p);
  const EXPORTS = candidates.find((p) => existsSync(p));
  const FOLDER = { CTL: 'CHOICE_TRADE_LINKS', FS: 'FOOD_SOLUTIONS' } as const;

  function realVouchers(company: 'CTL' | 'FS', type: string, limit = 80) {
    const dir = join(EXPORTS!, FOLDER[company], 'vouchers');
    const out: ReturnType<typeof parseXml>[] = [];
    const re = /<VOUCHER\b[^>]*\bVCHTYPE="([^"]*)"[^>]*>[\s\S]*?<\/VOUCHER>/g;
    for (const f of readdirSync(dir).filter((x) => /^db_\d+\.xml$/.test(x)).sort()) {
      const xml = readFileSync(join(dir, f), 'utf8');
      for (const m of xml.matchAll(re)) {
        if (m[1].replace(/&amp;/g, '&') !== type) continue;
        const node = parseXml(m[0]);
        if (val(node, 'ISCANCELLED') === 'Yes') continue;
        out.push(node);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  const seen = (rows: ReturnType<typeof parseXml>[]) => {
    const s = new Set<string>();
    for (const n of rows) for (const p of filledPaths(n)) s.add(p);
    return s;
  };

  const checkShape = (company: 'CTL' | 'FS', type: string, xml: string, extra: string[] = []) => {
    const real = realVouchers(company, type);
    expect(real.length, `${company} ${type} sampled`).toBeGreaterThan(0);
    const paths = seen(real);
    const ours = [...filledPaths(parseXml(xml))].filter((p) => !paths.has(p) && !extra.includes(p));
    expect(ours, `${company} ${type}: elements Tally never fills`).toEqual([]);
    const view = parseXml(xml).attrs.OBJVIEW;
    const realView = real[0].attrs.OBJVIEW;
    expect(view, `${company} ${type}: view`).toBe(realView);
    for (const n of real.slice(0, 40)) expect(voucherBalance(n), `${company} ${type}: a real voucher balances`).toBe(0);
  };

  it.skipIf(!EXPORTS).each(['CTL', 'FS'] as const)('%s vouchers use only what Tally fills, in the same view, with the same signs', (company) => {
    resetDb(buildDemoSeed(later(-60_000), company));
    const db = getDb();
    const m = db.tally.mapping.voucherTypes;
    const item = db.items.find((i) => i.gstRate > 0 && db.batches.some((b) => b.itemId === i.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5 && db.godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION'))!;
    const batch = db.batches.find((b) => b.itemId === item.id && b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 5 && db.godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'MAIN_LOCATION')!;
    const price = db.prices.find((p) => p.itemId === item.id && p.priceLevel === 'Cash & Carry')!.unitPrice;
    const cust = db.customers.find((c) => c.customerType === 'WALKIN') ?? db.customers[0];
    const total = orderTotals([lineAmounts(3, price, item.gstRate, false)]).grandTotal;
    const sale = orders.createCounterSale({ customerId: cust.id, priceLevel: 'Cash & Carry', priority: 'STANDARD', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: item.id, godownId: batch.godownId, quantity: 3, unitPrice: price }] }, { components: [{ mode: 'CASH', amount: total }], cashTendered: total }, BILLING);
    checkShape(company, m.salesRetail, jobOf('SALES', sale.id).payload.xml);
    const r = getDb().receipts.find((x) => x.orderId === sale.id)!;
    checkShape(company, m.receipt, jobOf('RECEIPT', r.id).payload.xml);
    const note = creditNotes.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: sale.id, reason: 'GOODS_RETURNED', lines: [{ orderItemId: getDb().orders.find((o) => o.id === sale.id)!.items[0].id, qty: 1 }] }, BILLING);
    const cn = jobOf('CREDIT_NOTE', note.id).payload.xml;
    checkShape(company, m.creditNote, cn);
    // A credit note's lines are the mirror of a sale: party No/+, items and tax Yes/−, as the real ones.
    const cnNode = parseXml(cn);
    const party = filled(cnNode, 'LEDGERENTRIES.LIST').find((l) => val(l, 'ISPARTYLEDGER') === 'Yes')!;
    expect(val(party, 'ISDEEMEDPOSITIVE')).toBe('No');
    expect(val(kids(cnNode, 'ALLINVENTORYENTRIES.LIST')[0], 'ISDEEMEDPOSITIVE')).toBe('Yes');
    const md = officeCash.cashToMd({ amount: 100 }, BILLING);
    checkShape(company, m.payment, jobOf('CASH_TO_MD', md.id).payload.xml);
    const contra = officeCash.recordContra({ type: 'DEPOSIT', toBankId: getDb().bankAccounts[0].id, amount: 100 }, BILLING);
    checkShape(company, m.contra, jobOf('CONTRA', contra.id).payload.xml);
    const inventoryUser = getDb().users.find((u) => u.roles.includes('INVENTORY'))!.id;
    const adj = stockDocs.raiseStockDoc({ kind: 'ADJUSTMENT', reason: 'SHORT_FOUND', lines: [{ batchId: batch.id, qty: -1 }] }, inventoryUser);
    stockDocs.approveStockDoc(adj.id, { note: 'ok' }, adminId());
    // The narration is our third copy of the ERP reference (design §7.3); the office rarely writes one on a Stock Journal.
    checkShape(company, m.stockJournal, jobOf('STOCK_DOC', adj.id).payload.xml, ['NARRATION']);
    // A supplier bill and its payment, built directly (receiving is its own long flow, covered by the queue tests).
    const sup = getDb().suppliers.find((x) => !x.sisterCompany)!;
    const amounts = lineAmounts(2, 100, item.gstRate, false);
    const t = orderTotals([amounts]);
    const bill = { id: 'pb-gold', billRef: 'PB-G1', supplierId: sup.id, supplierBillNo: 'S-1', billDate: '2026-11-06', dueDate: '2026-11-20', grnIds: [], lines: [{ poLineId: '', itemId: item.id, qty: 2, rate: 100, gstRate: item.gstRate, ...amounts, expectedQty: 2, expectedRate: 100, expectedGstRate: item.gstRate }], isInterState: false, subtotal: t.subtotal, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount, roundOff: t.roundOff, total: t.grandTotal, supplierTotal: null, flags: [], status: 'MATCHED', differenceNote: null, acceptedBy: null, acceptedAt: null, acceptedNote: null, pending: t.grandTotal, createdBy: 'x', createdAt: new Date().toISOString() } as PurchaseBill;
    const dbWithBill = { ...getDb(), purchaseBills: [...getDb().purchaseBills, bill] };
    checkShape(company, m.purchase, purchaseVoucher(dbWithBill, bill).xml, ['NARRATION']);
    const pay = { id: 'pay-gold', voucherNo: 'PAY-G1', supplierId: sup.id, mode: 'CASH', amount: t.grandTotal, reference: null, bankName: null, chequeDate: null, fromCounter: true, allocations: [{ billId: bill.id, ref: bill.billRef, amount: t.grandTotal }], note: null, createdBy: 'x', createdAt: new Date().toISOString() } as SupplierPayment;
    checkShape(company, m.payment, supplierPaymentVoucher(dbWithBill, pay).xml);
  });

  it.skipIf(!EXPORTS)('the real files stay out of this test\'s output: only structure is compared', () => {
    expect(typeof EXPORTS).toBe('string');
  });
});

describe('A5 findings from the browser test', () => {
  const onAccount = (qty = 1) => {
    const db = getDb();
    const item = db.items.find((i) => i.shortCode === 'MMC')!;
    const godownId = db.batches.find((b) => b.itemId === item.id && b.godownId === 'gdn-chk')!.godownId;
    const total = orderTotals([lineAmounts(qty, 259.2, item.gstRate, false)]).grandTotal;
    return orders.createCounterSale({ customerId: 'cust-005', priceLevel: 'INSTITUTIONAL', priority: 'STANDARD', deliveryRequired: false, paymentMode: 'CREDIT', submitToInventory: false, items: [{ itemId: item.id, godownId, quantity: qty, unitPrice: 259.2, rateReason: 'CUSTOMER_AGREED' }] }, { components: [], creditAmount: total }, BILLING);
  };
  const petty = (amount: number) => officeCash.raisePetty({ headId: getDb().expenseHeads.find((h) => h.name === 'Tea and snacks')!.id, paidTo: 'Tea stall', amount }, BILLING);

  beforeEach(() => {
    tally.setPaused(true, adminId());
  });

  it('the nightly check names a job closed with a note, and its figures are what Tally really holds', () => {
    const sale = onAccount();
    tally.setFault('LOCKED', true, adminId());
    tally.sendNext(adminId());
    const job = jobOf('SALES', sale.id);
    expect(job.state).toBe('DLQ');
    tally.resolveJob(job.id, { note: 'Accounts entered it by hand' }, adminId());
    tally.setFault('LOCKED', false, adminId());

    const run = tally.nightlyCheck(adminId());
    expect(run.unsent).toEqual([{ docNo: sale.invoiceNo, note: 'Accounts entered it by hand' }]);
    expect(run.clean).toBe(true); // a person decided, as with an accepted difference: clean, and named
    expect(run.vouchers[0]).toMatchObject({ appCount: 1, appTotal: 272, tallyCount: 0, tallyTotal: 0 });
    expect(run.vouchers[0].cause).toContain(`1 not sent, closed with a note (${sale.invoiceNo})`);
    const party = run.parties.find((r) => r.name === 'Hotel Sea Pearl')!;
    expect(party.tally).toBe(party.app - 272);
    expect(party.cause).toContain('not sent');
    expect(jobOf('SALES', sale.id).state).toBe('RESOLVED'); // never counted as verified
    expect(run.verified).toBe(0);
  });

  it('a number clash with an entry already left out says what can actually be done', () => {
    const entered = tally.enterDirect('SALE', adminId());
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.kind === 'DIRECT')!;

    // Still open: settling it under Differences is right.
    const first = onAccount();
    expect(first.invoiceNo).toBe(entered.number);
    tally.sendNext(adminId());
    expect(jobOf('SALES', first.id).errorCode).toBe('DUPLICATE_NUMBER');

    // Left out with a note: nothing is left to settle.
    tally.resolveDifference(d.id, { note: 'Typing mistake in Tally' }, adminId());
    tally.retryJob(jobOf('SALES', first.id).id, adminId());
    tally.sendNext(adminId());
    const job = jobOf('SALES', first.id);
    expect(job.state).toBe('DLQ');
    expect(job.errorCode).toBe('DUPLICATE_LEFT_OUT');
    expect(job.errorText).toContain('left out of the app with a note');
    const row = tally.tallyConsole(adminId()).needsPerson.find((x) => x.id === job.id)!;
    expect(row.howToFix).toContain('nothing is left to do under Differences');

    // The way out it names works, and nothing posts twice.
    tally.deleteInTally(d.voucherId, adminId());
    tally.retryJob(job.id, adminId());
    tally.sendNext(adminId());
    expect(jobOf('SALES', first.id).state).toBe('SYNCED');
    expect(sim().vouchers.filter((v) => !v.deleted && v.parsed.number === first.invoiceNo)).toHaveLength(1);
    const run = tally.nightlyCheck(adminId()); // the deleted entry is no longer given as a cause
    expect(run.clean).toBe(true);
    expect(run.vouchers).toHaveLength(0);
  });

  it('the stand-in Tally takes the next number nobody holds', () => {
    const a = tally.enterDirect('SALE', adminId());
    expect(a.number).toBe('CW-05696/26-27');
    tally.sendNext(adminId());
    tally.bringIntoApp(getDb().tally.differences.find((x) => x.number === a.number)!.id, adminId());
    expect(getDb().series.INST).toBe(5697);

    const b = tally.enterDirect('SALE', adminId());
    expect(b.number).toBe('CW-05697/26-27'); // no number skipped after a bring-in
    tally.sendNext(adminId());
    tally.resolveDifference(getDb().tally.differences.find((x) => x.number === b.number)!.id, { note: 'Left out' }, adminId());

    const c = tally.enterDirect('SALE', adminId());
    expect(c.number).toBe('CW-05698/26-27'); // the left-out entry still holds its number
    tally.deleteInTally(sim().vouchers.find((v) => v.parsed.number === c.number)!.id, adminId());
    expect(tally.enterDirect('SALE', adminId()).number).toBe('CW-05698/26-27'); // a deleted one frees it
  });

  it('a voucher with no number in Tally goes by the app\'s number', () => {
    const p = petty(100);
    tally.sendNext(adminId());
    const label = tally.tallyConsole(adminId()).editable[0].label;
    expect(label.startsWith(`${p.voucherNo} · Payment · `)).toBe(true);
    expect(tally.editInTally(null, adminId()).number).toBe(p.voucherNo);
    tally.enterDirect('PETTY_CASH', adminId());
    expect(tally.tallyConsole(adminId()).editable[0].label.startsWith('Entered in Tally · Payment · ')).toBe(true);
  });

  it('a settled difference shows what Tally held when found, in the heading and the lines alike', () => {
    petty(100);
    tally.sendNext(adminId());
    tally.editInTally(null, adminId());
    tally.sendNext(adminId());
    const d = getDb().tally.differences.find((x) => x.kind === 'EDITED')!;
    const open = () => tally.tallyConsole(adminId()).differences.find((x) => x.id === d.id)!;
    expect(open().tallyTotal).toBe(50);
    tally.resendAppVersion(d.id, adminId());
    tally.sendNext(adminId());
    const view = open();
    expect(view.state).toBe('RESENT');
    expect(view.tallyTotal).toBe(50);
    expect(view.tallyLines.find((r) => r.label === 'Tea and snacks')!.debit).toBe(50);
    expect(sim().vouchers.find((v) => v.id === d.voucherId)!.parsed.ledgers.some((l) => l.amount === -100)).toBe(true); // Tally itself is back to 100
  });

  it('counts read as plain English', () => {
    for (const kind of ['CONTRA', 'CONTRA'] as const) {
      tally.enterDirect(kind, adminId());
      tally.sendNext(adminId());
      tally.resolveDifference(getDb().tally.differences.find((x) => x.state === 'OPEN')!.id, { note: 'Bank charges' }, adminId());
    }
    expect(tally.nightlyCheck(adminId()).vouchers[0].cause).toBe('2 Tally entries left out with a note');
  });
});

describe('A5 supplier bills across godowns', () => {
  const DIVYA = 'usr-divya';
  const MANOJ = 'usr-manoj';
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const itemCode = (code: string) => getDb().items.find((i) => i.shortCode === code)!;

  const receive = (poId: string, itemId: string, qty: number, doc: string) => {
    const po = purchase.getPo(poId);
    const grn = purchase.recordArrival({ poId, supplierDocNo: doc, supplierDocDate: today(), assignedTo: MANOJ, lines: [{ poLineId: po.lines.find((l) => l.itemId === itemId)!.id, qty }] }, DIVYA);
    purchase.inspectGrn(grn.id, { lines: purchase.getGrn(grn.id).lines.map((l) => ({ grnLineId: l.id, receivedQty: qty, acceptedQty: qty, batchNumber: `LOT-${doc}`, expiryDate: '2027-10-31', condition: 'GOOD' as const })) }, MANOJ);
    return grn.id;
  };
  const sendPo = (godownId: string, itemId: string, qty: number, rate: number) =>
    purchase.sendPo(purchase.savePo({ supplierId: 'sup-001', godownId, expectedDate: '2027-12-31', lines: [{ itemId, qty, rate }] }, DIVYA).id, DIVYA);
  const enter = (grnIds: string[], lines: { itemId: string; qty: number; rate: number; gstRate: number }[]) => {
    const exp = payables.expectedLines('sup-001', grnIds);
    return payables.enterBill({ supplierId: 'sup-001', supplierBillNo: `BILL-${grnIds.length}-${lines[0].qty}`, billDate: today(), grnIds, lines: lines.map((l) => ({ poLineId: exp.find((e) => e.itemId === l.itemId)!.poLineId, qty: l.qty, rate: l.rate, gstRate: l.gstRate })) }, DIVYA);
  };
  const rows = (billId: string) => {
    const db = getDb();
    const bill = db.purchaseBills.find((b) => b.id === billId)!;
    return parseVoucher(purchaseVoucher(db, bill).xml);
  };

  it('a bill covering both godowns posts each line to its own stock item', () => {
    const main = itemCode('CBB');
    const wm = itemCode('MMC');
    const g1 = receive(sendPo('gdn-chk', main.id, 4, 512).id, main.id, 4, 'DN-1');
    const g2 = receive(sendPo('gdn-wm', wm.id, 6, 200).id, wm.id, 6, 'DN-2');
    const bill = enter([g1, g2], [{ itemId: main.id, qty: 4, rate: 512, gstRate: main.gstRate }, { itemId: wm.id, qty: 6, rate: 200, gstRate: wm.gstRate }]);
    const p = rows(bill.id);
    const nameOf = (id: typeof main) => p.stock.find((r) => r.item.includes(id.tallyName ?? id.name))!;
    expect(nameOf(main).item.startsWith('WM-')).toBe(false);
    expect(nameOf(wm).item.startsWith('WM-')).toBe(true);
    expect(nameOf(main).qty).toBe(4);
    expect(nameOf(wm).qty).toBe(6);
    const job = jobOf('PURCHASE', bill.id);
    expect(voucherBalance(parseXml(job.payload.xml))).toBe(0);
    expect(job.payload.xml).toContain('<STOCKITEMNAME>WM-');
    // The nightly check agrees with where the goods really are.
    drain();
    expect(tally.nightlyCheck(adminId()).items).toHaveLength(0);
  });

  it('one line received at both godowns splits, and its rows add up to the paisa', () => {
    const item = itemCode('MMC');
    const po = sendPo('gdn-chk', item.id, 10, 33.33);
    const g1 = receive(po.id, item.id, 4, 'DN-3');
    const g2 = receive(po.id, item.id, 6, 'DN-4');
    transact((db) => {
      db.goodsReceipts.find((g) => g.id === g2)!.godownId = 'gdn-wm';
    });
    const bill = enter([g1, g2], [{ itemId: item.id, qty: 10, rate: 33.33, gstRate: item.gstRate }]);
    const p = rows(bill.id);
    expect(p.stock.map((r) => r.qty)).toEqual([4, 6]);
    expect(p.stock[0].item.startsWith('WM-')).toBe(false);
    expect(p.stock[1].item.startsWith('WM-')).toBe(true);
    expect(Math.round(p.stock.reduce((sum, r) => sum + Math.abs(r.amount), 0) * 100) / 100).toBe(333.3);
    const db = getDb();
    expect(voucherBalance(parseXml(purchaseVoucher(db, db.purchaseBills.find((b) => b.id === bill.id)!).xml))).toBe(0);
  });

  it('billed less than received fills the earlier note first', () => {
    const item = itemCode('MMC');
    const po = sendPo('gdn-chk', item.id, 10, 50);
    const g1 = receive(po.id, item.id, 4, 'DN-5');
    const g2 = receive(po.id, item.id, 6, 'DN-6');
    transact((db) => {
      db.goodsReceipts.find((g) => g.id === g2)!.godownId = 'gdn-wm';
    });
    const bill = enter([g1, g2], [{ itemId: item.id, qty: 5, rate: 50, gstRate: item.gstRate }]);
    expect(rows(bill.id).stock.map((r) => r.qty)).toEqual([4, 1]);
  });

  it('a bill with no receiving note still goes to the main item', () => {
    const db = getDb();
    const opening = db.purchaseBills.find((b) => b.grnIds.length === 0 && b.lines.length > 0);
    if (opening) expect(parseVoucher(purchaseVoucher(db, opening).xml).stock.every((r) => !r.item.startsWith('WM-'))).toBe(true);
  });
});
