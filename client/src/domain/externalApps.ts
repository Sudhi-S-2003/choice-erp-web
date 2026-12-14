// An external app's name and books (auth-staff-service PATCH /auth/external-clients/:id, 0.2.0 piece 9d): what the change sends
// (only what changed) and whether it ends the app's open sign-ins (a book removed: its tokens list the books).
import { now } from '../lib/time';

export interface AppChange {
  /** The PATCH body: only the fields that changed; null when nothing did. */
  body: { name?: string; companies?: string[] } | null;
  /** Books taken away: the service ends the open sign-ins, the app signs in again by itself. */
  removed: string[];
  added: string[];
}

export function appChange(app: { name: string; companies: readonly string[] }, name: string, books: readonly string[]): AppChange {
  const trimmed = name.trim();
  const added = books.filter((b) => !app.companies.includes(b));
  const removed = app.companies.filter((b) => !books.includes(b));
  const body: { name?: string; companies?: string[] } = {};
  if (trimmed && trimmed !== app.name) body.name = trimmed;
  if (added.length || removed.length) body.companies = [...books];
  return { body: Object.keys(body).length ? body : null, removed, added };
}

const DAY_MS = 86_400_000;

/** Whole days since a key was added (0.2.0 step 3-4: the key's age on External apps); 0 for a key added today or a date unread. */
export function keyAgeDays(addedAt: string | null | undefined, at: Date = now()): number {
  const t = addedAt ? Date.parse(addedAt) : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.floor((at.getTime() - t) / DAY_MS)) : 0;
}

/** A key's age in words: "added today", "1 day old", "40 days old". */
export function keyAgeText(addedAt: string | null | undefined, at: Date = now()): string {
  const d = keyAgeDays(addedAt, at);
  return d === 0 ? 'added today' : `${d} day${d === 1 ? '' : 's'} old`;
}

/**
 * The keys' line of an app (0.2.0 step 3-4), from its active keys' dates (oldest first): the oldest key's age, and with two keys the
 * hint that the older one is retired once the connector signs in with the new one (rotate-key adds a key; an admin retires the old).
 */
export function keysLine(addedAt: readonly string[] | undefined, at: Date = now()): { age: string | null; retireOlder: boolean } {
  const dates = addedAt ?? [];
  return { age: dates.length ? keyAgeText(dates[0], at) : null, retireOlder: dates.length > 1 };
}
