// Customer and staff e-mail on notification-email-service (port 4009), release 0.1.0 (P8, the template engine): the
// outbox of frozen messages, templates with drafts and versions, layouts, the settings, suppressed addresses, notice
// opt-outs and notices to customers. A customer's own address is on customer-receivables-service.
//
// Shapes are the service's own, read from the working tree on 23 Nov 2026 (choice-notification-email-service
// src/modules/email: email.controller.ts, dto/email.dto.ts, dto/email-management.dto.ts, email-admin.service.ts,
// email-templates.service.ts, email-layouts.service.ts, email-messages.service.ts, email-preferences.service.ts; the
// Prisma schema for the stored rows). Paths come from ./endpoints.ts; the routes' permissions from auth/routes.generated.ts.
//
// | Route | Permission |
// | :--- | :--- |
// | GET /email/messages, GET /email/messages/:id, GET /email/customers-without-email | email:outbox_view |
// | POST /email/messages/:id/resend, /:id/cancel, /requeue, /run-scheduled | email:outbox_manage |
// | GET, PUT /email/settings; POST /email/settings/pause, /resume | email:settings_manage |
// | GET, POST /email/copies; GET, PUT, DELETE /email/copies/:id (0.2.0 step 5-12) | email:settings_manage |
// | /email/templates…, /email/layouts…, GET /email/variables | email:template_manage |
// | POST /email/templates/:key/publish, DELETE /email/templates/:key | email:template_publish |
// | GET /email/suppressions | email:outbox_view or email:outbox_manage; DELETE needs email:outbox_manage |
// | GET /email/opt-outs, PUT /email/opt-outs/:customerId | customer:manage or email:outbox_manage |
// | GET /notices | email:notice_send or email:outbox_view; POST /notices, /preview, /:id/resume need email:notice_send |
//
// What the service does that the screens must respect:
// - A template's draft is saved with `If-Match: <revision>` (0 when there is none): a draft changed by someone else in
//   between is refused (409 DRAFT_CHANGED), never overwritten. Publishing names the revision reviewed the same way.
// - Every body is checked strictly (an unknown key is a 400), so each body below names exactly the fields the service
//   takes, and a version's content only its six parts.
// - The send API (POST /email/messages) and its dry run take a service token only; no screen calls them.
import { z } from 'zod';
import { TEMPLATE_CATEGORIES, type TemplateCategory } from '../domain/email';
import { buildUrl, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';
import { isApiError } from './errors';
import { growingSearch } from '../lib/search';

const text = z.string().nullish();

const pageOf = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), pagination: PageMetaSchema });

/** The page and size a list sends: page 1 or more, 1 to 100 rows (the platform's cap). */
export const pageQuery = (page: number, limit: number) => ({ page: Math.max(1, Math.floor(page)), limit: Math.min(Math.max(1, Math.floor(limit)), 100) });

/** How one page of a growing list is asked for (0.2.0 step 2a-2): no cursor on page 1 (it counts), the previous page's cursor after it. */
export interface EmailListAsk {
  cursor?: string;
  limit: number;
  /** By the time made (the outbox): newest first unless asked. */
  sortOrder?: 'asc' | 'desc';
}

/** The paging part of a cursor read: the cursor only when there is one, never a page number; 1 to 100 rows. */
export const askQuery = (p: EmailListAsk) => ({ ...(p.cursor && { cursor: p.cursor }), limit: Math.min(Math.max(1, Math.floor(p.limit)), 100) });

/** A page read by cursor: page 1 counts (`totalItems`, capped at 1,000), a later page does not (null). */
const cursorPage = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), pagination: z.object({ totalItems: z.number().nullable(), limit: z.number(), totalCapped: z.boolean().optional() }), nextCursor: text });

/** One rule a draft or a send breaks, at a JSON path of the version ("blocks[2].rows[1].value"). Never a value. */
export const IssueSchema = z.object({ path: z.string(), rule: z.string(), message: z.string(), position: z.number().nullish() });
export type TemplateIssue = z.infer<typeof IssueSchema>;
const ValidationSchema = z.object({ ok: z.boolean(), errors: z.array(IssueSchema), warnings: z.array(IssueSchema) });
export type TemplateValidation = z.infer<typeof ValidationSchema>;

/**
 * Where an e-mail is shown (P8, the frame route): a path the service gives with each answer that shows an e-mail,
 * `/email/frame/<token>`, the token 256 bits, for this person and this one thing, for 5 minutes. Null when the service
 * could not make one (its cache is down) or there is nothing to draw. The frame route serves the HTML with a policy of its
 * own, so the web page's policy never has to allow an e-mail's inline styles. The web never shows e-mail HTML itself.
 */
const FrameUrlSchema = z.string().nullable();

/** The token in a frame path the service gave; null for anything else, so the frame never loads another address. */
const FRAME_PATH = /^\/email\/frame\/([A-Za-z0-9_-]{43})$/;

/**
 * The address the sandboxed frame loads: the frame route under the API's base, `?view=dark` for the dark view (the service
 * turns the layout's dark colours on). Null when there is no frame to show.
 */
export function frameSrc(frameUrl: string | null | undefined, dark = false): string | null {
  const token = frameUrl ? FRAME_PATH.exec(frameUrl)?.[1] : undefined;
  if (!token) return null;
  return buildUrl(pathOf(ENDPOINTS.email.frame, { token }), dark ? { view: 'dark' } : undefined);
}

/** What a test server mails, when it mails only a few: counts only, never the addresses or domains themselves. */
const SenderSchema = z.object({
  name: z.string(),
  configured: z.boolean(),
  allowList: z.object({ addresses: z.number(), domains: z.number() }).nullish(),
});
export type ApiEmailSender = z.infer<typeof SenderSchema>;

// ---------------------------------------------------------------- the outbox: frozen messages

/** What to attach, never the bytes: each is drawn or fetched when the e-mail goes out. */
const AttachmentSchema = z.object({ kind: z.string(), name: z.string(), refId: text, month: text, url: text });
export type ApiEmailAttachment = z.infer<typeof AttachmentSchema>;
/** What a send carried: each file's name, size and SHA-256, or why a best-effort one was left out. */
const AttachmentSentSchema = z.object({ kind: z.string(), name: z.string(), size: z.number().nullish(), sha256: text, skipped: text });
export type ApiAttachmentSent = z.infer<typeof AttachmentSentSchema>;

