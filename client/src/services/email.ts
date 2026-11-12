// F (point 12): customer e-mail from a no-reply address. Production-shaped, delivery OFF.
//
//   Events are queued where they happen, inside the same transaction as the business action, so an
//   e-mail exists exactly when its invoice / receipt / delivery / credit hold does:
//     invoice copy  — release (dispatch, a stop added on the road) and counter sales / pickups
//     receipt       — counter, delivery and collection receipts
//     credit        — a warning when outstanding reaches settings.creditWarnPct of the limit (once
//                     between two payments), and a notice when an order goes on credit hold
//     delivery      — the POD, with the photo as the attachment
//   Scheduled e-mails (overdue reminders at 7 / 15 / 30 days, the monthly statement) come from
//   `runScheduledEmails`, which a server cron runs in Phase 2 and the app runs on start and every 15 min.
//   Notices are composed by the supervisor for all customers or a group.
//
//   Every e-mail is rendered from its template and lands in the outbox: QUEUED, or SKIPPED with a reason
//   (no address on file, or the event switched off). Dedupe keys make sure an event never queues twice.
//   `processOutbox` hands QUEUED mail to the MailSender (services/mailSender.ts) with retries and backoff;
//   today's sender refuses everything as "delivery not configured", so mail ends NOT_SENT.
//
//   The outbox is the e-mail audit trail: each message keeps who raised it, when, and every status
//   change. People's actions on e-mail (settings, templates, notices, addresses, re-queues) go to the
//   activity log as well.
import { round2 } from '../lib/calc';
import { formatDate, formatDateTime } from '../lib/format';
import type { Customer, CustomerBill, Database, EmailAttachment, EmailEvent, EmailMessage, EmailStatus, EmailTemplate, Receipt, SalesOrder } from '../types';
import { buildLedger } from './collections';
import { ageBills } from './credit';
import { bookReady, getDb, isOffline, nowIso, subscribe, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { MAX_ATTEMPTS, NOT_CONFIGURED, backoffMs, mailSender, type MailSender, type OutgoingMail, type SendResult } from './mailSender';
import { audit, findCustomer, inr } from './orders';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requirePermission } from './roles';
import { customerEmailSchema, emailSettingsSchema, emailTemplateSchema, noticeSchema, parse, requeueSchema, type NoticeInput } from './schemas';
import { invoicingCompany } from './views';

export const EMAIL_EVENTS: EmailEvent[] = ['INVOICE', 'RECEIPT', 'CREDIT_WARNING', 'CREDIT_HOLD', 'OVERDUE', 'STATEMENT', 'DELIVERY', 'NOTICE'];

export const EVENT_LABEL: Record<EmailEvent, string> = {
  INVOICE: 'Invoice copy',
  RECEIPT: 'Payment receipt',
  CREDIT_WARNING: 'Credit-limit warning',
  CREDIT_HOLD: 'Credit hold',
  OVERDUE: 'Overdue reminder',
  STATEMENT: 'Monthly statement',
  DELIVERY: 'Delivery confirmation',
  NOTICE: 'Notice from management',
};

export const EVENT_WHEN: Record<EmailEvent, string> = {
  INVOICE: 'When an invoice is issued: at release for deliveries, at payment for counter sales. The invoice PDF is attached.',
  RECEIPT: 'When a receipt is issued: counter, cash on delivery, or a payment against old bills.',
  CREDIT_WARNING: 'When the outstanding reaches the warning % of the credit limit; once until the customer pays again.',
  CREDIT_HOLD: 'When a credit order goes on hold for the supervisor’s approval.',
  OVERDUE: 'Each reminder stage (days past the due date), once per bill per stage. Checked every 15 minutes.',
  STATEMENT: 'At the start of each month, last month’s statement for every credit customer.',
  DELIVERY: 'When the driver completes a delivery; the POD photo is attached.',
  NOTICE: 'When the supervisor sends a notice to all customers or a group.',
};

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = {
  QUEUED: 'Queued',
  SENDING: 'Sending',
  SENT: 'Sent',
  NOT_SENT: 'Not sent',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
};

// ---------------------------------------------------------------------------
// Merge fields and templates
// ---------------------------------------------------------------------------

export const MERGE_FIELDS: Record<string, string> = {
  customer: 'Customer name',
  customerCode: 'Customer code',
  company: 'Our company name',
  companyPhone: 'Our phone number',
  amount: 'Amount (₹)',
  orderNo: 'Order number',
  invoiceNo: 'Invoice number',
  invoiceDate: 'Invoice date',
  dueDate: 'Due date',
  receiptNo: 'Receipt number',
  receiptDate: 'Receipt date',
  paymentModes: 'How it was paid',
  outstanding: 'Outstanding now (₹)',
  creditLimit: 'Credit limit (₹)',
  utilisation: 'Credit used (%)',
  available: 'Credit still available (₹)',
  holdReason: 'Why the order is on hold',
  billRef: 'Bill number',
  billDate: 'Bill date',
  overdueDays: 'Days past due',
  statementMonth: 'Statement month',
  closingBalance: 'Balance at month end (₹)',
  openBills: 'Open bills (count)',
  deliveredAt: 'Delivered at',
  receiverName: 'Received by',
  noticeTitle: 'Notice title',
  noticeBody: 'Notice text',
};

const COMMON = ['customer', 'customerCode', 'company', 'companyPhone'];

