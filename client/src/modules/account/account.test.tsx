// My account and Home (23 Dec 2026): this device leads the list and a long list folds; the password's own rules tick as they are met;
// Home lists each page with work waiting once, the person's own desk first.
import { describe, expect, it } from 'vitest';
import type { SessionRow } from '../../api/staff';
import type { NavGroup } from '../../layouts/deskNav';
import { waitingIn } from '../../layouts/menuHere';
import { deviceLabel, devicesShown, inOrder } from './deviceList';
import { passwordRules } from './PasswordDialog';

const device = (id: string, over: Partial<SessionRow> = {}): SessionRow => ({ id, isCurrentSession: false, loginAt: '2026-12-23T05:00:00.000Z', status: 'ACTIVE', ...over });

describe('the devices list', () => {
  it('this device first, then the last used', () => {
    const rows = [device('old'), device('used', { lastActivityAt: '2026-12-23T09:00:00.000Z' }), device('this', { isCurrentSession: true }), device('new', { loginAt: '2026-12-23T08:00:00.000Z' })];
    expect(inOrder(rows).map((r) => r.id)).toEqual(['this', 'used', 'new', 'old']);
  });
  it('folds a long list, never for a single row more', () => {
    expect([3, 6, 7, 14].map((n) => devicesShown(n, false))).toEqual([3, 6, 5, 5]);
    expect(devicesShown(14, true)).toBe(14);
  });
  it('names a device by what the server kept', () => {
    expect([deviceLabel({ deviceName: 'Edge on Windows' }), deviceLabel({ browser: 'Firefox' }), deviceLabel({})]).toEqual(['Edge on Windows', 'Firefox', 'A device']);
  });
});

it("the new password's rules tick as they are met", () => {
  const met = (a: string, b: string) => passwordRules(a, b).map((r) => r.met);
  expect(met('', '')).toEqual([false, false]);
  expect(met('a'.repeat(10), '')).toEqual([true, false]);
  expect(met('a'.repeat(10), 'a'.repeat(10))).toEqual([true, true]);
});

it('Home: each page with work waiting once, in the menu’s order', () => {
  const item = (to: string, count?: number) => ({ to, label: to, icon: null, rule: [], count });
  const menu: NavGroup[] = [
    { desk: 'admin', title: 'Supervisor', rule: [], items: [item('/a', 2), item('/b'), item('/c', 0)] },
    { desk: 'billing', title: 'Sales desk', rule: [], items: [item('/a', 2), item('/d', 1)] },
  ];
  expect(waitingIn(menu).map((w) => [w.item.to, w.group])).toEqual([
    ['/a', 'Supervisor'],
    ['/d', 'Sales desk'],
  ]);
});