/**
 * One outbox row (email-admin.service.ts OUTBOX_ROW), with the names the service reads for the page. The status stays a
 * string: a delivery state the service adds later shows in its own words (lookOf) instead of refusing the page.
 */
export const MessageRowSchema = z.object({
  id: z.string(),
  messageNo: z.string(),
  templateKey: z.string(),
  /** The version it was rendered from; 0 for a test of a draft. */
  templateVersion: z.number(),
  customerId: text,
  recipientUserId: text,
  /** Null when it was skipped for having no address. */
  to: text,
  subject: z.string(),
  attachments: z.array(AttachmentSchema),
  status: z.string(),
  reason: text,
  attempts: z.number(),
  nextAttemptAt: text,
  sentAt: text,
  deliveredAt: text,
  bouncedAt: text,
  deliveryUpdatedAt: text,
  deliveryDetails: text,
  triggeredBy: z.string(),
  createdAt: z.string(),
  customerName: text,
  /** "System (scheduled)" for the sweep, else the person's name (their id when the directory has none). */
  triggeredByName: text,
});
export type ApiMessageRow = z.infer<typeof MessageRowSchema>;

const MessagePageSchema = z.object({
  items: z.array(MessageRowSchema),
  pagination: z.object({ totalItems: z.number().nullable(), limit: z.number(), totalCapped: z.boolean().optional() }),
  nextCursor: text,
  /** Page 1 only (kept on the later ones): the whole book's count per status, filters ignored, each counted up to 1,000. */
  counts: z.record(z.string(), z.number()).nullish(),
  /** The statuses with more than was counted. */
  countsCapped: z.array(z.string()).nullish(),
  /** Page 1 only: every message of the book. */
  allMessages: z.number().nullish(),
  allMessagesCapped: z.boolean().nullish(),
  sender: SenderSchema,
});
export type ApiMessagePage = z.infer<typeof MessagePageSchema>;

export interface MessageFilters {
  /** Words in the subject. */
  search?: string;
  statuses?: readonly string[];
  /** One template's e-mails, by key. */
  template?: string;
  customerId?: string;
  /** Business days the e-mail was made on, inclusive (YYYY-MM-DD). */
  from?: string;
  to?: string;
}

/** What one page of the outbox sends (0.2.0 step 2a-2): the cursor only after page 1, only the filters given, by the time made. */
export const messagePageQuery = (f: MessageFilters, p: EmailListAsk) => ({
  ...askQuery(p),
  search: growingSearch(f.search),
  status: f.statuses?.length ? [...new Set(f.statuses)].join(',') : undefined,
  template: f.template || undefined,
  customerId: f.customerId || undefined,
  from: f.from || undefined,
  to: f.to || undefined,
  sortBy: 'createdAt',
  sortOrder: p.sortOrder ?? 'desc',
});

/** GET /email/messages: one page by cursor, newest first unless asked; page 1 carries the filtered total and the book's counts. */
export const listMessages = (f: MessageFilters, p: EmailListAsk, signal?: AbortSignal) =>
  request(ENDPOINTS.email.messages, { query: messagePageQuery(f, p), signal, schema: MessagePageSchema });

/** The values a message was rendered from: the caller's data and the system values, a secret masked as ********. */
const ValuesSchema = z.object({
  data: z.record(z.string(), z.unknown()).nullish(),
  system: z.record(z.string(), z.record(z.string(), z.unknown())).nullish(),
});

const HistorySchema = z.object({ at: z.string(), status: z.string(), note: text });

/**
 * One message whole, as it was frozen when queued (section 8 of the engine plan): the template version it came from, the
 * values, the subject, preview line, text and HTML exactly as rendered. The HTML is shown only in the sandboxed frame, from
 * `frameUrl` (the answer's `html` is not read). After 24 months the bodies are removed (`bodiesPrunedAt`): text and values are
 * null and there is no frame; the row stays.
 */
export const MessageSchema = MessageRowSchema.extend({
  /** The copies it was frozen with (0.2.0 step 5-12, the copies settings of its type); never on a security e-mail. */
  cc: z.array(z.string()).default([]),
  bcc: z.array(z.string()).default([]),
  templateId: z.string(),
  templateVersionId: z.string(),
  layoutId: z.string(),
  category: z.string(),
  fromName: z.string(),
  fromAddress: z.string(),
  replyTo: z.string(),
  preheader: z.string(),
  frameUrl: FrameUrlSchema,
  text: text,
  attachmentsSent: z.array(AttachmentSentSchema),
  values: ValuesSchema.nullish(),
  listUnsubscribe: text,
  bodiesPrunedAt: text,
  lastAttemptAt: text,
  history: z.array(HistorySchema),
  refs: z.record(z.string(), z.unknown()).nullish(),
  podPhotoUrl: text,
  orderNo: text,
  invoiceNo: text,
});
export type ApiMessage = z.infer<typeof MessageSchema>;

/** GET /email/messages/:id. */
export const getMessage = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.email.message, { id }), { signal, schema: MessageSchema });

const QueuedSchema = z.object({ id: z.string(), messageNo: z.string(), status: z.string() });

/**
 * POST /email/messages/:id/resend: the stored copy again as a new message with its own number (only one that went out). With the
 * `Idempotency-Key` header (0.2.0 part 5-20b, N4): the same key again (a retry after a lost answer) answers the first copy
 * (`duplicate`, `resentFrom` then may be null) instead of a second message.
 */
export const resendMessage = (id: string, idempotencyKey?: string) =>
  request(pathOf(ENDPOINTS.email.messageResend, { id }), { method: 'POST', idempotencyKey, schema: QueuedSchema.extend({ resentFrom: text, duplicate: z.boolean().nullish() }) });

/** POST /email/messages/:id/cancel: a message still queued is stopped; it can be queued again later. */
export const cancelMessage = (id: string, reason: string) =>
  request(pathOf(ENDPOINTS.email.messageCancel, { id }), { body: reason.trim() ? { reason: reason.trim() } : {}, schema: QueuedSchema });

/**
 * POST /email/messages/requeue: not sent, failed, bounced, cancelled or skipped mail back in the queue, all or nothing.
 * The stored copy goes out again exactly as rendered; a skipped or bounced one picks up the customer's address now.
 */
export async function requeueMessages(ids: readonly string[]): Promise<{ requeued: number }> {
  const res = await request(ENDPOINTS.email.requeue, { body: { ids: [...new Set(ids)] }, schema: z.object({ requeued: z.number() }) });
  return { requeued: res.requeued };
}

