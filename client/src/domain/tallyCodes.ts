// The Tally sync's hold, error and result codes in plain words (0.2.0 step 4-5). tally-sync-service sends each job's own sentences
// (`errorText`, `howToFix`, `heldReason`: domain/labels.ts there), and those are what a person reads first. This file gives each
// code a short label for the badge beside them, the words to fall back on when a job carries no "how to fix" of its own, and
// whether Retry can help. The codes are a fixed list of the service (its TallyErrorCode, step 3 and 4 included), so they stay code.
// A code this file does not know still shows: its words come from the service, and the label falls back to "Stopped".
import { isApiError } from '../api/errors';
import type { TallyErrorCode } from '../types';

export interface TallyCodeWords {
  /** A short label for the badge ("Voucher type not read"). */
  label: string;
  /** What to do, in plain words: shown only when the job carries no `howToFix` of its own. */
  todo: string;
  /**
   * Whether Retry is offered. The service takes a retry of any job that needs a person; it is left out only where it cannot help
   * (the voucher is final in Tally, or the change can only be made there by hand) and the service's own words say to resolve the
   * job with a note (D2-51: the safer choice, recorded in the 4-5b report).
   */
  retry: boolean;
}

const DEVELOPER = 'Tell the developer, then resolve this with a note or Retry once it is mended.';

