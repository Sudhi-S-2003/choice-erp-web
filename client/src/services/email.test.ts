// F (point 12): customer e-mail — events queued where they happen, dedupe, skips, templates and merge
// fields, the scheduled reminders and statements, notices, the sender with retries, roles and audit.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSeed } from '../data/seed';
import { recordCollection } from './collections';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import * as email from './email';
import * as inventory from './inventory';
import { MAX_ATTEMPTS, backoffMs, notConfiguredSender, type MailSender } from './mailSender';
import * as orders from './orders';
import { loadAndRelease } from './testkit';
import type { Database, EmailMessage } from '../types';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';
const ADMIN = 'usr-arun';
const MD = 'usr-mohan';
const RAJESH = 'usr-rajesh';
const POD = 'data:image/jpeg;base64,AAAA';

const db = () => getDb() as Database;
const lastEvent = () => db().audit[db().audit.length - 1];
const outbox = () => db().emailOutbox;
const of = (event: EmailMessage['event']) => outbox().filter((m) => m.event === event);

const verify = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: orders.getOrder(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

function verifiedOrder(customerId: string, paymentMode: 'CASH' | 'CREDIT', quantity = 2) {
  const o = orders.createOrder({ customerId, priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode, submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity, unitPrice: 180 }] }, BILLING);
  verify(o.id);
  return o.id;
}

const settings = () => structuredClone(db().emailSettings);

beforeEach(() => resetDb(buildSeed()));

