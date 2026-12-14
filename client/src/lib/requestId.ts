// An idempotency key's text, kept apart from the API modules so the phone outbox (store/outbox.ts) can make one without loading
// the API client before a desk sends anything.

/** A new idempotency key. A form keeps one per attempt with useRequestKey (0.2.0 F6): a retry of the same write reuses it. */
export const newRequestId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
