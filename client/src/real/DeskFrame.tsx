// The seven desks inside the real app, on practice data until each moves onto the real API (plan section 9). Loaded the
// first time a desk opens, so sign-in and the staff screens stay small.
//
// - The practice books follow the real book: choosing CTL or FS opens that book's practice data.
// - The signed-in person drives the desks: the demo's people have the same ids as the real staff, and the permissions are
//   the real session's (store/session.ts `real`), so each desk and item shows by what the person may do.
// - The desk layouts are untouched. In the demo they sit under its 48 px persona bar; here a real top bar of the same
//   height takes its place, with the way back to the main screens, the desk switcher, the "Practice data" mark, the book,
//   the acting role and the account menu.
// - The desks get their own query cache, set as the demo's (the phone desks work offline), apart from the real screens'.
import '../store/outbox';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChevronDown, FlaskConical, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useSession as useRealSession } from '../auth/session';
import { BrandMark } from '../components/BrandMark';
import { Menu } from '../components/Menu';
import { OfflineBanner } from '../components/Offline';
import { deskRoutes, useScrollReset } from '../desks/deskRoutes';
import { useLiveData } from '../hooks/useApi';
import { useTallyWorker } from '../hooks/useTallyWorker';
import { startEmailDispatcher } from '../services/email';
import { useBook } from '../store/book';
import { useSession as useDemoSession } from '../store/session';
import type { CompanyCode, UserRole } from '../types';
import { deskOf, practiceDesksFor } from './practiceDesks';
import { TopBarControls, useShellCommands } from './shell';

const STANDARD_ROLES: readonly UserRole[] = ['BILLING', 'INVENTORY', 'DRIVER', 'ADMIN', 'MANAGEMENT', 'SECURITY', 'PURCHASE'];

// The demo's own settings: the practice data is in this browser, so queries run with or without a connection
const practiceClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});

let emailStarted = false;

export default function DeskFrame() {
  const me = useRealSession((s) => s.me);
  const permissions = useRealSession((s) => s.permissions);
  const activeCompany = useRealSession((s) => s.activeCompany) as CompanyCode | null;
  const [ready, setReady] = useState<CompanyCode | null>(null);
  const [failed, setFailed] = useState(false);

  // The practice book of the real book in use
  useEffect(() => {
    if (!activeCompany) return;
    let live = true;
    setFailed(false);
    void useBook
      .getState()
      .open(activeCompany, 'demo')
      .then((ok) => {
        if (!live) return;
        if (ok) setReady(activeCompany);
        else setFailed(true);
      });
    if (!emailStarted) {
      emailStarted = true;
      startEmailDispatcher(); // the practice e-mail outbox, as in the demo
    }
    return () => {
      live = false;
    };
  }, [activeCompany]);

  // The signed-in person behind the desks: their id, name and real permissions, and a standard role for the screens that
  // still label by it (the acting role when it is one of the seven, else the first of theirs that is)
  useEffect(() => {
    if (!me) return;
    const held = me.roles.map((r) => r.code).filter((c): c is UserRole => (STANDARD_ROLES as readonly string[]).includes(c));
    const role: UserRole = (STANDARD_ROLES as readonly string[]).includes(me.actingRole) ? (me.actingRole as UserRole) : (held[0] ?? 'BILLING');
    useDemoSession.setState({ real: { id: me.id, username: me.username, fullName: me.fullName, permissions }, userId: me.id, role });
    return () => useDemoSession.setState({ real: null });
  }, [me, permissions]);

  return (
    <QueryClientProvider client={practiceClient}>
      <Desks ready={ready !== null && ready === activeCompany} failed={failed} company={activeCompany} />
    </QueryClientProvider>
  );
}

function Desks({ ready, failed, company }: { ready: boolean; failed: boolean; company: CompanyCode | null }) {
  useLiveData();
  useScrollReset();
  useTallyWorker(ready);
  const shell = useShellCommands();
  return (
    <div className="min-h-screen">
      <DeskTopBar shell={shell} />
      <OfflineBanner />
      {failed ? (
        <p className="mx-auto mt-20 max-w-md px-4 text-center text-sm text-slate-600" role="alert">
          The practice data could not be opened in this browser. Reload the page to try again.
        </p>
      ) : !ready ? (
        <p className="mt-20 flex items-center justify-center gap-2 text-sm text-slate-500" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening the practice data
        </p>
      ) : (
        // Each book remounts the screens, so nothing of one company lingers in another (as in the demo)
        <Routes key={company ?? 'none'}>
          {deskRoutes({ realStaff: true })}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
      {shell.dialogs}
    </div>
  );
}

/** The desks' top bar: 48 px, where the demo's persona bar was, so every desk layout sits exactly as before. */
function DeskTopBar({ shell }: { shell: ReturnType<typeof useShellCommands> }) {
  const permissions = useRealSession((s) => s.permissions);
  const desks = useMemo(() => practiceDesksFor(permissions), [permissions]);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const current = deskOf(pathname);

  return (
    <div className="sticky top-0 z-40 border-b border-slate-200 bg-white no-print">
      <div className="flex h-12 items-center gap-2 px-3">
        <Link to="/" className="flex shrink-0 items-center gap-2 rounded-lg pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" title="Main screens">
          <BrandMark />
          <span className="hidden font-display text-sm font-bold text-slate-900 sm:inline">Choice ERP</span>
        </Link>
        <Menu
          align="start"
          ariaLabel="Switch desk"
          label={
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-slate-800">
              {current?.label ?? 'Desks'}
              <ChevronDown className="h-4 w-4 text-slate-400" />
            </span>
          }
          buttonClassName="inline-flex h-8 items-center rounded-lg px-2 hover:bg-slate-100"
          items={[
            { key: 'h', kind: 'heading', label: 'Desks' },
            ...desks.map((d) => ({ key: d.key, label: d.label, text: d.label, hint: d.key === current?.key ? 'Open now' : undefined, onSelect: () => navigate(d.entry) })),
            { key: 'sep', kind: 'separator', label: '' },
            { key: 'main', label: 'Main screens', text: 'Main screens', hint: 'Overview, staff, roles, your account', onSelect: () => navigate('/') },
          ]}
        />
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"
          title="This desk works on practice data kept in this browser. It is connected to the company's books desk by desk in Phase 2."
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only sm:not-sr-only">Practice data</span>
        </span>
        <div className="ml-auto">
          <TopBarControls shell={shell} compact />
        </div>
      </div>
    </div>
  );
}