describe('events queue where they happen', () => {
  it('release queues an invoice copy per invoice with its PDF, inside the same save; a customer without an address is skipped', () => {
    const sea = verifiedOrder('cust-005', 'CREDIT');
    const box = verifiedOrder('cust-003', 'CASH'); // The Chinese Box has no e-mail address
    expect(outbox()).toHaveLength(0);
    const t = loadAndRelease({ vehicleId: 'veh-bolero', driverId: 'usr-suresh', routeName: 'R', stops: [{ orderId: sea, priority: 1 }, { orderId: box, priority: 2 }] }, BILLING);
    const [a, b] = of('INVOICE');
    const inv = orders.getOrder(sea).invoiceNo!;
    expect(a).toMatchObject({
      status: 'QUEUED',
      to: 'stores@hotelseapearl.demo',
      fromName: 'Choice Trade Links',
      fromAddress: 'no-reply@choicetradelinks.demo',
      replyTo: 'accounts@choicetradelinks.demo',
      subject: `Invoice ${inv} from Choice Trade Links`,
      attachments: [{ name: `Invoice ${inv.replace('/', '-')}.pdf`, kind: 'INVOICE_PDF', refId: sea }],
      refs: { orderId: sea, tripId: t.tripId },
      triggeredBy: BILLING,
      dedupeKey: `INVOICE:${sea}`,
      messageNo: 'EM-000001',
    });
    expect(a.body).toMatch(/Dear Hotel Sea Pearl,/);
    expect(a.body).toMatch(/payable by \d{2} \w{3} \d{4}/); // on account: due after the credit days
    expect(a.body).toMatch(/--\nThis is an automated message/);
    expect(a.body).not.toMatch(/[{}]/);
    expect(b).toMatchObject({ status: 'SKIPPED', to: null, reason: email.SKIP_NO_ADDRESS, nextAttemptAt: null });
    expect(b.body).toMatch(/payable on delivery/);
    // Automatic e-mails are recorded in the outbox, not repeated in the activity log.
    expect(db().audit.some((e) => e.action.startsWith('EMAIL'))).toBe(false);
  });

  it('a counter sale queues the invoice and the receipt; delivery queues the receipt and the POD confirmation', () => {
    orders.createCounterSale(
      { customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 2, unitPrice: 28.8 }] },
      { components: [{ mode: 'CASH', amount: 60 }, { mode: 'UPI', amount: 5, reference: 'UPI/1' }] },
      BILLING,
    );
    expect(outbox().map((m) => m.event)).toEqual(['INVOICE', 'RECEIPT']);
    expect(of('RECEIPT')[0].body).toMatch(/We have received ₹65.00 \(cash ₹60.00, UPI ₹5.00\)/);
    expect(of('INVOICE')[0].body).toMatch(/payable on receipt \(paid\)/);

    const cod = verifiedOrder('cust-005', 'CASH');
    const t = loadAndRelease({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'R', stops: [{ orderId: cod, priority: 1 }] }, BILLING);
    dispatch.startTrip(t.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, RAJESH);
    const due = orders.getOrder(cod).grandTotal;
    dispatch.deliverOrder(cod, { podPhotoUrl: POD, receiverName: 'Joseph', collection: [{ mode: 'CASH', amount: due }] }, RAJESH);
    const delivered = of('DELIVERY')[0];
    expect(delivered).toMatchObject({ triggeredBy: RAJESH, attachments: [{ kind: 'POD_PHOTO', refId: cod }], refs: { orderId: cod, tripId: t.tripId } });
    expect(delivered.body).toMatch(/received by Joseph/);
    expect(email.emailMessage(delivered.id).podPhotoUrl).toBe(POD);
    expect(of('RECEIPT')).toHaveLength(2);
  });

  it('a collection queues a receipt with the bills it settled and the new outstanding', () => {
    recordCollection({ customerId: 'cust-005', allocation: 'OLDEST_FIRST', components: [{ mode: 'CHEQUE', amount: 10000, reference: '123456' }] }, BILLING);
    const [m] = of('RECEIPT');
    expect(m.body).toMatch(/₹10,000.00 \(cheque ₹10,000.00 no. 123456\) .* against FW-05540\/26-27/);
    expect(m.body).toMatch(/outstanding with us is now ₹1,10,000.00/);
  });

  it('credit hold tells the customer; the warning goes once between payments', () => {
    // ABC Food Services: ₹4,92,000 of ₹5,00,000 — a credit order over the limit is held.
    const held = orders.createOrder({ customerId: 'cust-002', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 50, unitPrice: 180 }] }, BILLING);
    expect(held.status).toBe('CREDIT_HOLD');
    expect(of('CREDIT_HOLD')[0]).toMatchObject({ to: 'purchase@abcfoodservices.demo', refs: { orderId: held.id } });
    expect(of('CREDIT_HOLD')[0].body).toMatch(/on hold for credit approval: Exceeds credit limit by/);

    // Hotel Sea Pearl at 40%: lower the warning to 40% and invoice on credit → warned once.
    email.updateEmailSettings({ ...settings(), creditWarnPct: 40 }, ADMIN);
    const onCredit = () =>
      orders.createCounterSale(
        { customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 2, unitPrice: 180 }] },
        { components: [], creditAmount: 378 },
        BILLING,
      );
    onCredit();
    expect(of('CREDIT_WARNING')).toHaveLength(1);
    expect(of('CREDIT_WARNING')[0].subject).toBe('Your credit with Choice Trade Links is 40% used');
    onCredit();
    expect(of('CREDIT_WARNING')).toHaveLength(1); // still the same stretch: no second warning
    recordCollection({ customerId: 'cust-005', allocation: 'OLDEST_FIRST', components: [{ mode: 'BANK', amount: 1000, reference: 'UTR1' }] }, BILLING);
    onCredit();
    expect(of('CREDIT_WARNING')).toHaveLength(2); // paid, still above: warned again
  });

  it('an event switched off is recorded as skipped, with the reason', () => {
    email.updateEmailSettings({ ...settings(), events: { ...settings().events, INVOICE: false } }, ADMIN);
    const sea = verifiedOrder('cust-005', 'CASH');
    loadAndRelease({ vehicleId: 'veh-bolero', driverId: 'usr-suresh', routeName: 'R', stops: [{ orderId: sea, priority: 1 }] }, BILLING);
    expect(of('INVOICE')[0]).toMatchObject({ status: 'SKIPPED', reason: email.SKIP_SWITCHED_OFF, to: 'stores@hotelseapearl.demo' });
  });

  it('the same event never queues twice', () => {
    const order = db().orders[0] ?? null;
    expect(order).toBeNull();
    const sea = verifiedOrder('cust-005', 'CASH');
    loadAndRelease({ vehicleId: 'veh-bolero', driverId: 'usr-suresh', routeName: 'R', stops: [{ orderId: sea, priority: 1 }] }, BILLING);
    const o = db().orders.find((x) => x.id === sea)!;
    const again = email.queueEmail(db(), { event: 'INVOICE', dedupeKey: `INVOICE:${sea}`, customer: db().customers.find((c) => c.id === o.customerId)!, ctx: {}, triggeredBy: BILLING });
    expect(again).toBeNull();
  });
});

