// Customer e-mail on notification-email-service (port 4009): the outbox and what happened to each message, the sender and
// the event switches, the templates, and notices to customers. A customer's address is on customer-receivables-service.
// Shapes are the real answers (the staging traces and the service's DTOs). Paths come from ./endpoints.ts.
//
// Where the service differs from 07-CROSS-CUTTING-SERVICES.md (the service is the truth):
// - There is no POST /email/send and no email:send permission. Document e-mails (order confirmation, invoice, receipt,
//   credit warning and hold, delivery) queue themselves once per document; overdue reminders and statements come from the
//   sweep. A one-off message to a customer is a notice to that one customer; sending a stored e-mail again is a requeue.
// - The outbox filters on a CSV of eleven statuses, one event, a customer, a subject search and a date range. It pages by
//   offset, where page 1 also carries the whole book's count per status, or by cursor (`nextCursor`).
// - Merge fields are {{field}}. Single braces are literal text and would be mailed as they are.
// - Neither a requeue nor a notice takes an idempotency key: a repeated requeue is refused (409 INVALID_MESSAGE_STATE),
//   and a repeated notice is a second notice with its own number. The screens hold the button while a call is out.
// - Every body is checked strictly (an unknown key is a 400), so each body below names exactly the fields the service takes.
import { z } from 'zod';
import type { EmailEvent, EmailStatus } from '../types';
import { LIVE_EMAIL_EVENTS, LIVE_EMAIL_STATUSES } from './emailViews';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();

const EventSchema = z.enum(LIVE_EMAIL_EVENTS);

const StatusSchema = z.enum(LIVE_EMAIL_STATUSES);

const PageMetaSchema = z.object({
  totalItems: z.number(),
  totalPages: z.number(),
  currentPage: z.number(),
  limit: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});

// ---------------------------------------------------------------- the outbox

/** The mail provider this server sends through. `allowList` is set on a test server that only mails a few addresses. */
const SenderSchema = z.object({
  name: z.string(),
  configured: z.boolean(),
  allowList: z.object({ addresses: z.number(), domains: z.number() }).nullish(),
});
export type ApiEmailSender = z.infer<typeof SenderSchema>;

const AttachmentSchema = z.object({
  kind: z.enum(['INVOICE_PDF', 'RECEIPT_PDF', 'STATEMENT_PDF', 'POD_PHOTO']),
  name: z.string(),
  refId: text,
  month: text,
  url: text,
});
export type ApiEmailAttachment = z.infer<typeof AttachmentSchema>;

/** One outbox row. Staff alerts are in the same list, with no customer and a `recipientUserId`. */
const OutboxRowSchema = z.object({
  id: z.string(),
  messageNo: z.string(),
  event: EventSchema,
  customerId: text,
  recipientUserId: text,
  /** Null when it was skipped for having no address. */
  to: text,
  subject: z.string(),
  attachments: z.array(AttachmentSchema),
  status: StatusSchema,
  reason: text,
  attempts: z.number(),
  nextAttemptAt: text,
  sentAt: text,
  deliveredAt: text,
  bouncedAt: text,
  triggeredBy: z.string(),
  createdAt: z.string(),
  customerName: text,
  /** "System (scheduled)" for the sweep, else the person's name (or their id when the name is not found). */
  triggeredByName: text,
});
export type ApiOutboxRow = z.infer<typeof OutboxRowSchema>;

const OutboxPageSchema = z.object({
  items: z.array(OutboxRowSchema),
  /** Offset pages: the filtered total. Cursor pages: `totalItems` is null. */
  pagination: z.object({ totalItems: z.number().nullish(), limit: z.number() }),
  nextCursor: text,
  /** Page 1 only: the whole book's count per status, filters ignored, and a status with no mail left out. */
  counts: z.record(z.string(), z.number()).nullish(),
  /** Page 1 only: every message in the book. */
  allMessages: z.number().nullish(),
  sender: SenderSchema,
});

export interface ApiOutboxFilter {
  event?: EmailEvent | '';
  customerId?: string;
  /** One or more statuses (sent comma-joined). */
  status?: readonly EmailStatus[];
  /** Words in the subject. */
  search?: string;
}

export interface ApiOutbox {
  rows: ApiOutboxRow[];
  counts: Record<string, number>;
  allMessages: number;
  /** The rows matching the filter, across every page. */
  matched: number;
  /** More rows than these exist (ask for more pages). */
  more: boolean;
  sender: ApiEmailSender;
}

const filterQuery = (f: ApiOutboxFilter) => ({
  event: f.event || undefined,
  customerId: f.customerId || undefined,
  status: f.status?.length ? f.status.join(',') : undefined,
  search: f.search?.trim() || undefined,
});

