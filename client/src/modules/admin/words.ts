// What the staff and role refusals mean, in the words of the people using the screens. CANNOT_MANAGE and CANNOT_GRANT are
// rules, not faults, so they read as rules (the plan, Stage 3). A code not listed here shows the server's own message: a role's
// SYSTEM_ROLE, ROLE_IN_USE, ROLE_INACTIVE, PARENT_ROLE_INACTIVE and NAME_TAKEN come as sentences that name the role, its
// people and its copies (auth-staff-service role-lifecycle.service.ts, role-rules.ts), so they are not replaced here.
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
};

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