describe('scheduled e-mails', () => {
  it('overdue reminders: the stage each bill has reached, once per bill per stage; statements for credit customers', () => {
    const now = new Date();
    const first = email.runScheduledEmails(now);
    // Opening bills past due: OLDSKOOL FW-05391 (12 days → stage 7), ABC FW-05233 (8 → 7), Lulu FW-05098 (7 → 7),
    // Saatvik FW-05420 (9 → 7) and FW-04987 (47 → 30). Statements: the seven credit customers.
    const overdue = of('OVERDUE').map((m) => [db().bills.find((b) => b.id === m.refs.billId)!.ref, m.dedupeKey.split(':')[2], m.status]);
    expect(overdue).toEqual(
      expect.arrayContaining([
        ['FW-05391/26-27', '7', 'QUEUED'],
        ['FW-04987/26-27', '30', 'SKIPPED'], // Saatvik has no address
      ]),
    );
    expect(first.overdue).toBe(overdue.length);
    expect(first.statements).toBe(7);
    expect(of('STATEMENT')[0].attachments[0].name).toMatch(/^Statement CUST-001 \d{4}-\d{2}\.pdf$/);
    expect(of('STATEMENT')[0].body).toMatch(/balance at the end of the month was ₹/);
    expect(lastEvent()).toMatchObject({ action: 'EMAIL_SCHEDULE_RUN', userId: 'system' });
    expect(lastEvent()!.detail).toMatch(/Scheduled e-mails: \d+ overdue reminder\(s\), 7 statement\(s\) for .*; \d+ skipped \(no e-mail address\)/);
    const n = outbox().length;
    const auditN = db().audit.length;
    expect(email.runScheduledEmails(now)).toEqual({ overdue: 0, statements: 0, skipped: 0 });
    expect([outbox().length, db().audit.length]).toEqual([n, auditN]); // nothing new, nothing written
    // Eight days on, FW-05391 (now 20 days overdue) reaches the 15-day stage.
    email.runScheduledEmails(new Date(now.getTime() + 8 * 86400000));
    expect(of('OVERDUE').filter((m) => m.dedupeKey.startsWith(`OVERDUE:bill-fw-05391:`)).map((m) => m.dedupeKey.split(':')[2])).toEqual(['7', '15']);
  });

  it('switched-off scheduled events are not evaluated, and are picked up once switched on', () => {
    email.updateEmailSettings({ ...settings(), events: { ...settings().events, OVERDUE: false, STATEMENT: false } }, ADMIN);
    expect(email.runScheduledEmails()).toEqual({ overdue: 0, statements: 0, skipped: 0 });
    email.updateEmailSettings({ ...settings(), events: { ...settings().events, OVERDUE: true } }, ADMIN);
    expect(email.runScheduledEmails().overdue).toBeGreaterThan(0);
  });
});