/**
 * GET /email/outbox (email:outbox_view): newest first. Page 1 (with the counts) and then `pages - 1` further pages by
 * cursor, 100 rows each, the filter sent again with each cursor.
 */
export async function getOutbox(filter: ApiOutboxFilter, pages = 1, signal?: AbortSignal): Promise<ApiOutbox> {
  const query = filterQuery(filter);
  const first = await request(ENDPOINTS.email.outbox, { query: { ...query, page: 1, limit: 100 }, signal, schema: OutboxPageSchema });
  const rows = [...first.items];
  let cursor = first.nextCursor ?? null;
  for (let i = 1; i < pages && cursor; i++) {
    const next = await request(ENDPOINTS.email.outbox, { query: { ...query, cursor, limit: 100 }, signal, schema: OutboxPageSchema });
    rows.push(...next.items);
    cursor = next.nextCursor ?? null;
  }
  return {
    rows,
    counts: first.counts ?? {},
    allMessages: first.allMessages ?? first.pagination.totalItems ?? rows.length,
    matched: first.pagination.totalItems ?? rows.length,
    more: cursor !== null,
    sender: first.sender,
  };
}

const HistorySchema = z.object({ at: z.string(), status: StatusSchema, note: text });

/** One message whole: the text as it was rendered, who it went from and to, and every status it passed through. */
const MessageSchema = OutboxRowSchema.extend({
  fromName: z.string(),
  fromAddress: z.string(),
  replyTo: text,
  body: z.string(),
  /** The merge fields it was rendered from (`{}` on old rows); a staff alert's has `staffName`. */
  context: z.record(z.string(), z.unknown()).nullish(),
  lastAttemptAt: text,
  /** SENDING is never written here: the dispatcher claims a message without a history line. */
  history: z.array(HistorySchema),
  refs: z.record(z.string(), z.unknown()).nullish(),
  podPhotoUrl: text,
  orderNo: text,
  invoiceNo: text,
});
export type ApiEmailMessage = z.infer<typeof MessageSchema>;

/** GET /email/outbox/:id (email:outbox_view). There is no attempt ceiling in the answer (the server's own setting). */
export function getEmailMessage(id: string, signal?: AbortSignal): Promise<ApiEmailMessage> {
  return request(pathOf(ENDPOINTS.email.message, { id }), { signal, schema: MessageSchema });
}

/**
 * POST /email/outbox/requeue (email:outbox_manage): not sent, failed, bounced, delivery-failed or skipped mail back in the
 * queue, all or nothing (one refused id leaves every other untouched). The stored text goes out again; only a skipped,
 * bounced or delivery-failed message picks up the customer's current address.
 */
export async function requeueEmails(ids: readonly string[]): Promise<{ requeued: number }> {
  const res = await request(ENDPOINTS.email.requeue, { body: { ids: [...new Set(ids)] }, schema: z.object({ requeued: z.number() }) });
  return { requeued: res.requeued };
}

/**
 * POST /email/outbox/run-scheduled (email:outbox_manage): the overdue-reminder and statement sweep the server also runs
 * every 15 minutes. It sweeps both books, whatever book is open; a second run queues nothing new.
 */
export function runScheduledEmails(): Promise<{ overdue: number; statements: number; skipped: number }> {
  return request(ENDPOINTS.email.runScheduled, { method: 'POST', schema: z.object({ overdue: z.number(), statements: z.number(), skipped: z.number() }) });
}

const WithoutEmailSchema = z.object({
  customerId: z.string(),
  code: z.string(),
  name: z.string(),
  customerType: text,
  phone: text,
  /** E-mails skipped for this customer because there was no address. */
  skipped: z.number(),
});
export type ApiCustomerWithoutEmail = z.infer<typeof WithoutEmailSchema>;
const WithoutEmailPageSchema = z.object({ items: z.array(WithoutEmailSchema), pagination: PageMetaSchema });

/** GET /email/customers-without-email (email:outbox_view): the book's customers with no address, up to 1000. */
export async function listCustomersWithoutEmail(signal?: AbortSignal): Promise<{ rows: ApiCustomerWithoutEmail[]; total: number }> {
  const rows: ApiCustomerWithoutEmail[] = [];
  let total = 0;
  for (let page = 1; page <= 10; page++) {
    const res = await request(ENDPOINTS.email.withoutEmail, { query: { page, limit: 100 }, signal, schema: WithoutEmailPageSchema });
    rows.push(...res.items);
    total = res.pagination.totalItems;
    if (!res.pagination.hasNextPage) break;
  }
  return { rows, total };
}

