import { describe, expect, it } from 'vitest';
import { matches } from './PickerDialog';
import { mayOpen, screenOf, screensFor } from './screens';

describe('screens by permission', () => {
  it('shows the supervisor screens only to people holding their permissions', () => {
    // Everyone signed in has their own notifications
    expect(screensFor(new Set(['order:create'])).map((s) => s.key)).toEqual(['home', 'notifications', 'account', 'shortcuts', 'guides']);
    // Every role holds crew view for the staff pickers; the Staff screen follows the account routes, so it stays hidden
    expect(screensFor(new Set(['staff:crew_view'])).map((s) => s.key)).not.toContain('staff');
    expect(screensFor(new Set(['admin:users:manage'])).map((s) => s.key)).toContain('staff');
    expect(screensFor(new Set(['admin:users:manage'])).map((s) => s.key)).not.toContain('roles');
    // 0.2.0 part 8: the staff records' lists follow the same permission as Staff
    expect(screensFor(new Set(['admin:users:manage'])).map((s) => s.key)).toEqual(expect.arrayContaining(['designations', 'leavingReasons']));
    // 0.2.0 part 3: staff groups are managed with staff:group_manage alone; crew view (every role) only picks them
    expect(screensFor(new Set(['staff:group_manage'])).map((s) => s.key)).toContain('staffGroups');
    expect(screensFor(new Set(['staff:crew_view', 'admin:users:manage'])).map((s) => s.key)).not.toContain('staffGroups');
    expect(screensFor(new Set(['*'])).map((s) => s.key)).toEqual(['home', 'staff', 'roles', 'designations', 'leavingReasons', 'staffGroups', 'notifications', 'account', 'shortcuts', 'guides']);
  });
  it('finds the screen a path belongs to', () => {
    expect(screenOf('/notifications')?.key).toBe('notifications');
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

describe('who may open a page (sign-in sends people back only where they may go)', () => {
  const guard = new Set(['dispatch:gate_check', 'staff:crew_view']);
  it('lets the gate open its own desk, not the godown stock page another person left open', () => {
    expect(mayOpen('/security/trips', guard)).toBe(true);
    expect(mayOpen('/inventory/stock', guard)).toBe(false);
  });
  it('opens everyone’s own screens, and supervisor screens only by their permission', () => {
    expect(mayOpen('/account', guard)).toBe(true);
    expect(mayOpen('/notifications', guard)).toBe(true);
    expect(mayOpen('/admin/staff', guard)).toBe(false);
    expect(mayOpen('/admin/staff/usr-anjali', new Set(['*']))).toBe(true);
  });
});

describe('the picker finds a book by its code', () => {
  it('"ctl" finds Choice Trade Links (its code is the hint shown beside it)', () => {
    expect(matches({ label: 'Choice Trade Links', hint: 'CTL' }, 'ctl')).toBe(true);
    expect(matches({ label: 'Food Solutions', hint: 'FS' }, 'ctl')).toBe(false);
  });
});