describe('the sender', () => {
  const queueOne = () => {
    recordCollection({ customerId: 'cust-005', allocation: 'OLDEST_FIRST', components: [{ mode: 'CASH', amount: 100 }] }, BILLING);
    return of('RECEIPT')[0].id;
  };
  const msg = (id: string) => outbox().find((m) => m.id === id)!;

  it('with delivery not configured, queued mail ends Not sent, honestly', async () => {
    const id = queueOne();
    expect(await email.processOutbox(notConfiguredSender)).toEqual({ attempted: 1 });
    expect(msg(id)).toMatchObject({ status: 'NOT_SENT', reason: 'Not sent: delivery not configured', attempts: 1, nextAttemptAt: null });
    expect(msg(id).history.map((h) => h.status)).toEqual(['QUEUED', 'NOT_SENT']);
    expect(await email.processOutbox(notConfiguredSender)).toEqual({ attempted: 0 });
  });

  it('retries a temporary failure with backoff, then gives up; a provider that accepts marks it sent', async () => {
    const id = queueOne();
    let t = Date.now();
    const flaky: MailSender = { name: 'test', configured: true, send: async () => ({ ok: false, retryable: true, code: 'TIMEOUT', message: 'timed out' }) };
    await email.processOutbox(flaky, () => new Date(t));
    expect(msg(id)).toMatchObject({ status: 'QUEUED', attempts: 1 });
    expect(new Date(msg(id).nextAttemptAt!).getTime() - t).toBe(backoffMs(1));
    expect(await email.processOutbox(flaky, () => new Date(t))).toEqual({ attempted: 0 }); // not due yet
    for (let k = 2; k <= MAX_ATTEMPTS; k++) {
      t += backoffMs(k - 1);
      await email.processOutbox(flaky, () => new Date(t));
    }
    expect(msg(id)).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS, reason: `Gave up after ${MAX_ATTEMPTS} attempts: timed out` });

    const ok: MailSender = { name: 'test', configured: true, send: async (m) => ({ ok: true, providerMessageId: `prov-${m.id}` }) };
    email.requeueEmails({ ids: [id] }, ADMIN);
    await email.processOutbox(ok);
    expect(msg(id)).toMatchObject({ status: 'SENT', providerMessageId: `prov-${id}`, reason: null });
  });

  it('a message is claimed before sending, so two runs never send it twice', async () => {
    queueOne();
    let sends = 0;
    const slow: MailSender = { name: 'test', configured: true, send: async () => (sends++, await new Promise((r) => setTimeout(r, 5)), { ok: true, providerMessageId: 'x' }) };
    await Promise.all([email.processOutbox(slow), email.processOutbox(slow)]);
    expect(sends).toBe(1);
  });

  it('re-queueing is the supervisor’s; a skipped e-mail goes again once the customer has an address', () => {
    orders.createCounterSale(
      { customerId: 'cust-003', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 1, unitPrice: 28.8 }] },
      { components: [{ mode: 'CASH', amount: 32 }] },
      BILLING,
    );
    const skipped = of('INVOICE')[0];
    expect(skipped.status).toBe('SKIPPED');
    expect(() => email.requeueEmails({ ids: [skipped.id] }, BILLING)).toThrow(/Only the supervisor/);
    expect(() => email.requeueEmails({ ids: [skipped.id] }, ADMIN)).toThrow(/still has no e-mail address/);
    email.updateCustomerEmail('cust-003', { email: ' Orders@ChineseBox.demo ' }, BILLING);
    expect(email.customersWithoutEmail().map((c) => c.code)).toEqual(['CUST-006', 'CUST-007']);
    email.requeueEmails({ ids: [skipped.id] }, ADMIN);
    expect(outbox().find((m) => m.id === skipped.id)).toMatchObject({ status: 'QUEUED', to: 'orders@chinesebox.demo' });
    expect(lastEvent()).toMatchObject({ action: 'EMAIL_REQUEUED', userId: ADMIN });
    expect(() => email.requeueEmails({ ids: [skipped.id] }, ADMIN)).toThrow(/only not sent, failed or skipped/);
  });
});

