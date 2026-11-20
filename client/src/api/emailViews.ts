// The e-mail screens' view shapes, built from the live answers (api/email.ts),
// so the outbox, the settings, the templates and the notices read one shape. Typed against the screens'
// own needs, without casts: what the live service does not keep (an attempt ceiling, an editor's name, every recipient of a
// notice preview) is null or partial here, never made up.
import type { CustomerType, EmailAttachment, EmailEvent, EmailSettings, EmailStatus, NoticeAudience } from '../types';
import type { ApiCustomerWithoutEmail, ApiEmailAttachment, ApiEmailMessage, ApiEmailSender, ApiEmailSettings, ApiEmailTemplate, ApiNotice, ApiNoticePreview, ApiOutbox, ApiOutboxRow, ApiTemplatePreview } from './email';

/** The e-mail service's events and message statuses (kept here, not in ./email, so this file imports only types from it). */
export const LIVE_EMAIL_EVENTS = [
  'ORDER_CONFIRMATION',
  'INVOICE',
  'RECEIPT',
  'CREDIT_WARNING',
  'CREDIT_HOLD',
  'OVERDUE',
  'STATEMENT',
  'DELIVERY',
  'NOTICE',
  'STAFF_ALERT',
] as const satisfies readonly EmailEvent[];
export const LIVE_EMAIL_STATUSES = [
  'QUEUED',
  'SENDING',
  'SENT',
  'NOT_SENT',
  'FAILED',
  'SKIPPED',
  'DELIVERED',
  'DELAYED',
  'HELD',
  'DELIVERY_FAILED',
  'BOUNCED',
] as const satisfies readonly EmailStatus[];

export interface EmailSenderView {
  /** postal, smtp or none. */
  name: string;
  configured: boolean;
  /** A test server mails only these: the rest end Not sent. */
  allowList: { addresses: number; domains: number } | null;
}

export interface OutboxRowView {
  id: string;
  messageNo: string;
  event: EmailEvent;
  customerId: string | null;
  customerName: string | null;
  to: string | null;
  subject: string;
  attachments: EmailAttachment[];
  status: EmailStatus;
  reason: string | null;
  triggeredByName: string;
  createdAt: string;
  /** Live: when the provider reported it delivered. */
  deliveredAt: string | null;
}

export interface OutboxView {
  rows: OutboxRowView[];
  /** Every message in the book per status, filters ignored; a status with none may be missing. */
  counts: Partial<Record<EmailStatus, number>>;
  /** Every message in the book. */
  total: number;
  /** The messages matching the filter (more than `rows` when `more`). */
  matched: number;
  more: boolean;
  sender: EmailSenderView;
}

export interface EmailMessageView extends OutboxRowView {
  fromName: string;
  fromAddress: string;
  replyTo: string | null;
  body: string;
  history: { at: string; status: EmailStatus; note: string | null }[];
  attempts: number;
  /** The retry ceiling: always null, the service keeps its own to itself. */
  maxAttempts: number | null;
  nextAttemptAt: string | null;
  podPhotoUrl: string | null;
  orderNo: string | null;
  invoiceNo: string | null;
  /** Who it went to: the customer, or the member of staff for a staff notification. */
  toName: string | null;
}

export interface EmailSettingsView extends EmailSettings {
  sender: EmailSenderView;
}

export interface EmailTemplateView {
  event: EmailEvent;
  label: string;
  when: string;
  enabled: boolean;
  fields: { key: string; label: string }[];
  subject: string;
  body: string;
  isDefault: boolean;
  updatedAt: string | null;
  /** Who edited it: always null, the service keeps a user id, not a name. */
  updatedByName: string | null;
  defaults: { subject: string; body: string };
}

export interface TemplatePreviewView {
  subject: string;
  body: string;
  /** Live: the whole e-mail as the customer sees it (HTML escaped by the server). */
  html: string | null;
  to: string | null;
  customerName: string | null;
  source: string;
  errors: string[];
}

export interface NoticeView {
  id: string;
  noticeNo: string;
  title: string;
  body: string;
  audience: NoticeAudience;
  /** The background worker's progress. */
  status: 'PENDING' | 'DELIVERING' | 'COMPLETED' | 'FAILED';
  recipients: number;
  queued: number | null;
  skipped: number | null;
  createdAt: string;
}

export interface NoticePreviewView {
  subject: string;
  body: string;
  /** The customer the preview is filled for. */
  sampleCustomer: string | null;
  /** Customers the notice reaches. */
  total: number;
  withEmail: number;
  /** Customers with no address among a sample of 20 (`skippedPartial` when more customers match than the sample holds). */
  skippedNames: string[];
  skippedPartial: boolean;
}

export interface WithoutEmailRow {
  id: string;
  code: string;
  name: string;
  customerType: CustomerType | null;
  phone: string | null;
  skipped: number;
}
export interface WithoutEmailView {
  rows: WithoutEmailRow[];
  total: number;
}

const CUSTOMER_TYPES: readonly CustomerType[] = ['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'];
const asCustomerType = (t: string | null | undefined): CustomerType | null => CUSTOMER_TYPES.find((x) => x === t) ?? null;
const isEvent = (k: string): k is EmailEvent => (LIVE_EMAIL_EVENTS as readonly string[]).includes(k);
const isStatus = (k: string): k is EmailStatus => (LIVE_EMAIL_STATUSES as readonly string[]).includes(k);

