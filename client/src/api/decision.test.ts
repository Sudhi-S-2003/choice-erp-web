// The decision table of the Phase 1 plan (Stage 1, item 4), row by row.
import { describe, expect, it } from 'vitest';
import { decide, isPublicAuthPath } from './decision';
import { ENDPOINTS, pathOf } from './endpoints';

describe('decide', () => {
  it.each([
    [ENDPOINTS.auth.login, 'AUTH_INVALID_CREDENTIALS'],
    [ENDPOINTS.auth.refresh, 'AUTH_REFRESH_TOKEN_REVOKED'],
    [ENDPOINTS.auth.rememberMe, 'AUTH_REMEMBER_ME_EXPIRED'],
    [ENDPOINTS.auth.changeTemporaryPassword, 'AUTH_INVALID_CREDENTIALS'],
    [ENDPOINTS.auth.forgotPassword, 'Unauthorized'],
    [ENDPOINTS.auth.resetPassword, 'Unauthorized'],
    [ENDPOINTS.auth.changePassword, 'AUTH_INVALID_CREDENTIALS'],
  ])('never refreshes after a 401 from %s', (path, code) => {
    expect(decide(401, code, path)).toBe('show');
  });

  it.each([['Unauthorized'], ['AUTH_TOKEN_EXPIRED'], ['AUTH_SESSION_REVOKED']])('refreshes once after a 401 %s from a signed-in route', (code) => {
    expect(decide(401, code, ENDPOINTS.customers.list)).toBe('refresh-then-retry');
    expect(decide(401, code, `${ENDPOINTS.auth.me}?x=1`)).toBe('refresh-then-retry');
    expect(decide(401, code, ENDPOINTS.customers.list, true)).toBe('show');
  });

  it('sends a first sign-in to set its own password', () => {
    expect(decide(403, 'AUTH_PASSWORD_CHANGE_REQUIRED', ENDPOINTS.auth.login)).toBe('set-own-password');
  });

  it('resets a book that is not the person’s', () => {
    expect(decide(403, 'COMPANY_NOT_ALLOWED', ENDPOINTS.customers.list)).toBe('reset-company');
    // One Tally holds both books: the refusal is about the other one, so the book on screen stays
    expect(decide(403, 'COMPANY_NOT_ALLOWED', '/tally/connections/c1/resume')).toBe('show');
  });

  it('treats a missing permission as forbidden, never as a sign-out', () => {
    expect(decide(403, 'Forbidden', ENDPOINTS.staff.users)).toBe('forbidden');
    expect(decide(403, 'CANNOT_MANAGE', pathOf(ENDPOINTS.staff.user, { id: '1' }))).toBe('show');
  });

  it('waits on 429, from auth or the gateway', () => {
    expect(decide(429, 'AUTH_TOO_MANY_ATTEMPTS', ENDPOINTS.auth.login)).toBe('wait');
    expect(decide(429, 'HTTP_429', ENDPOINTS.customers.list)).toBe('wait');
  });

  it('keeps the session when there is no answer or the server is down', () => {
    expect(decide(0, 'NETWORK', ENDPOINTS.customers.list)).toBe('unreachable');
    expect(decide(503, 'SESSION_STORE_UNAVAILABLE', ENDPOINTS.customers.list)).toBe('unreachable');
    expect(decide(502, 'HTTP_502', ENDPOINTS.auth.refresh)).toBe('unreachable');
  });

  it('shows every other refusal', () => {
    expect(decide(400, 'Bad Request', ENDPOINTS.customers.list)).toBe('show');
    expect(decide(409, 'OFFICE_CASH_SHORT', '/office-cash/petty')).toBe('show');
  });
});

describe('isPublicAuthPath', () => {
  it('knows the public auth routes, with or without a query', () => {
    expect(isPublicAuthPath(ENDPOINTS.auth.login)).toBe(true);
    expect(isPublicAuthPath(`${ENDPOINTS.auth.forgotPassword}?x=1`)).toBe(true);
    expect(isPublicAuthPath(ENDPOINTS.auth.me)).toBe(false);
    expect(isPublicAuthPath(ENDPOINTS.auth.changePassword)).toBe(false);
  });
});
