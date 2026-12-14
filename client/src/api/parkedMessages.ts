// Parked messages (0.2.0 piece 9d, M1; N1's screen), for Supervisor > Parked messages. Each of the 11 services that read Kafka
// serves the same shared controller and service under its own prefix (infrastructure/messaging/parked-events.controller.ts and
// parked-events.service.ts, the same file in every service; checked in the code on 2 Dec 2026):
//  - GET /<prefix>/failed-events (admin:settings:view or :manage): `status` (PARKED, REPLAYED or DISMISSED; PARKED when left
//    out), `topic` (exact, at most 200), `cursor`, `limit` (1 to 100, default 25). Newest parked first by (parkedAt, id);
//    answers `{ items, nextCursor }`. No date or kind filter. A cursor it did not give: 400 INVALID_CURSOR.
//  - GET /<prefix>/failed-events/:id: the row; 404 FAILED_EVENT_NOT_FOUND.
//  - POST .../:id/replay (admin:settings:manage), `{ note? }` (at most 500): hands the message to the handler that parked it.
//    Answers `{ id, status: 'REPLAYED' }`; 409 NOT_PARKED (closed already), 409 NO_HANDLER (no consumer of that topic runs in the
//    copy that took the call), 422 REPLAY_FAILED (it failed again: still parked, its tries and error counted).
//  - POST .../:id/dismiss (admin:settings:manage), `{ reason }` (3 to 500): closes it unhandled. `{ id, status: 'DISMISSED' }`;
//    400 REASON_REQUIRED, 409 NOT_PARKED.
// The services keep no company on the row: the list is the service's, whichever book is open. Paths from ./endpoints.ts.
import { z } from 'zod';
import type { ParkedService, ParkedStatus } from '../domain/parkedMessages';
import { request } from './client';
import { ENDPOINTS, pathOf, type Endpoint } from './endpoints';

const text = z.string().nullish();

const ParkedRowSchema = z.object({
  id: z.string(),
  /** The consumer group that parked it, and the topic, partition and offset it came from. */
  groupId: z.string(),
  topic: z.string(),
  partition: z.number(),
  /** Kafka's 64-bit offset, kept as text. */
  kafkaOffset: z.union([z.string(), z.number()]).transform(String),
  key: text,
  headers: z.record(z.string(), z.unknown()).nullish(),
  /** The message as it came, not parsed (it may not be JSON); null when it had no body. */
  payload: text,
  /** REFUSED, INVALID or FAILED. */
  kind: z.string(),
  errorCode: text,
  error: z.string(),
  attempts: z.number(),
  /** PARKED, REPLAYED or DISMISSED. */
  status: z.string(),
  parkedAt: z.string(),
  resolvedAt: text,
  /** Who replayed or dismissed it: an actor id. */
  resolvedBy: text,
  /** The dismissal's reason, or the replay's note. */
  note: text,
});
export type ApiParkedMessage = z.infer<typeof ParkedRowSchema>;

const ParkedPageSchema = z.object({ items: z.array(ParkedRowSchema), nextCursor: z.string().nullable() });
export type ApiParkedPage = z.infer<typeof ParkedPageSchema>;

const ClosedSchema = z.object({ id: z.string(), status: z.string() });

const E = ENDPOINTS.failedEvents;

/** Each service's four paths. */
export const PARKED_PATHS: Record<ParkedService, { list: Endpoint; one: Endpoint; replay: Endpoint; dismiss: Endpoint }> = {
  analytics: { list: E.analytics, one: E.analyticsOne, replay: E.analyticsReplay, dismiss: E.analyticsDismiss },
  auth: { list: E.auth, one: E.authOne, replay: E.authReplay, dismiss: E.authDismiss },
  compliance: { list: E.compliance, one: E.complianceOne, replay: E.complianceReplay, dismiss: E.complianceDismiss },
  documents: { list: E.documents, one: E.documentsOne, replay: E.documentsReplay, dismiss: E.documentsDismiss },
  inventory: { list: E.inventory, one: E.inventoryOne, replay: E.inventoryReplay, dismiss: E.inventoryDismiss },
  logistics: { list: E.logistics, one: E.logisticsOne, replay: E.logisticsReplay, dismiss: E.logisticsDismiss },
  notifications: { list: E.notifications, one: E.notificationsOne, replay: E.notificationsReplay, dismiss: E.notificationsDismiss },
  orders: { list: E.orders, one: E.ordersOne, replay: E.ordersReplay, dismiss: E.ordersDismiss },
  payables: { list: E.payables, one: E.payablesOne, replay: E.payablesReplay, dismiss: E.payablesDismiss },
  receivables: { list: E.receivables, one: E.receivablesOne, replay: E.receivablesReplay, dismiss: E.receivablesDismiss },
  tally: { list: E.tally, one: E.tallyOne, replay: E.tallyReplay, dismiss: E.tallyDismiss },
};

export interface ParkedQuery {
  status: ParkedStatus;
  /** The topic's exact name; blank is every topic. */
  topic?: string;
  cursor?: string;
  limit: number;
}

/** What the list sends: exactly the controller's four keys (the services refuse any other). */
export const parkedQuery = (q: ParkedQuery) => ({
  status: q.status,
  topic: q.topic?.trim().slice(0, 200) || undefined,
  cursor: q.cursor || undefined,
  limit: Math.min(Math.max(1, Math.floor(q.limit) || 25), 100),
});

/** GET /<prefix>/failed-events: one page, newest parked first, by cursor. */
export const listParked = (service: ParkedService, q: ParkedQuery, signal?: AbortSignal) => request(PARKED_PATHS[service].list, { query: parkedQuery(q), signal, schema: ParkedPageSchema });

/** GET /<prefix>/failed-events/:id: one message with its error, tries and how it was closed. */
export const getParked = (service: ParkedService, id: string, signal?: AbortSignal) => request(pathOf(PARKED_PATHS[service].one, { id }), { signal, schema: ParkedRowSchema });

/** POST .../:id/replay: handled again, once, as it came. A refusal throws as the service's ApiError. */
export const replayParked = (service: ParkedService, id: string) => request(pathOf(PARKED_PATHS[service].replay, { id }), { method: 'POST', body: {}, schema: ClosedSchema });

export const DISMISS_REASON_MIN = 3;
export const DISMISS_REASON_MAX = 500;

/** POST .../:id/dismiss with the reason (3 to 500 letters): a reason outside that is refused here, before anything is sent. */
export async function dismissParked(service: ParkedService, id: string, reason: string) {
  const why = reason.trim();
  if (why.length < DISMISS_REASON_MIN || why.length > DISMISS_REASON_MAX) throw new Error(`Say why the message is dismissed, in ${DISMISS_REASON_MIN} to ${DISMISS_REASON_MAX} letters.`);
  return request(pathOf(PARKED_PATHS[service].dismiss, { id }), { method: 'POST', body: { reason: why }, schema: ClosedSchema });
}
