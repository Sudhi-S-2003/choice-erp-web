// The staff record's own rules in the web (0.2.0 part 8; choice-doc plans/0.2.0/STAFF-RECORDS.md section 3), each the backend's
// own, so a form says what is wrong before it is sent: the phone (auth phone.util.ts readPhone), the staff number and the sign-in
// code (staff.dto.ts), and how a person is reached (their own phone, or a colleague's through "contact via").
import type { Account, StaffRow } from '../api/staff';

/** Sign-in codes start with a letter (D2-37: a code is never all digits, so it can never equal someone's phone). */
export const USERNAME_RULE = /^[a-z][a-z0-9._-]{2,49}$/;
export const USERNAME_HELP = '3 to 50 letters, digits, dots, dashes or underscores, starting with a letter.';

/** The company's own staff number, kept in upper case. */
export const EMPLOYEE_CODE_RULE = /^[A-Z0-9][A-Z0-9./-]{0,29}$/;
export const EMPLOYEE_CODE_HELP = '1 to 30 letters, digits, dots, slashes or dashes.';
export const cleanEmployeeCode = (v: string) => v.trim().toUpperCase();

export const PHONE_HINT = 'A 10-digit mobile; +91 or 0 in front is fine.';
export const PHONE_HELP = 'Enter a 10-digit mobile number starting 6 to 9 (+91 or 0 in front is fine), or leave it empty.';

/** A typed phone as the service stores it (the 10 digits of an Indian mobile); '' for blank; null for something that is no mobile. */
export function readPhone(value: string): string | null {
  if (value.trim() === '') return '';
  const compact = value.trim().replace(/[\s\-.()]/g, '');
  if (!/^\+?\d+$/.test(compact)) return null;
  let digits = compact.replace(/^\+/, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/** "98470 11001": a stored mobile in two groups of five, as people say it; anything else as it came. */
export const formatPhone = (phone: string) => (/^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone);

/** A tap-to-call address: the mobile with India's code. */
export const telOf = (phone: string) => `tel:${/^\d{10}$/.test(phone) ? `+91${phone}` : phone.replace(/[^\d+]/g, '')}`;

/** How a person is reached, the four cases of STAFF-RECORDS.md section 3. */
export type Reach =
  | { kind: 'OWN'; phone: string }
  | { kind: 'VIA'; phone: string; colleague: NonNullable<Account['contactVia']> }
  | { kind: 'VIA_BROKEN'; why: 'left' | 'no phone'; colleague: NonNullable<Account['contactVia']> }
  | { kind: 'NONE' };

export function reachOf(a: Pick<Account, 'phone' | 'contactVia'>): Reach {
  if (a.phone) return { kind: 'OWN', phone: a.phone };
  const c = a.contactVia;
  if (!c) return { kind: 'NONE' };
  if (c.employment === 'LEFT') return { kind: 'VIA_BROKEN', why: 'left', colleague: c };
  if (!c.phone) return { kind: 'VIA_BROKEN', why: 'no phone', colleague: c };
  return { kind: 'VIA', phone: c.phone, colleague: c };
}

/** A phone and its "contact via", as the staff list row and the crew board's driver carry them. */
export interface ListReach {
  phone?: StaffRow['phone'];
  contactVia?: { name: string; phone?: string | null; left: boolean } | null;
}

/** The staff list's phone cell (and the crew board's driver): the person's own, else "via <colleague>" (with their phone, or
 *  why it does not reach). */
export function listPhoneText(r: ListReach): string {
  if (r.phone) return formatPhone(r.phone);
  const c = r.contactVia;
  if (!c) return '—';
  if (c.left) return `via ${c.name} (left)`;
  return c.phone ? `via ${c.name} ${formatPhone(c.phone)}` : `via ${c.name} (no phone)`;
}