const SweepSchema = z.object({ overdue: z.number(), paymentDay: z.number(), statements: z.number(), skipped: z.number(), notes: z.number() });
export type ApiSweep = z.infer<typeof SweepSchema>;

/** POST /email/messages/run-scheduled: the overdue, payment-day and statement sweep now, for both books. Safe to repeat. */
export const runScheduled = () => request(ENDPOINTS.email.runScheduled, { method: 'POST', schema: SweepSchema });

const WithoutEmailSchema = z.object({
  customerId: z.string(),
  code: z.string(),
  name: z.string(),
  customerType: text,
  phone: text,
  /** E-mails skipped for this customer for want of an address, counted up to 100. */
  skipped: z.number(),
  skippedCapped: z.boolean().optional(),
});
export type ApiCustomerWithoutEmail = z.infer<typeof WithoutEmailSchema>;
const WithoutEmailPageSchema = cursorPage(WithoutEmailSchema);
export type ApiWithoutEmailPage = z.infer<typeof WithoutEmailPageSchema>;

/** GET /email/customers-without-email: one page of the book's customers with no address. */
export const listCustomersWithoutEmail = (p: EmailListAsk, signal?: AbortSignal) =>
  request(ENDPOINTS.email.withoutEmail, { query: askQuery(p), signal, schema: WithoutEmailPageSchema });

/** PUT /customers/:id/email (customer:manage, customer-receivables-service): the customer's address; blank clears it. */
export async function updateCustomerEmail(customerId: string, email: string): Promise<{ email: string | null }> {
  const res = await request(pathOf(ENDPOINTS.email.customerEmail, { id: customerId }), {
    method: 'PUT',
    body: { email: email.trim() || null },
    schema: z.object({ customerId: z.string(), email: text }),
  });
  return { email: res.email ?? null };
}

// ---------------------------------------------------------------- settings

/** The settings with what the screen needs around them (email-admin.service.ts settingsView). */
const SettingsSchema = z.object({
  senderName: z.string(),
  senderAddress: z.string(),
  /** "" for none. */
  replyTo: z.string(),
  creditWarnPct: z.number(),
  overdueDays: z.array(z.number()),
  /** The hosts template links may point to, besides the app's own. */
  linkHosts: z.array(z.string()),
  sendingPaused: z.boolean(),
  pausedReason: text,
  pausedBy: text,
  pausedAt: text,
  updatedBy: text,
  updatedAt: text,
  /** The app's own address host, always allowed for links. */
  appLinkHost: text,
  /** From the deployment: the domains the sender may be on, and the reply-to. Empty: not checked (a developer's machine). */
  allowedSenderDomains: z.array(z.string()),
  allowedReplyToDomains: z.array(z.string()),
  /** The deployment's switch for every company (EMAIL_SENDING_PAUSED). */
  sendingPausedGlobally: z.boolean(),
  sender: SenderSchema,
});
export type ApiEmailSettings = z.infer<typeof SettingsSchema>;

/** GET /email/settings. The first read in a book saves the defaults. */
export const getEmailSettings = (signal?: AbortSignal) => request(ENDPOINTS.email.settings, { signal, schema: SettingsSchema });

/** The six fields PUT /email/settings takes, all of them every time (EmailSettingsDto). */
export interface EmailSettingsBody {
  senderName: string;
  senderAddress: string;
  /** "" for none. */
  replyTo: string;
  linkHosts: string[];
  creditWarnPct: number;
  /** One to three days, going up. */
  overdueDays: number[];
}

/** The body as the service takes it: trimmed, host names in lower case and once each. */
export const settingsBody = (b: EmailSettingsBody): EmailSettingsBody => ({
  senderName: b.senderName.trim(),
  senderAddress: b.senderAddress.trim().toLowerCase(),
  replyTo: b.replyTo.trim().toLowerCase(),
  linkHosts: [...new Set(b.linkHosts.map((h) => h.trim().toLowerCase()).filter(Boolean))],
  creditWarnPct: b.creditWarnPct,
  overdueDays: b.overdueDays,
});

/** PUT /email/settings: audited, and told to every holder of email:settings_manage, old and new values alike. */
export const updateEmailSettings = (body: EmailSettingsBody) => request(ENDPOINTS.email.settings, { method: 'PUT', body: settingsBody(body), schema: SettingsSchema });

/** POST /email/settings/pause: e-mails stay queued until sending is resumed. */
export const pauseSending = (reason: string) => request(ENDPOINTS.email.settingsPause, { body: { reason: reason.trim() }, schema: SettingsSchema });

/** POST /email/settings/resume: queued e-mails go out. */
export const resumeSending = () => request(ENDPOINTS.email.settingsResume, { method: 'POST', schema: SettingsSchema });

// ---------------------------------------------------------------- copies (0.2.0 step 5-12)

/** CC and BCC for one message type of the book: a template key, or system.alert for the system alerts' e-mail. */
const CopiesSchema = z.object({
  id: z.string(),
  messageType: z.string(),
  cc: z.array(z.string()),
  bcc: z.array(z.string()),
  version: z.number(),
  createdByName: z.string(),
  updatedByName: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApiCopies = z.infer<typeof CopiesSchema>;
const CopiesPageSchema = cursorPage(CopiesSchema).extend({ maxEach: z.number() });
export type ApiCopiesPage = z.infer<typeof CopiesPageSchema>;

/** The message type of the system alerts' list e-mail (EMAIL_SYSTEM_ALERTS_TO), apart from a staff alert to one person. */
export const SYSTEM_ALERT_TYPE = 'system.alert';
/** At most this many addresses in CC, and as many in BCC (the service's COPIES.MAX_EACH; a 6th is refused 400). */
export const COPIES_MAX_EACH = 5;

/** GET /email/copies: the book's copies by message type, a page at a time by cursor. */
export const listCopies = (p: EmailListAsk, signal?: AbortSignal) => request(ENDPOINTS.email.copies, { query: askQuery(p), signal, schema: CopiesPageSchema });

/** GET /email/copies/:id. */
export const getCopies = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.email.copy, { id }), { signal, schema: CopiesSchema });

const addressList = (list: readonly string[]) => list.map((a) => a.trim()).filter(Boolean);

/** POST /email/copies: audited and told to every holder of email:settings_manage. */
export const createCopies = (messageType: string, cc: readonly string[], bcc: readonly string[]) =>
  request(ENDPOINTS.email.copies, { body: { messageType: messageType.trim(), cc: addressList(cc), bcc: addressList(bcc) }, schema: CopiesSchema });

