import { describe, expect, it } from 'vitest';
import { matches } from './PickerDialog';
import { screenOf, screensFor } from './screens';

describe('screens by permission', () => {
  it('shows the supervisor screens only to people holding their permissions', () => {
    expect(screensFor(new Set(['order:create'])).map((s) => s.key)).toEqual(['home', 'account', 'shortcuts']);
    // Every role holds crew view for the staff pickers; the Staff screen follows the account routes, so it stays hidden
    expect(screensFor(new Set(['staff:crew_view'])).map((s) => s.key)).not.toContain('staff');
    expect(screensFor(new Set(['admin:users:manage'])).map((s) => s.key)).toContain('staff');
    expect(screensFor(new Set(['admin:users:manage'])).map((s) => s.key)).not.toContain('roles');
    expect(screensFor(new Set(['*'])).map((s) => s.key)).toEqual(['home', 'staff', 'roles', 'account', 'shortcuts']);
  });
  it('finds the screen a path belongs to', () => {
    expect(screenOf('/admin/staff/usr-arun')?.key).toBe('staff');
    expect(screenOf('/admin/roles/new')?.key).toBe('roles');
    expect(screenOf('/')?.key).toBe('home');
    expect(screenOf('/nowhere')).toBeUndefined();
  });
});

describe('Go To matching', () => {
  const roles = { label: 'Roles and permissions', keywords: 'access rights', group: 'Supervisor' };
  it('matches the start of any word, every word typed', () => {
    expect(matches(roles, 'ro pe')).toBe(true);
    expect(matches(roles, 'access')).toBe(true);
    expect(matches(roles, 'superv')).toBe(true);
    expect(matches(roles, 'les')).toBe(false);
    expect(matches(roles, 'roles staff')).toBe(false);
  });
  it('an empty search shows everything', () => {
    expect(matches(roles, '   ')).toBe(true);
  });
});
