// The app once a person is signed in with a book chosen: the top bar, and under it one tree of routes. Loaded after sign-in, so the
// sign-in screens stay small.
//
// - One frame for every desktop page (layouts/DesktopFrame.tsx): the four desktop desks' pages and the main screens are its children,
//   so the menu is drawn once and moving between desks changes only the page beside it (23 Dec 2026).
// - The phone desks keep a full-screen layout of their own (layouts/Layouts.tsx), under the same top bar.
// - The top bar, 48 px: Home, the desk switcher, the book, the acting role and the account menu.
// - All share the app's query cache (real/boot.tsx), so signing out or switching the book clears it for every page.
// - Choosing the other book, or another godown, starts the frame and its pages again, so nothing of one lingers in the other.
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { Link, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { DESKS, desksFor } from '../auth/desks';
import { useShownDesk } from '../lib/currentDesk';
import { focusMain } from '../lib/pageTitle';
import { useDeskEntry } from '../layouts/deskNav';
import { useScrollMemory } from '../lib/scrollMemory';
import { useSession } from '../auth/session';
import { BrandMark } from '../components/BrandMark';
import { ScreenBoundary } from '../components/ErrorScreen';
import { focusMainWhenReady } from '../components/focusMain';
import { PageLoadingIndicator } from '../components/LoadingStates';
import { Menu } from '../components/Menu';
import { OfflineBanner } from '../components/Offline';
import { SkipLink } from '../components/SkipLink';
import { useFocusRecovery } from '../components/useFocusRecovery';
import { invalidateLive } from '../hooks/liveCache';
import { FrameReads } from '../hooks/readScope';
import { useAppBar } from '../lib/appTop';
import { OUTBOX_WRITE_SCOPES, setLiveWriteListener } from '../store/outbox';
import { TopBarControls, useShellCommands } from './shell';
import { workspaceRoutes } from './workspaceRoutes';

export default function Workspace() {
  const company = useSession((s) => s.activeCompany);
  const godown = useSession((s) => s.activeGodown);
  const qc = useQueryClient();
  const shell = useShellCommands();
  // A new screen starts at the top, Back returns to where it was
  useScrollMemory();

  // A change from the phone desks' outbox (now, or replayed after a reconnect) refreshes the live answers it touched (0.2.0 step
  // 5-20a: each call's scopes, store/outbox.ts OUTBOX_WRITE_SCOPES), never every one
  useEffect(() => {
    setLiveWriteListener((op) => void invalidateLive(qc, ...OUTBOX_WRITE_SCOPES[op]));
    return () => setLiveWriteListener(() => undefined);
  }, [qc]);

  useFocusRecovery();
  // A new screen: if focus was left on the menu (or nowhere), it moves to the screen's content, so a keyboard user starts
  // there; a field the screen focused itself keeps it
  const { pathname } = useLocation();
  const firstPath = useRef(pathname);
  // Arrived here from the sign-in page: the control pressed left with it, so focus sits on <body>. Not on a fresh page load or
  // Back/Forward (POP), where the page starts at the top as usual.
  const arrival = useNavigationType();
  useEffect(() => {
    if (arrival === 'POP' || (document.activeElement && document.activeElement !== document.body)) return;
    const main = document.getElementById('main');
    if (main) focusMain(main);
    else focusMainWhenReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the workspace opens
  }, []);
  useEffect(() => {
    if (pathname === firstPath.current) return;
    firstPath.current = '';
    const main = document.getElementById('main');
    if (main && !main.contains(document.activeElement) && !document.querySelector('dialog[open]')) focusMain(main);
  }, [pathname]);

  return (
    <div className="min-h-screen">
      <SkipLink />
      {/* A thin line along the top while data on screen reads again (after a write, a page turn, a refresh) */}
      <PageLoadingIndicator />
      <TopBar shell={shell} />
      <OfflineBanner />
      {/* A screen that breaks shows the error panel here; the top bar (desks, book, account) keeps working. A layout
          boundary: this wraps the frame too (its menu), so no fade or scroll keeping here; the boundary around each page does
          that (layouts/Layouts.tsx). */}
      <ScreenBoundary area="layout">
        {/* The frame's own reads (the menu's counts) are the frame's; each page inside is a page again (layouts/Layouts.tsx) */}
        <FrameReads>
          <Routes key={`${company}:${godown}`}>
            {workspaceRoutes()}
          </Routes>
        </FrameReads>
      </ScreenBoundary>
      {shell.dialogs}
    </div>
  );
}

/** The top bar, 48 px on every page: the menu and the pages sit below it. */
function TopBar({ shell }: { shell: ReturnType<typeof useShellCommands> }) {
  const permissions = useSession((s) => s.permissions);
  const desks = useMemo(() => desksFor(permissions), [permissions]);
  const entryOf = useDeskEntry();
  const navigate = useNavigate();
  // The desk of the open page's item in the menu (lib/currentDesk.ts)
  const shownKey = useShownDesk();
  const current = DESKS.find((d) => d.key === shownKey);
  // Pinned at the top of every page: screens keep clear of it (lib/appTop.ts)
  const appBar = useAppBar();

  return (
    <div ref={appBar} className="sticky top-0 z-40 border-b border-slate-200 bg-white no-print">
      {/* At 320 px the bell, the book and the account (48 px each on touch) keep their size; the desk name gives way: it
          shortens to fit whatever room is left, and below 360 px the logo goes (Home is in the desk menu) */}
      <div className="flex h-12 items-center gap-1 px-2 min-[400px]:gap-2 min-[400px]:px-3">
        <Link to="/" aria-label="Choice ERP: Home" className="hidden shrink-0 items-center gap-2 rounded-lg pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 min-[360px]:flex [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:min-w-[48px] [@media(pointer:coarse)]:justify-center">
          <BrandMark />
          <span className="hidden font-display text-sm font-bold text-slate-900 sm:inline">Choice ERP</span>
        </Link>
        <Menu
          align="start"
          ariaLabel="Switch desk"
          label={
            <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-slate-800">
              <span className="min-w-0 truncate sm:hidden">{current?.short ?? 'Desks'}</span>
              <span className="hidden min-w-0 truncate sm:inline">{current?.label ?? 'Desks'}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </span>
          }
          buttonClassName="inline-flex h-8 min-w-0 items-center rounded-lg px-1 hover:bg-slate-100 min-[400px]:px-2 [@media(pointer:coarse)]:h-12"
          items={[
            { key: 'h', kind: 'heading', label: 'Desks' },
            ...desks.map((d) => ({ key: d.key, label: d.label, text: d.label, hint: d.key === current?.key ? 'Open now' : undefined, onSelect: () => navigate(entryOf(d)) })),
            { key: 'sep', kind: 'separator', label: '' },
            { key: 'home', label: 'Home', text: 'Home', hint: 'You, your book and your desks', onSelect: () => navigate('/') },
          ]}
        />
        <div className="ml-auto shrink-0">
          <TopBarControls shell={shell} />
        </div>
      </div>
    </div>
  );
}