export const EVENT_FIELDS: Record<EmailEvent, string[]> = {
  INVOICE: [...COMMON, 'invoiceNo', 'invoiceDate', 'amount', 'dueDate', 'orderNo'],
  RECEIPT: [...COMMON, 'receiptNo', 'receiptDate', 'amount', 'paymentModes', 'invoiceNo', 'outstanding'],
  CREDIT_WARNING: [...COMMON, 'outstanding', 'creditLimit', 'utilisation', 'available'],
  CREDIT_HOLD: [...COMMON, 'orderNo', 'amount', 'holdReason', 'outstanding', 'creditLimit'],
  OVERDUE: [...COMMON, 'billRef', 'billDate', 'dueDate', 'amount', 'overdueDays', 'outstanding'],
  STATEMENT: [...COMMON, 'statementMonth', 'closingBalance', 'outstanding', 'openBills'],
  DELIVERY: [...COMMON, 'orderNo', 'invoiceNo', 'deliveredAt', 'receiverName', 'amount'],
  NOTICE: [...COMMON, 'noticeTitle', 'noticeBody'],
};

export const DEFAULT_TEMPLATES: Record<EmailEvent, { subject: string; body: string }> = {
  INVOICE: {
    subject: 'Invoice {invoiceNo} from {company}',
    body: 'Dear {customer},\n\nThank you for your order {orderNo}. Please find attached a copy of invoice {invoiceNo} dated {invoiceDate} for {amount}, payable {dueDate}.\n\nRegards,\n{company}\n{companyPhone}',
  },
  RECEIPT: {
    subject: 'Payment received: receipt {receiptNo}',
    body: 'Dear {customer},\n\nWe have received {amount} ({paymentModes}) on {receiptDate} against {invoiceNo}. Your receipt number is {receiptNo}.\n\nYour outstanding with us is now {outstanding}.\n\nThank you,\n{company}',
  },
  CREDIT_WARNING: {
    subject: 'Your credit with {company} is {utilisation} used',
    body: 'Dear {customer},\n\nYour outstanding is {outstanding} against a credit limit of {creditLimit} ({utilisation} used); {available} is still available.\n\nTo keep your deliveries on credit without interruption, please arrange a payment against your oldest bills.\n\nRegards,\nAccounts, {company}\n{companyPhone}',
  },
  CREDIT_HOLD: {
    subject: 'Order {orderNo} is on hold',
    body: 'Dear {customer},\n\nYour order {orderNo} for {amount} is on hold for credit approval: {holdReason}.\n\nYour outstanding is {outstanding} against a limit of {creditLimit}. A payment, or a call to our accounts team, will release it.\n\nRegards,\nAccounts, {company}\n{companyPhone}',
  },
  OVERDUE: {
    subject: 'Reminder: bill {billRef} is {overdueDays} days overdue',
    body: 'Dear {customer},\n\nOur bill {billRef} dated {billDate} for {amount} was due on {dueDate} and is now {overdueDays} days overdue.\n\nPlease arrange the payment at the earliest. If you have already paid, kindly share the payment details so we can match it.\n\nTotal outstanding: {outstanding}.\n\nRegards,\nAccounts, {company}\n{companyPhone}',
  },
  STATEMENT: {
    subject: 'Statement of account for {statementMonth}',
    body: 'Dear {customer},\n\nPlease find attached your statement of account for {statementMonth}. The balance at the end of the month was {closingBalance}.\n\nToday you have {openBills} open bill(s) with {outstanding} outstanding.\n\nRegards,\nAccounts, {company}',
  },
  DELIVERY: {
    subject: 'Delivered: {invoiceNo}',
    body: 'Dear {customer},\n\nYour order {orderNo} (invoice {invoiceNo}, {amount}) was delivered at {deliveredAt} and received by {receiverName}. The proof-of-delivery photo is attached.\n\nThank you for your business,\n{company}',
  },
  NOTICE: {
    subject: '{noticeTitle}',
    body: 'Dear {customer},\n\n{noticeBody}\n\nRegards,\n{company}\n{companyPhone}',
  },
};

const FIELD_TOKEN = /\{([^{}]*)\}/g;

/** Every problem with a template's merge fields: unknown, not available for this event, or broken braces. */
export function templateErrors(event: EmailEvent, text: string): string[] {
  const errors: string[] = [];
  const allowed = EVENT_FIELDS[event];
  for (const [, raw] of text.matchAll(FIELD_TOKEN)) {
    const f = raw.trim();
    if (!f) errors.push('Empty merge field {}');
    else if (!(f in MERGE_FIELDS)) errors.push(`Unknown merge field {${f}}`);
    else if (!allowed.includes(f)) errors.push(`{${f}} isn’t available in ${EVENT_LABEL[event].toLowerCase()} e-mails`);
  }
  const rest = text.replace(FIELD_TOKEN, '');
  if (/[{}]/.test(rest)) errors.push('A merge field is missing a { or }');
  return [...new Set(errors)];
}

/** Fills {field} tokens; anything not in the context renders empty (validated templates never have one). */
export const renderText = (text: string, ctx: Record<string, string>) => text.replace(FIELD_TOKEN, (_, f: string) => ctx[f.trim()] ?? '');

export function templateFor(db: Readonly<Database>, event: EmailEvent): { subject: string; body: string; custom: EmailTemplate | null } {
  const custom = db.emailTemplates.find((t) => t.event === event) ?? null;
  return { ...(custom ?? DEFAULT_TEMPLATES[event]), custom };
}

// ---------------------------------------------------------------------------
// Contexts: the same builders feed real e-mails and the template preview
// ---------------------------------------------------------------------------

type Ctx = Record<string, string>;

const pct = (n: number) => `${Math.round(n)}%`;
const fileSafe = (s: string) => s.replace(/[/\\]/g, '-');

function baseCtx(db: Readonly<Database>, c: Customer | null): Ctx {
  const co = invoicingCompany(db as Database);
  return { customer: c?.name ?? 'Customer', customerCode: c?.code ?? '', company: co.name, companyPhone: co.phone.split(',')[0].trim() };
}

