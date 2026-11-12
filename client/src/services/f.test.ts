// F (post-MVP points 12 and 13): Scenario 18 of testing-and-demo-script.md §15d on the demo seed, with
// the numbers it quotes — scan & identify on both desks, a new product, and the customer e-mail outbox.
import { describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { SCAN_SAMPLES } from '../data/scanSamples';
import { recordCollection } from './collections';
import { resetDb } from './db';
import * as email from './email';

import * as orders from './orders';
import * as payables from './payables';
import * as scan from './scan';

const ANJALI = 'usr-anjali';
const DIVYA = 'usr-divya';
const ARUN = 'usr-arun';
const fy = orders.fiscalYear();

const register = (id: string, actor: string) => {
  const s = SCAN_SAMPLES.find((x) => x.id === id)!;
  return scan.registerScan({ file: { name: s.fileName, mimeType: 'image/png', url: s.url, sampleId: s.id }, extraction: structuredClone(s.extraction) }, actor);
};
const linesOf = (id: string, picks: Record<number, string> = {}) =>
  scan.getScan(id, { picks }).analysis.lines.map((l) => ({ lineNo: l.line.lineNo, itemId: l.itemId!, godownId: l.godownId!, quantity: l.qty!, unitPrice: l.rate! }));
const resubmit = (orderId: string, drop: string[] = []) =>
  orders.adjustOrder(
    orderId,
    { adjustedItems: orders.getOrder(orderId).items.filter((l) => !drop.includes(l.itemId)).map((l) => ({ itemId: l.itemId, godownId: l.godownId, quantity: l.requestedQty, unitPrice: l.unitPrice })), resubmitToInventory: true },
    ANJALI,
  );

describe('Scenario 18 (testing-and-demo-script.md §15d) on the demo seed', () => {
  it('replays scan & identify and the e-mail outbox with the numbers it quotes', async () => {
    resetDb(buildDemoSeed());
    // The app's first scheduled run: overdue reminders for the opening bills and September's statements.
    expect(email.runScheduledEmails()).toEqual({ overdue: 5, statements: 7, skipped: 4 });
    await email.processOutbox();
    expect(email.emailOutbox().counts).toMatchObject({ NOT_SENT: 8, SKIPPED: 4, QUEUED: 0 });

    // Step 1-3: the handwritten order, a new product, the draft.
    const a = register('order-notepad-seapearl', ANJALI);
    expect(a).toMatchObject({ scanNo: `SCN-00001/${fy}`, status: 'NEEDS_REVIEW' });
    const req = scan.requestProduct({ name: 'Amul Butter 500g', primaryUom: 'Nos', gstRate: 12, hsnCode: '0405', shortCode: 'ABU', group: 'Dairy', source: { scanId: a.id, lineNo: 6 } }, ANJALI);
    expect(req.requestNo).toBe('NPR-0001');
    const { item } = scan.approveProduct(req.id, { purchaseRate: 240, sellingPrice: 285 }, DIVYA);
    expect(item).toMatchObject({ sku: 'CTL1003', shortCode: 'ABU' });
    const r1 = scan.convertToOrder(a.id, { customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', lines: linesOf(a.id, { 5: 'item-ctl1001' }) }, ANJALI);
    expect(orders.getOrder(r1.orderId)).toMatchObject({ orderNo: 'ORD-2026-0001', status: 'DRAFT', grandTotal: 18801 });
    expect(() => resubmit(r1.orderId)).toThrow(/Amul Butter 500g: requested 10 but only 0/);
    expect(resubmit(r1.orderId, [item.id])).toMatchObject({ status: 'PENDING_INVENTORY', grandTotal: 15609 });

    // Step 4: the WhatsApp order, matched by phone; the credit check warns.
    const b = register('order-whatsapp-seabreeze', ANJALI);
    expect(b.status).toBe('READ');
    const r2 = scan.convertToOrder(b.id, { customerId: 'cust-001', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', lines: linesOf(b.id) }, ANJALI);
    expect(resubmit(r2.orderId)).toMatchObject({ status: 'PENDING_INVENTORY', grandTotal: 7807 });
    expect(orders.getOrder(r2.orderId)).toMatchObject({ orderNo: 'ORD-2026-0002', creditStatus: 'WARNED' });
    expect(email.emailOutbox({ event: 'CREDIT_HOLD' }).rows).toHaveLength(0);

    // Step 5: the supplier's tax invoice → PB-00001 waiting for the supervisor.
    const c = register('bill-kcc-0457', DIVYA);
    expect(c.scanNo).toBe(`SCN-00003/${fy}`);
    const an = scan.getScan(c.id).analysis;
    const matched = an.lines.filter((l) => l.poLineId);
    const bill = scan.convertToBill(
      c.id,
      {
        bill: { supplierId: 'sup-001', supplierBillNo: 'KCC/26-27/0457', billDate: '2026-10-24', grnIds: an.grn!.ids, lines: matched.map((l) => ({ poLineId: l.poLineId!, qty: l.qty!, rate: l.rate!, gstRate: 5 })), supplierTotal: 7879 },
        lineMap: matched.map((l) => ({ lineNo: l.line.lineNo, poLineId: l.poLineId! })),
        skipped: [{ lineNo: 3, reason: 'Not ordered; drumsticks returned with the driver' }],
      },
      DIVYA,
    );
    expect(bill).toMatchObject({ billRef: `PB-00001/${fy}`, status: 'AWAITING_ACCEPTANCE' });
    expect(payables.getBill(bill.billId)).toMatchObject({ total: 7879, flagTexts: [expect.stringMatching(/Rate Chicken Breast Boneless 2kg: expected ₹512.00, billed ₹525.00 \(\+₹54.60\)/), expect.stringMatching(/Bill total: expected ₹5,380.00, billed ₹7,879.00 \(\+₹2,499.00\)/)] });
    payables.acceptBillDifference(bill.billId, { note: 'Breast price rise agreed; drumsticks returned' }, ARUN);

    // Step 6: a collection's receipt e-mail; an address added; a notice to HoReCa.
    recordCollection({ customerId: 'cust-005', allocation: 'OLDEST_FIRST', components: [{ mode: 'CHEQUE', amount: 10000, reference: '123456' }] }, ANJALI);
    const receipt = email.emailOutbox({ event: 'RECEIPT' }).rows[0];
    expect(receipt).toMatchObject({ subject: `Payment received: receipt RCT-00001/${fy}`, to: 'stores@hotelseapearl.demo' });
    await email.processOutbox();
    expect(email.emailMessage(receipt.id)).toMatchObject({ status: 'NOT_SENT', reason: 'Not sent: delivery not configured' });
    email.updateCustomerEmail('cust-003', { email: 'orders@thechinesebox.demo' }, ANJALI);
    expect(email.customersWithoutEmail().map((x) => x.name)).toEqual(['CASH SALES (Counter)', 'Saatvik Foods (Blocked Overdue Demo)']);
    const n = email.sendNotice({ title: 'Holiday on 2 November', body: 'Our godowns and counter are closed on 2 November.', audience: { kind: 'TYPES', types: ['HORECA'] } }, ARUN);
    expect(n).toMatchObject({ queued: 4, skipped: 1, notice: { noticeNo: 'NTC-0001' } });
  });
});
