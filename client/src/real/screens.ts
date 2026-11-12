// The real app's screens, for the sidebar and Go To. Each is shown only to a person holding one of its permissions (rule.md,
// section 1: what a person may not do is not shown). Phase 1 has the supervisor's staff and roles screens and everyone's own
// account; the business desks join in Phase 2.
import { ACCESS, type Rule } from '../auth/access';
import { allows } from '../auth/can';

export interface Screen {
  key: string;
  label: string;
  route: string;
  /** From the access map (the backend route's permissions). Left out: everyone signed in. */
  anyOf?: Rule;
  group: 'Supervisor' | 'You' | 'Help';
  /** Other words people type in Go To. */
  keywords?: string;
}

export const SCREENS: readonly Screen[] = [
  { key: 'home', label: 'Overview', route: '/', group: 'You', keywords: 'home start desks' },
  { key: 'staff', label: 'Staff', route: '/admin/staff', anyOf: ACCESS.staffScreen, group: 'Supervisor', keywords: 'people users accounts employees' },
  { key: 'roles', label: 'Roles and permissions', route: '/admin/roles', anyOf: ACCESS.rolesScreen, group: 'Supervisor', keywords: 'access rights permissions' },
  { key: 'account', label: 'My account', route: '/account', group: 'You', keywords: 'password sessions devices profile' },
  { key: 'shortcuts', label: 'Keyboard shortcuts', route: '/help/shortcuts', group: 'Help', keywords: 'keys help tally cheat sheet' },
];

export const screensFor = (held: ReadonlySet<string>) => SCREENS.filter((s) => !s.anyOf || allows(held, s.anyOf));

/** The screen a path belongs to (the longest route that starts it). */
export function screenOf(pathname: string): Screen | undefined {
  return [...SCREENS].sort((a, b) => b.route.length - a.route.length).find((s) => (s.route === '/' ? pathname === '/' : pathname === s.route || pathname.startsWith(`${s.route}/`)));
}
