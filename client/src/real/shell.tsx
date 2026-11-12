// What the main layout (AppShell) and the desks' top bar (DeskFrame) share: the global keys of the plan's section 5, Go To,
// the book and acting-role switches, sign-out, and the controls at the right of the top bar. One implementation, so a key or
// a menu works the same on every screen.
import { ChevronDown, KeyRound, LogOut, UserRound } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { allows } from '../auth/can';
import { homeFor } from '../auth/desks';
import { useSession } from '../auth/session';
import { Menu, type MenuItem } from '../components/Menu';
import { Avatar, cx } from '../components/ui';
import { okToDiscardChanges } from '../hooks/useUnsavedGuard';
import { activeKeysSnapshot, type Binding } from '../keyboard/engine';
import { KEYS, type KeyId } from '../keyboard/keys';
import { useKeys } from '../keyboard/useKeys';
import { toast } from '../store/toast';
import { companyName } from './companies';
import { HelpOverlay } from './HelpOverlay';
import { PickerDialog, type PickItem } from './PickerDialog';
import { allowedDesk, deskOf, practiceDesksFor, VOUCHER_SCREENS } from './practiceDesks';
import { screenOf, screensFor } from './screens';

const VOUCHER_KEYS = (Object.keys(KEYS) as KeyId[]).filter((id) => KEYS[id].group === 'Vouchers' && id !== 'allVouchers');

export interface ShellCommands {
  openPicker: (kind: 'goTo' | 'switchTo' | 'book') => void;
  switchRole: (code: string, name: string) => Promise<void>;
  signOutSafely: () => Promise<void>;
  /** Go To, the book list and the key help: render once, anywhere in the frame. */
  dialogs: ReactNode;
}

export function useShellCommands(): ShellCommands {
  const me = useSession((s) => s.me);
  const permissions = useSession((s) => s.permissions);
  const activeCompany = useSession((s) => s.activeCompany);
  const setCompany = useSession((s) => s.setCompany);
  const setActingRole = useSession((s) => s.setActingRole);
  const signOut = useSession((s) => s.signOut);
  const navigate = useNavigate();

  const screens = useMemo(() => screensFor(permissions), [permissions]);
  const desks = useMemo(() => practiceDesksFor(permissions), [permissions]);
  const [picker, setPicker] = useState<null | 'goTo' | 'switchTo' | 'book'>(null);
  const [helpIds, setHelpIds] = useState<readonly KeyId[] | null>(null);

  const switchBook = useCallback(
    async (code: string) => {
      if (code === activeCompany || !(await okToDiscardChanges())) return;
      setCompany(code);
      toast.info(`Now working in ${companyName(code)} (${code}).`, { key: 'book' });
    },
    [activeCompany, setCompany],
  );

  const switchRole = useCallback(
    async (code: string, name: string) => {
      if (!(await okToDiscardChanges())) return;
      try {
        await setActingRole(code);
      } catch (e) {
        toast.error(e);
        return;
      }
      // Stay where you are if the new role may see it; otherwise the home screen
      const held = useSession.getState().permissions;
      const path = window.location.pathname;
      const screen = screenOf(path);
      const desk = deskOf(path);
      const stays = desk ? allows(held, desk.rule) : !screen?.anyOf || allows(held, screen.anyOf);
      if (!stays) navigate(homeFor(held), { replace: true });
      toast.success(`Acting as ${name}.`, { key: 'role' });
    },
    [setActingRole, navigate],
  );

  const signOutSafely = useCallback(async () => {
    if (await okToDiscardChanges()) await signOut();
  }, [signOut]);

  const bindings = useMemo<Binding[]>(() => {
    // A voucher key opens its screen (the desk's practice screen until the desk is on the real API) for a person both
    // the key's own rule and the desk's gate let through
    const voucher = (id: KeyId): Binding => ({
      id,
      run: () => {
        const def = KEYS[id];
        const what = 'phase2' in def ? def.phase2 : def.does;
        const keyAllows = 'needs' in def ? allows(permissions, def.needs) : true;
        const target = VOUCHER_SCREENS[id];
        if (keyAllows && target && allowedDesk(permissions, target.desk)) navigate(target.route);
        else toast.info(`You don't have access to ${what.toLowerCase()}.`, { key: 'voucher' });
      },
    });
    return [
      { id: 'goTo', run: () => setPicker('goTo') },
      { id: 'switchTo', run: () => setPicker('switchTo') },
      { id: 'allVouchers', run: () => setPicker('goTo') },
      {
        id: 'switchBook',
        run: () => {
          if ((me?.companies.length ?? 0) > 1) setPicker('book');
          else toast.info(`You work in one book: ${activeCompany ? companyName(activeCompany) : ''}.`, { key: 'book' });
        },
      },
      { id: 'help', run: () => setHelpIds(activeKeysSnapshot().map((k) => k.id)) },
      {
        id: 'back',
        run: () => {
          const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
          if (idx <= 0) return false;
          navigate(-1);
        },
      },
      { id: 'closeScreen', run: () => navigate(homeFor(permissions)) },
      ...VOUCHER_KEYS.map(voucher),
    ];
  }, [me, activeCompany, permissions, navigate]);
  useKeys('Everywhere', bindings);

  const pickItems = useMemo<PickItem[]>(() => {
    if (picker === 'book') return (me?.companies ?? []).map((code) => ({ key: code, label: companyName(code), hint: code, current: code === activeCompany, onSelect: () => void switchBook(code) }));
    const replace = picker === 'switchTo';
    const items: PickItem[] = screens.map((s) => ({ key: s.key, label: s.label, group: s.group, keywords: s.keywords, onSelect: () => navigate(s.route, { replace }) }));
    for (const d of desks) items.push({ key: `desk-${d.key}`, label: d.label, group: 'Desk', keywords: 'desk practice', onSelect: () => navigate(d.entry, { replace }) });
    if ((me?.companies.length ?? 0) > 1) items.push({ key: 'cmd-book', label: 'Switch book', group: 'Command', keywords: 'company ctl fs f3', onSelect: () => setPicker('book') });
    for (const r of me?.roles ?? []) {
      if (r.code !== me?.actingRole) items.push({ key: `cmd-role-${r.code}`, label: `Act as ${r.name}`, group: 'Command', keywords: 'role switch acting', onSelect: () => void switchRole(r.code, r.name) });
    }
    items.push({ key: 'cmd-out', label: 'Sign out', group: 'Command', keywords: 'log out logout exit', onSelect: () => void signOutSafely() });
    return items;
  }, [picker, me, activeCompany, screens, desks, navigate, switchBook, switchRole, signOutSafely]);

  const closePicker = useCallback(() => setPicker(null), []);
  const closeHelp = useCallback(() => setHelpIds(null), []);

  const dialogs = (
    <>
      <PickerDialog
        key={picker ?? 'closed'} // "Switch book" chosen in Go To opens a fresh list, not the old search
        open={picker !== null}
        title={picker === 'book' ? 'Switch book' : picker === 'switchTo' ? 'Switch To' : 'Go To'}
        placeholder={picker === 'book' ? 'Type the book' : 'Type a screen, a desk or a command'}
        items={pickItems}
        onClose={closePicker}
        footnote={picker === 'book' ? undefined : 'Enter opens it. Esc closes.'}
      />
      <HelpOverlay open={helpIds !== null} ids={helpIds ?? []} onClose={closeHelp} />
    </>
  );

  return { openPicker: setPicker, switchRole, signOutSafely, dialogs };
}

