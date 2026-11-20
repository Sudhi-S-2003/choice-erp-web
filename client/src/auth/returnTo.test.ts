// The page asked for before signing in (auth/returnTo.ts): only a path of this app comes back, the sign-in address carries
// it when a page was opened without a session (or the session ran out), never after a deliberate sign-out, and signing in
// opens it only for a person who may open it.
import { describe, expect, it } from 'vitest';
import { afterSignIn, RETURN_PARAM, returnPathIn, safeReturnPath, signInRedirect, withReturnTo } from './returnTo';

const at = (pathname: string, search = '', hash = '') => ({ pathname, search, hash });

describe('safeReturnPath: a path inside this app, or nothing', () => {
  it('keeps a page with its query and #part', () => {
    expect(safeReturnPath('/billing/dispatch')).toBe('/billing/dispatch');
    expect(safeReturnPath('/billing/orders?status=CREDIT_HOLD&page=2#top')).toBe('/billing/orders?status=CREDIT_HOLD&page=2#top');
    expect(safeReturnPath('/billing/customers/cust-105')).toBe('/billing/customers/cust-105');
  });

  it('drops another site, however it is written', () => {
    for (const raw of ['https://evil.example.com/x', 'http://evil.example.com', '//evil.example.com', '//evil.example.com/billing', '/\\evil.example.com', '\\\\evil.example.com', 'javascript:alert(1)', 'data:text/html,x', ' /billing', 'billing/dispatch'])
      expect(safeReturnPath(raw)).toBeNull();
  });

  it('drops control characters, over-long values and nothing at all', () => {
    expect(safeReturnPath('/billing\n/dispatch')).toBeNull();
    expect(safeReturnPath('/billing\t')).toBeNull();
    expect(safeReturnPath(`/billing/${'x'.repeat(2050)}`)).toBeNull();
    expect(safeReturnPath('')).toBeNull();
    expect(safeReturnPath(null)).toBeNull();
    expect(safeReturnPath(undefined)).toBeNull();
  });

  it('drops the sign-in and password pages and the home page, which would only loop', () => {
    for (const raw of ['/', '/sign-in', '/sign-in?redirect-to=/billing', '/set-password', '/forgot-password', '/reset-password?token=x']) expect(safeReturnPath(raw)).toBeNull();
  });

  it('gives the path as the browser reads it, so a written-around value cannot leave the app', () => {
    expect(safeReturnPath('/billing/../admin/staff')).toBe('/admin/staff');
    // An encoded slash stays a character of the path, not a second slash that would name a host
    expect(safeReturnPath('/%2F%2Fevil.example.com')).toBe('/%2F%2Fevil.example.com');
  });
});

describe('withReturnTo and returnPathIn: the page in the sign-in address', () => {
  it('writes the path readably, its own query encoded', () => {
    expect(withReturnTo('/sign-in', '/billing/dispatch')).toBe(`/sign-in?${RETURN_PARAM}=/billing/dispatch`);
    expect(withReturnTo('/sign-in', '/billing/orders?status=CREDIT_HOLD&page=2')).toBe('/sign-in?redirect-to=/billing/orders%3Fstatus%3DCREDIT_HOLD%26page%3D2');
    expect(withReturnTo('/set-password', '/billing/dispatch')).toBe('/set-password?redirect-to=/billing/dispatch');
  });

  it('leaves the page alone without a path to carry', () => {
    expect(withReturnTo('/sign-in', '/')).toBe('/sign-in');
    expect(withReturnTo('/sign-in', '//evil.example.com')).toBe('/sign-in');
    expect(withReturnTo('/sign-in', null)).toBe('/sign-in');
  });

  it('reads back exactly the page that was written', () => {
    for (const path of ['/billing/dispatch', '/billing/orders?status=CREDIT_HOLD&page=2', '/billing/customers/cust-105#ledger', '/admin/staff?q=anjali%20m']) {
      const search = new URL(withReturnTo('/sign-in', path), 'https://web.example.com').search;
      expect(returnPathIn(search)).toBe(path);
    }
  });

  it('ignores a value that is not a path of this app, and a missing one', () => {
    expect(returnPathIn('?redirect-to=https://evil.example.com')).toBeNull();
    expect(returnPathIn('?redirect-to=%2F%2Fevil.example.com')).toBeNull();
    expect(returnPathIn('?redirect-to=')).toBeNull();
    expect(returnPathIn('')).toBeNull();
  });
});

describe('signInRedirect: where a person with no session is sent', () => {
  it('carries the page opened without a session (end reason none: a fresh page load)', () => {
    expect(signInRedirect(at('/billing/dispatch'), null)).toBe('/sign-in?redirect-to=/billing/dispatch');
    expect(signInRedirect(at('/billing/orders', '?status=CREDIT_HOLD'), null)).toBe('/sign-in?redirect-to=/billing/orders%3Fstatus%3DCREDIT_HOLD');
  });

  it('carries the page a session ran out on, as before (the person carries on where they were)', () => {
    expect(signInRedirect(at('/purchase/bills'), 'ended')).toBe('/sign-in?redirect-to=/purchase/bills');
  });

  it('never after a deliberate sign-out: the next person at the counter does not inherit the page', () => {
    expect(signInRedirect(at('/billing/customers/cust-105'), 'signed-out')).toBe('/sign-in');
  });

  it('nothing to carry from the home page', () => {
    expect(signInRedirect(at('/'), null)).toBe('/sign-in');
  });
});

describe('afterSignIn: where signing in leads', () => {
  const held = new Set(['customer:read']);
  const may = {
    open: (pathname: string) => pathname.startsWith('/billing'),
    home: () => '/billing/overview',
  };

  it('opens the page asked for when the person may open it', () => {
    expect(afterSignIn('?redirect-to=/billing/dispatch', held, may)).toBe('/billing/dispatch');
    expect(afterSignIn('?redirect-to=/billing/orders%3Fstatus%3DCREDIT_HOLD', held, may)).toBe('/billing/orders?status=CREDIT_HOLD');
  });

  it('checks the page alone, not its query, against the permissions', () => {
    const seen: string[] = [];
    afterSignIn('?redirect-to=/billing/orders%3Fstatus%3DX', held, { open: (p) => (seen.push(p), true), home: may.home });
    expect(seen).toEqual(['/billing/orders']);
  });

  it('goes home when the page is not theirs, not a page of this app, or not given', () => {
    expect(afterSignIn('?redirect-to=/admin/staff', held, may)).toBe('/billing/overview');
    expect(afterSignIn('?redirect-to=https://evil.example.com', held, may)).toBe('/billing/overview');
    expect(afterSignIn('', held, may)).toBe('/billing/overview');
  });
});
