// The seven desks as the real app links to them while they run on practice data (plan section 9). Each opens by the same
// rule its desk gate checks (data/demoAccess.ts, built from the backend routes), so a link never leads to a refusal. When a
// desk moves onto the real API, its rule moves to auth/access.ts.
import type { Rule } from '../auth/access';
import { allows } from '../auth/can';
import { DEMO_ACCESS } from '../data/demoAccess';
import type { KeyId } from '../keyboard/keys';

export interface PracticeDesk {
  key: 'billing' | 'purchase' | 'inventory' | 'security' | 'driver' | 'admin' | 'management';
  label: string;
  /** Where the desk opens: the demo's landing page for it. */
  entry: string;
  /** Every path of the desk starts with one of these (for "which desk am I in"). */
  paths: readonly string[];
  rule: Rule;
  /** A phone desk: its own header and bottom tabs. */
  phone?: boolean;
}

export const PRACTICE_DESKS: readonly PracticeDesk[] = [
  { key: 'billing', label: 'Billing counter', entry: '/billing/new', paths: ['/billing', '/reports'], rule: DEMO_ACCESS.billingDesk },
  { key: 'purchase', label: 'Purchase and bills', entry: '/purchase/orders', paths: ['/purchase'], rule: DEMO_ACCESS.purchaseDesk },
  { key: 'inventory', label: 'Godown', entry: '/inventory/queue', paths: ['/inventory'], rule: DEMO_ACCESS.inventoryDesk, phone: true },
  { key: 'security', label: 'Security gate', entry: '/security/trips', paths: ['/security'], rule: DEMO_ACCESS.securityDesk, phone: true },
  { key: 'driver', label: 'Driver trips', entry: '/driver/run-sheet', paths: ['/driver'], rule: DEMO_ACCESS.driverDesk, phone: true },
  { key: 'admin', label: 'Supervisor', entry: '/admin/overrides', paths: ['/admin'], rule: DEMO_ACCESS.supervisorDesk },
  { key: 'management', label: 'MD dashboard', entry: '/management/dashboard', paths: ['/management'], rule: DEMO_ACCESS.managementDesk },
];

export const practiceDesksFor = (held: ReadonlySet<string>) => PRACTICE_DESKS.filter((d) => allows(held, d.rule));

/** The desk a path belongs to, if any. */
export const deskOf = (pathname: string) => PRACTICE_DESKS.find((d) => d.paths.some((p) => pathname === p || pathname.startsWith(`${p}/`)));

/** What each Tally voucher key opens now (the desk's practice screen), and the desk whose gate it passes through. */
export const VOUCHER_SCREENS: Partial<Record<KeyId, { route: string; desk: PracticeDesk['key'] }>> = {
  contra: { route: '/billing/office-cash', desk: 'billing' },
  payment: { route: '/purchase/payments', desk: 'purchase' },
  receipt: { route: '/billing/receipts', desk: 'billing' },
  sales: { route: '/billing/new', desk: 'billing' },
  deliveryNote: { route: '/billing/dispatch', desk: 'billing' },
  purchase: { route: '/purchase/bills', desk: 'purchase' },
  purchaseOrder: { route: '/purchase/orders/new', desk: 'purchase' },
  receiptNote: { route: '/purchase/receiving', desk: 'purchase' },
  creditNote: { route: '/billing/credit-notes', desk: 'billing' },
  stock: { route: '/inventory/stock-docs', desk: 'inventory' },
};

/** The practice desk a person may open by its key, or undefined. */
export const allowedDesk = (held: ReadonlySet<string>, key: PracticeDesk['key']) => {
  const desk = PRACTICE_DESKS.find((d) => d.key === key);
  return desk && allows(held, desk.rule) ? desk : undefined;
};
