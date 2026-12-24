// The e-mail screens' shapes, made from the live answers (api/email.ts): the outbox rows named by their template, the
// frozen message with its values laid out to read, the sender's delivery state, the notices and their previews. What the
// service does not keep (a notice author's name, every recipient of a preview) is null or partial here, never made up.
import { templateLabel } from '../domain/email';
import { storedPhoto } from './photos';
import type { ApiCustomerWithoutEmail, ApiEmailSender, ApiMessage, ApiMessagePage, ApiMessageRow, ApiNotice, ApiNoticePreview, ApiWithoutEmailPage } from './email';

export interface EmailSenderView {
  /** postal, smtp or none. */
  name: string;
  configured: boolean;
  /** A test server mails only these: the rest end Not sent. */
  allowList: { addresses: number; domains: number } | null;
}

export const toSenderView = (s: ApiEmailSender): EmailSenderView => ({ name: s.name, configured: s.configured, allowList: s.allowList ?? null });

export interface MessageRowView {
  id: string;
  messageNo: string;
  templateKey: string;
  /** The template's name: a built-in one's, else its key. */
  templateName: string;
  /** The version it came from; 0 for a test of a draft. */
  version: number;
  customerId: string | null;
  /** The customer, or null for an e-mail to a member of staff. */
  customerName: string | null;
  to: string | null;
  subject: string;
  attachmentNames: string[];
  status: string;
  reason: string | null;
  triggeredByName: string;
  createdAt: string;
  deliveredAt: string | null;
}

export const toMessageRow = (r: ApiMessageRow): MessageRowView => ({
  id: r.id,
  messageNo: r.messageNo,
  templateKey: r.templateKey,
  templateName: templateLabel(r.templateKey),
  version: r.templateVersion,
  customerId: r.customerId ?? null,
  customerName: r.customerName ?? null,
  to: r.to ?? null,
  subject: r.subject,
  attachmentNames: r.attachments.map((a) => a.name),
  status: r.status,
  reason: r.reason ?? null,
  triggeredByName: r.triggeredByName ?? r.triggeredBy,
  createdAt: r.createdAt,
  deliveredAt: r.deliveredAt ?? null,
});

export interface MessagePageView {
  rows: MessageRowView[];
  /** The messages the filters match, across every page, as page 1 counted them; null on a page read by cursor (0.2.0 step 2a-2). */
  total: number | null;
  capped: boolean;
  /** The next page's cursor; null at the end. */
  nextCursor: string | null;
  /** Page 1 only: every message of the book per status, filters ignored. */
  counts: Record<string, number> | null;
  /** Page 1 only: every message of the book. */
  allMessages: number | null;
  sender: EmailSenderView;
}

export const toMessagePage = (p: ApiMessagePage): MessagePageView => ({
  rows: p.items.map(toMessageRow),
  total: p.pagination.totalItems,
  capped: p.pagination.totalCapped === true,
  nextCursor: p.nextCursor ?? null,
  counts: p.counts ?? null,
  allMessages: p.allMessages ?? null,
  sender: toSenderView(p.sender),
});

/** One value a message was rendered from, to read: its placeholder path and the value as words. */
export interface ValueRow {
  path: string;
  value: string;
}

/** A stored value as words: text as it is, a yes or no, a list or object as JSON (a table's rows). */
export function valueText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return JSON.stringify(v);
}

/** The values as rows to read: data first (`data.invoiceNo`), then the system values by root (`company.name`). */
export function valueRows(values: ApiMessage['values']): { data: ValueRow[]; system: ValueRow[] } | null {
  if (!values || (!values.data && !values.system)) return null;
  const data = Object.entries(values.data ?? {}).map(([k, v]) => ({ path: `data.${k}`, value: valueText(v) }));
  const system = Object.entries(values.system ?? {}).flatMap(([root, fields]) => Object.entries(fields ?? {}).map(([k, v]) => ({ path: `${root}.${k}`, value: valueText(v) })));
  return { data, system };
}

/** A photo the service keeps, or an address the browser can show by itself as an image; any other is not shown. */
const showable = (url: string | null | undefined) => (url && (storedPhoto(url) || /^(https:|data:image\/|blob:)/.test(url)) ? url : null);

export interface MessageView extends MessageRowView {
  category: string;
  fromName: string;
  fromAddress: string;
  replyTo: string | null;
  /** The copies it was frozen with (0.2.0 step 5-12): empty when none. */
  cc: string[];
  bcc: string[];
  preheader: string;
  /**
   * Where the HTML exactly as it went out is shown: the sandboxed frame's path (5 minutes). Null when the body was removed
   * after 24 months, was never rendered, or the service could not make a frame just now.
   */
  frameUrl: string | null;
  /** The plain-text part; null once removed after 24 months (or never rendered): then there is nothing to send again. */
  text: string | null;
  /** When the bodies were removed (after 24 months); the row stays. */
  prunedAt: string | null;
  values: { data: ValueRow[]; system: ValueRow[] } | null;
  /** A test of a draft or of the live version, sent to the person who asked. */
  isTest: boolean;
  /** The message this one is a copy of (a resend). */
  resentFrom: string | null;
  attachmentsSent: { name: string; size: number | null; sha256: string | null; skipped: string | null }[];
  history: { at: string; status: string; note: string | null }[];
  attempts: number;
  nextAttemptAt: string | null;
  sentAt: string | null;
  lastAttemptAt: string | null;
  deliveryDetails: string | null;
  podPhotoUrl: string | null;
  orderNo: string | null;
  invoiceNo: string | null;
}

