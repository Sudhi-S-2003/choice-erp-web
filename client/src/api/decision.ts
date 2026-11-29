// What the client does with each refusal: the decision table of the Phase 1 plan (Stage 1, item 4), as a pure function so
// it can be tested row by row.
import { ENDPOINTS } from './endpoints';

/**
 * The auth routes whose 401 is an answer about what was typed (a wrong password, an unknown token), never a sign that the
 * session expired. A refresh is never tried after them, and they send no `X-Company-Id`, except change-password, which acts
 * on the signed-in person.
 */
export const PUBLIC_AUTH_PATHS = [
  ENDPOINTS.auth.login,
  ENDPOINTS.auth.refresh,
  ENDPOINTS.auth.rememberMe,
  ENDPOINTS.auth.changeTemporaryPassword,
  ENDPOINTS.auth.forgotPassword,
  ENDPOINTS.auth.resetPassword,
] as const;

const NO_REFRESH_PATHS: readonly string[] = [...PUBLIC_AUTH_PATHS, ENDPOINTS.auth.changePassword];

export const isPublicAuthPath = (path: string) => (PUBLIC_AUTH_PATHS as readonly string[]).includes(stripQuery(path));
/**
 * Routes whose COMPANY_NOT_ALLOWED speaks of the OTHER book the action reaches (one Tally holding both companies, an app for a
 * book the admin does not hold), not of the book on screen: the sentence shows and the book stays.
 */
const OTHER_BOOK_PATHS = [/^\/tally\/connections\/[^/]+\/(resume|release)$/, /^\/auth\/external-clients$/];

const stripQuery = (path: string) => path.split('?')[0];

export type Decision =
  /** Refresh the session once (single-flight across tabs), then repeat the call once. */
  | 'refresh-then-retry'
  /** The screen shows the refusal; nothing else happens. */
  | 'show'
  /** First sign-in with a temporary password: go to "Set your own password". */
  | 'set-own-password'
  /** The chosen book is not the person's: reset it to one of theirs, then show. */
  | 'reset-company'
  /** The person lacks the permission: a toast unless the screen handles it. Never a sign-out. */
  | 'forbidden'
  /** Too many tries: show how long to wait. */
  | 'wait'
  /** No answer, or the server is down: keep the session, show "can't reach the server". */
  | 'unreachable';

export function decide(status: number, code: string, path: string, alreadyRetried = false): Decision {
  const p = stripQuery(path);
  if (status === 0 || status >= 500) return 'unreachable';
  if (status === 401) {
    if (NO_REFRESH_PATHS.includes(p)) return 'show';
    return alreadyRetried ? 'show' : 'refresh-then-retry';
  }
  if (status === 403) {
    if (code === 'AUTH_PASSWORD_CHANGE_REQUIRED') return 'set-own-password';
    if (code === 'COMPANY_NOT_ALLOWED') return OTHER_BOOK_PATHS.some((re) => re.test(p)) ? 'show' : 'reset-company';
    if (code === 'Forbidden') return 'forbidden';
    return 'show';
  }
  if (status === 429) return 'wait';
  return 'show';
}
