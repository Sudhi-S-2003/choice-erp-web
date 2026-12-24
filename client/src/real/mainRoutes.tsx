// The main screens: a person's own pages, the staff records and the blog, inside the one desktop frame (real/Workspace.tsx)
// beside the desks' pages (desks/deskRoutes.tsx). Each loads the first time it opens.
import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { ACCESS } from '../auth/access';
import { allows } from '../auth/can';
import { useSession } from '../auth/session';
import { MainPages } from '../layouts/Layouts';
import { RealHome } from './RealHome';
import { RequirePermission } from './RequirePermission';

const AccountPage = lazy(() => import('../modules/account/AccountPage').then((m) => ({ default: m.AccountPage })));
const RoleEditorPage = lazy(() => import('../modules/admin/RoleEditorPage').then((m) => ({ default: m.RoleEditorPage })));
const RolesPage = lazy(() => import('../modules/admin/RolesPage').then((m) => ({ default: m.RolesPage })));
const StaffDetailPage = lazy(() => import('../modules/admin/StaffDetailPage').then((m) => ({ default: m.StaffDetailPage })));
const StaffListPage = lazy(() => import('../modules/admin/StaffListPage').then((m) => ({ default: m.StaffListPage })));
const DesignationsPage = lazy(() => import('../modules/admin/StaffListsPage').then((m) => ({ default: m.DesignationsPage })));
const LeavingReasonsPage = lazy(() => import('../modules/admin/StaffListsPage').then((m) => ({ default: m.LeavingReasonsPage })));
const StaffGroupsPage = lazy(() => import('../modules/admin/StaffGroupsPage').then((m) => ({ default: m.StaffGroupsPage })));
const StaffGroupPage = lazy(() => import('../modules/admin/StaffGroupsPage').then((m) => ({ default: m.StaffGroupPage })));
const ShortcutsPage = lazy(() => import('../modules/help/ShortcutsPage').then((m) => ({ default: m.ShortcutsPage })));
const NotificationsPage = lazy(() => import('../modules/notifications/NotificationsPage'));
const Guides = lazy(() => import('../modules/help/Guides'));
const GuideReader = lazy(() => import('../modules/help/GuideReader'));

/** `/admin`: the staff screen for a staff manager, else the roles. */
function AdminIndex() {
  const held = useSession((s) => s.permissions);
  if (allows(held, ACCESS.staffScreen)) return <Navigate to="/admin/staff" replace />;
  if (allows(held, ACCESS.rolesScreen)) return <Navigate to="/admin/roles" replace />;
  return <Navigate to="/" replace />;
}

export function mainRoutes() {
  return (
    <Route element={<MainPages />}>
      <Route path="/" element={<RealHome />} />
      <Route path="/admin" element={<AdminIndex />} />
      <Route path="/admin/staff" element={<RequirePermission rule={ACCESS.staffScreen} what="staff accounts"><StaffListPage /></RequirePermission>} />
      <Route path="/admin/staff/:id" element={<RequirePermission rule={ACCESS.staffScreen} what="staff accounts"><StaffDetailPage /></RequirePermission>} />
      <Route path="/admin/roles" element={<RequirePermission rule={ACCESS.rolesScreen} what="roles"><RolesPage /></RequirePermission>} />
      <Route path="/admin/roles/new" element={<RequirePermission rule={ACCESS.roleCreate} what="making roles"><RoleEditorPage /></RequirePermission>} />
      <Route path="/admin/roles/:id" element={<RequirePermission rule={ACCESS.rolesScreen} what="roles"><RoleEditorPage key="edit" /></RequirePermission>} />
      {/* 0.2.0 part 8: the staff records' two managed lists, beside Staff and Roles (admin:users:manage) */}
      <Route path="/admin/designations" element={<RequirePermission rule={ACCESS.designationsScreen} what="designations"><DesignationsPage /></RequirePermission>} />
      <Route path="/admin/leaving-reasons" element={<RequirePermission rule={ACCESS.leavingReasonsScreen} what="leaving reasons"><LeavingReasonsPage /></RequirePermission>} />
      {/* 0.2.0 part 3: staff groups (staff:group_manage) */}
      <Route path="/admin/staff-groups" element={<RequirePermission rule={ACCESS.staffGroupsScreen} what="staff groups"><StaffGroupsPage /></RequirePermission>} />
      <Route path="/admin/staff-groups/:id" element={<RequirePermission rule={ACCESS.staffGroupsScreen} what="staff groups"><StaffGroupPage /></RequirePermission>} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/help/shortcuts" element={<ShortcutsPage />} />
      {/* Web 0.1.0: Blog > Posts, for everyone signed in (GET /blogs, GET /blogs/:slug) */}
      <Route path="/blogs" element={<Guides />} />
      <Route path="/blogs/:slug" element={<GuideReader />} />
    </Route>
  );
}