/** PUT /email/copies/:id with the version shown: a change made meanwhile is 409 COPIES_VERSION_CONFLICT. */
export const updateCopies = (id: string, version: number, cc: readonly string[], bcc: readonly string[]) =>
  request(pathOf(ENDPOINTS.email.copy, { id }), { method: 'PUT', body: { cc: addressList(cc), bcc: addressList(bcc), version }, schema: CopiesSchema });

/** DELETE /email/copies/:id?version=: e-mails already queued keep the copies they were made with. */
export const deleteCopies = (id: string, version: number) =>
  request(pathOf(ENDPOINTS.email.copy, { id }), { method: 'DELETE', query: { version }, schema: z.object({ id: z.string(), deleted: z.boolean() }) });

// ---------------------------------------------------------------- templates

// The categories are the e-mail domain's list (domain/email.ts), so a screen asks isSecurityCategory() instead of comparing
export { TEMPLATE_CATEGORIES, type TemplateCategory };
export const TEMPLATE_AUDIENCES = ['CUSTOMER', 'STAFF'] as const;
export const TEMPLATE_ORIGINS = ['SYSTEM', 'CUSTOM'] as const;
export const RECORD_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type TemplateAudience = (typeof TEMPLATE_AUDIENCES)[number];
export type TemplateOrigin = (typeof TEMPLATE_ORIGINS)[number];
export type RecordStatus = (typeof RECORD_STATUSES)[number];

/** A template's identity and rules (email-templates.service.ts view). Its content is in the draft and the versions. */
export const TemplateSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  audience: z.enum(TEMPLATE_AUDIENCES),
  origin: z.enum(TEMPLATE_ORIGINS),
  /** Off: its e-mails are recorded as skipped. */
  enabled: z.boolean(),
  status: z.enum(RECORD_STATUSES),
  /** Set when API sends passed the hourly limit: API sends are refused until someone resumes it. */
  paused: z.object({ at: z.string(), reason: text }).nullable(),
  layoutKey: z.string(),
  allowedCallers: z.array(z.string()),
  /** The live version's number; null before the first publish. */
  liveVersion: z.number().nullable(),
  draft: z.object({ revision: z.number(), savedAt: z.string(), savedBy: z.string(), savedByName: text }).nullable(),
  /** A system template whose release default moved on while the company kept its own edit. */
  newerDefault: z.boolean(),
  createdBy: z.string(),
  /** The staff member's name, "System" for the system's own work, the id when nobody has it. */
  createdByName: text,
  createdAt: z.string(),
  updatedBy: z.string(),
  updatedByName: text,
  updatedAt: z.string(),
});
export type ApiTemplate = z.infer<typeof TemplateSchema>;
const TemplatePageSchema = pageOf(TemplateSchema);
export type ApiTemplatePage = z.infer<typeof TemplatePageSchema>;

export interface TemplateFilters {
  /** The list filters on these two only: security templates live in code and are never listed. */
  category?: 'TRANSACTIONAL' | 'BROADCAST';
  audience?: TemplateAudience;
  origin?: TemplateOrigin;
  status?: RecordStatus;
  /** Name or key contains. */
  q?: string;
}

export const templatePageQuery = (f: TemplateFilters, page: number, limit: number) => ({
  ...pageQuery(page, limit),
  category: f.category || undefined,
  audience: f.audience || undefined,
  origin: f.origin || undefined,
  status: f.status || undefined,
  q: f.q?.trim() || undefined,
});

/** GET /email/templates: one page, by key. */
export const listTemplates = (f: TemplateFilters, page: number, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.email.templates, { query: templatePageQuery(f, page, limit), signal, schema: TemplatePageSchema });

/** GET /email/templates/:key. */
export const getTemplate = (key: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.email.template, { key }), { signal, schema: TemplateSchema });

/**
 * A version's content as stored (section 5.3). Blocks and variables are read loosely: a draft may be saved while it still
 * breaks rules, and the editor reads what it knows of each; a system template's variables go back exactly as they came.
 */
export const ContentSchema = z.object({
  subject: z.string(),
  preheader: z.string().nullish(),
  header: z.object({ text: z.string() }).nullish(),
  blocks: z.array(z.record(z.string(), z.unknown())),
  footer: z.string().nullish(),
  variables: z.array(z.record(z.string(), z.unknown())),
});
export type ApiContent = z.infer<typeof ContentSchema>;

/** The six parts a version holds, exactly as the service stores them: nothing else is sent. */
export interface ContentBody {
  subject: string;
  preheader: string | null;
  header: { text: string } | null;
  blocks: Record<string, unknown>[];
  footer: string | null;
  variables: Record<string, unknown>[];
}

export interface NewTemplateBody {
  /** custom.<name>, lower case. */
  key: string;
  name: string;
  description?: string;
  audience: TemplateAudience;
  /** The default layout when left out. */
  layoutKey?: string;
  /** The services allowed to send it through the send API, by name. */
  allowedCallers?: string[];
}

/** The body POST /email/templates takes: trimmed, and the optional parts only when given. */
export const newTemplateBody = (b: NewTemplateBody): NewTemplateBody => ({
  key: b.key.trim(),
  name: b.name.trim(),
  ...(b.description?.trim() ? { description: b.description.trim() } : {}),
  audience: b.audience,
  ...(b.layoutKey ? { layoutKey: b.layoutKey } : {}),
  ...(b.allowedCallers?.length ? { allowedCallers: [...new Set(b.allowedCallers.map((c) => c.trim()).filter(Boolean))] } : {}),
});

/** POST /email/templates: a custom template with its first draft (a short starting draft). Nothing sends until published. */
export const createTemplate = (body: NewTemplateBody) =>
  request(ENDPOINTS.email.templates, { body: newTemplateBody(body), schema: TemplateSchema.extend({ validation: ValidationSchema }) });

export interface TemplatePatch {
  name?: string;
  description?: string;
  layoutKey?: string;
  enabled?: boolean;
  /** Custom templates only. */
  allowedCallers?: string[];
  /** Lift the pause the hourly limit put on it. */
  resume?: true;
}

/** PATCH /email/templates/:key: name, description, layout, on or off, allowed callers, resume after a pause. */
export const updateTemplate = (key: string, patch: TemplatePatch) => request(pathOf(ENDPOINTS.email.template, { key }), { method: 'PATCH', body: patch, schema: TemplateSchema });

