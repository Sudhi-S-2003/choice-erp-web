// Real mode: what shows follows the session. While it is being checked, the shape of the page and never the sign-in screen;
// signed out, the sign-in screens; signed in with two books and none chosen, the choice; then the app.
import { Loader2, WifiOff } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ACCESS } from '../auth/access';
import { allows } from '../auth/can';
import { homeFor } from '../auth/desks';
import { useSession } from '../auth/session';
import { Button, DialogHost, Toaster } from '../components/ui';
import { AccountPage } from '../modules/account/AccountPage';
import { RoleEditorPage } from '../modules/admin/RoleEditorPage';
import { RolesPage } from '../modules/admin/RolesPage';
import { StaffDetailPage } from '../modules/admin/StaffDetailPage';
import { StaffListPage } from '../modules/admin/StaffListPage';
import { ForgotPasswordPage } from '../modules/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../modules/auth/ResetPasswordPage';
import { SetPasswordPage } from '../modules/auth/SetPasswordPage';
import { SignInPage } from '../modules/auth/SignInPage';
import { ShortcutsPage } from '../modules/help/ShortcutsPage';
import { AppShell } from './AppShell';
import { ChooseBookPage } from './ChooseBookPage';
import { RealHome } from './RealHome';
import { RequirePermission } from './RequirePermission';

export function RealApp() {
  const status = useSession((s) => s.status);
  const activeCompany = useSession((s) => s.activeCompany);
  const permissions = useSession((s) => s.permissions);
  const location = useLocation();

  let page;
  if (status === 'checking') page = <Checking />;
  else if (status === 'signed-out')
    page = (
      <Routes>
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/set-password" element={<SetPasswordPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<Navigate to="/sign-in" replace state={{ from: `${location.pathname}${location.search}` }} />} />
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
          <Route path="/account" element={<AccountPage />} />
          <Route path="/help/shortcuts" element={<ShortcutsPage />} />
          <Route path="/sign-in" element={<Navigate to={homeFor(permissions)} replace />} />
        </Route>
        {/* Every other path is a desk: it opens in its own layout, loaded the first time (plan section 9). Unknown paths
            go back to the overview from there. */}
        <Route
          path="*"
          element={
            <Suspense fallback={<OpeningDesk />}>
              <DeskFrame />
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
    </>
  );
}

// The desks and their practice data load only when a desk opens, so sign-in and the staff screens stay small
const DeskFrame = lazy(() => import('./DeskFrame'));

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
