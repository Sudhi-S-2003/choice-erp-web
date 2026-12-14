// The main frame's screens, for the sidebar and Go To. Each is shown only to a person holding one of its permissions
// (rule.md, section 1: what a person may not do is not shown): the supervisor's staff and roles screens and everyone's
// own account, notifications and shortcuts. The business desks open through real/Desks.tsx (auth/desks.ts lists them).
import { ACCESS, type Rule } from '../auth/access';
import { allows } from '../auth/can';
import { allowedDesk, deskOf } from '../auth/desks';
import { ROUTES } from '../auth/routes.generated';
import { pageReads, type NavChild } from '../layouts/deskNav';

export interface Screen {
  key: string;
  label: string;
  route: string;
  /** From the access map (the backend route's permissions). Left out: everyone signed in. */
  anyOf?: Rule;
  group: 'Supervisor' | 'You' | 'Blog' | 'Help';
  /** Other words people type in Go To. */
  keywords?: string;
  /** Its parts the screen search finds once something is typed (real/screenSearch.ts): a "new" page, a tab. */
  children?: readonly NavChild[];
}

export const SCREENS: readonly Screen[] = [
  { key: 'home', label: 'Overview', route: '/', group: 'You', keywords: 'home start desks' },
  { key: 'staff', label: 'Staff', route: '/admin/staff', anyOf: ACCESS.staffScreen, group: 'Supervisor', keywords: 'people users accounts employees' },
  { key: 'roles', label: 'Roles and permissions', route: '/admin/roles', anyOf: ACCESS.rolesScreen, group: 'Supervisor', keywords: 'access rights permissions', children: [{ to: '/admin/roles/new', label: 'New role', keywords: 'make create', needs: [ACCESS.roleCreate] }] },
  // 0.2.0 part 8: the staff records' managed lists
  { key: 'designations', label: 'Designations', route: '/admin/designations', anyOf: ACCESS.designationsScreen, group: 'Supervisor', keywords: 'job titles staff records' },
  { key: 'leavingReasons', label: 'Leaving reasons', route: '/admin/leaving-reasons', anyOf: ACCESS.leavingReasonsScreen, group: 'Supervisor', keywords: 'resigned retired left staff records' },
  // 0.2.0 part 3: staff groups
  { key: 'staffGroups', label: 'Staff groups', route: '/admin/staff-groups', anyOf: ACCESS.staffGroupsScreen, group: 'Supervisor', keywords: 'teams sets of people audience members' },
  { key: 'notifications', label: 'Notifications', route: '/notifications', group: 'You', keywords: 'alerts inbox bell announcements messages approvals' },
  { key: 'account', label: 'My account', route: '/account', group: 'You', keywords: 'password sessions devices profile' },
  { key: 'shortcuts', label: 'Keyboard shortcuts', route: '/help/shortcuts', group: 'Help', keywords: 'keys help tally cheat sheet' },
  // Web 0.1.0: the blog (support-service), for everyone signed in; it also opens without a session (real/RealApp.tsx)
  { key: 'guides', label: 'Posts', route: '/blogs', group: 'Blog', keywords: 'blog post posts news updates how to articles guide guides tally connector' },
];

export const screensFor = (held: ReadonlySet<string>) => SCREENS.filter((s) => !s.anyOf || allows(held, s.anyOf));

/** The screen a path belongs to (the longest route that starts it). */
export function screenOf(pathname: string): Screen | undefined {
  return [...SCREENS].sort((a, b) => b.route.length - a.route.length).find((s) => (s.route === '/' ? pathname === '/' : pathname === s.route || pathname.startsWith(`${s.route}/`)));
}

/**
 * Whether a person may open a path: a main screen by its rule, a desk by its gate (auth/desks.ts). Sign-in uses it before
 * sending someone back where a timed-out session left off, so nobody lands on a page that refuses them.
 */
export function mayOpen(pathname: string, held: ReadonlySet<string>): boolean {
  const screen = screenOf(pathname);
  if (screen) return !screen.anyOf || allows(held, screen.anyOf);
  const desk = deskOf(pathname);
  if (!desk || !allowedDesk(held, desk.key)) return false;
  // Inside a desk, the page itself: the gate lets the MD into every desk, but not every page reads for them
  const reads = pageReads(pathname);
  return !reads || reads.some((r) => allows(held, ROUTES[r].anyOf));
}