/** DELETE /email/templates/:key: a custom template is archived when anything was sent from it, deleted otherwise. */
export const deleteTemplate = (key: string) =>
  request(pathOf(ENDPOINTS.email.template, { key }), { method: 'DELETE', schema: z.object({ key: z.string(), archived: z.boolean(), deleted: z.boolean() }) });

const DraftSchema = z.object({
  /** False: no draft yet; the content is the live version's, to start from, and the revision is 0. */
  exists: z.boolean(),
  revision: z.number(),
  content: ContentSchema.nullable(),
  savedAt: text,
  savedBy: text,
  savedByName: text,
  validation: ValidationSchema.nullable(),
});
export type ApiDraft = z.infer<typeof DraftSchema>;

/** GET /email/templates/:key/draft: the draft and its revision, with its check against the publish rules. */
export const getDraft = (key: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.email.templateDraft, { key }), { signal, schema: DraftSchema });

/** PUT /email/templates/:key/draft (If-Match: the revision edited): saved even with errors, which the answer lists. */
export const saveDraft = (key: string, revision: number, content: ContentBody) =>
  request(pathOf(ENDPOINTS.email.templateDraft, { key }), { method: 'PUT', ifMatch: revision, body: { content }, schema: z.object({ revision: z.number(), validation: ValidationSchema }) });

/** DELETE /email/templates/:key/draft: the live version stays as it is. */
export const discardDraft = (key: string) =>
  request(pathOf(ENDPOINTS.email.templateDraft, { key }), { method: 'DELETE', schema: z.object({ key: z.string(), discarded: z.boolean() }) });

/** POST /email/templates/:key/draft/reset: a system template's release default goes into the draft. */
export const resetDraft = (key: string) => request(pathOf(ENDPOINTS.email.templateDraftReset, { key }), { method: 'POST', schema: z.object({ revision: z.number() }) });

/** POST /email/templates/:key/validate with the content being edited: errors and warnings, nothing saved. */
export const validateContent = (key: string, content: ContentBody, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.email.templateValidate, { key }), { body: { content }, signal, schema: ValidationSchema });

/** One e-mail drawn for a preview: its subject, preview line and text part, and the frame that shows its HTML. */
const RenderedSchema = z.object({ subject: z.string(), preheader: z.string(), text: z.string(), frameUrl: FrameUrlSchema, warnings: z.array(IssueSchema) });
export type ApiRendered = z.infer<typeof RenderedSchema>;
const PreviewSchema = RenderedSchema.extend({
  /** What was drawn: the content sent, a version, the draft, or the live version. */
  source: z.object({ kind: z.enum(['content', 'version', 'draft', 'live']), version: z.number().nullish() }),
});
export type ApiPreview = z.infer<typeof PreviewSchema>;

/** What a preview draws: unsaved content, or a published version, with the examples or a real message's values. */
export type PreviewRequest = { content: ContentBody } | { version: number } | { messageId: string } | Record<string, never>;

/**
 * POST /email/templates/:key/preview: one e-mail rendered and saved nowhere. A real message's values (`messageId`) also need
 * email:outbox_view, and render that message with today's live version.
 */
export const previewTemplate = (key: string, body: PreviewRequest, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.email.templatePreview, { key }), { body, signal, schema: PreviewSchema });

/** POST /email/templates/:key/publish (If-Match: the revision reviewed): the draft becomes the next version and goes live. */
export const publishTemplate = (key: string, revision: number, changeNote: string) =>
  request(pathOf(ENDPOINTS.email.templatePublish, { key }), {
    ifMatch: revision,
    body: { changeNote: changeNote.trim() },
    schema: z.object({ key: z.string(), version: z.number(), warnings: z.array(IssueSchema), changes: z.array(z.string()) }),
  });

/** POST /email/templates/:key/test: the draft, with its examples, to the signed-in person's own address only. */
export const sendTestEmail = (key: string) =>
  request(pathOf(ENDPOINTS.email.templateTest, { key }), {
    body: {},
    schema: z.object({ id: z.string(), messageNo: z.string(), status: z.string(), reason: text, to: z.string(), warnings: z.array(IssueSchema) }),
  });

const VersionSchema = z.object({
  number: z.number(),
  state: z.string(),
  live: z.boolean(),
  changeNote: text,
  contentHash: z.string(),
  /** Who drafted it, and who published it (the checker): names from the staff directory. */
  createdBy: z.string(),
  createdByName: text,
  createdAt: z.string(),
  publishedBy: text,
  publishedByName: text,
  publishedAt: text,
});
export type ApiVersion = z.infer<typeof VersionSchema>;
const VersionPageSchema = pageOf(VersionSchema);
export type ApiVersionPage = z.infer<typeof VersionPageSchema>;

/** GET /email/templates/:key/versions: the published versions, newest first. */
export const listVersions = (key: string, page: number, limit: number, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.email.templateVersions, { key }), { query: pageQuery(page, limit), signal, schema: VersionPageSchema });

const VersionDetailSchema = VersionSchema.extend({ content: ContentSchema, warnings: z.array(IssueSchema) });
export type ApiVersionDetail = z.infer<typeof VersionDetailSchema>;

/** GET /email/templates/:key/versions/:n: one version with its content. */
export const getVersion = (key: string, n: number, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.email.templateVersion, { key, n: String(n) }), { signal, schema: VersionDetailSchema });

/** POST /email/templates/:key/versions/:n/restore (If-Match: the draft's revision, 0 when none): the version into the draft. */
export const restoreVersion = (key: string, n: number, revision: number) =>
  request(pathOf(ENDPOINTS.email.templateRestore, { key, n: String(n) }), { method: 'POST', ifMatch: revision, schema: z.object({ revision: z.number(), restoredFrom: z.number() }) });

const VariablesSchema = z.object({
  providers: z.array(
    z.object({
      root: z.string(),
      description: z.string(),
      audiences: z.array(z.enum(TEMPLATE_AUDIENCES)),
      fields: z.array(z.object({ name: z.string(), path: z.string(), type: z.string(), required: z.boolean(), description: z.string(), example: z.string() })),
    }),
  ),
  dataTypes: z.array(z.object({ type: z.string(), formats: z.array(z.string()) })),
});
export type ApiVariables = z.infer<typeof VariablesSchema>;

/** GET /email/template-callers (email:template_manage): the services a custom template may name in allowedCallers, a code list. */
export const getTemplateCallers = async (signal?: AbortSignal) =>
  (await request(ENDPOINTS.email.templateCallers, { signal, schema: z.object({ items: z.array(z.object({ name: z.string() })) }) })).items.map((s) => s.name);