// ---------------------------------------------------------------- live answers

export const toSenderView = (s: ApiEmailSender): EmailSenderView => ({ name: s.name, configured: s.configured, allowList: s.allowList ?? null });

const toAttachment = (a: ApiEmailAttachment): EmailAttachment => ({
  name: a.name,
  kind: a.kind,
  refId: a.refId ?? '',
  ...(a.month ? { month: a.month } : {}),
  ...(a.url ? { url: a.url } : {}),
});

export const toOutboxRow = (r: ApiOutboxRow): OutboxRowView => ({
  id: r.id,
  messageNo: r.messageNo,
  event: r.event,
  customerId: r.customerId ?? null,
  customerName: r.customerName ?? null,
  to: r.to ?? null,
  subject: r.subject,
  attachments: r.attachments.map(toAttachment),
  status: r.status,
  reason: r.reason ?? null,
  triggeredByName: r.triggeredByName ?? r.triggeredBy,
  createdAt: r.createdAt,
  deliveredAt: r.deliveredAt ?? null,
});

export function toOutboxView(o: ApiOutbox): OutboxView {
  const counts: Partial<Record<EmailStatus, number>> = {};
  for (const [k, v] of Object.entries(o.counts)) if (isStatus(k)) counts[k] = v;
  return { rows: o.rows.map(toOutboxRow), counts, total: o.allMessages, matched: o.matched, more: o.more, sender: toSenderView(o.sender) };
}

export function toEmailMessageView(m: ApiEmailMessage): EmailMessageView {
  const staffName = typeof m.context?.staffName === 'string' ? m.context.staffName : null;
  return {
    ...toOutboxRow(m),
    fromName: m.fromName,
    fromAddress: m.fromAddress,
    replyTo: m.replyTo || null,
    body: m.body,
    history: m.history.map((h) => ({ at: h.at, status: h.status, note: h.note ?? null })),
    attempts: m.attempts,
    maxAttempts: null,
    nextAttemptAt: m.nextAttemptAt ?? null,
    podPhotoUrl: m.podPhotoUrl ?? null,
    orderNo: m.orderNo ?? null,
    invoiceNo: m.invoiceNo ?? null,
    toName: m.customerName ?? staffName,
  };
}

export function toEmailSettingsView(s: ApiEmailSettings): EmailSettingsView {
  const events: Partial<Record<EmailEvent, boolean>> = {};
  for (const [k, v] of Object.entries(s.events)) if (isEvent(k)) events[k] = v;
  return {
    senderName: s.senderName,
    senderAddress: s.senderAddress,
    replyTo: s.replyTo ?? '',
    footer: s.footer ?? '',
    events,
    creditWarnPct: s.creditWarnPct,
    overdueDays: s.overdueDays,
    sender: toSenderView(s.sender),
  };
}

export const toEmailTemplateView = (t: ApiEmailTemplate): EmailTemplateView => ({
  event: t.event,
  label: t.label,
  when: t.when,
  enabled: t.enabled,
  fields: t.fields,
  subject: t.subject,
  body: t.body,
  isDefault: t.isDefault,
  updatedAt: t.updatedAt ?? null,
  updatedByName: null,
  defaults: t.defaults,
});

export const toTemplatePreviewView = (p: ApiTemplatePreview): TemplatePreviewView => ({
  subject: p.renderedSubject,
  body: p.renderedBody,
  html: p.renderedHtml ?? null,
  to: p.to ?? null,
  customerName: p.customerName ?? null,
  source: p.source,
  errors: p.errors,
});

function toAudience(a: ApiNotice['audience']): NoticeAudience {
  if (a.kind === 'TYPES') return { kind: 'TYPES', types: (a.types ?? []).map(asCustomerType).filter((t): t is CustomerType => t !== null) };
  if (a.kind === 'CUSTOMERS') return { kind: 'CUSTOMERS', customerIds: a.customerIds ?? [] };
  return { kind: 'ALL' };
}

export const toNoticeView = (n: ApiNotice): NoticeView => ({
  id: n.id,
  noticeNo: n.noticeNo,
  title: n.title,
  body: n.body,
  audience: toAudience(n.audience),
  status: n.status,
  recipients: n.recipients,
  queued: n.queued,
  skipped: n.skipped,
  createdAt: n.createdAt,
});

export const toNoticePreviewView = (p: ApiNoticePreview): NoticePreviewView => ({
  subject: p.subject,
  body: p.body,
  // The service fills the preview for the first sampled customer with an address, else the first one
  sampleCustomer: p.sample.find((s) => s.hasEmail)?.name ?? p.sample[0]?.name ?? null,
  total: p.matchingCustomerCount,
  withEmail: p.withEmailCount,
  skippedNames: p.sample.filter((s) => !s.hasEmail).map((s) => s.name),
  skippedPartial: p.matchingCustomerCount > p.sample.length,
});

export const toWithoutEmailView = (w: { rows: ApiCustomerWithoutEmail[]; total: number }): WithoutEmailView => ({
  rows: w.rows.map((c) => ({ id: c.customerId, code: c.code, name: c.name, customerType: asCustomerType(c.customerType), phone: c.phone ?? null, skipped: c.skipped })),
  total: w.total,
});

