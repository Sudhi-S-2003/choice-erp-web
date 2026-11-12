// Who may open each screen, use each button and press each key: the one place the web app decides it (rule.md, section 1).
// Every rule is the permission list of the backend route the screen or action calls, read from routes.generated.ts (made
// from the services' own controllers by `npm run sync-routes`). So the app shows exactly what the API would allow, and a
// route that changes or disappears in the backend fails the type check here instead of drifting.
import { ROUTES, type RouteKey } from './routes.generated';
import type { Permission } from './permissions.generated';

/** A rule: any one of these permissions is enough. Empty means anyone signed in (the route has no permission of its own). */
export type Rule = readonly Permission[];

/** The rule of one route, or the union of several (the screen uses all of them; holding any route's permission opens it). */
function route(...keys: RouteKey[]): Rule {
  const rules = keys.map((k) => ROUTES[k].anyOf as Rule);
  if (rules.some((r) => r.length === 0)) return [];
  return [...new Set(rules.flat())];
}

export const ACCESS = {
  // Staff (the supervisor's desk). The list route is also open to `staff:crew_view`, which every role holds for the staff
  // pickers on other screens; the Staff screen itself is for managing people, so it follows the account routes.
  staffScreen: route('GET /staff/users/:id'),
  staffPicker: route('GET /staff/users'),
  staffCreate: route('POST /staff/users'),
  staffEdit: route('PATCH /staff/users/:id'),
  staffRoles: route('PUT /staff/users/:id/roles'),
  staffBooks: route('PUT /staff/users/:id/companies'),
  staffDisable: route('POST /staff/users/:id/disable'),
  staffEnable: route('POST /staff/users/:id/enable'),
  staffResetPassword: route('POST /staff/users/:id/reset-password'),

  // Roles and the permission catalogue
  rolesScreen: route('GET /admin/roles'),
  roleCreate: route('POST /admin/roles'),
  roleEdit: route('PUT /admin/roles/:id'),
  permissionCatalogue: route('GET /admin/permissions'),

  // The person's own account: open to anyone signed in
  ownAccount: route('GET /auth/sessions', 'POST /auth/change-password'),
  actingRole: route('POST /auth/acting-role'),

  // The desks, each by the route its first screen calls (Phase 2 makes them live, one by one)
  billingDesk: route('POST /orders'),
  inventoryDesk: route('GET /inventory/stock'),
  purchaseDesk: route('GET /purchase/orders'),
  securityDesk: route('GET /security/loading-trips'),
  driverDesk: route('GET /driver/trips'),
  managementDesk: route('GET /analytics/dashboard'),

  // TallyPrime's voucher keys, each by the route its screen saves through
  contraVoucher: route('POST /office-cash/contra'),
  paymentVoucher: route('POST /payables/payments'),
  receiptVoucher: route('POST /receivables/collections'),
  salesVoucher: route('POST /orders'),
  deliveryNote: route('POST /dispatch/trips', 'POST /dispatch/trips/:id/release'),
  purchaseVoucher: route('POST /payables/bills'),
  purchaseOrderVoucher: route('POST /purchase/orders'),
  receiptNote: route('POST /purchase/receiving/arrival', 'POST /purchase/receiving/:id/inspect'),
  creditNote: route('POST /receivables/credit-notes', 'GET /receivables/credit-notes'),
  stockVoucher: route('POST /stock-docs', 'GET /stock-docs'),
} as const satisfies Record<string, Rule>;

/** The supervisor's desk opens for either of its screens. */
export const ADMIN_DESK: Rule = [...new Set([...ACCESS.staffScreen, ...ACCESS.rolesScreen])];