/** GET /email/variables: the system values a template may use, by root, and the data types with their formats. */
export const getVariables = (signal?: AbortSignal) => request(ENDPOINTS.email.variables, { signal, schema: VariablesSchema });

// ---------------------------------------------------------------- layouts

const LayoutBrandSchema = z.object({ wordmark: z.string(), accent: z.string().nullable() });
const LayoutFooterSchema = z.object({ customer: z.array(z.string()), staff: z.array(z.string()) });
export const LayoutSchema = z.object({
  key: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  status: z.enum(RECORD_STATUSES),
  brand: LayoutBrandSchema,
  footer: LayoutFooterSchema,
  /** How many templates use it. */
  templates: z.number(),
  updatedBy: z.string(),
  /** Read when the service sends it (being added): the name of whoever changed it last. */
  updatedByName: text,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApiLayout = z.infer<typeof LayoutSchema>;
const LayoutPageSchema = pageOf(LayoutSchema);
export type ApiLayoutPage = z.infer<typeof LayoutPageSchema>;

/** GET /email/layouts: one page, by key; `status` narrows it. */
export const listLayouts = (status: RecordStatus | undefined, page: number, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.email.layouts, { query: { ...pageQuery(page, limit), status }, signal, schema: LayoutPageSchema });

/** GET /email/layouts/:key. */
export const getLayout = (key: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.email.layout, { key }), { signal, schema: LayoutSchema });

export interface LayoutContentBody {
  /** The company name at the top of every e-mail. */
  brand: { wordmark: string; accent?: string };
  /** The small print, for customer and for staff e-mails: at most six lines each. */
  footer: { customer: string[]; staff: string[] };
}

/** The brand and footer as the service takes them: trimmed, the colour in lower case and only when given, no blank lines. */
export const layoutContentBody = (c: LayoutContentBody): LayoutContentBody => {
  const accent = c.brand.accent?.trim().toLowerCase();
  const lines = (l: string[]) => l.map((x) => x.trim()).filter(Boolean);
  return { brand: { wordmark: c.brand.wordmark.trim(), ...(accent ? { accent } : {}) }, footer: { customer: lines(c.footer.customer), staff: lines(c.footer.staff) } };
};

/** POST /email/layouts: a layout; `isDefault` makes it the company's default (the old one stops being it). */
export const createLayout = (key: string, name: string, content: LayoutContentBody, isDefault: boolean) =>
  request(ENDPOINTS.email.layouts, { body: { key: key.trim(), name: name.trim(), ...layoutContentBody(content), ...(isDefault ? { isDefault: true } : {}) }, schema: LayoutSchema });

/** PATCH /email/layouts/:key: the name, the brand, the footer, or made the default. */
export const updateLayout = (key: string, patch: { name?: string; content?: LayoutContentBody; isDefault?: true }) =>
  request(pathOf(ENDPOINTS.email.layout, { key }), {
    method: 'PATCH',
    body: { ...(patch.name !== undefined ? { name: patch.name.trim() } : {}), ...(patch.content ? layoutContentBody(patch.content) : {}), ...(patch.isDefault ? { isDefault: true } : {}) },
    schema: LayoutSchema,
  });

/** DELETE /email/layouts/:key: archived when templates use it, deleted otherwise; the default cannot go. */
export const deleteLayout = (key: string) =>
  request(pathOf(ENDPOINTS.email.layout, { key }), { method: 'DELETE', schema: z.object({ key: z.string(), archived: z.boolean(), deleted: z.boolean(), templates: z.number() }) });

const LayoutPreviewSchema = z.object({ customer: RenderedSchema, staff: RenderedSchema });
export type ApiLayoutPreview = z.infer<typeof LayoutPreviewSchema>;

/**
 * POST /email/layouts/:key/preview: a sample customer e-mail and a sample staff e-mail in the layout, as saved or with the
 * brand and footer being edited. The key names the saved layout whose parts fill what the body leaves out.
 */
export const previewLayout = (key: string, content: LayoutContentBody | null, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.email.layoutPreview, { key }), { body: content ? layoutContentBody(content) : {}, signal, schema: LayoutPreviewSchema });

// ---------------------------------------------------------------- suppressed addresses and notice opt-outs

export const SUPPRESSION_REASONS = ['BOUNCE', 'COMPLAINT'] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

/** An address that bounced or complained: no more e-mail to it until it is allowed again or changed on the record. */
const SuppressionSchema = z.object({
  id: z.string(),
  address: z.string(),
  reason: z.enum(SUPPRESSION_REASONS),
  details: text,
  /** The e-mail that bounced. */
  sourceMessageId: text,
  at: z.string(),
});
export type ApiSuppression = z.infer<typeof SuppressionSchema>;
const SuppressionPageSchema = cursorPage(SuppressionSchema);
export type ApiSuppressionPage = z.infer<typeof SuppressionPageSchema>;

export interface SuppressionFilters {
  reason?: SuppressionReason;
  /** Address contains. */
  search?: string;
  from?: string;
  to?: string;
}

/** GET /email/suppressions: newest first. */
export const listSuppressions = (f: SuppressionFilters, p: EmailListAsk, signal?: AbortSignal) =>
  request(ENDPOINTS.email.suppressions, {
    query: { ...askQuery(p), reason: f.reason || undefined, search: growingSearch(f.search), from: f.from || undefined, to: f.to || undefined },
    signal,
    schema: SuppressionPageSchema,
  });

/** DELETE /email/suppressions/:id with the reason: the address may get e-mail again. */
export const removeSuppression = (id: string, reason: string) =>
  request(pathOf(ENDPOINTS.email.suppression, { id }), { method: 'DELETE', body: { reason: reason.trim() }, schema: z.object({ id: z.string(), removed: z.boolean() }) });

/** A customer's notice choice, with its last change: by the one-click link in a notice, or by staff on the customer's word. */
const OptOutSchema = z.object({
  id: z.string(),
  customerId: z.string(),
  noticesOptOut: z.boolean(),
  changedVia: z.enum(['UNSUBSCRIBE_LINK', 'STAFF']),
  /** A staff id, or "customer" for the link. */
  changedBy: z.string(),
  reason: text,
  changedAt: z.string(),
  customerName: text,
});
export type ApiOptOut = z.infer<typeof OptOutSchema>;
const OptOutPageSchema = cursorPage(OptOutSchema);
export type ApiOptOutPage = z.infer<typeof OptOutPageSchema>;