/** Every code tally-sync-service gives a job (its TallyErrorCode), with its label and fallback words. */
export const TALLY_CODES = {
  TALLY_DOWN: { label: 'Tally not answering', todo: 'Start Tally on the Tally PC and open the company. The job goes on by itself.', retry: true },
  COMPANY_NOT_OPEN: { label: 'Company not open', todo: 'Open this company in Tally. The job goes on by itself.', retry: true },
  NO_REPLY: { label: 'No reply', todo: 'Whether Tally holds it is not known: look in Tally first. Retry looks it up before anything is sent.', retry: true },
  UNKNOWN_LEDGER: { label: 'Ledger not in Tally', todo: 'Enter the name Tally holds (Fix mapping and retry).', retry: true },
  UNKNOWN_ITEM: { label: 'Item not in Tally', todo: 'Enter the name Tally holds (Fix mapping and retry).', retry: true },
  DATE_LOCKED: { label: 'Period locked', todo: 'Ask accounts to open the period in Tally, then Retry.', retry: true },
  DUPLICATE_NUMBER: { label: 'Number used in Tally', todo: 'Settle the entry typed in Tally under Differences, then Retry.', retry: true },
  DUPLICATE_LEFT_OUT: { label: 'Number used, settled', todo: 'Accounts renumbers or deletes the entry in Tally, then Retry; or resolve this with a note.', retry: true },
  NO_TALLY_NAME: { label: 'No Tally name', todo: 'Set the Tally name (Fix mapping and retry).', retry: true },
  UNKNOWN_UNIT: { label: 'Unit not in Tally', todo: 'Correct the unit, or resolve this with a note.', retry: true },
  AMOUNT_MISMATCH: { label: 'Figures do not add up', todo: DEVELOPER, retry: true },
  BUILD_FAILED: { label: 'Could not be built', todo: DEVELOPER, retry: true },
  VOUCHER_MISSING: { label: 'Gone from Tally', todo: 'Re-send it from Differences, or resolve this with a note.', retry: true },
  REFUSED_BY_CONNECTOR: { label: 'Refused by the connector', todo: DEVELOPER, retry: true },
  TALLY_ERROR: { label: 'Tally error', todo: DEVELOPER, retry: true },
  WRONG_COMPANY: { label: 'Wrong company open', todo: 'Open the paired company in Tally, then Retry.', retry: true },
  EXPORT_TOO_LARGE: { label: 'Too large to read back', todo: 'Check it in Tally, then resolve this with a note, or tell the developer.', retry: true },
  TALLY_STOPPED_ON_IT: { label: 'Tally stopped on it', todo: 'Check the document and Tally first, then Retry; or enter it in Tally by hand and resolve this with a note.', retry: true },
  CHANGED_IN_TALLY: { label: 'Changed in Tally', todo: 'Settle it under Differences: the app’s change waits until then.', retry: true },
  VOUCHER_TYPE_UNSAFE: { label: 'Voucher type can repeat numbers', todo: 'Ask accounts to switch Prevent Duplicates on, or set the type to Automatic so Tally gives the numbers.', retry: true },
  IDENTITY_MISMATCH: { label: 'Another voucher under its id', todo: 'Check both in Tally, then Retry, or resolve this with a note.', retry: true },
  EXPORT_SHAPE: { label: 'Answer not readable', todo: DEVELOPER, retry: true },
  WRONG_ACTION: { label: 'Tally did something else', todo: 'Look at the document in Tally (its edit log, and whether it is there twice), then Retry.', retry: true },
  NOT_APPLIED: { label: 'Change not applied', todo: 'Look at the document in Tally, then Retry: it is sent again only if it still differs.', retry: true },
  MASTER_CHANGED: { label: 'Changed in Tally', todo: 'Retry sends the app’s version; Resolve with a note keeps Tally’s.', retry: true },
  MASTER_DIFFERS: { label: 'Differs in Tally', todo: 'Correct it in Tally and Retry, or Resolve with a note to keep Tally’s.', retry: true },
  PERIOD_NOT_SHOWN: { label: 'Period not shown', todo: 'Set the period in Tally to the whole financial year (Alt+F2): it goes on by itself.', retry: true },
  MOVED: { label: 'Moved in Tally', todo: 'Look at the voucher in Tally, then Retry or resolve this with a note.', retry: true },
  CANCEL_FINAL: { label: 'Cancelled in Tally', todo: 'A cancellation in Tally is final. Raise a new document in the app for what is wanted now, and resolve this with a note.', retry: false },
  CANCEL_NOT_CONFIRMED: { label: 'Cancel not confirmed', todo: 'Look at it in Tally: Retry cancels it again only if it is still not cancelled.', retry: true },
  SET_AGAINST: { label: 'Set against in Tally', todo: 'Undo the voucher set against it, in Tally or in the app, then Retry; or resolve this with a note.', retry: true },
  // Step 3 and step 4 (hold codes)
  MASTER_NAME_TAKEN: { label: 'Name taken in Tally', todo: 'Check it in Tally: the same party or item, Retry links it; another one, Fix gives this one another name.', retry: true },
  BILL_NOT_IN_TALLY: { label: 'Bill not in Tally', todo: 'Check the bill in Tally: there, Retry sends it as it is; not there, correct the allocation in the app. The opening-bills read releases it by itself.', retry: true },
  VOUCHER_TYPE_NOT_READ: { label: 'Voucher type not read', todo: 'Check the type in Tally (create it, or correct its name in the mapping); it goes by itself at the next types read, or Retry.', retry: true },
  TALLY_EXCEPTION: { label: 'Data exception in Tally', todo: 'Check Tally’s exception reports and correct or delete it there; Retry looks it up first.', retry: true },
  DIRECT_ENTRY_NOT_PROVED: { label: 'Change it in Tally', todo: 'This voucher was typed in Tally and the app cannot name it there. Make the change in Tally by hand, then resolve this with a note.', retry: false },
  MASTER_RENAMED_IN_TALLY: { label: 'Renamed in Tally', todo: 'Rename it back in Tally, or give this one that name in the app, then Retry.', retry: true },
  MASTER_NOT_IN_TALLY: { label: 'No longer in Tally', todo: 'Check it in Tally, then Retry: it is looked up by its name.', retry: true },
  // Step 5-6: the job's voucher type is not active in Tally; released by itself when a types read shows it active
  VOUCHER_TYPE_INACTIVE: { label: 'Voucher type not active', todo: 'Ask accounts to activate the type in Tally, or correct it in the mapping; it goes by itself after the next types read, or Read Tally’s lists again on the setup.', retry: true },
} as const satisfies Record<TallyErrorCode, TallyCodeWords>;

export type KnownTallyCode = keyof typeof TALLY_CODES;
export const TALLY_CODE_LIST = Object.keys(TALLY_CODES) as KnownTallyCode[];

const isKnown = (code: string): code is KnownTallyCode => Object.prototype.hasOwnProperty.call(TALLY_CODES, code);