function creditCtx(c: Customer): Ctx {
  const used = c.creditLimit > 0 ? (c.currentOutstanding / c.creditLimit) * 100 : 0;
  return { outstanding: inr(c.currentOutstanding), creditLimit: inr(c.creditLimit), utilisation: pct(used), available: inr(Math.max(0, round2(c.creditLimit - c.currentOutstanding))) };
}

function invoiceCtx(o: SalesOrder): Ctx {
  return {
    orderNo: o.orderNo,
    invoiceNo: o.invoiceNo ?? '',
    invoiceDate: o.invoicedAt ? formatDate(o.invoicedAt) : '',
    amount: inr(o.grandTotal),
    dueDate: o.creditAmount > 0 && o.dueDate ? `by ${formatDate(o.dueDate)}` : o.deliveryRequired && o.amountReceived < o.grandTotal ? 'on delivery' : 'on receipt (paid)',
  };
}

const MODE_LABEL: Record<string, string> = { CASH: 'cash', UPI: 'UPI', CARD: 'card', BANK: 'bank transfer', CHEQUE: 'cheque' };

function receiptCtx(db: Readonly<Database>, r: Receipt, c: Customer): Ctx {
  const order = r.orderId ? db.orders.find((o) => o.id === r.orderId) : undefined;
  return {
    receiptNo: r.receiptNo,
    receiptDate: formatDate(r.createdAt),
    amount: inr(r.total),
    paymentModes: r.components.map((x) => `${MODE_LABEL[x.mode] ?? x.mode} ${inr(x.amount)}${x.mode === 'CHEQUE' && x.reference ? ` no. ${x.reference}` : ''}`).join(', '),
    invoiceNo: order?.invoiceNo ?? (r.allocations.map((a) => a.ref).join(', ') || 'your account'),
    outstanding: inr(c.currentOutstanding),
  };
}

function overdueCtx(c: Customer, b: CustomerBill, overdueDays: number): Ctx {
  return { billRef: b.ref, billDate: formatDate(b.billDate), dueDate: formatDate(b.dueDate), amount: inr(b.pending), overdueDays: String(overdueDays), outstanding: inr(c.currentOutstanding) };
}

const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function statementCtx(db: Database, c: Customer, ym: string, now: Date): Ctx {
  const end = monthEnd(ym);
  const ledger = buildLedger(db, c.id, now);
  // Entries are bill dates (YYYY-MM-DD) or timestamps; a timestamp counts on its local business day.
  const day = (d: string) => (d.length === 10 ? d : new Date(d).toLocaleDateString('en-CA'));
  const closing = [...ledger.entries].reverse().find((e) => day(e.date) <= end)?.balance ?? 0;
  return { statementMonth: monthLabel(ym), closingBalance: inr(closing), outstanding: inr(c.currentOutstanding), openBills: String(ledger.openBills.length) };
}

function deliveryCtx(o: SalesOrder): Ctx {
  return { orderNo: o.orderNo, invoiceNo: o.invoiceNo ?? '', amount: inr(o.grandTotal), deliveredAt: o.deliveredAt ? formatDateTime(o.deliveredAt) : '', receiverName: o.podReceiverName ?? '' };
}

/** YYYY-MM of the month before `now` (local calendar). */
export function previousMonth(now: Date) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthEnd(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).toLocaleDateString('en-CA');
}

// ---------------------------------------------------------------------------
// Queueing (inside the caller's transaction)
// ---------------------------------------------------------------------------

interface QueueInput {
  event: EmailEvent;
  dedupeKey: string;
  customer: Customer | null;
  ctx: Ctx;
  attachments?: EmailAttachment[];
  refs?: EmailMessage['refs'];
  triggeredBy: string;
  /** Scheduled sweeps don't run switched-off events at all; live events record a skip. */
}

export const SKIP_NO_ADDRESS = 'No e-mail address on file for this customer';
export const SKIP_SWITCHED_OFF = 'This e-mail is switched off in the e-mail settings';

/** Renders and stores one e-mail. Returns null when the same event was already queued (dedupe). */
export function queueEmail(db: Database, q: QueueInput): EmailMessage | null {
  if (db.emailOutbox.some((m) => m.dedupeKey === q.dedupeKey)) return null;
  const s = db.emailSettings;
  const tpl = templateFor(db, q.event);
  const ctx = { ...baseCtx(db, q.customer), ...q.ctx };
  const to = q.customer?.email ?? null;
  const reason = !s.events[q.event] ? SKIP_SWITCHED_OFF : !to ? SKIP_NO_ADDRESS : null;
  const status: EmailStatus = reason ? 'SKIPPED' : 'QUEUED';
  const at = nowIso();
  const msg: EmailMessage = {
    id: uid('eml'),
    messageNo: `EM-${String(db.emailOutbox.length + 1).padStart(6, '0')}`,
    event: q.event,
    dedupeKey: q.dedupeKey,
    customerId: q.customer?.id ?? null,
    to,
    fromName: s.senderName,
    fromAddress: s.senderAddress,
    replyTo: s.replyTo,
    subject: renderText(tpl.subject, ctx).replace(/\s+/g, ' ').trim(),
    body: renderText(tpl.body, ctx) + (s.footer ? `\n\n--\n${s.footer}` : ''),
    attachments: q.attachments ?? [],
    status,
    reason,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    nextAttemptAt: status === 'QUEUED' ? at : null,
    lastAttemptAt: null,
    providerMessageId: null,
    history: [{ at, status, note: reason }],
    refs: q.refs ?? {},
    triggeredBy: q.triggeredBy,
    createdAt: at,
  };
  db.emailOutbox.push(msg);
  return msg;
}

