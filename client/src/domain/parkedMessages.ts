// Parked messages (0.2.0 piece 9d, M1; N1's screen): the words for Supervisor > Parked messages. A message from another service
// that a service could not handle is parked (its failed_events table, infrastructure/messaging/parked-events.ts) so it never
// stops the messages behind it. Each of the 11 services that read Kafka keeps its own, under its own route prefix.
// The statuses and kinds are the services' enums (FailedEventStatus, FailedEventKind): fixed by the code, so they stay code here.

/** The services with parked messages, by their route prefix, in the order the picker lists them (the busiest first). */
export const PARKED_SERVICES = ['orders', 'receivables', 'inventory', 'logistics', 'payables', 'notifications', 'compliance', 'tally', 'documents', 'analytics', 'auth'] as const;
export type ParkedService = (typeof PARKED_SERVICES)[number];

/** The service the screen opens on (no `service` in the address). */
export const FIRST_PARKED_SERVICE: ParkedService = 'orders';

export const PARKED_SERVICE_LABEL: Record<ParkedService, string> = {
  orders: 'Orders and sales',
  receivables: 'Customers and receivables',
  inventory: 'Godown and stock',
  logistics: 'Dispatch and fleet',
  payables: 'Purchase and payables',
  notifications: 'Notifications and e-mail',
  compliance: 'e-Invoice and e-Way Bill',
  tally: 'Tally sync',
  documents: 'Documents and scans',
  analytics: 'Reports and figures',
  auth: 'Staff and sign-in',
};

/** The statuses as the service takes them (`?status=`, upper or lower case). The list shows PARKED unless asked. */
export const PARKED_STATUSES = ['PARKED', 'REPLAYED', 'DISMISSED'] as const;
export type ParkedStatus = (typeof PARKED_STATUSES)[number];

/** The statuses in the address bar (`?status=replayed`); none is Parked, the list the screen opens on. */
export const PARKED_STATUS_FILTERS = ['replayed', 'dismissed'] as const;

export const PARKED_STATUS_LABEL: Record<ParkedStatus, string> = { PARKED: 'Parked', REPLAYED: 'Replayed', DISMISSED: 'Dismissed' };

/** A status in words; one this app does not know yet shows as the service sent it. */
export const parkedStatusLabel = (s: string) => PARKED_STATUS_LABEL[s as ParkedStatus] ?? s;

/** Why it was parked, in words (FailedEventKind). */
const KIND_LABEL: Record<string, string> = {
  REFUSED: 'Refused: the service said no, and would every time',
  INVALID: 'Unreadable, or for a book that is not ours',
  FAILED: 'Kept failing after its tries',
};
export const parkedKindLabel = (k: string) => KIND_LABEL[k] ?? k;

/** A short kind for the list. */
const KIND_SHORT: Record<string, string> = { REFUSED: 'Refused', INVALID: 'Unreadable', FAILED: 'Kept failing' };
export const parkedKindShort = (k: string) => KIND_SHORT[k] ?? k;

/**
 * The message as stored (the text that came, not parsed: it may not be JSON), for reading: JSON laid out two spaces deep, or
 * the text as it came when it is not JSON; nothing when the message had no body.
 */
export function messageText(payload: string | null | undefined): { text: string; json: boolean } | null {
  if (payload == null || payload === '') return null;
  try {
    return { text: JSON.stringify(JSON.parse(payload), null, 2), json: true };
  } catch {
    return { text: payload, json: false };
  }
}

/** The message's headers laid out for reading, or null when it had none. */
export function headersText(headers: Readonly<Record<string, unknown>> | null | undefined): string | null {
  if (!headers || Object.keys(headers).length === 0) return null;
  return JSON.stringify(headers, null, 2);
}
