import { describe, expect, it } from 'vitest';
import type { CatalogueItem } from '../../api/staff';
import { changesByArea, copyFrom, grantedByArea, groupAreas, kindsIn, passes, toggleMany, triState } from './rolePermissions';

const item = (code: string, module: string, action: string, canGrant = true, name = code, description = ''): CatalogueItem => ({ code, module, action, name, description, isSelected: false, canGrant });
const ITEMS = [
  item('pricing:view', 'Pricing', 'READ', true, 'View Price Lists', 'View price lists'),
  item('pricing:approve', 'Pricing', 'EXECUTE'),
  item('pricing:manage', 'Pricing', 'UPDATE'),
  item('order:create', 'Sales & Orders', 'CREATE'),
  item('order:override', 'Sales & Orders', 'OVERRIDE', false),
  item('order:read', 'Sales & Orders', 'READ'),
];
const none = new Set<string>();
const all = { words: '', kinds: new Set<string>(), show: 'ALL' as const };

describe('role permissions: grouping', () => {
  it('keeps the areas in catalogue order and the kinds in reading order: view, create, change, do, override', () => {
    const areas = groupAreas(ITEMS, all, none, none);
    expect(areas.map((a) => a.module)).toEqual(['Pricing', 'Sales & Orders']);
    expect(areas[0].kinds.map((k) => k.action)).toEqual(['READ', 'UPDATE', 'EXECUTE']);
    expect(areas[1].kinds.map((k) => k.action)).toEqual(['READ', 'CREATE', 'OVERRIDE']);
    expect(kindsIn(ITEMS)).toEqual(['READ', 'CREATE', 'UPDATE', 'EXECUTE', 'OVERRIDE']);
  });

  it('filters by words (name, code, description, area), kind, and granted, not granted or changed; an area keeps every permission', () => {
    const on = new Set(['pricing:view', 'order:read']);
    const start = new Set(['pricing:view']);
    expect(groupAreas(ITEMS, { ...all, words: 'price lists' }, on, start).map((a) => a.shown)).toEqual([1, 0]);
    expect(groupAreas(ITEMS, { ...all, words: 'SALES' }, on, start).map((a) => a.shown)).toEqual([0, 3]);
    expect(groupAreas(ITEMS, { ...all, kinds: new Set(['READ']) }, on, start).map((a) => a.shown)).toEqual([1, 1]);
    expect(groupAreas(ITEMS, { ...all, show: 'ON' }, on, start).map((a) => a.shown)).toEqual([1, 1]);
    expect(groupAreas(ITEMS, { ...all, show: 'OFF' }, on, start).map((a) => a.shown)).toEqual([2, 2]);
    expect(groupAreas(ITEMS, { ...all, show: 'CHANGED' }, on, start).map((a) => a.shown)).toEqual([0, 1]);
    expect(groupAreas(ITEMS, { ...all, words: 'nothing like it' }, on, start).every((a) => a.all.length > 0)).toBe(true);
    expect(passes(ITEMS[0], { ...all, words: 'pricing:view' }, on, start)).toBe(true);
  });
});

describe('role permissions: ticks over many', () => {
  it('says all, none or some', () => {
    const pricing = ITEMS.slice(0, 3);
    expect(triState(pricing, none)).toBe('none');
    expect(triState(pricing, new Set(['pricing:view']))).toBe('some');
    expect(triState(pricing, new Set(pricing.map((i) => i.code)))).toBe('all');
  });

  it('grants every grantable permission when not all are on, takes them away when they are, and never touches one the person cannot grant', () => {
    const orders = ITEMS.slice(3);
    const once = toggleMany(orders, none, true);
    expect([...once].sort()).toEqual(['order:create', 'order:read']);
    const twice = toggleMany(orders, once, true);
    expect([...twice]).toEqual([]);
    // Held but not grantable: stays through both clicks
    const held = new Set(['order:override']);
    expect([...toggleMany(orders, held, true)].sort()).toEqual(['order:create', 'order:override', 'order:read']);
    expect([...toggleMany(orders, new Set(['order:override', 'order:create', 'order:read']), true)]).toEqual(['order:override']);
    // Read-only: nothing changes
    expect([...toggleMany(orders, none, false)]).toEqual([]);
  });
});

describe('role permissions: what a save changes', () => {
  it('lists the added then the removed, area by area', () => {
    const start = new Set(['pricing:view', 'order:read']);
    const current = new Set(['pricing:view', 'pricing:manage', 'order:create']);
    expect(changesByArea(ITEMS, current, start).map((g) => [g.module, g.changes.map((c) => `${c.on ? '+' : '-'}${c.item.code}`)])).toEqual([
      ['Pricing', ['+pricing:manage']],
      ['Sales & Orders', ['+order:create', '-order:read']],
    ]);
    expect(changesByArea(ITEMS, start, start)).toEqual([]);
    expect(grantedByArea(ITEMS, new Set(['order:read'])).map((g) => g.module)).toEqual(['Sales & Orders']);
  });

  it('copies from another role only what this person may grant and is still in the catalogue', () => {
    const r = copyFrom(['pricing:view', 'order:override', 'gone:code', 'pricing:view'], ITEMS);
    expect([...r.codes]).toEqual(['pricing:view']);
    expect(r.skipped).toBe(2);
  });
});
