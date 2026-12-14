// A guide's draft version as this editor knows it (0.2.0 part 5-8d). Every section write raises the guide's draftVersion by one
// and answers the new value; publish, restore and delete send back the one the editor holds, and the service answers 409
// ARTICLE_CHANGED when someone else saved a section since, so nothing is put live, restored over or deleted unseen.
//
// The editor counts only its own writes: an answer one above the value it holds moves it on (answers that arrive out of order
// are taken as the gap fills); an answer further on means another person's write came between, so the held value stays where
// it was and the next publish is refused, with Reload. A write that changed nothing answers the value it already holds.

interface Known {
  value: number;
  /** Answers seen above value + 1, waiting for the gap below them to fill. */
  ahead: Set<number>;
}

const known = new Map<string, Known>();

/** The guide was read (opened, reloaded, published, restored): its draftVersion as the service has it now. */
export function noteDraftOpened(id: string, draftVersion: number | null | undefined) {
  if (typeof draftVersion === 'number') known.set(id, { value: draftVersion, ahead: new Set() });
}

/** A section write of this editor answered `draftVersion`: taken when it is the next one (or fills the gap to those seen). */
export function noteDraftWrite(id: string, draftVersion: number | null | undefined) {
  const k = known.get(id);
  if (!k || typeof draftVersion !== 'number' || draftVersion <= k.value) return;
  k.ahead.add(draftVersion);
  while (k.ahead.delete(k.value + 1)) k.value += 1;
}

/** The draftVersion to send with publish, restore and delete; 0 for a guide this editor has not read (the service then refuses). */
export const knownDraftVersion = (id: string): number => known.get(id)?.value ?? 0;

/** The guide is gone (its draft deleted): nothing kept for it. */
export const forgetDraft = (id: string) => void known.delete(id);

/**
 * The guide's version after a write that answers it (an audience change, 5-8d): the editor's own write is the next version; an
 * answer further on means someone else saved between, so the held version stays and the next save is 409, with Reload.
 */
export const nextVersion = (held: number, answered: number | null | undefined): number => (answered === held + 1 ? answered : held);
