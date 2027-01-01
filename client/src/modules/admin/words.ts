// What the staff and role refusals mean, in the words of the people using the screens. CANNOT_MANAGE and CANNOT_GRANT are
// rules, not faults, so they read as rules (the plan, Stage 3). A code not listed here shows the server's own message: a role's
// SYSTEM_ROLE, ROLE_IN_USE, ROLE_INACTIVE and NAME_TAKEN come as sentences that name the role and its
// people (auth-staff-service role-lifecycle.service.ts, role-rules.ts), so they are not replaced here.
import { isApiError } from '../../api/errors';

const WORDS: Record<string, string> = {
  CANNOT_MANAGE: "You can't manage this person: they work in a book or hold access you don't have.",
  CANNOT_GRANT: 'You can only give access you hold yourself, in the books you work in.',
  OWN_ACCOUNT: "You can't do this to your own account. Use My account to change your own password.",
  OWN_ADMIN: "You can't take away your own right to manage staff.",
  LAST_STAFF_MANAGER: 'Someone active must always be able to manage staff. Give another person that access first.',
  ACCESS_CHANGED: 'Your own access changed while this was saving. Reload the page and try again.',
  USERNAME_TAKEN: 'That username is already used. Choose another.',
  EMAIL_TAKEN: 'That e-mail address is already used by another account.',
  USER_ALREADY_EXISTS: 'That account was just created by someone else. Search for it in the list.',
  UNKNOWN_ROLE: 'One of those roles no longer exists. Reload the page and choose again.',
  PRIMARY_NOT_HELD: 'The main role must be one of the roles chosen.',
  USER_NOT_FOUND: 'This account no longer exists.',
  USER_DISABLED: 'This account is disabled. Enable it before resetting the password.',
  NOTHING_TO_CHANGE: 'Nothing was changed.',
  INVALID_DATE: 'The licence date is not a real day.',
  TOO_MANY_RESET_CODES: 'Too many codes were sent to this person recently.',
  CODE_TAKEN: 'Another role took that code just now. Please try again.',
  ROLE_NOT_FOUND: 'This role no longer exists.',
  ROLE_NAME_REQUIRED: 'Give the role a name with at least one letter or digit.',
  ROLE_WILDCARD_LOCKED: "The supervisor's role holds every permission and can't be changed.",
  INVALID_PERMISSION_CODES: 'Some of those permissions no longer exist, or no role may hold them. Reload and choose again.',
  AUTH_INVALID_CREDENTIALS: 'Your current password is wrong.',
  // 0.2.0 part 8: the staff record (phone, e-mail, staff number, contact via) and employment
  INVALID_PHONE: 'Enter a 10-digit mobile number starting 6 to 9 (+91 or 0 in front is fine), or leave it empty.',
  PHONE_TAKEN: 'That phone number is already on another staff member.',
  EMPLOYEE_CODE_TAKEN: 'That staff number is already on another staff member.',
  EMAIL_REQUIRED: 'An e-mailed code needs an e-mail address. Add one, or untick the e-mail and use a temporary password.',
  NO_EMAIL: 'This person has no e-mail address. Reset with a temporary password instead.',
  CONTACT_IS_SELF: 'A person cannot be their own contact. Choose a colleague.',
  CONTACT_NOT_FOUND: 'That contact is not a staff member any more. Choose another colleague.',
  CONTACT_HAS_LEFT: 'That colleague has left the company. Choose a colleague who works here.',
  DESIGNATION_INACTIVE: 'That designation is no longer in use. Choose another, or bring it back on the Designations screen.',
  INVALID_JOINING_DATE: 'The joining date is not a real day, or too far ahead.',
  LEAVING_BLOCKED: 'This person still drives a trip on the road or holds cash not handed over. Finish or hand it over first.',
  ALREADY_LEFT: 'This person has already left. Reload the page.',
  JOINED_ON_REQUIRED: 'Give the joining date too: none is recorded for this person.',
  LEFT_ON_FUTURE: 'The last working day cannot be after today.',
  LEFT_BEFORE_JOINED: 'The last working day cannot be before the joining date.',
  LEAVING_REASON_INACTIVE: 'That reason is no longer in use. Choose another, or bring it back on the Leaving reasons screen.',
  NOT_LEFT: 'This person works here: there is nothing to rejoin. Reload the page.',
  EMPLOYMENT_OVERLAP: 'The rejoining date must be after the last working day of the earlier period.',
  EMPLOYMENT_RECORDED: 'A joining date is already recorded. Correct it in the employment history instead.',
  PERIOD_OPEN: 'This period has not ended: record a leaving instead of a leaving date.',
  STAFF_LEFT: 'This person has left the company. Record their rejoining first, then enable the account.',
  DESIGNATION_TAKEN: 'A designation with that name already exists.',
  LEAVING_REASON_TAKEN: 'A leaving reason with that name already exists.',
  DESIGNATION_IN_USE: 'Someone holds this designation, so it cannot be deleted. Deactivate it instead.',
  LEAVING_REASON_IN_USE: 'A recorded leaving names this reason, so it cannot be deleted. Deactivate it instead.',
  VERSION_CONFLICT: 'Someone changed this just now. The list is read again: check it and try once more.',
  NAME_REQUIRED: 'Give it a name with at least one letter or digit.',
  // 0.5.0: the godowns a person works in
  BOOK_NOT_HELD: 'This person does not work in that company any more. Reload the page.',
  UNKNOWN_GODOWN: 'One of those godowns is not in this company any more. Reload the page and choose again.',
};