const invoicePdf = (o: SalesOrder): EmailAttachment => ({ name: `Invoice ${fileSafe(o.invoiceNo ?? o.orderNo)}.pdf`, kind: 'INVOICE_PDF', refId: o.id });

/** Hook: an invoice was issued (and charged to account if on credit). Also checks the credit warning. */
export function emailInvoiced(db: Database, order: SalesOrder, actorId: string) {
  const c = findCustomer(db, order.customerId);
  queueEmail(db, {
    event: 'INVOICE',
    dedupeKey: `INVOICE:${order.id}`,
    customer: c,
    ctx: invoiceCtx(order),
    attachments: [invoicePdf(order)],
    refs: { orderId: order.id, ...(order.deliveryTripId && { tripId: order.deliveryTripId }) },
    triggeredBy: actorId,
  });
  if (order.creditAmount > 0) emailCreditWarning(db, c, actorId);
}

/**
 * Hook: the customer's outstanding went up. Warns once the warning % of the limit is reached, and only
 * once between two payments: the dedupe key carries the customer's latest collection receipt.
 */
export function emailCreditWarning(db: Database, c: Customer, actorId: string) {
  if (c.creditLimit <= 0) return null;
  const used = (c.currentOutstanding / c.creditLimit) * 100;
  if (used < db.emailSettings.creditWarnPct) return null;
  const lastPayment = db.receipts.filter((r) => r.customerId === c.id && r.context === 'COLLECTION').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return queueEmail(db, { event: 'CREDIT_WARNING', dedupeKey: `CREDIT_WARNING:${c.id}:${lastPayment?.id ?? 'start'}`, customer: c, ctx: creditCtx(c), triggeredBy: actorId });
}

/** Hook: a credit order went on hold for the supervisor. */
export function emailCreditHold(db: Database, order: SalesOrder, reasons: string[], actorId: string) {
  const c = findCustomer(db, order.customerId);
  return queueEmail(db, {
    event: 'CREDIT_HOLD',
    dedupeKey: `CREDIT_HOLD:${order.id}`,
    customer: c,
    ctx: { ...creditCtx(c), orderNo: order.orderNo, amount: inr(order.grandTotal), holdReason: reasons.join('; ') || 'credit limit' },
    refs: { orderId: order.id },
    triggeredBy: actorId,
  });
}

/** Hook: a receipt was issued (counter, delivery or collection). */
export function emailReceipt(db: Database, receipt: Receipt | null, actorId: string) {
  if (!receipt) return null;
  const c = findCustomer(db, receipt.customerId);
  return queueEmail(db, {
    event: 'RECEIPT',
    dedupeKey: `RECEIPT:${receipt.id}`,
    customer: c,
    ctx: receiptCtx(db, receipt, c),
    attachments: [{ name: `Receipt ${fileSafe(receipt.receiptNo)}.pdf`, kind: 'RECEIPT_PDF', refId: receipt.id }],
    refs: { receiptId: receipt.id, ...(receipt.orderId && { orderId: receipt.orderId }) },
    triggeredBy: actorId,
  });
}

/** Hook: the driver completed a delivery with its POD photo. */
export function emailDelivered(db: Database, order: SalesOrder, actorId: string) {
  return queueEmail(db, {
    event: 'DELIVERY',
    dedupeKey: `DELIVERY:${order.id}`,
    customer: findCustomer(db, order.customerId),
    ctx: deliveryCtx(order),
    attachments: [{ name: `POD ${fileSafe(order.invoiceNo ?? order.orderNo)}.jpg`, kind: 'POD_PHOTO', refId: order.id }],
    refs: { orderId: order.id, ...(order.deliveryTripId && { tripId: order.deliveryTripId }) },
    triggeredBy: actorId,
  });
}

// ---------------------------------------------------------------------------
// Scheduled: overdue reminders and the monthly statement
// ---------------------------------------------------------------------------

export const SYSTEM = 'system';

interface Planned {
  event: 'OVERDUE' | 'STATEMENT';
  dedupeKey: string;
  customerId: string;
  billId?: string;
  stage?: number;
  overdueDays?: number;
  month?: string;
}

/** What a sweep at `now` would queue (read-only), so the app writes only when something is due. */
export function planScheduled(db: Readonly<Database>, now = new Date()): Planned[] {
  const s = db.emailSettings;
  const have = new Set(db.emailOutbox.map((m) => m.dedupeKey));
  const out: Planned[] = [];
  if (s.events.OVERDUE) {
    const stages = [...s.overdueDays].sort((a, b) => a - b);
    for (const b of ageBills(db.bills, now)) {
      const stage = [...stages].reverse().find((d) => b.overdueDays >= d);
      if (stage == null) continue;
      const key = `OVERDUE:${b.id}:${stage}`;
      if (!have.has(key)) out.push({ event: 'OVERDUE', dedupeKey: key, customerId: b.customerId, billId: b.id, stage, overdueDays: b.overdueDays });
    }
  }
  if (s.events.STATEMENT) {
    const month = previousMonth(now);
    // A1: not the sister company's ledger — it keeps its own books and gets no statements.
    for (const c of db.customers.filter((x) => x.creditLimit > 0 && !x.sisterCompany)) {
      const key = `STATEMENT:${c.id}:${month}`;
      if (!have.has(key)) out.push({ event: 'STATEMENT', dedupeKey: key, customerId: c.id, month });
    }
  }
  return out;
}

/**
 * POST /api/email/run-scheduled — queues overdue reminders (the highest stage a bill has reached, once
 * per bill per stage; earlier stages it went past are not sent late) and last month's statements.
 * Switched-off events are not evaluated, so switching one on picks up what is due at the next run.
 */
