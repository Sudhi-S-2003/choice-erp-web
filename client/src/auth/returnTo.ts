// The page a person asked for before signing in, carried in the sign-in address: /billing/dispatch opened without a
// session goes to /sign-in?redirect-to=/billing/dispatch, and signing in opens /billing/dispatch (20 Nov 2026). In the
// address, not the router's state, so it survives a reload of the sign-in page, a new tab and the first-login password
// step.
//
// - Only a path inside this app comes back: another site (`https://…`, `//host`), a backslash, a control character, an
//   over-long value, the sign-in and password pages themselves and the home page are dropped (no open redirect).
// - The page opens only if the person may open it (real/screens.ts mayOpen); else their home desk, as before.
// - The sign-in address carries it when a protected page is opened with no session, or when the session ran out on that
//   page; never after someone signed out on purpose (this tab or another), so the next person at a shared counter does
//   not inherit their page (real/RealApp.tsx).

/** The query parameter: `/sign-in?redirect-to=/billing/dispatch`. */
export const RETURN_PARAM = 'redirect-to';

/** Pages that are not a destination: going back to them would loop. */
const AUTH_PAGES = new Set(['/sign-in', '/set-password', '/forgot-password', '/reset-password']);
const MAX_LENGTH = 2048;
/** A stand-in origin to parse against: a value that leaves it was not a path of this app. */
const HERE = 'https://choice.invalid';
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** A path inside this app to go back to (path, query and #part, normalised), or null for anything else. */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > MAX_LENGTH) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || CONTROL.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, HERE);
  } catch {
    return null;
  }
  if (url.origin !== HERE || url.pathname === '/' || AUTH_PAGES.has(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * An auth page's address carrying the page to go back to: `/sign-in?redirect-to=/billing/dispatch`. The path stays
 * readable (its slashes are left as they are); its own `?`, `&` and `#` are encoded. Without a valid path, the page alone.
 */
export function withReturnTo(page: '/sign-in' | '/set-password', back: string | null | undefined): string {
  const path = safeReturnPath(back);
  return path ? `${page}?${RETURN_PARAM}=${encodeURIComponent(path).replace(/%2F/gi, '/')}` : page;
}

/** The page to go back to, read from an auth page's query string, checked; null when there is none or it is not allowed. */
export function returnPathIn(search: string): string | null {
  return safeReturnPath(new URLSearchParams(search).get(RETURN_PARAM));
}

/**
 * Where a person who has no session is sent from `location`: the sign-in page, carrying the page when they were sent
 * there by opening it (no session yet) or by a session that ran out; the plain sign-in page after a deliberate sign-out.
 */
export function signInRedirect(location: { pathname: string; search: string; hash: string }, endReason: 'signed-out' | 'ended' | null): string {
  if (endReason === 'signed-out') return '/sign-in';
  return withReturnTo('/sign-in', `${location.pathname}${location.search}${location.hash}`);
}

/**
 * Where to go once signed in (from the sign-in or password page): the page asked for when the person may open it, else
 * their home desk.
 */
export function afterSignIn(search: string, held: ReadonlySet<string>, may: { open: (pathname: string, held: ReadonlySet<string>) => boolean; home: (held: ReadonlySet<string>) => string }): string {
  const back = returnPathIn(search);
  return back && may.open(new URL(back, HERE).pathname, held) ? back : may.home(held);
}
