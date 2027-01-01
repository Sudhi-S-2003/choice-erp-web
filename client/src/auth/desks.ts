// The seven desks, in one list: what each is called, where it opens, which paths belong to it, the rule its desk gate
// checks (auth/deskAccess.ts, built from the backend routes, so a link never leads to a refusal) and the rule that makes it
// a person's home desk. Every desk is on the live API (Stages 1 to 8).
//
// Home desk: the first desk in HOME_ORDER whose own-work permission the person holds. The order matters because some
// people can view other desks: the MD reads customers and suppliers (so passes the billing and purchase gates) and the
// supervisor's `*` passes every gate, so both are placed before the desks they can only view. Someone with no desk (only
// staff administration, say) starts on the supervisor screens if they may open them, else on the overview (`/`).
import { ACCESS, ADMIN_DESK, type Rule } from './access';
import { allows } from './can';
import { DESK_ACCESS, DESK_BY_NAME } from './deskAccess';
import { ROUTES, type RouteKey } from './routes.generated';
import type { Permission } from './permissions.generated';
import type { KeyId } from '../keyboard/keys';

export type DeskKey = 'billing' | 'purchase' | 'inventory' | 'security' | 'driver' | 'admin' | 'management';

export interface Desk {
  key: DeskKey;
  label: string;
  /** The name on a phone's top bar, where the full one does not fit. */
  short: string;
  /** Where the desk opens. */
  entry: string;
  /** Every path of the desk starts with one of these (for "which desk am I in"). */
  paths: readonly string[];
  /** What opens the desk: the rule its desk gate checks. */
  rule: Rule;
  /** What makes it the person's own desk: the permissions of the work it is for, not of viewing it. */
  home: Rule;
  /** A phone desk: its own header and bottom tabs. */
  phone?: boolean;
}

const work = (...keys: RouteKey[]): Rule => [...new Set(keys.flatMap((k) => ROUTES[k].anyOf as readonly Permission[]))];

export const DESKS: readonly Desk[] = [
  { key: 'billing', label: 'Billing counter', short: 'Billing', entry: '/billing/new', paths: ['/billing', '/reports'], rule: DESK_ACCESS.billingDesk, home: work('POST /orders') },
  { key: 'purchase', label: 'Purchase and bills', short: 'Purchase', entry: '/purchase/orders', paths: ['/purchase'], rule: DESK_ACCESS.purchaseDesk, home: work('GET /purchase/suppliers') },
  { key: 'inventory', label: 'Godown', short: 'Godown', entry: '/inventory/queue', paths: ['/inventory'], rule: DESK_ACCESS.inventoryDesk, home: work('GET /inventory/queue'), phone: true },
  { key: 'security', label: 'Security gate', short: 'Security', entry: '/security/trips', paths: ['/security'], rule: DESK_ACCESS.securityDesk, home: work('GET /security/loading-trips'), phone: true },
  { key: 'driver', label: 'Driver trips', short: 'Trips', entry: '/driver/run-sheet', paths: ['/driver'], rule: DESK_ACCESS.driverDesk, home: work('GET /driver/trips'), phone: true },
  { key: 'admin', label: 'Supervisor', short: 'Supervisor', entry: '/admin/overrides', paths: ['/admin'], rule: DESK_ACCESS.supervisorDesk, home: work('GET /orders/credit-overrides') },
  { key: 'management', label: 'MD dashboard', short: 'MD', entry: '/management/dashboard', paths: ['/management'], rule: DESK_ACCESS.managementDesk, home: ACCESS.managementDesk },
];

/** The order a home desk is chosen in (see the header). */
const HOME_ORDER: readonly DeskKey[] = ['admin', 'management', 'billing', 'purchase', 'inventory', 'security', 'driver'];

/** The desks a person may open, in menu order. */
export const desksFor = (held: ReadonlySet<string>) => DESKS.filter((d) => allows(held, d.rule));

/** The desk a path belongs to, if any. */
export const deskOf = (pathname: string) => DESKS.find((d) => d.paths.some((p) => pathname === p || pathname.startsWith(`${p}/`)));

/** The desk a person may open by its key, or undefined. */
export const allowedDesk = (held: ReadonlySet<string>, key: DeskKey) => {
  const desk = DESKS.find((d) => d.key === key);
  return desk && allows(held, desk.rule) ? desk : undefined;
};

/**
 * The home screen: the person's own desk, else the supervisor screens if they may open them, else the overview. `entryOf`
 * picks where a desk opens for them (layouts/deskNav.tsx homeEntry passes the first page they may read).
 */
/** The person's own desk (the first in HOME_ORDER whose own work and gate they hold), or null: homeFor's desk, by key. */
export function homeDeskKey(held: ReadonlySet<string>): DeskKey | null {
  for (const key of HOME_ORDER) {
    const desk = DESKS.find((d) => d.key === key)!;
    if (allows(held, desk.home) && allows(held, desk.rule)) return key;
  }
  return null;
}

export function homeFor(held: ReadonlySet<string>, entryOf: (desk: Desk) => string = (d) => d.entry): string {
  for (const key of HOME_ORDER) {
    const desk = DESKS.find((d) => d.key === key)!;
    if (allows(held, desk.home) && allows(held, desk.rule)) return entryOf(desk);
  }
  return allows(held, ADMIN_DESK) ? '/admin' : '/';
}

/**
 * What each Tally voucher key opens, and the desk whose gate it passes through. `entry` is the new voucher itself, for a
 * person whose role names one of its permissions (as in Tally, the key starts a voucher); anyone else gets the screen.
 */
export const VOUCHER_SCREENS: Partial<Record<KeyId, { route: string; desk: DeskKey; entry?: { route: string; byName: readonly Permission[] } }>> = {
  contra: { route: '/billing/office-cash', desk: 'billing' },
  payment: { route: '/purchase/payments', desk: 'purchase' },
  receipt: { route: '/billing/receipts', desk: 'billing' },
  sales: { route: '/billing/new', desk: 'billing' },
  deliveryNote: { route: '/billing/dispatch', desk: 'billing' },
  purchase: { route: '/purchase/bills', desk: 'purchase' },
  purchaseOrder: { route: '/purchase/orders/new', desk: 'purchase' },
  receiptNote: { route: '/purchase/receiving', desk: 'purchase' },
  creditNote: { route: '/billing/credit-notes', desk: 'billing', entry: { route: '/billing/credit-notes/new', byName: DESK_BY_NAME.creditNoteRaise } },
  stock: { route: '/inventory/stock-docs', desk: 'inventory' },
};