export function toMessageView(m: ApiMessage): MessageView {
  const refs = m.refs ?? {};
  return {
    ...toMessageRow(m),
    category: m.category,
    fromName: m.fromName,
    fromAddress: m.fromAddress,
    replyTo: m.replyTo || null,
    preheader: m.preheader,
    cc: m.cc ?? [],
    bcc: m.bcc ?? [],
    frameUrl: m.frameUrl ?? null,
    text: m.text ?? null,
    prunedAt: m.bodiesPrunedAt ?? null,
    values: valueRows(m.values),
    isTest: refs.test === 'true',
    resentFrom: typeof refs.resentFrom === 'string' ? refs.resentFrom : null,
    attachmentsSent: m.attachmentsSent.map((a) => ({ name: a.name, size: a.size ?? null, sha256: a.sha256 ?? null, skipped: a.skipped ?? null })),
    history: m.history.map((h) => ({ at: h.at, status: h.status, note: h.note ?? null })),
    attempts: m.attempts,
    nextAttemptAt: m.nextAttemptAt ?? null,
    sentAt: m.sentAt ?? null,
    lastAttemptAt: m.lastAttemptAt ?? null,
    deliveryDetails: m.deliveryDetails ?? null,
    podPhotoUrl: showable(m.podPhotoUrl),
    orderNo: m.orderNo ?? null,
    invoiceNo: m.invoiceNo ?? null,
  };
}

/** "version 3", or what a test was made from. */
export const versionWords = (version: number, isTest: boolean) => (version === 0 ? 'a draft (test e-mail)' : `version ${version}${isTest ? ' (test e-mail)' : ''}`);

export interface WithoutEmailRow {
  id: string;
  code: string;
  name: string;
  customerType: string | null;
  phone: string | null;
  skipped: number;
  /** More than the 100 counted. */
  skippedCapped: boolean;
}

export const toWithoutEmailRow = (c: ApiCustomerWithoutEmail): WithoutEmailRow => ({ id: c.customerId, code: c.code, name: c.name, customerType: c.customerType ?? null, phone: c.phone ?? null, skipped: c.skipped, skippedCapped: c.skippedCapped === true });
/** One page by cursor (0.2.0 step 2a-2): page 1's count, null on a later page. */
export const toWithoutEmailPage = (p: ApiWithoutEmailPage) => ({ rows: p.items.map(toWithoutEmailRow), total: p.pagination.totalItems, capped: p.pagination.totalCapped === true, nextCursor: p.nextCursor ?? null });

export interface NoticeView {
  id: string;
  noticeNo: string;
  title: string;
  body: string;
  /** Who it went to, in words; a customer group by its name when sent (0.2.0 step 5-11). */
  audience: { kind: 'ALL' | 'TYPES' | 'CUSTOMERS' | 'GROUP'; types: string[]; customers: number; groupName: string | null };
  /** A notice, or a customer group's statements of a month (`month`, YYYY-MM). */
  kind: 'NOTICE' | 'STATEMENT';
  month: string | null;
  status: ApiNotice['status'];
  recipients: number;
  queued: number;
  skipped: number;
  /** Parked after five failures in a row: it waits for the fix, then Resume. */
  parked: boolean;
  createdAt: string;
}

export const toNoticeView = (n: ApiNotice): NoticeView => ({
  id: n.id,
  noticeNo: n.noticeNo,
  title: n.title,
  body: n.body ?? '',
  audience: { kind: n.audience.kind, types: n.audience.types ?? [], customers: n.audience.customerIds?.length ?? 0, groupName: n.audience.groupName ?? null },
  kind: n.kind ?? 'NOTICE',
  month: n.month ?? null,
  status: n.status,
  recipients: n.recipients,
  queued: n.queued,
  skipped: n.skipped,
  parked: n.status === 'FAILED' && !!n.parkedAt,
  createdAt: n.createdAt,
});

export interface NoticePreviewView {
  subject: string;
  text: string;
  /** Where the whole e-mail as the sample customer gets it is shown: the sandboxed frame's path, or null. */
  frameUrl: string | null;
  /** The customer the preview is filled for. */
  sampleCustomer: string | null;
  /** Customers the notice reaches. */
  total: number;
  withEmail: number;
  /** Customers with no address among a sample of 20 (`skippedPartial` when more customers match than the sample holds). */
  skippedNames: string[];
  skippedPartial: boolean;
  /** A customer group's audience: the group as it is now. */
  group: { id: string; name: string; memberCount: number } | null;
  /** 0.2.0 part 5-20b: a count that stopped at the service's cap (said "or more"). */
  totalCapped: boolean;
  withEmailCapped: boolean;
  /** False when the unsubscribe link is not set up: the service refuses the send, so Send is held. An older service: true. */
  sendable: boolean;
}

export const toNoticePreview = (p: ApiNoticePreview): NoticePreviewView => ({
  subject: p.subject,
  text: p.body,
  frameUrl: p.frameUrl,
  // The service fills the preview for the first sampled customer with an address, else the first one
  sampleCustomer: p.sample.find((s) => s.hasEmail)?.name ?? p.sample[0]?.name ?? null,
  total: p.matchingCustomerCount,
  withEmail: p.withEmailCount,
  skippedNames: p.sample.filter((s) => !s.hasEmail).map((s) => s.name),
  skippedPartial: p.matchingCustomerCount > p.sample.length,
  group: p.group ?? null,
  totalCapped: p.matchingCustomerCountCapped === true,
  withEmailCapped: p.withEmailCountCapped === true,
  sendable: p.sendable !== false,
});

/** 0.2.0 part 5-20b: why Send is held when the service says the notice is not sendable (no unsubscribe link set up). */
export const NOTICE_NOT_SENDABLE = 'Notices cannot go out yet: the unsubscribe link is not set up on the e-mail service. Ask the administrator to set it up.';
