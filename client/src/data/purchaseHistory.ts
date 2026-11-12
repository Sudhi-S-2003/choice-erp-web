// DEMO DATA (E) — a few weeks of purchasing so the supplier ledgers, payables ageing, PO ledger and
// purchase register have something to show. None of it is real Choice data; supplier names are DEMO.
// addPurchaseHistory() runs after addDemoHistory() in buildDemoSeed().
//
// Consistency rules it keeps:
//  - Stock "now" is exactly the seed: every historical receipt went into an existing seed batch (same
//    number and expiry) and is already part of today's quantities, so no batch changes.
//  - PO rates equal each item's lastPurchaseRate, so cost estimates and gross margin are unchanged.
//  - Payments are by bank or cheque only: no cash left the counter, so past counter closings stand.
//  - It uses no random numbers (the sales history's generator is untouched) and skips Sundays.
//  - Numbering carries an H marker (PO-H0001, GRN-H0001, PB-H0001, PAY-H0001 /26-27), so the demo
//    script still mints PO-00001, GRN-00001, PB-00001 and PAY-00001 next.
import { lineAmounts, orderTotals, round2, round3 } from '../lib/calc';
import type { AuditEvent, Database, GoodsReceipt, PoLine, PurchaseBill, PurchaseOrder, SupplierPayment } from '../types';

const DIVYA = 'usr-divya';
const ARUN = 'usr-arun';
const DAY_MS = 24 * 60 * 60 * 1000;

