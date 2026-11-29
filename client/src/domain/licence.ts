// A driving licence on a staff record (release 0.1.0, M13): its number as auth-staff-service takes it, and the chip for one
// that ran out or runs out within the first reminder's 30 days. The expiry is the last day the licence is good.
import { daysUntil, formatDay } from '../lib/time';

/** The service's rule, after trimming, single spaces and upper case: 5 to 25 letters and digits, with single spaces, dashes or slashes inside. */
const LICENCE_RULE = /^(?=.{5,25}$)[A-Z0-9]+(?:[ /-][A-Z0-9]+)*$/;
export const LICENCE_HELP = '5 to 25 letters and digits, with single spaces, dashes or slashes between them.';
export const cleanLicenceNo = (v: string) => v.trim().replace(/\s+/g, ' ').toUpperCase();
export const licenceNoOk = (v: string) => !cleanLicenceNo(v) || LICENCE_RULE.test(cleanLicenceNo(v));

const SOON_DAYS = 30;

/** The chip's words, or null when the licence is good for longer or no date is recorded. */
export function licenceChip(expiry: string | null | undefined): { tone: 'rose' | 'amber'; text: string } | null {
  if (!expiry) return null;
  const left = daysUntil(expiry);
  if (left < 0) return { tone: 'rose', text: `Licence ran out ${formatDay(expiry)}` };
  if (left === 0) return { tone: 'rose', text: 'Licence runs out today' };
  return left <= SOON_DAYS ? { tone: 'amber', text: `Licence runs out ${formatDay(expiry)}` } : null;
}
