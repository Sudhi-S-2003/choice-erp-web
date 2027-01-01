// What shows follows the session. While it is being checked, the shape of the page and never the sign-in screen;
// signed out, the sign-in screens; signed in with two books (or a godown person with several godowns) and none chosen, the choice; then the app. A page opened
// without a session comes back after signing in: /sign-in?redirect-to=… (auth/returnTo.ts).
import { Loader2, WifiOff } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { afterSignIn, signInRedirect } from '../auth/returnTo';
import { homeEntry } from '../layouts/deskNav';
import { mayOpen } from './screens';
import { PICKS } from '../auth/godown';
import { useSession } from '../auth/session';
import { Button, DialogHost, Toaster } from '../components/ui';
import { UnsavedGuardHost } from '../hooks/useUnsavedGuard';
import { ForgotPasswordPage } from '../modules/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../modules/auth/ResetPasswordPage';
import { SetPasswordPage } from '../modules/auth/SetPasswordPage';
import { SignInPage } from '../modules/auth/SignInPage';
import { ChooseBookPage } from './ChooseBookPage';
import { ChooseGodownPage } from './ChooseGodownPage';

export function RealApp() {
  const status = useSession((s) => s.status);
  const activeCompany = useSession((s) => s.activeCompany);
  const permissions = useSession((s) => s.permissions);
  // A godown person's every page works in a godown, so they say which first; the office is asked on the Godown desk alone
  const asksGodown = useSession((s) => !s.activeGodown && s.permissions.has(PICKS) && !!s.activeCompany && !!s.me?.godowns[s.activeCompany]?.length);
  const endReason = useSession((s) => s.endReason);
  const location = useLocation();
  // Once signed in, the sign-in and password pages give way to the page asked for (?redirect-to=, checked and only if
  // the person may open it), else their home desk: decided here, from the address, so no second navigation races it
  const signedInFrom = <Navigate to={afterSignIn(location.search, permissions, { open: mayOpen, home: homeEntry })} replace />;

  let page;
  // The public document check (0.3.0 part D) is the same page for everybody, signed in or not, and waits for no session
  if (/^\/document-checker(\/|$)/.test(location.pathname))
    page = (
      <Suspense fallback={<OpeningCheck />}>
        <Routes>
          <Route path="/document-checker/:code?" element={<DocumentCheckPage />} />
          <Route path="*" element={<Navigate to="/document-checker" replace />} />
        </Routes>
      </Suspense>
    );
  else if (status === 'checking') page = <Checking />;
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
  else if (asksGodown) page = <ChooseGodownPage />;
  else
    page = (
      <Routes>
        <Route path="/sign-in" element={signedInFrom} />
        <Route path="/set-password" element={signedInFrom} />
        <Route
          path="*"
          element={
            <Suspense fallback={<OpeningApp />}>
              <Workspace />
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

// Every page after sign-in, in its frame: loaded once signed in, so the sign-in screens stay small
const Workspace = lazy(() => import('./Workspace'));
// Web 0.1.0: the guides without a session, in their own public frame (signed in they are main screens, ./mainRoutes.tsx)
const Guides = lazy(() => import('../modules/help/Guides'));
const GuideReader = lazy(() => import('../modules/help/GuideReader'));
const PublicGuidesLayout = lazy(() => import('../modules/help/PublicGuidesLayout'));
const DocumentCheckPage = lazy(() => import('../modules/check/DocumentCheckPage'));

function OpeningCheck() {
  return (
    <p className="mt-24 flex items-center justify-center gap-2 text-sm text-slate-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" /> Opening the document check
    </p>
  );
}

function OpeningGuides() {
  return (
    <p className="mt-24 flex items-center justify-center gap-2 text-sm text-slate-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" /> Opening the blog
    </p>
  );
}

function OpeningApp() {
  return (
    <p className="mt-24 flex items-center justify-center gap-2 text-sm text-slate-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" /> Opening Choice ERP
    </p>
  );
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
