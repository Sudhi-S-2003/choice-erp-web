// My account and Home (23 Dec 2026): this device leads the list and a long list folds; the password's own rules tick as they are met;
// Home lists each page with work waiting once, the person's own desk first.
import { describe, expect, it } from 'vitest';
import type { NavGroup } from '../../layouts/deskNav';
import { waitingIn } from '../../layouts/menuHere';
import { deviceLabel } from './deviceList';
import { passwordRules } from './PasswordDialog';

describe('the devices list', () => {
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