export function runScheduledEmails(now = new Date()) {
  if (planScheduled(getDb(), now).length === 0) return { overdue: 0, statements: 0, skipped: 0 };
  return transact((db) => {
    let overdue = 0;
    let statements = 0;
    let skipped = 0;
    for (const p of planScheduled(db, now)) {
      const c = findCustomer(db, p.customerId);
      let msg: EmailMessage | null;
      if (p.event === 'OVERDUE') {
        const bill = db.bills.find((b) => b.id === p.billId)!;
        msg = queueEmail(db, { event: 'OVERDUE', dedupeKey: p.dedupeKey, customer: c, ctx: overdueCtx(c, bill, p.overdueDays!), refs: { billId: bill.id }, triggeredBy: SYSTEM });
        if (msg) overdue++;
      } else {
        msg = queueEmail(db, {
          event: 'STATEMENT',
          dedupeKey: p.dedupeKey,
          customer: c,
          ctx: statementCtx(db, c, p.month!, now),
          attachments: [{ name: `Statement ${c.code} ${p.month}.pdf`, kind: 'STATEMENT_PDF', refId: c.id }],
          triggeredBy: SYSTEM,
        });
        if (msg) statements++;
      }
      if (msg?.status === 'SKIPPED') skipped++;
    }
    const parts = [overdue && `${overdue} overdue reminder(s)`, statements && `${statements} statement(s) for ${monthLabel(previousMonth(now))}`].filter(Boolean);
    audit(db, SYSTEM, null, 'EMAIL_SCHEDULE_RUN', `Scheduled e-mails: ${parts.join(', ')}${skipped ? `; ${skipped} skipped (no e-mail address)` : ''}`);
    return { overdue, statements, skipped };
  });
}

// ---------------------------------------------------------------------------
// Delivery: hand QUEUED mail to the sender, with retries and backoff
// ---------------------------------------------------------------------------

/** A SENDING message older than this was interrupted (tab closed mid-send) and is picked up again. */
const STALE_SENDING_MS = 2 * 60_000;
const BATCH = 25;

const isDue = (m: EmailMessage, t: number) =>
  (m.status === 'QUEUED' && (!m.nextAttemptAt || new Date(m.nextAttemptAt).getTime() <= t)) ||
  (m.status === 'SENDING' && !!m.lastAttemptAt && t - new Date(m.lastAttemptAt).getTime() > STALE_SENDING_MS);

const toOutgoing = (m: EmailMessage): OutgoingMail => ({
  id: m.id,
  from: { name: m.fromName, address: m.fromAddress },
  replyTo: m.replyTo,
  to: m.to!,
  subject: m.subject,
  text: m.body,
  attachments: m.attachments.map((a) => ({ name: a.name })),
});

/** Applies one send result: sent, refused for good, or retried later (FAILED after the last attempt). */
export function applySendResult(m: EmailMessage, r: SendResult, at: Date) {
  const iso = at.toISOString();
  if (r.ok) {
    Object.assign(m, { status: 'SENT', reason: null, nextAttemptAt: null, providerMessageId: r.providerMessageId });
  } else if (!r.retryable) {
    const reason = r.code === NOT_CONFIGURED ? 'Not sent: delivery not configured' : `Refused by the mail provider: ${r.message}`;
    Object.assign(m, { status: 'NOT_SENT', reason, nextAttemptAt: null });
  } else if (m.attempts >= m.maxAttempts) {
    Object.assign(m, { status: 'FAILED', reason: `Gave up after ${m.attempts} attempts: ${r.message}`, nextAttemptAt: null });
  } else {
    const next = new Date(at.getTime() + backoffMs(m.attempts)).toISOString();
    Object.assign(m, { status: 'QUEUED', reason: `Attempt ${m.attempts} failed (${r.message}); retrying at ${formatDateTime(next)}`, nextAttemptAt: next });
  }
  m.history.push({ at: iso, status: m.status, note: m.reason });
}

/** Sends what is due. Claims messages first (SENDING), so another run never sends the same one. */
export async function processOutbox(sender: MailSender = mailSender, now: () => Date = () => new Date()) {
  if (isOffline()) return { attempted: 0 };
  const t = now().getTime();
  const ids = getDb().emailOutbox.filter((m) => isDue(m, t)).slice(0, BATCH).map((m) => m.id);
  if (!ids.length) return { attempted: 0 };
  const claimed = transact((db) =>
    ids.flatMap((id) => {
      const m = db.emailOutbox.find((x) => x.id === id);
      if (!m || !isDue(m, t)) return [];
      m.status = 'SENDING';
      m.attempts += 1;
      m.lastAttemptAt = new Date(t).toISOString();
      return [toOutgoing(m)];
    }),
  );
  const results: [string, SendResult][] = [];
  for (const mail of claimed) {
    try {
      results.push([mail.id, await sender.send(mail)]);
    } catch (e) {
      results.push([mail.id, { ok: false, retryable: true, code: 'ERROR', message: e instanceof Error ? e.message : String(e) }]);
    }
  }
  if (isOffline()) return { attempted: claimed.length }; // picked up again once stale
  transact((db) => {
    const at = now();
    for (const [id, r] of results) {
      const m = db.emailOutbox.find((x) => x.id === id);
      if (m && m.status === 'SENDING') applySendResult(m, r, at);
    }
  });
  return { attempted: claimed.length };
}