/** The refusals shown on a field of the staff forms, by the field they belong to. */
export const FIELD_OF_CODE: Readonly<Record<string, 'phone' | 'email' | 'employeeCode' | 'username' | 'contactVia' | 'designation' | 'joinedOn'>> = {
  INVALID_PHONE: 'phone',
  PHONE_TAKEN: 'phone',
  EMAIL_TAKEN: 'email',
  EMAIL_REQUIRED: 'email',
  EMPLOYEE_CODE_TAKEN: 'employeeCode',
  USERNAME_TAKEN: 'username',
  CONTACT_IS_SELF: 'contactVia',
  CONTACT_NOT_FOUND: 'contactVia',
  CONTACT_HAS_LEFT: 'contactVia',
  DESIGNATION_INACTIVE: 'designation',
  INVALID_JOINING_DATE: 'joinedOn',
};

/** A refusal's words for the field it belongs to; undefined when it belongs to another field or to the form as a whole. */
export function fieldProblem(err: unknown, field: (typeof FIELD_OF_CODE)[string]): string | undefined {
  return isApiError(err) && FIELD_OF_CODE[err.code] === field ? staffWords(err) : undefined;
}

/** A refusal that belongs to no field: for the box under the form. */
export const formProblem = <E,>(err: E): E | null => (err && !(isApiError(err) && FIELD_OF_CODE[err.code]) ? err : null);

/** A sentence for a refusal from the staff and role routes. */
export function staffWords(err: unknown): string {
  if (!isApiError(err)) return err instanceof Error ? err.message : String(err);
  if (err.code === 'TOO_MANY_RESET_CODES' && err.retryAfterSeconds) {
    const minutes = Math.ceil(err.retryAfterSeconds / 60);
    return `${WORDS.TOO_MANY_RESET_CODES} Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`;
  }
  if (err.code === 'Forbidden') return "You don't have access to do this.";
  return WORDS[err.code] ?? err.message;
}

/** The same refusal as an ApiError whose message is those words (for ErrorBox and toast.error, which show the Ref too). */
export function withStaffWords<E>(err: E): E {
  if (isApiError(err)) {
    try {
      Object.defineProperty(err, 'message', { value: staffWords(err) });
    } catch {
      // A frozen error keeps the server's words
    }
  }
  return err;
}