/** A code's words; an unknown or missing code still gets a label and offers Retry (the service decides). */
export function tallyCodeWords(code: string | null | undefined): TallyCodeWords {
  if (code && isKnown(code)) return TALLY_CODES[code];
  return { label: 'Stopped', todo: 'Open the job to see what Tally said, then Retry or resolve it with a note.', retry: true };
}

/** What to do about a job: the service's own words when it gives them, else this file's. */
export const howToFixOf = (j: { errorCode?: string | null; howToFix?: string | null }): string | null => j.howToFix ?? (j.errorCode ? tallyCodeWords(j.errorCode).todo : null);

/** Whether a job's Retry is offered (see TallyCodeWords.retry). */
export const offersRetry = (j: { errorCode?: string | null }): boolean => tallyCodeWords(j.errorCode).retry;

// ---------------------------------------------------------------- results (step 4-4) and refusals the web shows in words

/** A number gap's state (GET /tally/number-gaps). */
export const GAP_STATE: Record<string, { label: string; tone: 'amber' | 'blue' | 'emerald' }> = {
  OPEN: { label: 'Missing in Tally', tone: 'amber' },
  LOOKING_AGAIN: { label: 'Looking again', tone: 'blue' },
  FILLED: { label: 'Filled', tone: 'emerald' },
};
export const gapStateOf = (state: string) => GAP_STATE[state] ?? { label: state, tone: 'amber' as const };

/** What a "Look again" found. */
export const LOOK_AGAIN_RESULT: Record<string, string> = {
  FILLED: 'Every number of the gap is now in Tally.',
  PARTLY_FILLED: 'Some numbers of the gap are now in Tally; the rest are still missing.',
  STILL_MISSING: 'The numbers are still missing in Tally.',
};
export const lookAgainResultText = (result: string | null | undefined): string | null => (result ? (LOOK_AGAIN_RESULT[result] ?? result) : null);

/** The opening-bills read's state (GET /tally/opening-bills). */
export const OPENING_RUN_STATE: Record<string, { label: string; tone: 'blue' | 'emerald' | 'rose' }> = {
  WAITING: { label: 'Waiting for the read', tone: 'blue' },
  DONE: { label: 'Read', tone: 'emerald' },
  FAILED: { label: 'Failed', tone: 'rose' },
};
export const openingRunStateOf = (state: string) => OPENING_RUN_STATE[state] ?? { label: state, tone: 'blue' as const };

/**
 * Refusals about Tally's numbers and reads, in the words of the people using the screens. The services' own sentences are kept
 * where they say more (a refusal's message is shown when this has nothing for its code).
 */
export const TALLY_REFUSAL_WORDS: Readonly<Record<string, string>> = {
  NUMBER_PENDING: 'This waits for its number from Tally. It can be printed or sent once the number comes; nothing needs doing in the app.',
  SERIES_NUMBERED_BY_TALLY: 'Tally gives the numbers of this series, so they are not changed in the app. Change the series in Tally if needed.',
  TALLY_NUMBER_CLASH: 'Tally gave a number the app already holds for another document. It is parked for a person: the supervisor settles it under Parked messages.',
  EWAY_WAITS_FOR_IRN: 'The e-Way Bill waits for the invoice’s IRN from the portal, then it is generated.',
  CONNECTOR_TOO_OLD: 'The Tally connector on the Tally PC is too old for this. Update it to the version this release needs, then ask again.',
  NUMBER_GAP_NOT_FOUND: 'That number gap is no longer recorded for this company. Refresh the list.',
  CONNECTION_NOT_FOUND: 'This company is not paired with a Tally PC yet. Pair it under Connections first.',
  // 0.2.0 step 5-4: turning a suspect kind of read back on
  NOT_SUSPECT: 'This kind of read is already on: someone turned it back on. The list has been read again.',
  READ_TEMPLATE_NOT_FOUND: 'Tally sync does not know this kind of read. Refresh the list.',
};

/** A refusal in words: the words above for its code, else the service's own sentence. */
export function tallyRefusalText(e: unknown): string | null {
  if (!isApiError(e)) return null;
  // The connector's own refusal says which (not said hello yet, or too old): the service's sentence is the better one
  if (e.code === 'CONNECTOR_TOO_OLD' && e.message) return e.message;
  return TALLY_REFUSAL_WORDS[e.code] ?? null;
}