let dispatching = false;
/** In the app: send whatever is due after every save, and retry on a timer. Not started in tests. */
export function startEmailDispatcher() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    timer = null;
    if (dispatching) return;
    dispatching = true;
    processOutbox()
      .catch(() => undefined)
      .finally(() => {
        dispatching = false;
      });
  };
  // A1: only once a company's book is open (the sign-in tiles may still be showing); each book has its own outbox.
  const soon = () => {
    if (bookReady() && !timer && getDb().emailOutbox.some((m) => isDue(m, Date.now()))) timer = setTimeout(run, 400);
  };
  const off = subscribe(soon);
  const every = setInterval(soon, 60_000);
  const scheduled = () => {
    try {
      if (bookReady() && !isOffline()) runScheduledEmails();
    } catch {
      // Offline or another tab saving: the next run catches up.
    }
  };
  const first = setTimeout(scheduled, 1500);
  const sweep = setInterval(scheduled, 15 * 60_000);
  soon();
  return () => {
    off();
    clearInterval(every);
    clearInterval(sweep);
    clearTimeout(first);
    if (timer) clearTimeout(timer);
  };
}

// ---------------------------------------------------------------------------
// Customer addresses, settings, templates, notices, re-queue
// ---------------------------------------------------------------------------

/** PUT /api/customers/:id/email — billing or the supervisor; blank clears it. */
export function updateCustomerEmail(customerId: string, input: unknown, actorId: string) {
  const { email } = parse(customerEmailSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.customerManage, 'Only billing staff or the supervisor can change a customer’s e-mail address.');
    const c = findCustomer(db, customerId);
    if (c.email === email) return c;
    const before = c.email;
    c.email = email;
    audit(db, actorId, null, 'CUSTOMER_EMAIL_CHANGED', `${c.name} (${c.code}): ${before ?? '—'} → ${email ?? '— (cleared)'}`, { customerId: c.id });
    return c;
  });
}

const settingLabel = (k: string) =>
  ({ senderName: 'sender name', senderAddress: 'sender address', replyTo: 'reply-to', footer: 'footer', creditWarnPct: 'credit warning %', overdueDays: 'reminder days' })[k] ?? k;

/** PUT /api/email/settings — supervisor only. */
export function updateEmailSettings(input: unknown, actorId: string) {
  const body = parse(emailSettingsSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.emailSettings, 'Only the supervisor can change the e-mail settings.');
    const before = db.emailSettings;
    const changes: string[] = [];
    for (const k of ['senderName', 'senderAddress', 'replyTo', 'footer', 'creditWarnPct'] as const) {
      if (before[k] !== body[k]) changes.push(k === 'footer' ? 'footer changed' : `${settingLabel(k)}: ${before[k]} → ${body[k]}`);
    }
    if (before.overdueDays.join(',') !== body.overdueDays.join(',')) changes.push(`reminder days: ${before.overdueDays.join(' / ')} → ${body.overdueDays.join(' / ')}`);
    for (const e of EMAIL_EVENTS) if (before.events[e] !== body.events[e]) changes.push(`${EVENT_LABEL[e]} ${body.events[e] ? 'on' : 'off'}`);
    db.emailSettings = { ...body };
    if (changes.length) audit(db, actorId, null, 'EMAIL_SETTINGS_CHANGED', changes.join('; '));
    return db.emailSettings;
  });
}

/** PUT /api/email/templates/:event — refuses unknown merge fields; saving the default text drops the custom copy. */
export function saveTemplate(event: EmailEvent, input: unknown, actorId: string) {
  const body = parse(emailTemplateSchema, input);
  const errors = [...templateErrors(event, body.subject), ...templateErrors(event, body.body)];
  if (errors.length) throw badRequest('MERGE_FIELD', errors.join('; '));
  if (/[\r\n]/.test(body.subject)) throw badRequest('VALIDATION', 'Keep the subject on one line');
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.emailSettings, 'Only the supervisor can change e-mail templates.');
    const current = templateFor(db, event);
    if (current.subject === body.subject && current.body === body.body) return current;
    db.emailTemplates = db.emailTemplates.filter((t) => t.event !== event);
    const def = DEFAULT_TEMPLATES[event];
    const isDefault = def.subject === body.subject && def.body === body.body;
    if (!isDefault) db.emailTemplates.push({ event, subject: body.subject, body: body.body, updatedBy: actorId, updatedAt: nowIso() });
    audit(db, actorId, null, isDefault ? 'EMAIL_TEMPLATE_RESET' : 'EMAIL_TEMPLATE_SAVED', `${EVENT_LABEL[event]} template ${isDefault ? 'back to the default' : `saved (subject: ${body.subject})`}`);
    return templateFor(db, event);
  });
}

/** DELETE /api/email/templates/:event — back to the built-in default. */
export function resetTemplate(event: EmailEvent, actorId: string) {
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.emailSettings, 'Only the supervisor can change e-mail templates.');
    if (!db.emailTemplates.some((t) => t.event === event)) return templateFor(db, event);
    db.emailTemplates = db.emailTemplates.filter((t) => t.event !== event);
    audit(db, actorId, null, 'EMAIL_TEMPLATE_RESET', `${EVENT_LABEL[event]} template back to the default`);
    return templateFor(db, event);
  });
}

function recipientsFor(db: Readonly<Database>, a: NoticeInput['audience']) {
  // A1: notices to "all" or a type never go to the sister company's ledger.
  const customers = db.customers.filter((c) => !c.sisterCompany);
  if (a.kind === 'ALL') return customers;
  if (a.kind === 'TYPES') return customers.filter((c) => a.types.includes(c.customerType));
  return a.customerIds.map((id) => {
    const c = db.customers.find((x) => x.id === id);
    if (!c) throw notFound(`Customer ${id}`);
    return c;
  });
}