/** GET /email/opt-outs: the customers whose notice choice was ever changed, newest change first; `optedOut` narrows it. */
// `changed`: business days of the change (changedAt), both included
export const listOptOuts = (optedOut: boolean | undefined, p: EmailListAsk, signal?: AbortSignal, changed: { from?: string; to?: string } = {}) =>
  request(ENDPOINTS.email.optOuts, { query: { ...askQuery(p), optedOut, from: changed.from || undefined, to: changed.to || undefined }, signal, schema: OptOutPageSchema });

/** PUT /email/opt-outs/:customerId: stop or restart a customer's notices, with the reason. Invoices and receipts still go. */
export const setOptOut = (customerId: string, noticesOptOut: boolean, reason: string) =>
  request(pathOf(ENDPOINTS.email.optOut, { customerId }), { method: 'PUT', body: { noticesOptOut, reason: reason.trim() }, schema: OptOutSchema });

// ---------------------------------------------------------------- notices

// 0.2.0 step 5-11: a customer group (GROUP), stored with the group's name as it was when sent
const AudienceSchema = z.object({
  kind: z.enum(['ALL', 'TYPES', 'CUSTOMERS', 'GROUP']),
  types: z.array(z.string()).nullish(),
  customerIds: z.array(z.string()).nullish(),
  groupId: text,
  groupName: text,
});

export const NOTICE_STATUSES = ['PENDING', 'DELIVERING', 'COMPLETED', 'FAILED'] as const;

/** A notice. Its counters fill in while the background worker writes one e-mail per customer; FAILED is parked. */
const NoticeSchema = z.object({
  id: z.string(),
  noticeNo: z.string(),
  title: z.string(),
  /** A statement run (0.2.0 step 5-11) has no body of its own. */
  body: text,
  /** NOTICE, or STATEMENT: a customer group's statements of a month (`month`, YYYY-MM; null for a notice). */
  kind: z.enum(['NOTICE', 'STATEMENT']).nullish(),
  month: text,
  audience: AudienceSchema,
  status: z.enum(NOTICE_STATUSES),
  recipients: z.number(),
  queued: z.number(),
  skipped: z.number(),
  lastErrorCode: text,
  parkedAt: text,
  /** A user id; the service keeps no name. */
  createdBy: z.string(),
  createdAt: z.string(),
  completedAt: text,
});
export type ApiNotice = z.infer<typeof NoticeSchema>;
const NoticePageSchema = pageOf(NoticeSchema);
export type ApiNoticePage = z.infer<typeof NoticePageSchema>;

/** GET /notices: one page, newest first. */
// `sent`: business days the notice was made (createdAt, its one sort), both included
export const listNotices = (page: number, limit: number, signal?: AbortSignal, sent: { from?: string; to?: string } = {}) =>
  request(ENDPOINTS.email.notices, { query: { ...pageQuery(page, limit), sortBy: 'createdAt', sortOrder: 'desc', from: sent.from || undefined, to: sent.to || undefined }, signal, schema: NoticePageSchema });

export type NoticeAudienceBody = { kind: 'ALL' } | { kind: 'TYPES'; types: string[] } | { kind: 'CUSTOMERS'; customerIds: string[] } | { kind: 'GROUP'; groupId: string };
export interface NoticeBody {
  title: string;
  body: string;
  audience: NoticeAudienceBody;
}

/** The body the service takes: an empty list is a 400 even for another kind, so only the kind's own list goes. */
export function noticeBody(input: NoticeBody): NoticeBody {
  const a = input.audience;
  const audience: NoticeAudienceBody =
    a.kind === 'ALL'
      ? { kind: 'ALL' }
      : a.kind === 'TYPES'
        ? { kind: 'TYPES', types: [...new Set(a.types)] }
        : a.kind === 'GROUP'
          ? { kind: 'GROUP', groupId: a.groupId }
          : { kind: 'CUSTOMERS', customerIds: [...new Set(a.customerIds)] };
  return { title: input.title.trim(), body: input.body.trim(), audience };
}

const NoticePreviewSchema = z.object({
  matchingCustomerCount: z.number(),
  withEmailCount: z.number(),
  subject: z.string(),
  preheader: z.string(),
  /** The text part. */
  body: z.string(),
  /** The whole e-mail as the first matching customer gets it, in the sandboxed frame. */
  frameUrl: FrameUrlSchema,
  /** At most 20 of the customers, with no code or address: only whether they have one. */
  sample: z.array(z.object({ customerId: z.string(), name: z.string(), hasEmail: z.boolean() })),
  /** A customer group's audience (0.2.0 step 5-11): the group as it is now. */
  group: z.object({ id: z.string(), name: z.string(), memberCount: z.number() }).nullish(),
  /** 0.2.0 part 5-20b (4a gap 2): a count that stopped at the service's cap reads "at least" ("10,000 or more"). */
  matchingCustomerCountCapped: z.boolean().nullish(),
  withEmailCountCapped: z.boolean().nullish(),
  /** False when the unsubscribe link is not set up: the send is refused (409 UNSUBSCRIBE_NOT_CONFIGURED), so Send is held. */
  sendable: z.boolean().nullish(),
});
export type ApiNoticePreview = z.infer<typeof NoticePreviewSchema>;

/** POST /notices/preview: how many it reaches and how it reads, through the live notice template. Saves nothing. */
export const previewNotice = (input: NoticeBody, signal?: AbortSignal) => request(ENDPOINTS.email.noticePreview, { body: noticeBody(input), signal, schema: NoticePreviewSchema });

const SentNoticeSchema = z.object({
  id: z.string(),
  noticeNo: z.string(),
  status: z.string(),
  /** Estimates taken when the notice was saved; the list has the real counts as the worker goes. */
  queued: z.number(),
  skipped: z.number(),
  /** Customers of the audience who stopped notices. */
  unsubscribed: z.number(),
  /** 0.2.0 part 5-20b: a count went past the service's cap (the numbers are "at least"). */
  countsCapped: z.boolean().nullish(),
  /** The same clientRequestId sent again (0.2.0 N3): the first notice as it stands, not a second one. */
  duplicate: z.boolean().nullish(),
});
export interface SentNotice {
  noticeNo: string;
  queued: number;
  skipped: number;
  unsubscribed: number;
  countsCapped: boolean;
  duplicate: boolean;
}

