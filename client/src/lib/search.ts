// The search box over a list that grows without limit (the outbox, blocked addresses, announcements): the service looks the text
// up in an index, so it takes at least three characters with two letters or digits together, and refuses a shorter one. A
// shorter text is not sent: the box says so and the list stays as it was.

/** The text as the service takes it (trimmed, at most 100 characters); undefined when it is too short to search by. */
export function growingSearch(text: string | null | undefined): string | undefined {
  const t = text?.trim().slice(0, 100) ?? '';
  return t.length >= 3 && /[\p{L}\p{M}\p{N}]{2}/u.test(t) ? t : undefined;
}

/** Something is typed, too short to search by. */
export const searchTooShort = (text: string | null | undefined) => !!text?.trim() && growingSearch(text) === undefined;

export const SEARCH_SHORT_WORDS = 'Type at least 3 letters or digits to search.';
