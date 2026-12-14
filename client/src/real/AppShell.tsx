// The real app's main frame: the sidebar of the screens and desks the person may open, the top bar (book, acting role,
// account menu), and the global keys (real/shell.tsx). Every list is filtered by permission; no role name is tested.
// A desk opens in its own layout (real/Desks.tsx), outside this frame.
import { Menu as MenuIcon } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useSession } from '../auth/session';
import { useAppBar } from '../lib/appTop';
import { useScrollMemory } from '../lib/scrollMemory';
import { focusMain, pageTitle } from '../lib/pageTitle';
import { AboutLine } from '../components/AboutLine';
import { BrandMark } from '../components/BrandMark';
import { ScreenBoundary } from '../components/ErrorScreen';
import { Menu } from '../components/Menu';
import { SkipLink } from '../components/SkipLink';
import { useFocusRecovery } from '../components/useFocusRecovery';
import { cx } from '../components/ui';
import { desksFor, type Desk } from '../auth/desks';
import { useDeskEntry } from '../layouts/deskNav';
import { screensFor, type Screen } from './screens';
import { TopBarControls, useShellCommands } from './shell';
import { keyHint } from '../keyboard/keys';

export function AppShell() {
  const me = useSession((s) => s.me);
  const permissions = useSession((s) => s.permissions);
  const navigate = useNavigate();
  const location = useLocation();
  const shell = useShellCommands();
  // A new screen starts at the top, Back returns to where it was (29 Nov 2026: the main screens never reset)
  useScrollMemory();

  const screens = useMemo(() => screensFor(permissions), [permissions]);
  // The browser tab names the main screen open (29 Nov 2026: this frame set none, so a role's page kept "Suppliers" from the
  // page before): the longest route the address starts with. A blog post names itself (readerParts.tsx), so not under /blogs/.
  const screenName = useMemo(() => {
    const p = location.pathname;
    if (p.startsWith('/blogs/')) return undefined;
    return screens.filter((s) => p === s.route || p.startsWith(`${s.route}/`)).sort((a, b) => b.route.length - a.route.length)[0]?.label ?? null;
  }, [screens, location.pathname]);
  useEffect(() => {
    if (screenName !== undefined) document.title = pageTitle(screenName);
  }, [screenName]);
  const desks = useMemo(() => desksFor(permissions), [permissions]);
  const entryOf = useDeskEntry();
  const main = useRef<HTMLElement>(null);
  const appBar = useAppBar();

  useFocusRecovery();
  // A new screen: focus moves to its content, so a keyboard user starts there (not on the link they left)
  const firstPath = useRef(location.pathname);
  // Arrived from a desk (the control pressed left with that frame): focus the content, as for any new screen. Not on a
  // fresh page load or Back/Forward (POP).
  const arrival = useNavigationType();
  useEffect(() => {
    if (arrival !== 'POP' && (!document.activeElement || document.activeElement === document.body)) focusMain(main.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the frame opens
  }, []);
  useEffect(() => {
    if (location.pathname === firstPath.current) return;
    firstPath.current = '';
    focusMain(main.current);
  }, [location.pathname]);

  if (!me) return null;

  const phoneItems = [
    ...screens.map((s) => ({ key: s.key, label: s.label, text: s.label, onSelect: () => navigate(s.route) })),
    ...(desks.length ? [{ key: 'desks-h', kind: 'heading' as const, label: 'Desks' }] : []),
    ...desks.map((d) => ({ key: `desk-${d.key}`, label: d.label, text: d.label, onSelect: () => navigate(entryOf(d), { state: { desk: d.key } }) })),
  ];

  return (
    <div className="min-h-screen lg:flex">
      <SkipLink />
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block no-print">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 px-4">
            <BrandMark />
            <span className="font-display text-sm font-bold text-slate-900">Choice ERP</span>
          </div>
          <Nav screens={screens} desks={desks} />
          <div className="mt-auto px-4 pb-4">
            <p className="text-xs text-slate-400">
              <kbd className="kbd">{keyHint('goTo')}</kbd> Go To · <kbd className="kbd">F1</kbd> keys
            </p>
            {/* The copyright and version, quiet at the sidebar's foot (components/AboutLine.tsx; 13 Dec 2026) */}
            <AboutLine className="mt-2" />
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Pinned at the top: screens keep clear of it (lib/appTop.ts) */}
        <header ref={appBar} className="sticky top-0 z-30 border-b border-slate-200 bg-white no-print">
          <div className="flex h-14 items-center gap-2 px-3 sm:gap-3 sm:px-5">
            <div className="lg:hidden">
              <Menu
                ariaLabel="Screens and desks"
                align="start"
                label={<MenuIcon className="h-5 w-5" />}
                buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:w-12"
                items={phoneItems}
              />
            </div>
            <div className="ml-auto">
              <TopBarControls shell={shell} />
            </div>
          </div>
        </header>

        <main ref={main} id="main" tabIndex={-1} className="mx-auto max-w-[1440px] px-4 py-6 focus:outline-none sm:px-6">
          <ScreenBoundary><Outlet /></ScreenBoundary>
        </main>
      </div>

      {shell.dialogs}
    </div>
  );
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cx(
    'block rounded-lg px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
    isActive ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-700 hover:bg-slate-100',
  );

function Nav({ screens, desks }: { screens: readonly Screen[]; desks: readonly Desk[] }) {
  const entryOf = useDeskEntry();
  const groups = useMemo(() => {
    const order: Screen['group'][] = ['Supervisor', 'You', 'Blog', 'Help'];
    return order.map((g) => ({ group: g, items: screens.filter((s) => s.group === g) })).filter((g) => g.items.length);
  }, [screens]);
  return (
    <nav aria-label="Screens and desks" className="scroll-thin relative flex-1 overflow-y-auto px-2 pt-3">
      {desks.length > 0 && (
        <div className="mb-4">
          <div className="px-3 pb-1 text-label-sm font-semibold uppercase tracking-wider text-slate-400">Desks</div>
          {desks.map((d) => (
            // Each desk opens in its own layout
            <NavLink key={d.key} to={entryOf(d)} className={linkClass} title="Opens in its own layout">
              {d.label}
            </NavLink>
          ))}
        </div>
      )}
      {groups.map(({ group, items }) => (
        <div key={group} className="mb-4">
          <div className="px-3 pb-1 text-label-sm font-semibold uppercase tracking-wider text-slate-400">{group}</div>
          {items.map((s) => (
            <NavLink key={s.key} to={s.route} end={s.route === '/'} className={linkClass}>
              {s.label}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}
