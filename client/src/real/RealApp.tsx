// What shows follows the session. While it is being checked, the shape of the page and never the sign-in screen;
// signed out, the sign-in screens; signed in with two books and none chosen, the choice; then the app. A page opened
// without a session comes back after signing in: /sign-in?redirect-to=… (auth/returnTo.ts).
import { Loader2, WifiOff } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ACCESS } from '../auth/access';
import { allows } from '../auth/can';
import { afterSignIn, signInRedirect } from '../auth/returnTo';
import { homeEntry } from '../layouts/deskNav';
import { mayOpen } from './screens';
import { useSession } from '../auth/session';
import { Button, DialogHost, Toaster } from '../components/ui';
import { UnsavedGuardHost } from '../hooks/useUnsavedGuard';
import { ForgotPasswordPage } from '../modules/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../modules/auth/ResetPasswordPage';
import { SetPasswordPage } from '../modules/auth/SetPasswordPage';
import { SignInPage } from '../modules/auth/SignInPage';
import { AppShell } from './AppShell';
import { ChooseBookPage } from './ChooseBookPage';
import { RealHome } from './RealHome';
import { RequirePermission } from './RequirePermission';

export function RealApp() {
  const status = useSession((s) => s.status);
  const activeCompany = useSession((s) => s.activeCompany);
  const permissions = useSession((s) => s.permissions);
  const endReason = useSession((s) => s.endReason);
  const location = useLocation();
  // Once signed in, the sign-in and password pages give way to the page asked for (?redirect-to=, checked and only if
  // the person may open it), else their home desk: decided here, from the address, so no second navigation races it
  const signedInFrom = <Navigate to={afterSignIn(location.search, permissions, { open: mayOpen, home: homeEntry })} replace />;

  let page;
  if (status === 'checking') page = <Checking />;
  else if (status === 'signed-out')
    page = (
      <Routes>
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/set-password" element={<SetPasswordPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        {/* The guides read without a session too (support-service contract section 8): the public routes, in their own frame */}
        <Route element={<Suspense fallback={<OpeningGuides />}><PublicGuidesLayout /></Suspense>}>
          <Route path="/blogs" element={<Guides />} />
          <Route path="/blogs/:slug" element={<GuideReader />} />
        </Route>
        {/* Any other page: sign in, carrying it (auth/returnTo.ts), except after a deliberate sign-out */}
        <Route path="*" element={<Navigate to={signInRedirect(location, endReason)} replace />} />
      </Routes>
    );
  else if (!activeCompany) page = <ChooseBookPage />;
  else
    page = (
      <Routes>
        <Route element={<AppShell />}>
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
          <Route path="/sign-in" element={signedInFrom} />
          <Route path="/set-password" element={signedInFrom} />
        </Route>
        {/* Every other path is a desk: it opens in its own layout, loaded the first time (plan section 9). Unknown paths
            go back to the overview from there. */}
        <Route
          path="*"
          element={
            <Suspense fallback={<OpeningDesk />}>
              <Desks />
            </Suspense>
          }
        />
      </Routes>
    );

  return (
    <>
      {page}
      <Toaster />
      <DialogHost />
      {/* The app's one leave-without-saving blocker: each screen's useUnsavedGuard only says it has unsaved typing (14 Dec 2026) */}
      <UnsavedGuardHost />
    </>
  );
}

// The desks load only when a desk opens, so sign-in and the main screens stay small
const Desks = lazy(() => import('./Desks'));
// The main screens beyond the home overview load the first time they open (AppShell's ScreenBoundary shows a skeleton)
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
// Web 0.1.0: the guides (signed in inside AppShell; signed out in their own public frame)
const Guides = lazy(() => import('../modules/help/Guides'));
const GuideReader = lazy(() => import('../modules/help/GuideReader'));
const PublicGuidesLayout = lazy(() => import('../modules/help/PublicGuidesLayout'));

function OpeningGuides() {
  return (
    <p className="mt-24 flex items-center justify-center gap-2 text-sm text-slate-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" /> Opening the blog
    </p>
  );
}

function OpeningDesk() {
  return (
    <p className="mt-24 flex items-center justify-center gap-2 text-sm text-slate-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" /> Opening the desk
    </p>
  );
}

/** `/admin`: the staff screen for a staff manager, else the roles. */
function AdminIndex() {
  const held = useSession((s) => s.permissions);
  if (allows(held, ACCESS.staffScreen)) return <Navigate to="/admin/staff" replace />;
  if (allows(held, ACCESS.rolesScreen)) return <Navigate to="/admin/roles" replace />;
  return <Navigate to="/" replace />;
}

/** The session is being checked. If the server cannot be reached, say so and keep trying: the person is not signed out. */
function Checking() {
  const unreachable = useSession((s) => s.unreachable);
  const start = useSession((s) => s.start);
  useEffect(() => {
    if (!unreachable) return;
    const t = setInterval(() => void start(), 10_000);
    return () => clearInterval(t);
  }, [unreachable, start]);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      {unreachable ? (
        <div className="card w-full max-w-sm p-6 text-center" role="alert">
          <WifiOff className="mx-auto h-6 w-6 text-slate-400" />
          <p className="mt-3 font-semibold text-slate-900">Can't reach the server</p>
          <p className="mt-1 text-sm text-slate-600">Check the connection. This page tries again every 10 seconds; you stay signed in.</p>
          <Button variant="secondary" className="mt-4" onClick={() => void start()} offline="ok">
            Try now
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-sm text-slate-500" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking your sign-in
        </div>
      )}
    </main>
  );
}