/** What a notice would look like and who would get it (nothing is saved). */
export function previewNotice(input: unknown) {
  const body = parse(noticeSchema, input);
  const db = getDb();
  const to = recipientsFor(db, body.audience);
  const first = to.find((c) => c.email) ?? to[0] ?? null;
  const tpl = templateFor(db, 'NOTICE');
  const ctx = { ...baseCtx(db, first), noticeTitle: body.title, noticeBody: body.body };
  return {
    subject: renderText(tpl.subject, ctx),
    body: renderText(tpl.body, ctx) + (db.emailSettings.footer ? `\n\n--\n${db.emailSettings.footer}` : ''),
    sampleCustomer: first?.name ?? null,
    recipients: to.map((c) => ({ id: c.id, name: c.name, code: c.code, email: c.email })),
  };
}

/** POST /api/email/notices — the supervisor sends a notice; one e-mail per recipient (skipped without an address). */
export function sendNotice(input: unknown, actorId: string) {
  const body = parse(noticeSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.emailNotices, 'Only the supervisor can send notices to customers.');
    if (!db.emailSettings.events.NOTICE) throw conflict('EVENT_OFF', 'Notices are switched off in the e-mail settings; switch them on to send one.');
    const to = recipientsFor(db, body.audience);
    if (!to.length) throw badRequest('NO_RECIPIENTS', 'No customer matches the chosen group.');
    const notice = {
      id: uid('ntc'),
      noticeNo: `NTC-${String(db.series.NTC++).padStart(4, '0')}`,
      title: body.title,
      body: body.body,
      audience: body.audience,
      recipients: to.length,
      createdBy: actorId,
      createdAt: nowIso(),
    };
    db.notices.push(notice);
    let queued = 0;
    let skipped = 0;
    for (const c of to) {
      const m = queueEmail(db, { event: 'NOTICE', dedupeKey: `NOTICE:${notice.id}:${c.id}`, customer: c, ctx: { noticeTitle: body.title, noticeBody: body.body }, refs: { noticeId: notice.id }, triggeredBy: actorId });
      if (m?.status === 'QUEUED') queued++;
      else skipped++;
    }
    const who = body.audience.kind === 'ALL' ? 'all customers' : body.audience.kind === 'TYPES' ? `customer type ${body.audience.types.join(', ')}` : `${to.length} chosen customer(s)`;
    audit(db, actorId, null, 'NOTICE_SENT', `${notice.noticeNo} "${body.title}" to ${who}: ${queued} queued, ${skipped} skipped (no e-mail address)`, { noticeId: notice.id });
    return { notice, queued, skipped };
  });
}

/**
 * POST /api/email/requeue — the supervisor puts Not sent / Failed mail back in the queue (e.g. once a
 * provider is connected), or a skipped one whose customer now has an address and whose event is on.
 */
export function requeueEmails(input: unknown, actorId: string) {
  const { ids } = parse(requeueSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.emailQueue, 'Only the supervisor can queue e-mails again.');
    const at = nowIso();
    const done: string[] = [];
    for (const id of ids) {
      const m = db.emailOutbox.find((x) => x.id === id);
      if (!m) throw notFound(`E-mail ${id}`);
      const c = m.customerId ? db.customers.find((x) => x.id === m.customerId) : undefined;
      if (m.status === 'SKIPPED') {
        if (!db.emailSettings.events[m.event]) throw conflict('EVENT_OFF', `${m.messageNo}: ${EVENT_LABEL[m.event]} e-mails are switched off.`);
        if (!c?.email) throw conflict('NO_ADDRESS', `${m.messageNo}: ${c?.name ?? 'the customer'} still has no e-mail address.`);
        m.to = c.email;
      } else if (m.status !== 'NOT_SENT' && m.status !== 'FAILED') {
        throw conflict('INVALID_STATE', `${m.messageNo} is ${EMAIL_STATUS_LABEL[m.status].toLowerCase()}; only not sent, failed or skipped e-mails can be queued again.`);
      }
      Object.assign(m, { status: 'QUEUED', reason: null, attempts: 0, nextAttemptAt: at });
      m.history.push({ at, status: 'QUEUED', note: 'Queued again by the supervisor' });
      done.push(m.messageNo);
    }
    audit(db, actorId, null, 'EMAIL_REQUEUED', `${done.length} e-mail(s) queued again: ${done.join(', ')}`, done.length === 1 ? { emailId: ids[0] } : undefined);
    return { requeued: done.length };
  });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export interface EmailRow extends EmailMessage {
  customerName: string | null;
  triggeredByName: string;
}

const personName = (db: Readonly<Database>, id: string) => (id === SYSTEM ? 'System (scheduled)' : db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id);

const toRow = (db: Readonly<Database>, m: EmailMessage): EmailRow => ({
  ...m,
  customerName: db.customers.find((c) => c.id === m.customerId)?.name ?? null,
  triggeredByName: personName(db, m.triggeredBy),
});

export interface OutboxQuery {
  event?: EmailEvent | '';
  customerId?: string;
  status?: EmailStatus | '';
}

/** GET /api/email/outbox — newest first, with counts per status for the filters. */
export function emailOutbox(query: OutboxQuery = {}) {
  const db = getDb();
  const rows = db.emailOutbox
    .filter((m) => (!query.event || m.event === query.event) && (!query.customerId || m.customerId === query.customerId) && (!query.status || m.status === query.status))
    .map((m) => toRow(db, m))
    .reverse();
  const counts = Object.fromEntries((Object.keys(EMAIL_STATUS_LABEL) as EmailStatus[]).map((s) => [s, db.emailOutbox.filter((m) => m.status === s).length])) as Record<EmailStatus, number>;
  return { rows, counts, total: db.emailOutbox.length, sender: { name: mailSender.name, configured: mailSender.configured } };
}