/** The right of the top bar: the book (F3), the acting role, the account menu. `compact` for the desks' 48 px bar. */
export function TopBarControls({ shell, compact = false }: { shell: ShellCommands; compact?: boolean }) {
  const me = useSession((s) => s.me);
  const activeCompany = useSession((s) => s.activeCompany);
  const navigate = useNavigate();
  if (!me) return null;
  const acting = me.roles.find((r) => r.code === me.actingRole);
  const h = compact ? 'h-8' : 'h-9';

  const roleItems: MenuItem[] = me.roles.map((r) => ({
    key: r.code,
    label: r.name,
    text: r.name,
    hint: r.code === me.actingRole ? 'In use' : undefined,
    disabled: r.code === me.actingRole,
    onSelect: () => void shell.switchRole(r.code, r.name),
  }));

  const profileItems: MenuItem[] = [
    { key: 'who', kind: 'heading', label: `${me.fullName} · ${me.username}` },
    { key: 'account', label: 'My account', text: 'My account', hint: 'Password and signed-in devices', icon: <UserRound className="h-4 w-4" />, onSelect: () => navigate('/account') },
    { key: 'keys', label: 'Keyboard shortcuts', text: 'Keyboard shortcuts', hint: 'F1 shows the keys for this screen', icon: <KeyRound className="h-4 w-4" />, onSelect: () => navigate('/help/shortcuts') },
    { key: 'sep', kind: 'separator', label: '' },
    { key: 'out', label: 'Sign out', text: 'Sign out', icon: <LogOut className="h-4 w-4" />, onSelect: () => void shell.signOutSafely() },
  ];

  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <button
        type="button"
        onClick={() => (me.companies.length > 1 ? shell.openPicker('book') : undefined)}
        disabled={me.companies.length < 2}
        title={me.companies.length > 1 ? 'Switch book (F3)' : undefined}
        className={cx(
          'inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-default disabled:hover:bg-slate-100',
          h,
        )}
      >
        <span className="font-mono text-xs">{activeCompany}</span>
        <span className={cx('hidden whitespace-nowrap font-normal text-slate-600', compact ? 'xl:inline' : 'md:inline')}>{activeCompany ? companyName(activeCompany) : ''}</span>
        {me.companies.length > 1 && <kbd className="kbd hidden sm:inline">F3</kbd>}
      </button>
      {me.roles.length > 1 ? (
        <Menu
          label={
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className={cx('hidden text-slate-500', compact ? 'xl:inline' : 'sm:inline')}>Acting as</span>
              <span className={cx('truncate', compact && 'max-w-[9rem] lg:max-w-none')}>{acting?.name ?? me.actingRole}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </span>
          }
          buttonClassName={cx('inline-flex items-center rounded-xl px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100', h)}
          items={[{ key: 'h', kind: 'heading', label: 'Act as' }, ...roleItems]}
        />
      ) : (
        <span className="hidden px-2 text-sm text-slate-500 sm:inline">{acting?.name ?? me.actingRole}</span>
      )}
      <Menu
        ariaLabel={`${me.fullName}: account menu`}
        label={
          <span className="inline-flex items-center gap-2">
            <Avatar name={me.fullName} className={compact ? 'h-7 w-7' : 'h-8 w-8'} />
            <span className={cx('hidden max-w-[10rem] truncate whitespace-nowrap text-sm font-medium text-slate-900', compact ? 'xl:inline' : 'md:inline')}>{me.fullName}</span>
            <ChevronDown className="hidden h-4 w-4 text-slate-400 md:inline" />
          </span>
        }
        buttonClassName={cx('inline-flex items-center rounded-xl px-1.5 hover:bg-slate-100', compact ? 'h-9' : 'h-10')}
        items={profileItems}
      />
    </div>
  );
}
