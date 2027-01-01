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
  staffGodowns: route('PUT /staff/users/:id/godowns'),
  staffDisable: route('POST /staff/users/:id/disable'),
  staffEnable: route('POST /staff/users/:id/enable'),
  staffResetPassword: route('POST /staff/users/:id/reset-password'),
  // 0.2.0 part 8 (staff records): employment, and the two managed lists beside the staff screen
  staffLeave: route('GET /staff/users/:id/leaving-check', 'POST /staff/users/:id/leave'),
  staffRejoin: route('POST /staff/users/:id/rejoin'),
  staffRecordJoining: route('POST /staff/users/:id/employment'),
  staffCorrectPeriod: route('PATCH /staff/users/:id/employment/:periodId'),
  designationsScreen: route('GET /staff/designations'),
  designationsManage: route('POST /staff/designations', 'PATCH /staff/designations/:id', 'POST /staff/designations/:id/deactivate', 'POST /staff/designations/:id/reactivate', 'DELETE /staff/designations/:id'),
  leavingReasonsScreen: route('GET /staff/leaving-reasons'),
  leavingReasonsManage: route('POST /staff/leaving-reasons', 'PATCH /staff/leaving-reasons/:id', 'POST /staff/leaving-reasons/:id/deactivate', 'POST /staff/leaving-reasons/:id/reactivate', 'DELETE /staff/leaving-reasons/:id'),
  // 0.2.0 part 3 (staff groups): the screen manages groups, so it follows the members route (staff:group_manage); the list
  // route is also open to staff:crew_view, for the group pickers on other screens
  staffGroupsScreen: route('GET /staff/groups/:id/members'),
  staffGroupsManage: route('POST /staff/groups', 'PATCH /staff/groups/:id', 'POST /staff/groups/:id/deactivate', 'POST /staff/groups/:id/reactivate', 'POST /staff/groups/:id/members', 'POST /staff/groups/:id/members/remove'),
  staffGroupPicker: route('GET /staff/groups'),

  // Roles and the permission catalogue
  rolesScreen: route('GET /admin/roles'),
  roleCreate: route('POST /admin/roles'),
  roleEdit: route('PUT /admin/roles/:id'),
  // 0.1.0 (M5): a role's name, and whether it is in use
  roleRename: route('PUT /admin/roles/:id/name'),
  roleRetire: route('POST /admin/roles/:id/deactivate', 'POST /admin/roles/:id/reactivate'),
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
