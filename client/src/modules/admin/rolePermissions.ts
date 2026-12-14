// The role editor's working parts, kept apart from the screen so they can be tested (13 Dec 2026, the role screens'
// redesign, owner's request): the catalogue grouped by area and by kind of action, an area's state for its tri-state tick,
// what a save changes, and the permissions a role started from may copy. No React here.
import type { CatalogueItem } from '../../api/staff';

/** The kinds of action, in the order a person reads them: seeing, making, changing, doing, and overriding a rule. */
export const KIND_ORDER = ['READ', 'CREATE', 'UPDATE', 'EXECUTE', 'OVERRIDE'] as const;
export const KIND_WORD: Readonly<Record<string, string>> = { READ: 'View', CREATE: 'Create', UPDATE: 'Change', EXECUTE: 'Do', OVERRIDE: 'Override' };
/** What each kind lets a person do, in plain words (the kind's heading in an area, and the filter chips' tooltips). */
export const KIND_HINT: Readonly<Record<string, string>> = {
  READ: 'See records and reports',
  CREATE: 'Make new records',
  UPDATE: 'Change records and settings',
  EXECUTE: 'Carry out a step: approve, send, close',
  OVERRIDE: 'Go past a rule or a limit',
};
/** A kind that passes a rule by: shown as sensitive, and called out when a save adds it. */
export const isSensitive = (action: string) => action === 'OVERRIDE';
const kindRank = (action: string) => {
  const i = (KIND_ORDER as readonly string[]).indexOf(action);
  return i < 0 ? KIND_ORDER.length : i;
};

export type Show = 'ALL' | 'ON' | 'OFF' | 'CHANGED';

export interface PermissionFilters {
  words: string;
  kinds: ReadonlySet<string>;
  show: Show;
}

/** One kind of action in an area: its permissions in the catalogue's order. */
export interface KindGroup {
  action: string;
  items: CatalogueItem[];
}

/** One area of the catalogue (Pricing, Inventory…): every permission, and the ones the filters leave, by kind. */
export interface Area {
  module: string;
  all: CatalogueItem[];
  kinds: KindGroup[];
  shown: number;
}

/** Whether a permission passes the filters: words in its name, code, description or area; its kind; ticked, not, or changed. */
export function passes(item: CatalogueItem, f: PermissionFilters, current: ReadonlySet<string>, start: ReadonlySet<string>): boolean {
  const words = f.words.trim().toLowerCase();
  if (words && !`${item.name} ${item.code} ${item.description} ${item.module}`.toLowerCase().includes(words)) return false;
  if (f.kinds.size > 0 && !f.kinds.has(item.action)) return false;
  const on = current.has(item.code);
  if (f.show === 'ON' && !on) return false;
  if (f.show === 'OFF' && on) return false;
  if (f.show === 'CHANGED' && on === start.has(item.code)) return false;
  return true;
}

/** The areas in the catalogue's order, each with every permission and the filtered ones by kind (kinds in KIND_ORDER). */
export function groupAreas(items: readonly CatalogueItem[], f: PermissionFilters, current: ReadonlySet<string>, start: ReadonlySet<string>): Area[] {
  const areas = new Map<string, { all: CatalogueItem[]; kinds: Map<string, CatalogueItem[]> }>();
  for (const item of items) {
    let area = areas.get(item.module);
    if (!area) {
      area = { all: [], kinds: new Map() };
      areas.set(item.module, area);
    }
    area.all.push(item);
    if (!passes(item, f, current, start)) continue;
    const list = area.kinds.get(item.action) ?? [];
    list.push(item);
    area.kinds.set(item.action, list);
  }
  return [...areas.entries()].map(([module, a]) => {
    const kinds = [...a.kinds.entries()].sort(([x], [y]) => kindRank(x) - kindRank(y)).map(([action, list]) => ({ action, items: list }));
    return { module, all: a.all, kinds, shown: kinds.reduce((s, k) => s + k.items.length, 0) };
  });
}

/** The kinds the catalogue uses, in reading order (the filter chips). */
export const kindsIn = (items: readonly CatalogueItem[]) => [...new Set(items.map((i) => i.action))].sort((a, b) => kindRank(a) - kindRank(b));

/** A tick over many permissions: all on, none, or some (drawn as a dash). */
export type TriState = 'all' | 'none' | 'some';

/** The state of a tick over these permissions, counting only the ones held. */
export function triState(items: readonly CatalogueItem[], current: ReadonlySet<string>): TriState {
  let on = 0;
  for (const i of items) if (current.has(i.code)) on += 1;
  return on === 0 ? 'none' : on === items.length ? 'all' : 'some';
}

/**
 * What a click on a tick over many permissions does: grants every one the person may grant when not all of those are
 * granted yet, otherwise takes them all away. A permission the person cannot grant keeps its state either way.
 */
export function toggleMany(items: readonly CatalogueItem[], current: ReadonlySet<string>, editable: boolean): Set<string> {
  const next = new Set(current);
  const grantable = items.filter((i) => editable && i.canGrant);
  const allOn = grantable.length > 0 && grantable.every((i) => current.has(i.code));
  for (const i of grantable) {
    if (allOn) next.delete(i.code);
    else next.add(i.code);
  }
  return next;
}

/** A change a save makes, with its catalogue entry. */
export interface Change {
  item: CatalogueItem;
  on: boolean;
}

/** What a save changes, area by area in the catalogue's order: granted first, then taken away. */
export function changesByArea(items: readonly CatalogueItem[], current: ReadonlySet<string>, start: ReadonlySet<string>): { module: string; changes: Change[] }[] {
  const out = new Map<string, Change[]>();
  for (const item of items) {
    const on = current.has(item.code);
    if (on === start.has(item.code)) continue;
    const list = out.get(item.module) ?? [];
    list.push({ item, on });
    out.set(item.module, list);
  }
  return [...out.entries()].map(([module, changes]) => ({ module, changes: [...changes.filter((c) => c.on), ...changes.filter((c) => !c.on)] }));
}

/** The permissions granted, area by area (a new role's review shows what it will hold). */
export function grantedByArea(items: readonly CatalogueItem[], current: ReadonlySet<string>): { module: string; changes: Change[] }[] {
  return changesByArea(items, current, new Set());
}

/**
 * The permissions a new role takes from the role it starts from: only those in today's catalogue that this person may
 * grant. The rest are counted so the screen can say what was left out.
 */
export function copyFrom(roleCodes: readonly string[], items: readonly CatalogueItem[]): { codes: Set<string>; skipped: number } {
  const grantable = new Map(items.map((i) => [i.code, i.canGrant]));
  const codes = new Set<string>();
  let skipped = 0;
  for (const code of new Set(roleCodes)) {
    if (grantable.get(code)) codes.add(code);
    else skipped += 1;
  }
  return { codes, skipped };
}
