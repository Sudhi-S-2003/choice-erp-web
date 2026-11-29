// A customer's minimum shelf life (release 0.1.0 A7, D-B7; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 6 and 6.2): the
// fewest days a batch must have left to be sold to the customer, 0 (none) to 365, changed only through PUT
// /customers/:id/shelf-life with a reason of at least 3 characters (customer-receivables UpdateShelfLifeDto). The customer edit
// form never sends it; the sister company's own ledger takes none. The form's checks and body. Pure: no data access.
import { SHELF_LIFE_MAX, SHELF_NOTE_MIN } from './batchChoice';

export interface ShelfLifeForm {
  /** As typed: digits only. */
  days: string;
  reason: string;
}

export type ShelfLifeField = keyof ShelfLifeForm;

/** The form opened on the customer's minimum now, with no reason yet. */
export const shelfLifeFormOf = (current: number | null | undefined): ShelfLifeForm => ({ days: String(current ?? 0), reason: '' });

/** What is wrong with each field, in plain words; an empty object when the form can be saved. */
export function shelfLifeProblems(f: ShelfLifeForm): Partial<Record<ShelfLifeField, string>> {
  const out: Partial<Record<ShelfLifeField, string>> = {};
  const t = f.days.trim();
  const n = /^\d+$/.test(t) ? Number(t) : NaN;
  if (!(Number.isInteger(n) && n >= 0 && n <= SHELF_LIFE_MAX)) out.days = `A whole number of days from 0 (no minimum) to ${SHELF_LIFE_MAX}.`;
  if (f.reason.trim().length < SHELF_NOTE_MIN) out.reason = `Say why the minimum changes (at least ${SHELF_NOTE_MIN} characters).`;
  return out;
}

/** The body a save sends, or null when the minimum is the one the customer has (nothing to save). Only for a form without problems. */
export function shelfLifeBody(f: ShelfLifeForm, current: number | null | undefined): { minShelfLifeDays: number; reason: string } | null {
  const days = Number(f.days.trim());
  return days === (current ?? 0) ? null : { minShelfLifeDays: days, reason: f.reason.trim() };
}
