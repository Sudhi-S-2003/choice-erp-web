// Staff notifications on notification-email-service (port 4009): each person's own inbox (alerts the services raise for
// whoever holds a permission, and announcements), its unread badge and preferences; announcements to staff; and the
// delivery audit. Shapes are the real answers (the staging traces in api-integration and the service's DTOs). Paths
// come from ./endpoints.ts.
//
// What the service does that a screen must know:
// - `/notifications/me…` needs no permission: the person comes from the token, never the request. An inbox row's `id` is
//   the row in this inbox (the one to mark read); `notificationId` is the announcement or alert it came from.
// - Alerts come from ERP events (a credit hold, a price hold, a purchase order to approve, a trip released …), addressed to
//   everyone holding the permission that acts on them, with `actionUrl` a path inside this app.
// - An announcement is written out in the background: POST answers 202 PENDING (200 with `duplicate` for a repeated
//   `clientRequestId`). Bodies are checked strictly: an unknown key is a 400.
// - Channel EMAIL writes an outbox row to the person's address, which the server's mail rules then apply to (on staging,
//   only the allow-listed inbox receives mail).
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';
import { isApiError } from './errors';
import { growingSearch } from '../lib/search';

/** The service's NotificationCategory. 0.1.0 (A8, A9): STOCK (batches near expiry, on their last day, expired) and PRICING (big rate
 * changes); SYSTEM also carries the job-parked alert. 0.2.0 part 5-10: BLOG (a post told to its readers, a guide past its review age). */
export const NOTIFICATION_CATEGORIES = ['DISPATCH', 'CREDIT_ALERT', 'APPROVAL', 'SYSTEM', 'ANNOUNCEMENT', 'STOCK', 'PRICING', 'BLOG'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export const FANOUT_STATUSES = ['PENDING', 'DELIVERING', 'COMPLETED', 'FAILED'] as const;
export type FanoutStatus = (typeof FANOUT_STATUSES)[number];

/** A category this client does not know yet reads as SYSTEM rather than failing the whole inbox. */
export const toCategory = (c: string): NotificationCategory => ((NOTIFICATION_CATEGORIES as readonly string[]).includes(c) ? (c as NotificationCategory) : 'SYSTEM');

export type NotificationPageMeta = z.infer<typeof PageMetaSchema>;

// ---------------------------------------------------------------- my inbox

const InboxRowSchema = z.object({
  id: z.string(),
  notificationId: z.string(),
  title: z.string(),
  body: z.string(),
  category: z.string(),
  actionUrl: z.string().nullish(),
  sourceEvent: z.string().nullish(),
  isRead: z.boolean(),
  readAt: z.string().nullish(),
  createdAt: z.string(),
});
export type ApiInboxRow = Omit<z.infer<typeof InboxRowSchema>, 'category'> & { category: NotificationCategory };

const InboxPageSchema = z.object({ items: z.array(InboxRowSchema), pagination: PageMetaSchema });
export interface ApiInboxPage {
  items: ApiInboxRow[];
  pagination: NotificationPageMeta;
}

export interface InboxQuery {
  /** true: read ones only; false: unread only; left out: both. */
  isRead?: boolean;
  /** Business days it came (createdAt), both included. */
  from?: string;
  to?: string;
  category?: readonly NotificationCategory[];
  page?: number;
  /** 1–100 (the service's limit). */
  limit?: number;
}

/** GET /notifications/me (anyone signed in): this person's inbox in the open book, newest first. */
export async function listMyNotifications(q: InboxQuery, signal?: AbortSignal): Promise<ApiInboxPage> {
  const res = await request(ENDPOINTS.notifications.mine, {
    query: {
      page: q.page ?? 1,
      limit: Math.min(q.limit ?? 25, 100),
      sortOrder: 'desc',
      ...(q.isRead !== undefined && { isRead: q.isRead }),
      ...(q.category?.length && { category: q.category.join(',') }),
      ...(q.from && { from: q.from }),
      ...(q.to && { to: q.to }),
    },
    signal,
    schema: InboxPageSchema,
  });
  return { ...res, items: res.items.map((r) => ({ ...r, category: toCategory(r.category) })) };
}

const UnreadSchema = z.object({ unread: z.number() });

/** GET /notifications/me/unread-count (anyone signed in): the badge. Cached briefly on the server, cleared on a change. */
export async function getUnreadCount(signal?: AbortSignal): Promise<number> {
  return (await request(ENDPOINTS.notifications.unreadCount, { signal, schema: UnreadSchema })).unread;
}

/** PATCH /notifications/me/:id/read: one of mine read (again is harmless). `id` is the inbox row's id. */
export function markNotificationRead(id: string): Promise<{ id: string; isRead: boolean }> {
  return request(pathOf(ENDPOINTS.notifications.markRead, { id }), { method: 'PATCH', schema: z.object({ id: z.string(), isRead: z.boolean() }) });
}

/** PATCH /notifications/me/read-all: every unread one of mine in this book; `updated` says how many changed. */
export async function markAllNotificationsRead(): Promise<number> {
  return (await request(ENDPOINTS.notifications.markAllRead, { method: 'PATCH', schema: z.object({ updated: z.number() }) })).updated;
}

const PreferencesSchema = z.object({ inAppEnabled: z.boolean(), emailEnabled: z.boolean() });
export type NotificationPreferences = z.infer<typeof PreferencesSchema>;

/** GET /notifications/me/preferences: both on until the person turns one off (they apply to every book). */
export function getNotificationPreferences(signal?: AbortSignal): Promise<NotificationPreferences> {
  return request(ENDPOINTS.notifications.preferences, { signal, schema: PreferencesSchema });
}

/** PUT /notifications/me/preferences: only the fields sent change. Off in-app: new ones are kept out of the inbox. */
export function setNotificationPreferences(change: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
  return request(ENDPOINTS.notifications.preferences, { method: 'PUT', body: change, schema: PreferencesSchema });
}

// ---------------------------------------------------------------- announcements and the delivery audit

export type BroadcastAudience = { kind: 'all' } | { kind: 'selected'; userIds: readonly string[] };

export interface BroadcastInput {
  title: string;
  body: string;
  category?: NotificationCategory;
  /** A path inside this app (`/billing/dispatch`), never a full address. */
  actionUrl?: string;
  channels?: readonly NotificationChannel[];
  audience: BroadcastAudience;
  /** The same key again returns the first announcement: a double click or a retried call sends nothing twice. */
  clientRequestId: string;
}

/** The path rule the service checks (RELATIVE_PATH in its DTO): a path inside this application, no `//`. */
export const IN_APP_PATH = /^\/(?!\/)[A-Za-z0-9/_.\-?=&%:]*$/;

/** The body exactly as the service takes it: one person is `individual`, several `selected`. */
export function broadcastBody(input: BroadcastInput) {
  const ids = input.audience.kind === 'selected' ? [...input.audience.userIds] : [];
  return {
    title: input.title.trim(),
    body: input.body.trim(),
    ...(input.category && { category: input.category }),
    ...(input.actionUrl?.trim() && { actionUrl: input.actionUrl.trim() }),
    ...(input.channels?.length && { channels: [...input.channels] }),
    ...(input.audience.kind === 'all' ? { audience: 'all' as const } : ids.length === 1 ? { audience: 'individual' as const, userId: ids[0] } : { audience: 'selected' as const, userIds: ids }),
    clientRequestId: input.clientRequestId,
  };
}

const BroadcastResultSchema = z.object({ id: z.string(), status: z.enum(FANOUT_STATUSES), duplicate: z.boolean() });

/** POST /notifications (notification:broadcast): accepted (PENDING) and written out in the background. */
export function broadcastNotification(input: BroadcastInput): Promise<z.infer<typeof BroadcastResultSchema>> {
  return request(ENDPOINTS.notifications.all, { body: broadcastBody(input), schema: BroadcastResultSchema });
}

const SentSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  category: z.string(),
  actionUrl: z.string().nullish(),
  channels: z.array(z.string()),
  audienceType: z.string(),
  /** Every permission the audience names (release 0.1.0: an alert can reach several). */
  audiencePermissions: z.array(z.string()),
  sourceEvent: z.string().nullish(),
  status: z.enum(FANOUT_STATUSES),
  lastErrorCode: z.string().nullish(),
  recipientCount: z.number(),
  inAppCount: z.number(),
  emailCount: z.number(),
  suppressedCount: z.number(),
  createdBy: z.string(),
  createdAt: z.string(),
  completedAt: z.string().nullish(),
});
export type ApiSentNotification = Omit<z.infer<typeof SentSchema>, 'category'> & { category: NotificationCategory };