describe('templates and merge fields', () => {
  it('refuses unknown merge fields, fields of another event, and broken braces', () => {
    expect(email.templateErrors('INVOICE', 'Hi {customer}, {invoiceNo}')).toEqual([]);
    expect(email.templateErrors('INVOICE', 'Hi {custmer}')).toEqual(['Unknown merge field {custmer}']);
    expect(email.templateErrors('INVOICE', 'Receipt {receiptNo}')).toEqual(['{receiptNo} isn’t available in invoice copy e-mails']);
    expect(email.templateErrors('NOTICE', 'Hi {customer')).toEqual(['A merge field is missing a { or }']);
    expect(email.templateErrors('NOTICE', 'Hi {}')).toEqual(['Empty merge field {}']);
    expect(() => email.saveTemplate('INVOICE', { subject: 'Bill {billRef}', body: 'x' }, ADMIN)).toThrow(/\{billRef\} isn’t available/);
    for (const e of email.EMAIL_EVENTS) expect([...email.templateErrors(e, email.DEFAULT_TEMPLATES[e].subject), ...email.templateErrors(e, email.DEFAULT_TEMPLATES[e].body)]).toEqual([]);
  });

  it('saving and resetting are the supervisor’s and audited; saving the default text drops the custom copy', () => {
    const custom = { subject: 'Your bill {invoiceNo}', body: 'Hello {customer}, invoice {invoiceNo} for {amount}.' };
    expect(() => email.saveTemplate('INVOICE', custom, BILLING)).toThrow(/Only the supervisor/);
    email.saveTemplate('INVOICE', custom, ADMIN);
    expect(email.listTemplates().find((t) => t.event === 'INVOICE')).toMatchObject({ isDefault: false, subject: custom.subject, updatedBy: 'Arun Varma' });
    expect(lastEvent()).toMatchObject({ action: 'EMAIL_TEMPLATE_SAVED' });
    const sea = verifiedOrder('cust-005', 'CASH');
    loadAndRelease({ vehicleId: 'veh-bolero', driverId: 'usr-suresh', routeName: 'R', stops: [{ orderId: sea, priority: 1 }] }, BILLING);
    expect(of('INVOICE')[0].subject).toBe(`Your bill ${orders.getOrder(sea).invoiceNo}`);
    email.resetTemplate('INVOICE', ADMIN);
    expect(email.listTemplates().find((t) => t.event === 'INVOICE')!.isDefault).toBe(true);
    expect(lastEvent()).toMatchObject({ action: 'EMAIL_TEMPLATE_RESET' });
    email.saveTemplate('NOTICE', email.DEFAULT_TEMPLATES.NOTICE, ADMIN); // same as the default: no change
    expect(db().emailTemplates).toHaveLength(0);
  });

  it('previews with real data and shows errors without saving', () => {
    recordCollection({ customerId: 'cust-005', allocation: 'OLDEST_FIRST', components: [{ mode: 'UPI', amount: 500, reference: 'UPI/9' }] }, BILLING);
    const p = email.previewTemplate('RECEIPT', { subject: 'Receipt {receiptNo}', body: 'Thanks {customer}. {oops}' });
    expect(p).toMatchObject({ subject: expect.stringMatching(/^Receipt RCT-00001\//), customerName: 'Hotel Sea Pearl', to: 'stores@hotelseapearl.demo', errors: ['Unknown merge field {oops}'] });
    expect(p.source).toMatch(/receipt RCT-00001/);
    for (const e of email.EMAIL_EVENTS) {
      const d = email.previewTemplate(e, email.DEFAULT_TEMPLATES[e]);
      expect(d.errors).toEqual([]);
      expect(d.subject + d.body).not.toMatch(/[{}]/);
    }
    expect(db().emailTemplates).toHaveLength(0);
  });
});

describe('settings, addresses, notices and roles', () => {
  it('settings are the supervisor’s, validated, and every change is logged', () => {
    expect(() => email.updateEmailSettings(settings(), BILLING)).toThrow(/Only the supervisor/);
    expect(() => email.updateEmailSettings({ ...settings(), overdueDays: [15, 7] }, ADMIN)).toThrow(/must go up/);
    expect(() => email.updateEmailSettings({ ...settings(), senderAddress: 'no-reply' }, ADMIN)).toThrow(/valid sender e-mail/);
    expect(() => email.updateEmailSettings({ ...settings(), creditWarnPct: 0 }, ADMIN)).toThrow(/between 1 and 100%/);
    email.updateEmailSettings({ ...settings(), creditWarnPct: 85, overdueDays: [10, 20, 45], events: { ...settings().events, DELIVERY: false } }, ADMIN);
    expect(lastEvent()).toMatchObject({ action: 'EMAIL_SETTINGS_CHANGED', detail: 'credit warning %: 80 → 85; reminder days: 7 / 15 / 30 → 10 / 20 / 45; Delivery confirmation off' });
  });

  it('a customer’s address: billing or the supervisor, validated, blank clears it', () => {
    expect(() => email.updateCustomerEmail('cust-005', { email: 'not-an-address' }, BILLING)).toThrow(/valid e-mail address/);
    expect(() => email.updateCustomerEmail('cust-005', { email: 'a@b.demo' }, GODOWN)).toThrow(/Only billing staff or the supervisor/);
    email.updateCustomerEmail('cust-005', { email: '' }, ADMIN);
    expect(db().customers.find((c) => c.id === 'cust-005')!.email).toBeNull();
    expect(lastEvent()).toMatchObject({ action: 'CUSTOMER_EMAIL_CHANGED', detail: 'Hotel Sea Pearl (CUST-005): stores@hotelseapearl.demo → — (cleared)', refs: { customerId: 'cust-005' } });
  });

  it('notices go to all customers or a group, skipping those without an address', () => {
    const notice = { title: 'Holiday on 2 November', body: 'Closed on 2 November.', audience: { kind: 'TYPES', types: ['HORECA'] } };
    expect(() => email.sendNotice(notice, MD)).toThrow(/Only the supervisor/);
    const preview = email.previewNotice(notice);
    expect(preview.recipients.map((r) => r.code)).toEqual(['CUST-001', 'CUST-002', 'CUST-005', 'CUST-007', 'CUST-008']);
    expect(preview.body).toMatch(/Closed on 2 November\./);
    const r = email.sendNotice(notice, ADMIN);
    expect(r).toMatchObject({ queued: 4, skipped: 1, notice: { noticeNo: 'NTC-0001', recipients: 5 } });
    expect(of('NOTICE')[0]).toMatchObject({ subject: 'Holiday on 2 November', refs: { noticeId: r.notice.id } });
    expect(lastEvent()).toMatchObject({ action: 'NOTICE_SENT', refs: { noticeId: r.notice.id } });
    expect(() => email.sendNotice({ ...notice, audience: { kind: 'CUSTOMERS', customerIds: [] } }, ADMIN)).toThrow(/at least one customer/);
    email.updateEmailSettings({ ...settings(), events: { ...settings().events, NOTICE: false } }, ADMIN);
    expect(() => email.sendNotice(notice, ADMIN)).toThrow(/switched off/);
  });

  it('the outbox filters by event, customer and status', () => {
    recordCollection({ customerId: 'cust-005', allocation: 'OLDEST_FIRST', components: [{ mode: 'CASH', amount: 100 }] }, BILLING);
    email.runScheduledEmails();
    const all = email.emailOutbox();
    expect(all.total).toBe(outbox().length);
    expect(all.sender).toEqual({ name: 'none', configured: false });
    expect(email.emailOutbox({ event: 'RECEIPT' }).rows).toHaveLength(1);
    expect(email.emailOutbox({ customerId: 'cust-007' }).rows.every((m) => m.customerName === 'Saatvik Foods (Blocked Overdue Demo)')).toBe(true);
    expect(email.emailOutbox({ status: 'SKIPPED' }).rows.every((m) => m.status === 'SKIPPED')).toBe(true);
    expect(all.rows[0].triggeredByName).toBe('System (scheduled)');
  });
});