const localDate = (d: Date) => d.toLocaleDateString('en-CA');
const fiscalYear = (d: Date) => {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
};
const addDays = (date: string, days: number) => new Date(new Date(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface PlanLine {
  sku: string;
  qty: number;
  /** Per delivery: [delivered, accepted, damaged-not-accepted] into the seed batch. */
  deliveries: [number, number, number][];
  batch: string;
}

interface Plan {
  supplierId: string;
  godownId: string;
  /** Days ago: raised & sent, each arrival, bill, payment(s). */
  raised: number;
  approval: boolean;
  arrivals: { daysAgo: number; doc: string; by: string }[];
  lines: PlanLine[];
  bill: { no: string; daysAgo: number; billedQty?: Record<string, number>; note?: string } | null;
  shortClose?: { daysAgo: number; reason: string };
}

const PLANS: Plan[] = [
  {
    supplierId: 'sup-003', godownId: 'gdn-chk', raised: 26, approval: false,
    arrivals: [{ daysAgo: 24, doc: 'FFD/DN/1184', by: 'usr-manoj' }],
    lines: [{ sku: 'MCC-9MM', qty: 400, deliveries: [[400, 400, 0]], batch: 'MC-881' }],
    bill: { no: 'FFD/2627/1184', daysAgo: 24 },
  },
  {
    supplierId: 'sup-002', godownId: 'gdn-chk', raised: 20, approval: false,
    arrivals: [{ daysAgo: 18, doc: 'SEO/DC/5520', by: 'usr-biju' }],
    lines: [{ sku: 'FORT-SUN', qty: 300, deliveries: [[300, 296, 4]], batch: 'FT-901' }],
    bill: { no: 'SEO/26-27/5520', daysAgo: 18, billedQty: { 'FORT-SUN': 300 }, note: 'Billed the 4 leaking bottles too; debit note requested from the supplier' },
    shortClose: { daysAgo: 12, reason: 'Supplier will credit the 4 leaking bottles instead of replacing them' },
  },
  {
    supplierId: 'sup-005', godownId: 'gdn-wm', raised: 16, approval: false,
    arrivals: [{ daysAgo: 15, doc: 'TDD/1093', by: 'usr-biju' }],
    lines: [{ sku: 'MILK-UHT', qty: 120, deliveries: [[120, 120, 0]], batch: 'MM-552' }],
    bill: { no: 'TDD/INV/1093', daysAgo: 15 },
  },
  {
    // Delivered before the sales history starts (Pattom sells from this stock all month); the supplier's
    // bill came with its monthly statement, so the bill date (and the payables ageing) is recent.
    supplierId: 'sup-004', godownId: 'gdn-wm', raised: 35, approval: true,
    arrivals: [{ daysAgo: 32, doc: 'CSS/DN/3310', by: 'usr-manoj' }],
    lines: [
      { sku: 'FRUIT-88', qty: 600, deliveries: [[600, 600, 0]], batch: 'FM-111' },
      { sku: 'CUIS-MAYO', qty: 200, deliveries: [[200, 200, 0]], batch: 'CS-442' },
      { sku: '2M-WHITE', qty: 80, deliveries: [[80, 80, 0]], batch: '2M-772' },
    ],
    bill: { no: 'CSS/26-27/3310', daysAgo: 8 },
  },
  {
    supplierId: 'sup-001', godownId: 'gdn-chk', raised: 6, approval: false,
    arrivals: [{ daysAgo: 5, doc: 'KCC/DN/2290', by: 'usr-manoj' }],
    lines: [
      { sku: 'CTL1001', qty: 50, deliveries: [[20, 20, 0]], batch: 'B-2610-CHK' },
      { sku: 'CTL1002', qty: 60, deliveries: [[60, 60, 0]], batch: 'NGT-101' },
    ],
    bill: { no: 'KCC/26-27/2290', daysAgo: 5 },
  },
  {
    // F: a top-up delivered with the supplier's tax invoice KCC/26-27/0457 and not billed yet, for the
    // sample supplier invoice on the Scan bill screen (public/samples/bill-kcc-0457.png).
    // World Market has no other receipts of these batches, so no running balance goes below zero.
    supplierId: 'sup-001', godownId: 'gdn-wm', raised: 4, approval: false,
    arrivals: [{ daysAgo: 2, doc: 'KCC/26-27/0457', by: 'usr-biju' }],
    lines: [
      { sku: 'CTL1002', qty: 12, deliveries: [[12, 12, 0]], batch: 'NGT-102' },
      { sku: 'CTL1001', qty: 4, deliveries: [[4, 4, 0]], batch: 'B-2610-WM' },
    ],
    bill: null,
  },
];

/** Bank and cheque payments: [supplier, days ago, mode, reference, amount, bill refs to settle (oldest first)]. */
const PAYMENTS: [string, number, 'BANK' | 'CHEQUE', string, number][] = [
  ['sup-003', 10, 'BANK', 'NEFT/SIB/88231', 25000],
  ['sup-004', 4, 'BANK', 'RTGS/SIB/90412', 30000],
  ['sup-001', 3, 'CHEQUE', '004398', 20000],
];

export function addPurchaseHistory(db: Database, now: Date = new Date()): Database {
  const dayAt = (daysAgo: number, h: number, m: number) => {
    let d = daysAgo;
    const at = () => {
      const x = new Date(now);
      x.setHours(0, 0, 0, 0);
      x.setDate(x.getDate() - d);
      x.setHours(h, m, 0, 0);
      return x;
    };
    while (at().getDay() === 0) d--; // Sunday: the next working day
    return at();
  };
  const audit: AuditEvent[] = [];
  const log = (at: Date, userId: string, action: string, detail: string, refs: AuditEvent['refs'], role: AuditEvent['role']) =>
    audit.push({ id: `evt-p${String(audit.length + 1).padStart(3, '0')}`, at: at.toISOString(), userId, role, orderId: null, action, detail, refs });
  const item = (sku: string) => db.items.find((i) => i.sku === sku)!;
  const qty = (q: number, sku: string) => `${q} ${item(sku).primaryUom}`;

  const pos: PurchaseOrder[] = [];
  const grns: GoodsReceipt[] = [];
  const bills: PurchaseBill[] = [];

  PLANS.forEach((plan, i) => {
    const n = String(i + 1).padStart(4, '0');
    const supplier = db.suppliers.find((s) => s.id === plan.supplierId)!;
    const inter = supplier.stateCode !== db.settings.companyStateCode;
    const raisedAt = dayAt(plan.raised, 10, 15);
    const sentAt = dayAt(plan.raised, plan.approval ? 15 : 10, 40);
    const poId = `po-h${n}`;
    const lines: PoLine[] = plan.lines.map((l, j) => {
      const it = item(l.sku);
      return { id: `pol-h${n}-${j + 1}`, itemId: it.id, qty: l.qty, rate: it.lastPurchaseRate, gstRate: it.gstRate, ...lineAmounts(l.qty, it.lastPurchaseRate, it.gstRate, inter) };
    });
    const t = orderTotals(lines);
    const po: PurchaseOrder = {
      id: poId, poNo: `PO-H${n}/${fiscalYear(raisedAt)}`, supplierId: supplier.id, godownId: plan.godownId, expectedDate: localDate(dayAt(plan.arrivals[0].daysAgo, 12, 0)), notes: null,
      isInterState: inter, lines, subtotal: t.subtotal, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount, roundOff: t.roundOff, grandTotal: t.grandTotal,
      status: 'SENT', approvalBy: plan.approval ? ARUN : null, approvalAt: plan.approval ? dayAt(plan.raised, 12, 30).toISOString() : null, approvalNote: plan.approval ? 'Festive season stock' : null,
      rejectedBy: null, rejectedAt: null, rejectedNote: null, sentBy: DIVYA, sentAt: sentAt.toISOString(), closedReason: null, closedBy: null, closedAt: null,
      createdBy: DIVYA, createdAt: raisedAt.toISOString(), updatedAt: sentAt.toISOString(),
    };
    pos.push(po);
    const refs = { supplierId: supplier.id, poId };
    log(raisedAt, DIVYA, 'PO_SAVED', `${po.poNo} for ${supplier.name}: ${lines.length} line(s), ${inr(po.grandTotal)}${plan.approval ? ` — above the ${inr(db.settings.poApprovalLimit)} limit, needs supervisor approval` : ''}`, refs, 'PURCHASE');
    if (plan.approval) {
      log(dayAt(plan.raised, 10, 20), DIVYA, 'PO_SUBMITTED', `${po.poNo} (${inr(po.grandTotal)}) sent to the supervisor for approval — above the ${inr(db.settings.poApprovalLimit)} limit`, refs, 'PURCHASE');
      log(dayAt(plan.raised, 12, 30), ARUN, 'PO_APPROVED', `${po.poNo} (${inr(po.grandTotal)}) approved: Festive season stock; purchase can send it`, refs, 'ADMIN');
    }
    log(sentAt, DIVYA, 'PO_SENT', `${po.poNo} sent to ${supplier.name}: ${inr(po.grandTotal)}, expected ${po.expectedDate}${plan.approval ? ' (approved by Arun Varma)' : ''}`, refs, 'PURCHASE');

    plan.arrivals.forEach((a, k) => {
      const gn = String(grns.length + 1).padStart(4, '0');
      const arrivedAt = dayAt(a.daysAgo, 11, 5);
      const inspectedAt = dayAt(a.daysAgo, 12, 20);
      const grn: GoodsReceipt = {
        id: `grn-h${gn}`, grnNo: `GRN-H${gn}/${fiscalYear(arrivedAt)}`, poId, supplierId: supplier.id, godownId: plan.godownId, supplierDocNo: a.doc, supplierDocDate: localDate(arrivedAt),
        vehicleNo: null, notes: null, assignedTo: a.by, status: 'INSPECTED', createdBy: DIVYA, createdAt: arrivedAt.toISOString(), inspectedBy: a.by, inspectedAt: inspectedAt.toISOString(), billId: null,
        lines: plan.lines.map((l, j) => {
          const [delivered, accepted, damaged] = l.deliveries[k];
          const b = db.batches.find((x) => x.batchNumber === l.batch)!;
          return {
            id: `grl-h${gn}-${j + 1}`, poLineId: lines[j].id, itemId: lines[j].itemId, deliveredQty: delivered, receivedQty: delivered, batchNumber: b.batchNumber, expiryDate: b.expiryDate,
            condition: damaged ? 'PACKAGING_DAMAGED' : 'GOOD', acceptedQty: accepted, notAccepted: damaged ? [{ reason: 'DAMAGED', qty: damaged, note: 'Leaking bottles' }] : [], batchId: b.id,
          };
        }),
      };
      grns.push(grn);
      const gRefs = { ...refs, grnId: grn.id };
      log(arrivedAt, DIVYA, 'GRN_RECORDED', `${grn.grnNo}: ${supplier.name} ${a.doc} against ${po.poNo} — ${plan.lines.map((l) => `${qty(l.deliveries[k][0], l.sku)} ${item(l.sku).name}`).join(', ')}; assigned to ${a.by === 'usr-biju' ? 'Biju Thomas' : 'Manoj K'} for inspection`, gRefs, 'PURCHASE');
      for (const gl of grn.lines.filter((x) => x.acceptedQty)) {
        const it = db.items.find((x) => x.id === gl.itemId)!;
        log(inspectedAt, a.by, 'STOCK_RECEIVED', `${grn.grnNo}: +${gl.acceptedQty} ${it.primaryUom} ${it.name} into batch ${gl.batchNumber} (exp ${gl.expiryDate}) at ${db.godowns.find((g) => g.id === plan.godownId)!.name}`, { ...gRefs, batchId: gl.batchId! }, 'INVENTORY');
      }
      const rejected = grn.lines.flatMap((l) => l.notAccepted.map((x) => `${x.qty} ${db.items.find((it) => it.id === l.itemId)!.primaryUom} ${db.items.find((it) => it.id === l.itemId)!.name} (damaged: ${x.note})`));
      const accepted = grn.lines.map((l) => `${l.acceptedQty} ${db.items.find((it) => it.id === l.itemId)!.primaryUom} ${db.items.find((it) => it.id === l.itemId)!.name}`);
      const done = plan.lines.every((l) => l.deliveries.reduce((s, d) => s + d[1], 0) >= l.qty);
      po.status = done ? 'RECEIVED' : 'PARTLY_RECEIVED';
      log(inspectedAt, a.by, 'GRN_INSPECTED', `${grn.grnNo} inspected: accepted ${accepted.join(', ')}${rejected.length ? `; not accepted: ${rejected.join(', ')}` : ''}; ${po.poNo} ${done ? 'received' : 'partly received'}`, gRefs, 'INVENTORY');
    });

    if (plan.shortClose) {
      const at = dayAt(plan.shortClose.daysAgo, 16, 0);
      Object.assign(po, { status: 'CLOSED', closedReason: plan.shortClose.reason, closedBy: DIVYA, closedAt: at.toISOString(), updatedAt: at.toISOString() });
      const open = plan.lines.map((l) => [l, round3(l.qty - l.deliveries.reduce((s, d) => s + d[1], 0))] as const).filter(([, q]) => q > 0);
      log(at, DIVYA, 'PO_SHORT_CLOSED', `${po.poNo} short-closed: ${plan.shortClose.reason}; not coming: ${open.map(([l, q]) => `${qty(q, l.sku)} ${item(l.sku).name}`).join(', ')}`, refs, 'PURCHASE');
    }

    if (plan.bill) {
      const bn = String(bills.length + 1).padStart(4, '0');
      const enteredAt = dayAt(plan.bill.daysAgo, 17, 10);
      const billDate = localDate(enteredAt);
      const poGrns = grns.filter((g) => g.poId === poId);
      const billLines = lines.map((pl, j) => {
        const accepted = round3(poGrns.reduce((s, g) => s + (g.lines[j].acceptedQty ?? 0), 0));
        const billed = plan.bill!.billedQty?.[plan.lines[j].sku] ?? accepted;
        return { poLineId: pl.id, itemId: pl.itemId, qty: billed, rate: pl.rate, gstRate: pl.gstRate, ...lineAmounts(billed, pl.rate, pl.gstRate, inter), expectedQty: accepted, expectedRate: pl.rate, expectedGstRate: pl.gstRate };
      });
      const flags = billLines
        .filter((l) => l.qty !== l.expectedQty)
        .map((l) => ({ kind: 'QTY' as const, itemId: l.itemId, expected: l.expectedQty, billed: l.qty, amount: round2(l.lineTotal - lineAmounts(l.expectedQty, l.rate, l.gstRate, inter).lineTotal) }));
      const bt = orderTotals(billLines);
      const bill: PurchaseBill = {
        id: `pb-h${bn}`, billRef: `PB-H${bn}/${fiscalYear(enteredAt)}`, supplierId: supplier.id, supplierBillNo: plan.bill.no, billDate, dueDate: addDays(billDate, supplier.paymentTermsDays),
        grnIds: poGrns.map((g) => g.id), lines: billLines, isInterState: inter, subtotal: bt.subtotal, cgstAmount: bt.cgstAmount, sgstAmount: bt.sgstAmount, igstAmount: bt.igstAmount,
        roundOff: bt.roundOff, total: bt.grandTotal, supplierTotal: bt.grandTotal, flags, status: flags.length ? 'NOTED' : 'MATCHED', differenceNote: flags.length ? plan.bill.note ?? null : null,
        acceptedBy: null, acceptedAt: null, acceptedNote: null, pending: bt.grandTotal, createdBy: DIVYA, createdAt: enteredAt.toISOString(),
      };
      bills.push(bill);
      for (const g of poGrns) g.billId = bill.id;
      const tax = round2(bill.cgstAmount + bill.sgstAmount + bill.igstAmount);
      const check = flags.length
        ? `3-way check: ${flags.map((f) => `Quantity ${item(plan.lines.find((l) => item(l.sku).id === f.itemId)!.sku).name}: expected ${f.expected}, billed ${f.billed} (+${inr(f.amount)})`).join('; ')} — noted: ${bill.differenceNote}`
        : 'matches the PO and receipts';
      log(enteredAt, DIVYA, 'BILL_ENTERED', `${bill.billRef}: ${supplier.name} bill ${bill.supplierBillNo} of ${billDate}, ${inr(bill.total)} (input ${inter ? 'IGST' : 'CGST + SGST'} ${inr(tax)}) against ${poGrns.map((g) => g.grnNo).join(', ')}; due ${bill.dueDate}; ${check}`, { supplierId: supplier.id, billId: bill.id }, 'PURCHASE');
    }
  });

  db.purchaseOrders.push(...pos);
  db.goodsReceipts.push(...grns);
  db.purchaseBills.push(...bills);

  // Payments, oldest bill first (opening balances included), as the payment screen allocates them.
  const payments: SupplierPayment[] = PAYMENTS.map(([supplierId, daysAgo, mode, reference, amount], i) => {
    const at = dayAt(daysAgo, 15, 30);
    const open = db.purchaseBills.filter((b) => b.supplierId === supplierId && b.pending > 0 && b.createdAt <= at.toISOString()).sort((a, b) => a.billDate.localeCompare(b.billDate));
    let left = amount;
    const allocations = open.flatMap((b) => {
      if (left <= 0) return [];
      const take = round2(Math.min(b.pending, left));
      b.pending = round2(b.pending - take);
      left = round2(left - take);
      return [{ billId: b.id, ref: b.billRef, amount: take }];
    });
    const p: SupplierPayment = {
      id: `pay-h${String(i + 1).padStart(4, '0')}`, voucherNo: `PAY-H${String(i + 1).padStart(4, '0')}/${fiscalYear(at)}`, supplierId, mode, amount, reference,
      bankName: mode === 'CHEQUE' ? 'South Indian Bank' : null, chequeDate: mode === 'CHEQUE' ? localDate(at) : null, fromCounter: false, allocations, note: null, createdBy: DIVYA, createdAt: at.toISOString(),
    };
    const supplier = db.suppliers.find((s) => s.id === supplierId)!;
    const how = mode === 'CHEQUE' ? `cheque ${reference} on South Indian Bank` : `bank transfer ${reference}`;
    log(at, DIVYA, 'SUPPLIER_PAYMENT', `${p.voucherNo}: ${inr(amount)} to ${supplier.name} by ${how} against ${allocations.map((a) => `${a.ref} ${inr(a.amount)}`).join(', ')}`, { supplierId, paymentId: p.id }, 'PURCHASE');
    return p;
  });
  db.supplierPayments.push(...payments);

  db.audit.push(...audit);
  db.audit.sort((a, b) => a.at.localeCompare(b.at));
  return db;
}