/**
 * PUT /customers/:id/email (customer:manage, customer-receivables-service): the customer's address; blank clears it. The
 * outbox reads addresses fresh, so the customers-without-email list and a requeue see the change at once.
 */
export async function updateCustomerEmail(customerId: string, email: string): Promise<{ email: string | null }> {
  const res = await request(pathOf(ENDPOINTS.email.customerEmail, { id: customerId }), {
    method: 'PUT',
    body: { email: email.trim() || null },
    schema: z.object({ customerId: z.string(), email: text }),
  });
  return { email: res.email ?? null };
}

// ---------------------------------------------------------------- settings

const SettingsSchema = z.object({
  senderName: z.string(),
  senderAddress: z.string(),
  /** Can come back "" (the server's default when only a sender address is set up); the service refuses "" on save. */
  replyTo: text,
  footer: text,
  /** A switch left out is on. */
  events: z.record(z.string(), z.boolean()),
  creditWarnPct: z.number(),
  overdueDays: z.array(z.number()),
  updatedAt: text,
  sender: SenderSchema,
});
export type ApiEmailSettings = z.infer<typeof SettingsSchema>;

/** GET /email/settings (email:template_manage). The first read in a book saves the defaults. */
export function getEmailSettings(signal?: AbortSignal): Promise<ApiEmailSettings> {
  return request(ENDPOINTS.email.settings, { signal, schema: SettingsSchema });
}

/** The seven fields PUT /email/settings takes, all of them every time (nothing the GET adds goes back). */
export interface EmailSettingsBody {
  senderName: string;
  senderAddress: string;
  replyTo: string;
  footer: string;
  /** Merged into the stored switches: an event left out keeps its setting. */
  events: Partial<Record<EmailEvent, boolean>>;
  creditWarnPct: number;
  /** One to three days, going up. */
  overdueDays: number[];
}

/** PUT /email/settings (email:template_manage). Only mail queued after the save carries the new sender and footer. */
export function updateEmailSettings(body: EmailSettingsBody): Promise<ApiEmailSettings> {
  const events = Object.fromEntries(LIVE_EMAIL_EVENTS.filter((e) => typeof body.events[e] === 'boolean').map((e) => [e, body.events[e]]));
  return request(ENDPOINTS.email.settings, {
    method: 'PUT',
    body: {
      senderName: body.senderName.trim(),
      senderAddress: body.senderAddress.trim(),
      replyTo: body.replyTo.trim(),
      footer: body.footer.trim(),
      events,
      creditWarnPct: body.creditWarnPct,
      overdueDays: body.overdueDays,
    },
    schema: SettingsSchema,
  });
}

// ---------------------------------------------------------------- templates

const TemplateSchema = z.object({
  event: EventSchema,
  label: z.string(),
  when: z.string(),
  enabled: z.boolean(),
  fields: z.array(z.object({ key: z.string(), label: z.string() })),
  subject: z.string(),
  body: z.string(),
  /** No edited copy is stored (a seeded copy reads as edited even when its text is the default). */
  isDefault: z.boolean(),
  /** A user id or "seed", never a name. */
  updatedBy: text,
  updatedAt: text,
  defaults: z.object({ subject: z.string(), body: z.string() }),
});
export type ApiEmailTemplate = z.infer<typeof TemplateSchema>;

/** GET /email/templates (email:template_manage): one per event, all ten, not paged. */
export function listEmailTemplates(signal?: AbortSignal): Promise<ApiEmailTemplate[]> {
  return request(ENDPOINTS.email.templates, { signal, schema: z.array(TemplateSchema) });
}

const SavedTemplateSchema = z.object({ event: EventSchema, subject: z.string(), body: z.string(), isDefault: z.boolean() });

/**
 * PUT /email/templates/:event (email:template_manage). Merge fields are checked first (422 TEMPLATE_INVALID with
 * `details.errors`), then the subject must be one line. Saving the default text drops the edited copy.
 */
export function saveEmailTemplate(event: EmailEvent, draft: { subject: string; body: string }) {
  return request(pathOf(ENDPOINTS.email.template, { event }), { method: 'PUT', body: { subject: draft.subject.trim(), body: draft.body.trim() }, schema: SavedTemplateSchema });
}

/** POST /email/templates/:event/reset (email:template_manage): back to the built-in text. */
export function resetEmailTemplate(event: EmailEvent) {
  return request(pathOf(ENDPOINTS.email.templateReset, { event }), { method: 'POST', schema: SavedTemplateSchema });
}

const TemplatePreviewSchema = z.object({
  renderedSubject: z.string(),
  renderedBody: z.string(),
  /** The whole e-mail as HTML (escaped by the server): shown in a sandboxed frame. */
  renderedHtml: text,
  /** The same problems a save would refuse with 422; a preview always answers. */
  errors: z.array(z.string()),
  /** What the preview was filled from: "order ORD-2026-0064", or "sample data". */
  source: z.string(),
  to: text,
  customerName: text,
});
export type ApiTemplatePreview = z.infer<typeof TemplatePreviewSchema>;