/** Page 1 counts (capped at 1,000); a page read by cursor does not (`totalItems: null`, 0.2.0 step 2a-2). */
const SentPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null(), totalCapped: z.boolean().optional() })]);
const SentPageSchema = z.object({ items: z.array(SentSchema), pagination: SentPaginationSchema, nextCursor: z.string().nullish() });
export interface ApiSentPage {
  items: ApiSentNotification[];
  pagination: z.infer<typeof SentPaginationSchema>;
  nextCursor?: string | null;
}

/** GET /notifications (notification:view_all): every announcement and alert of this book, with its delivery counts. */
// `from`, `to`: business days it was sent (createdAt, the one sort), both included
export interface SentQuery {
  /** The previous page's nextCursor (0.2.0 step 2a-2); none on page 1. Never a page number. */
  cursor?: string;
  limit?: number;
  /** By the time sent: newest first unless asked. */
  sortOrder?: 'asc' | 'desc';
  /** Words of the title (the service's growing search: sent from 3 characters). */
  search?: string;
  category?: NotificationCategory;
  status?: FanoutStatus;
  from?: string;
  to?: string;
}

export async function listSentNotifications(q: SentQuery, signal?: AbortSignal): Promise<ApiSentPage> {
  const res = await request(ENDPOINTS.notifications.all, {
    query: { ...(q.cursor && { cursor: q.cursor }), limit: Math.min(q.limit ?? 25, 100), sortBy: 'createdAt', sortOrder: q.sortOrder ?? 'desc', ...(growingSearch(q.search) && { search: growingSearch(q.search) }), ...(q.category && { category: q.category }), ...(q.status && { status: q.status }), ...(q.from && { from: q.from }), ...(q.to && { to: q.to }) },
    signal,
    schema: SentPageSchema,
  });
  return { ...res, items: res.items.map((n) => ({ ...n, category: toCategory(n.category) })) };
}

/**
 * The people a broadcast was refused for (400 RECIPIENT_NOT_IN_BOOK, the 19 Nov 2026 update): chosen staff without access to the
 * open book, every one listed in `details.userIds`. null for any other answer.
 */
export function recipientsOutsideBook(e: unknown): string[] | null {
  if (!isApiError(e) || e.code !== 'RECIPIENT_NOT_IN_BOOK') return null;
  const ids = (e.details as { userIds?: unknown } | null)?.userIds;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
}
