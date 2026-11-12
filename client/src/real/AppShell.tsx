// The real app's main frame: the sidebar of the screens and desks the person may open, the top bar (book, acting role,
// account menu), and the global keys (real/shell.tsx). Every list is filtered by permission; no role name is tested.
// A desk opens in its own layout (real/DeskFrame.tsx), outside this frame.
import { Menu as MenuIcon } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '../auth/session';
import { BrandMark } from '../components/BrandMark';
import { Menu } from '../components/Menu';
import { cx } from '../components/ui';
import { practiceDesksFor, type PracticeDesk } from './practiceDesks';
import { screensFor, type Screen } from './screens';
import { TopBarControls, useShellCommands } from './shell';

export function AppShell() {
  const me = useSession((s) => s.me);
  const permissions = useSession((s) => s.permissions);
  const navigate = useNavigate();
  const location = useLocation();
  const shell = useShellCommands();

  const screens = useMemo(() => screensFor(permissions), [permissions]);
  const desks = useMemo(() => practiceDesksFor(permissions), [permissions]);
  const main = useRef<HTMLElement>(null);

  // A new screen: focus moves to its content, so a keyboard user starts there (not on the link they left)
  const firstPath = useRef(location.pathname);
  useEffect(() => {
    if (location.pathname === firstPath.current) return;
    firstPath.current = '';
    main.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  if (!me) return null;

  const phoneItems = [
    ...screens.map((s) => ({ key: s.key, label: s.label, text: s.label, onSelect: () => navigate(s.route) })),
    ...(desks.length ? [{ key: 'desks-h', kind: 'heading' as const, label: 'Desks' }] : []),
    ...desks.map((d) => ({ key: `desk-${d.key}`, label: d.label, text: d.label, hint: 'Practice data', onSelect: () => navigate(d.entry) })),
  ];

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-14 items-center gap-2 px-4">
            <BrandMark />
            <span className="font-display text-sm font-bold text-slate-900">Choice ERP</span>
          </div>
          <Nav screens={screens} desks={desks} />
          <p className="mt-auto px-4 pb-4 text-xs text-slate-400">
            <kbd className="kbd">Alt+G</kbd> Go To · <kbd className="kbd">F1</kbd> keys
          </p>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95">
          <div className="flex h-14 items-center gap-2 px-3 sm:gap-3 sm:px-5">
            <div className="lg:hidden">
              <Menu
                ariaLabel="Screens and desks"
                align="start"
                label={<MenuIcon className="h-5 w-5" />}
                buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
                items={phoneItems}
              />
            </div>
            <div className="ml-auto">
              <TopBarControls shell={shell} />
            </div>
          </div>
        </header>

        <main ref={main} id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-6 focus:outline-none sm:px-6">
          <Outlet />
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

function Nav({ screens, desks }: { screens: readonly Screen[]; desks: readonly PracticeDesk[] }) {
  const groups = useMemo(() => {
    const order: Screen['group'][] = ['Supervisor', 'You', 'Help'];
    return order.map((g) => ({ group: g, items: screens.filter((s) => s.group === g) })).filter((g) => g.items.length);
  }, [screens]);
  return (
    <nav aria-label="Screens and desks" className="flex-1 overflow-y-auto px-2">
      {desks.length > 0 && (
        <div className="mb-4">
          <div className="px-3 pb-1 text-label-sm font-semibold uppercase tracking-wider text-slate-400">Desks</div>
          {desks.map((d) => (
            // Each desk opens in its own layout; until it is on the real API it runs on practice data
            <NavLink key={d.key} to={d.entry} className={linkClass} title="Opens in its own layout. Practice data until this desk is connected to the company's books.">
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
