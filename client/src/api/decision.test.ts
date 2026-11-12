// The decision table of the Phase 1 plan (Stage 1, item 4), row by row.
import { describe, expect, it } from 'vitest';
import { decide, isPublicAuthPath } from './decision';

describe('decide', () => {
  it.each([
    ['/auth/login', 'AUTH_INVALID_CREDENTIALS'],
    ['/auth/refresh', 'AUTH_REFRESH_TOKEN_REVOKED'],
    ['/auth/reauthenticate-remember-me', 'AUTH_REMEMBER_ME_EXPIRED'],
    ['/auth/change-temporary-password', 'AUTH_INVALID_CREDENTIALS'],
    ['/auth/forgot-password', 'Unauthorized'],
    ['/auth/reset-password', 'Unauthorized'],
    ['/auth/change-password', 'AUTH_INVALID_CREDENTIALS'],
  ])('never refreshes after a 401 from %s', (path, code) => {
    expect(decide(401, code, path)).toBe('show');
  });

  it.each([['Unauthorized'], ['AUTH_TOKEN_EXPIRED'], ['AUTH_SESSION_REVOKED']])('refreshes once after a 401 %s from a signed-in route', (code) => {
    expect(decide(401, code, '/orders')).toBe('refresh-then-retry');
    expect(decide(401, code, '/auth/me?x=1')).toBe('refresh-then-retry');
    expect(decide(401, code, '/orders', true)).toBe('show');
  });

  it('sends a first sign-in to set its own password', () => {
    expect(decide(403, 'AUTH_PASSWORD_CHANGE_REQUIRED', '/auth/login')).toBe('set-own-password');
  });

  it('resets a book that is not the person’s', () => {
    expect(decide(403, 'COMPANY_NOT_ALLOWED', '/orders')).toBe('reset-company');
  });

  it('treats a missing permission as forbidden, never as a sign-out', () => {
    expect(decide(403, 'Forbidden', '/staff/users')).toBe('forbidden');
    expect(decide(403, 'CANNOT_MANAGE', '/staff/users/1')).toBe('show');
  });

  it('waits on 429, from auth or the gateway', () => {
    expect(decide(429, 'AUTH_TOO_MANY_ATTEMPTS', '/auth/login')).toBe('wait');
    expect(decide(429, 'HTTP_429', '/orders')).toBe('wait');
  });

  it('keeps the session when there is no answer or the server is down', () => {
    expect(decide(0, 'NETWORK', '/orders')).toBe('unreachable');
    expect(decide(503, 'SESSION_STORE_UNAVAILABLE', '/orders')).toBe('unreachable');
    expect(decide(502, 'HTTP_502', '/auth/refresh')).toBe('unreachable');
  });

  it('shows every other refusal', () => {
    expect(decide(400, 'Bad Request', '/orders')).toBe('show');
    expect(decide(409, 'OFFICE_CASH_SHORT', '/office-cash/petty')).toBe('show');
  });
});

describe('isPublicAuthPath', () => {
  it('knows the public auth routes, with or without a query', () => {
    expect(isPublicAuthPath('/auth/login')).toBe(true);
    expect(isPublicAuthPath('/auth/forgot-password?x=1')).toBe(true);
    expect(isPublicAuthPath('/auth/me')).toBe(false);
    expect(isPublicAuthPath('/auth/change-password')).toBe(false);
  });
});
