// The desks, in the order the home screen is chosen: the first live desk a person can open is their home (rule.md, section
// 1). Each is opened by a real permission from the backend's catalogue (a wrong code does not compile). In Phase 1 only the
// supervisor's desk (staff and roles) is live on the real API; the others move over desk by desk in Phase 2, and until then
// a person whose desks are none of the live ones starts on the overview (`/`).
import { ACCESS, ADMIN_DESK, type Rule } from './access';
import { allows } from './can';

export interface Desk {
  key: string;
  label: string;
  route: string;
  /** From the access map: the permissions of the backend route the desk's first screen calls. */
  rule: Rule;
  /** On the real API now. */
  live: boolean;
}

export const DESKS: readonly Desk[] = [
  { key: 'billing', label: 'Billing counter', route: '/billing', rule: ACCESS.billingDesk, live: false },
  { key: 'inventory', label: 'Godown and stock', route: '/inventory', rule: ACCESS.inventoryDesk, live: false },
  { key: 'purchase', label: 'Purchase and bills', route: '/purchase', rule: ACCESS.purchaseDesk, live: false },
  { key: 'security', label: 'Security gate', route: '/security', rule: ACCESS.securityDesk, live: false },
  { key: 'driver', label: 'Driver trips', route: '/driver', rule: ACCESS.driverDesk, live: false },
  { key: 'admin', label: 'Staff and roles', route: '/admin', rule: ADMIN_DESK, live: true },
  { key: 'management', label: 'MD dashboard', route: '/management', rule: ACCESS.managementDesk, live: false },
];

export const desksFor = (held: ReadonlySet<string>) => DESKS.filter((d) => allows(held, d.rule));

/** The home screen: the first live desk the person may open, else the overview. */
export const homeFor = (held: ReadonlySet<string>) => desksFor(held).find((d) => d.live)?.route ?? '/';