/**
 * POST /notices: the notice is saved and its e-mails written in the background. Each new `clientRequestId` is a new notice; the
 * same one again (0.2.0 part 5-20b: a retry after a lost answer or a second press, hooks/useRequestKey.ts) answers the first.
 */
export async function sendNotice(input: NoticeBody, clientRequestId?: string): Promise<SentNotice> {
  const res = await request(ENDPOINTS.email.notices, { body: { ...noticeBody(input), ...(clientRequestId ? { clientRequestId } : {}) }, schema: SentNoticeSchema });
  return { noticeNo: res.noticeNo, queued: res.queued, skipped: res.skipped, unsubscribed: res.unsubscribed, countsCapped: res.countsCapped === true, duplicate: res.duplicate === true };
}

/** POST /notices/:id/resume: a parked notice back to work from where it stopped, after the fix. */
export const resumeNotice = (id: string) => request(pathOf(ENDPOINTS.email.noticeResume, { id }), { method: 'POST', schema: z.object({ id: z.string(), status: z.string() }) });

/**
 * POST /notices/statements (0.2.0 step 5-11, email:notice_send): each active customer of a customer group gets its statement of
 * a finished month (last month when none is given; the month still running is 400 INVALID_MONTH), with the PDF, written out in
 * the background and listed with the notices. The same clientRequestId again answers the first run (`duplicate`).
 */
const StatementRunSchema = z.object({
  id: z.string(),
  noticeNo: z.string(),
  kind: z.string().nullish(),
  month: z.string(),
  title: z.string(),
  status: z.string(),
  matchingCustomerCount: z.number(),
  recipients: z.number(),
  queued: z.number(),
  skipped: z.number(),
  unsubscribed: z.number().nullish(),
  countsCapped: z.boolean().nullish(),
  duplicate: z.boolean().nullish(),
  createdAt: z.string(),
});
export type ApiStatementRun = z.infer<typeof StatementRunSchema>;
export interface StatementsBody {
  groupId: string;
  month?: string;
  clientRequestId?: string;
}
export const sendStatements = (b: StatementsBody) =>
  request(ENDPOINTS.email.noticeStatements, { body: { groupId: b.groupId, ...(b.month ? { month: b.month } : {}), ...(b.clientRequestId ? { clientRequestId: b.clientRequestId } : {}) }, schema: StatementRunSchema });

/** A refusal of a notice to a group, or of a group's statements, in words; null keeps the service's sentence. */
export function noticeGroupRefusal(e: unknown): string | null {
  if (!isApiError(e)) return null;
  switch (e.code) {
    case 'CUSTOMER_GROUP_INACTIVE':
      return 'That customer group is deactivated: bring it back on Customer groups, or choose another.';
    case 'CUSTOMER_GROUP_NOT_FOUND':
      return 'That customer group is not there any more. Choose another.';
    case 'INVALID_MONTH':
      return 'A statement is for a finished month: choose last month or one before it.';
    default:
      return null;
  }
}

// ---------------------------------------------------------------- refusals in plain words

/** The rules a refused draft, layout or preview breaks, when the service lists them (`details`). */
export function issuesOf(e: unknown): TemplateIssue[] {
  if (!isApiError(e)) return [];
  const parsed = z.array(IssueSchema).safeParse(e.details);
  return parsed.success ? parsed.data : [];
}

/** A refusal said in plain words where the service's code has a clearer one for a person; null keeps the service's sentence. */
export function emailRefusal(e: unknown): string | null {
  if (!isApiError(e)) return null;
  switch (e.code) {
    case 'DRAFT_CHANGED':
      return 'Someone else saved this draft after you opened it. Reload the draft to see their change, then make yours again.';
    case 'IF_MATCH_REQUIRED':
      return 'The draft could not be matched to the one you opened. Reload it and try again.';
    case 'TEMPLATE_ARCHIVED':
      return 'This template is archived: it can be read, not changed.';
    case 'SYSTEM_TEMPLATE':
      return 'A built-in template cannot be deleted. Switch it off instead.';
    case 'SYSTEM_VARIABLES_FIXED':
      return "A built-in template's values come from its event and cannot change.";
    case 'RATE_LIMITED':
      return 'Too many previews or test e-mails in a short time. Wait a minute and try again.';
    case 'NO_ADDRESS':
      return 'Your staff record has no e-mail address, so a test cannot be sent to you. Ask for your address to be added.';
    case 'LAYOUT_IS_DEFAULT':
      return 'The default layout cannot be archived or deleted. Make another layout the default first.';
    // 0.2.0 step 5-12: the copies settings. The 400s that name an address position keep the service's own words (e.message)
    case 'COPIES_VERSION_CONFLICT':
      return 'Someone changed these copies after you opened them. Close and open them again to see the change.';
    case 'COPIES_TYPE_TAKEN':
      return 'That e-mail already has its copies: change them in its row.';
    case 'COPIES_NOT_FOR_SECURITY':
      return 'Security e-mails (sign-in and reset codes, account notices) never get copies.';
    case 'COPIES_NOT_FOUND':
      return 'These copies were removed meanwhile.';
    default:
      return null;
  }
}

// ---------------------------------------------------------------- web 0.1.0: a real recipient's system values
/**
 * POST /email/variables/resolve (email:outbox_view, throttled), read 26 Nov 2026: the system values (`customer.`, `company.`,
 * `staff.`…) a real customer or staff member would give a template, as strings, with a warning for each that would be
 * empty or refused. A customer template takes a customer, a staff one a staff member (422 RECIPIENT_NOT_ALLOWED otherwise).
 * Nothing is drawn or sent: the template editor shows what the values would be.
 */
const ResolvedSchema = z.object({ values: z.record(z.string(), z.record(z.string(), z.unknown())), warnings: z.array(IssueSchema) });
export type ApiResolvedValues = z.infer<typeof ResolvedSchema>;
export const resolveVariables = (audience: TemplateAudience, recipientId: string, signal?: AbortSignal) =>
  request(ENDPOINTS.screens010.emailResolveVariables, { body: { audience, to: audience === 'CUSTOMER' ? { customerId: recipientId } : { userId: recipientId } }, signal, schema: ResolvedSchema });

/** The values as rows to show: `root.field` and its text, in the order given; an empty value shows as empty. */
export function resolvedRows(r: ApiResolvedValues): { path: string; value: string }[] {
  return Object.entries(r.values).flatMap(([root, fields]) => Object.entries(fields).map(([field, v]) => ({ path: `${root}.${field}`, value: v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v) })));
}
