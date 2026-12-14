// The dispatch board's plain questions (DispatchBoard.tsx), pure so their words and tone are tested (dispatchQuestions.test.ts).
import { PAPER_LABEL, type PaperKind } from '../../api/vehicles';
import { andList } from '../../lib/format';
import type { ConfirmRequest } from '../../store/confirm';

/** "insurance and permit": a vehicle's papers in words. */
export const papersOut = (papers: readonly { kind: string }[]) => andList(papers.map((p) => PAPER_LABEL[p.kind as PaperKind] ?? p.kind));

/**
 * Asked before a trip is assigned to a vehicle whose papers have run out. They do not stop the trip (the road is the driver's and
 * the owner's call), but nobody assigns one unasked: a danger question, so Cancel starts focused and a stray Enter assigns nothing
 * (0.2.0 9d; it was a warning, whose focused button is the action).
 */
export const expiredPapersQuestion = (vehicle: { regNumber: string; expiredPapers: readonly { kind: string }[] }): ConfirmRequest => ({
  title: `Send the trip on ${vehicle.regNumber}?`,
  message: `Its ${papersOut(vehicle.expiredPapers)} ran out. On the road without ${vehicle.expiredPapers.length === 1 ? 'it' : 'them'} the vehicle can be stopped and fined.`,
  confirmLabel: 'Assign anyway',
  tone: 'danger',
});