/** GET /api/email/outbox/:id — with what the attachments are rendered from (the POD photo). */
export function emailMessage(id: string) {
  const db = getDb();
  const m = db.emailOutbox.find((x) => x.id === id);
  if (!m) throw notFound(`E-mail ${id}`);
  const order = m.refs.orderId ? db.orders.find((o) => o.id === m.refs.orderId) : undefined;
  return { ...toRow(db, m), podPhotoUrl: m.event === 'DELIVERY' ? order?.podPhotoUrl ?? null : null, orderNo: order?.orderNo ?? null, invoiceNo: order?.invoiceNo ?? null };
}

/** GET /api/email/missing — customers without an address and how many of their e-mails were skipped. */
export function customersWithoutEmail() {
  const db = getDb();
  return db.customers
    .filter((c) => !c.email && !c.sisterCompany)
    .map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      customerType: c.customerType,
      phone: c.phone,
      skipped: db.emailOutbox.filter((m) => m.customerId === c.id && m.status === 'SKIPPED' && m.reason === SKIP_NO_ADDRESS).length,
    }));
}

/** A real record to preview each template with, so the preview shows what a customer would get. */
function sampleContext(db: Database, event: EmailEvent): { customer: Customer | null; ctx: Ctx; source: string } {
  const credit = db.customers.filter((c) => c.creditLimit > 0).sort((a, b) => b.currentOutstanding / b.creditLimit - a.currentOutstanding / a.creditLimit);
  const first = credit[0] ?? db.customers[0] ?? null;
  const cust = (id: string) => db.customers.find((c) => c.id === id) ?? null;
  const latest = <T extends { at: string }>(xs: T[]) => xs.sort((a, b) => b.at.localeCompare(a.at))[0] as T | undefined;
  switch (event) {
    case 'INVOICE': {
      const o = latest(db.orders.filter((x) => x.invoiceNo && x.invoicedAt).map((x) => ({ x, at: x.invoicedAt! })))?.x;
      if (o) return { customer: cust(o.customerId), ctx: invoiceCtx(o), source: `invoice ${o.invoiceNo}` };
      break;
    }
    case 'RECEIPT': {
      const r = latest(db.receipts.map((x) => ({ x, at: x.createdAt })))?.x;
      const c = r && cust(r.customerId);
      if (r && c) return { customer: c, ctx: receiptCtx(db, r, c), source: `receipt ${r.receiptNo}` };
      break;
    }
    case 'CREDIT_HOLD': {
      const o = latest(db.orders.filter((x) => x.creditReasons.length && x.creditStatus !== 'APPROVED').map((x) => ({ x, at: x.updatedAt })))?.x;
      const c = o ? cust(o.customerId) : first;
      if (c) return { customer: c, ctx: { ...creditCtx(c), orderNo: o?.orderNo ?? 'ORD-…', amount: inr(o?.grandTotal ?? 0), holdReason: (o?.creditReasons ?? ['Exceeds credit limit']).join('; ') }, source: o ? `order ${o.orderNo}` : c.name };
      break;
    }
    case 'OVERDUE': {
      const b = ageBills(db.bills).sort((x, y) => y.overdueDays - x.overdueDays)[0];
      const c = b && cust(b.customerId);
      if (b && c) return { customer: c, ctx: overdueCtx(c, b, b.overdueDays), source: `bill ${b.ref}` };
      break;
    }
    case 'STATEMENT':
      if (first) return { customer: first, ctx: statementCtx(db, first, previousMonth(new Date()), new Date()), source: `${first.name}, ${monthLabel(previousMonth(new Date()))}` };
      break;
    case 'DELIVERY': {
      const o = latest(db.orders.filter((x) => x.deliveredAt).map((x) => ({ x, at: x.deliveredAt! })))?.x;
      if (o) return { customer: cust(o.customerId), ctx: deliveryCtx(o), source: `delivery of ${o.invoiceNo}` };
      break;
    }
    case 'NOTICE':
      return { customer: first, ctx: { noticeTitle: 'Holiday on 2 November', noticeBody: 'Our godowns and billing counter will be closed on 2 November. Orders placed by 1 November, 5 pm will be delivered on 3 November.' }, source: 'a sample notice' };
    case 'CREDIT_WARNING':
      break;
  }
  return { customer: first, ctx: first ? creditCtx(first) : {}, source: first ? first.name : 'no customer' };
}

/** POST /api/email/templates/:event/preview — renders draft text with real data; never saves. */
export function previewTemplate(event: EmailEvent, draft: { subject: string; body: string }) {
  const db = getDb() as Database;
  const errors = [...templateErrors(event, draft.subject), ...templateErrors(event, draft.body)];
  const { customer, ctx, source } = sampleContext(db, event);
  const full = { ...baseCtx(db, customer), ...ctx };
  return {
    subject: renderText(draft.subject, full),
    body: renderText(draft.body, full) + (db.emailSettings.footer ? `\n\n--\n${db.emailSettings.footer}` : ''),
    to: customer?.email ?? null,
    customerName: customer?.name ?? null,
    source,
    errors,
  };
}

/** GET /api/email/templates */
export function listTemplates() {
  const db = getDb();
  return EMAIL_EVENTS.map((event) => {
    const t = templateFor(db, event);
    return {
      event,
      label: EVENT_LABEL[event],
      when: EVENT_WHEN[event],
      enabled: db.emailSettings.events[event],
      fields: EVENT_FIELDS[event].map((key) => ({ key, label: MERGE_FIELDS[key] })),
      subject: t.subject,
      body: t.body,
      isDefault: !t.custom,
      updatedBy: t.custom ? personName(db, t.custom.updatedBy) : null,
      updatedAt: t.custom?.updatedAt ?? null,
      defaults: DEFAULT_TEMPLATES[event],
    };
  });
}

export const getEmailSettings = () => ({ ...getDb().emailSettings, sender: { name: mailSender.name, configured: mailSender.configured } });
export const listNotices = () => [...getDb().notices].reverse();