/**
 * POST /email/templates/:event/preview (email:template_manage): the draft filled from the latest e-mail of the event
 * (sample data for someone without email:outbox_view), with the footer. Saves and sends nothing.
 */
export function previewEmailTemplate(event: EmailEvent, draft: { subject: string; body: string }, signal?: AbortSignal): Promise<ApiTemplatePreview> {
  return request(pathOf(ENDPOINTS.email.templatePreview, { event }), { body: { subject: draft.subject.trim(), body: draft.body.trim() }, signal, schema: TemplatePreviewSchema });
}

// ---------------------------------------------------------------- notices

const AudienceSchema = z.object({
  kind: z.enum(['ALL', 'TYPES', 'CUSTOMERS']),
  types: z.array(z.string()).nullish(),
  customerIds: z.array(z.string()).nullish(),
});

/** A notice. Its counters fill in while the background worker writes one e-mail per customer (PENDING → DELIVERING). */
const NoticeSchema = z.object({
  id: z.string(),
  noticeNo: z.string(),
  title: z.string(),
  body: z.string(),
  audience: AudienceSchema,
  status: z.enum(['PENDING', 'DELIVERING', 'COMPLETED', 'FAILED']),
  recipients: z.number(),
  queued: z.number(),
  skipped: z.number(),
  /** A user id; the service keeps no name. */
  createdBy: z.string(),
  createdAt: z.string(),
  completedAt: text,
});
export type ApiNotice = z.infer<typeof NoticeSchema>;
const NoticePageSchema = z.object({ items: z.array(NoticeSchema), pagination: PageMetaSchema });

/** GET /notices (email:notice_send or email:outbox_view): the newest 100. */
export async function listNotices(signal?: AbortSignal): Promise<ApiNotice[]> {
  const res = await request(ENDPOINTS.email.notices, { query: { page: 1, limit: 100, sortOrder: 'desc' }, signal, schema: NoticePageSchema });
  return res.items;
}

export type NoticeAudienceBody = { kind: 'ALL' } | { kind: 'TYPES'; types: string[] } | { kind: 'CUSTOMERS'; customerIds: string[] };
export interface NoticeBody {
  title: string;
  body: string;
  audience: NoticeAudienceBody;
}

/** The body the service takes: an empty list is a 400 even for another kind, so only the kind's own list goes. */
export function noticeBody(input: NoticeBody): NoticeBody {
  const a = input.audience;
  const audience: NoticeAudienceBody = a.kind === 'ALL' ? { kind: 'ALL' } : a.kind === 'TYPES' ? { kind: 'TYPES', types: [...new Set(a.types)] } : { kind: 'CUSTOMERS', customerIds: [...new Set(a.customerIds)] };
  return { title: input.title.trim(), body: input.body.trim(), audience };
}

const NoticePreviewSchema = z.object({
  matchingCustomerCount: z.number(),
  withEmailCount: z.number(),
  subject: z.string(),
  body: z.string(),
  /** At most 20 of the customers, with no code or address: only whether they have one. */
  sample: z.array(z.object({ customerId: z.string(), name: z.string(), hasEmail: z.boolean() })),
});
export type ApiNoticePreview = z.infer<typeof NoticePreviewSchema>;

/**
 * POST /notices/preview (email:notice_send): how many it reaches and how it reads. It neither refuses an unknown customer
 * (counted as none) nor checks the NOTICE switch: the send does both.
 */
export function previewNotice(input: NoticeBody, signal?: AbortSignal): Promise<ApiNoticePreview> {
  return request(ENDPOINTS.email.noticePreview, { body: noticeBody(input), signal, schema: NoticePreviewSchema });
}

const SentNoticeSchema = z.object({
  id: z.string(),
  noticeNo: z.string(),
  status: z.string(),
  /** Estimates taken when the notice was saved; the notices list has the real counts as the worker goes. */
  queued: z.number(),
  skipped: z.number(),
});

/**
 * POST /notices (email:notice_send): saves the notice (PENDING) and answers 201; the e-mails are written in the
 * background. Not idempotent: each call is a new notice.
 */
export async function sendNotice(input: NoticeBody): Promise<{ noticeNo: string; queued: number; skipped: number }> {
  const res = await request(ENDPOINTS.email.notices, { body: noticeBody(input), schema: SentNoticeSchema });
  return { noticeNo: res.noticeNo, queued: res.queued, skipped: res.skipped };
}
