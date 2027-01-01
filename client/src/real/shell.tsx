// The top bar's commands and controls (real/Workspace.tsx): the global keys of the plan's section 5, Go To, the book and
// acting-role switches, sign-out, and the controls at the right of the bar.
import { BookOpen, ChevronDown, KeyRound, LogOut, UserRound } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { allows, heldByName } from '../auth/can';
import { inGodown } from '../auth/godown';
import { useSession } from '../auth/session';
import { Menu, type MenuItem } from '../components/Menu';
import { NotificationBell } from '../components/NotificationBell';
import { RefreshButton } from '../components/RefreshButton';
import { Tooltip } from '../components/Tooltip';
import { Avatar, cx } from '../components/ui';
import { FrameReads } from '../hooks/readScope';
import { useOpenGodown } from '../hooks/useOpenGodown';
import { useScreenRefresh, type ScreenRefresh } from '../hooks/useScreenRefresh';
import { useSignOut } from '../hooks/useSignOut';
import { okToDiscardChanges } from '../hooks/useUnsavedGuard';
import { activeKeysSnapshot, type Binding } from '../keyboard/engine';
import { KEYS, keyHint, type KeyId } from '../keyboard/keys';
import { useKeys } from '../keyboard/useKeys';
import { toast } from '../store/toast';
import { companyName } from './companies';
import { HelpOverlay } from './HelpOverlay';
import { PickerDialog, type PickItem } from './PickerDialog';
import { allowedDesk, desksFor, VOUCHER_SCREENS } from '../auth/desks';
import { mayOpen } from './screens';
import { homeEntry, useDeskEntry } from '../layouts/deskNav';
import { pickItemsOf, screenCatalogue, searchScreens } from './screenSearch';

const VOUCHER_KEYS = (Object.keys(KEYS) as KeyId[]).filter((id) => KEYS[id].group === 'Vouchers' && id !== 'allVouchers');

export interface ShellCommands {
  openPicker: (kind: PickerKind) => void;
  switchRole: (code: string, name: string) => Promise<void>;
  signOutSafely: () => Promise<void>;
  /** Refresh this screen: the top bar's button, its key, and a command in Go To. */
  screen: ScreenRefresh;
  /** Go To, the book list and the key help: render once, anywhere in the frame. */
  dialogs: ReactNode;
}

type PickerKind = 'goTo' | 'switchTo' | 'book' | 'godown';
const PICKER_TITLE: Record<PickerKind, string> = { goTo: 'Go To', switchTo: 'Switch To', book: 'Switch book', godown: 'Switch godown' };

export function useShellCommands(): ShellCommands {
  const me = useSession((s) => s.me);
  const permissions = useSession((s) => s.permissions);
  const activeCompany = useSession((s) => s.activeCompany);
  const setCompany = useSession((s) => s.setCompany);
  const setActingRole = useSession((s) => s.setActingRole);
  const navigate = useNavigate();
  const screen = useScreenRefresh();
  const { offered: refreshOffered, refresh: refreshNow } = screen;

  const desks = useMemo(() => desksFor(permissions), [permissions]);
  const entryOf = useDeskEntry();
  // Every screen the person may open, from the one catalogue the phone's More screens searches too (./screenSearch.ts): the
  // main screens, every page of the desks' menus ("Cash & stock approvals", "Write-offs") and, once something is typed, their
  // parts (Rules & settings › Godowns, Tally sync › Night check). Each address once.
  const catalogue = useMemo(() => screenCatalogue(permissions), [permissions]);
  const [picker, setPicker] = useState<PickerKind | null>(null);
  const picksPlace = picker === 'book' || picker === 'godown';
  // Only where the open godown counts (auth/godown.ts): on an office screen its key and its Go To line would do nothing
  const { pathname } = useLocation();
  const godown = useOpenGodown(inGodown(permissions, pathname));
  const switchesGodown = godown.choices.length > 1;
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
      if (!mayOpen(path, held)) navigate(homeEntry(held), { replace: true });
      toast.success(`Acting as ${name}.`, { key: 'role' });
    },
    [setActingRole, navigate],
  );

  const signOutSafely = useSignOut();

  const bindings = useMemo<Binding[]>(() => {
    // A voucher key opens its screen for a person both the key's own rule and the desk's gate let through
    const voucher = (id: KeyId): Binding => ({
      id,
      run: () => {
        const def = KEYS[id];
        const what = 'noun' in def ? def.noun : def.does;
        const keyAllows = 'needs' in def ? allows(permissions, def.needs) : true;
        const target = VOUCHER_SCREENS[id];
        if (keyAllows && target && allowedDesk(permissions, target.desk))
          navigate(target.entry && target.entry.byName.some((p) => heldByName(permissions, p)) ? target.entry.route : target.route);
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
      ...(switchesGodown ? [{ id: 'switchGodown' as const, run: () => setPicker('godown') }] : []),
      // Only where the button is, so F1 does not list it on a page that makes a new record
      ...(refreshOffered ? [{ id: 'refresh' as const, run: () => void refreshNow() }] : []),
      { id: 'help', run: () => setHelpIds(activeKeysSnapshot().map((k) => k.id)) },
      {
        id: 'back',
        run: () => {
          const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
          if (idx <= 0) return false;
          navigate(-1);
        },
      },
      { id: 'closeScreen', run: () => navigate(homeEntry(permissions)) },
      ...VOUCHER_KEYS.map(voucher),
    ];
  }, [me, activeCompany, permissions, navigate, refreshOffered, refreshNow, switchesGodown]);
  // At the bottom of the key stack: a screen's own use of a key (F4 submit, Ctrl+K customer) always wins, on a reload too
  useKeys('Everywhere', bindings, true, true);

  const pickItems = useMemo<PickItem[]>(() => {
    if (picker === 'book') return (me?.companies ?? []).map((code) => ({ key: code, label: companyName(code), hint: code, current: code === activeCompany, onSelect: () => void switchBook(code) }));
    if (picker === 'godown') return godown.choices.map((c) => ({ key: c.id, label: c.label, current: c.id === godown.open, onSelect: () => void godown.change(c.id) }));
    const replace = picker === 'switchTo';
    // The main screens first, then the desks, then the desks' pages and (typed) their parts, as before
    const open = (to: string) => navigate(to, { replace });
    const items: PickItem[] = pickItemsOf(catalogue.filter((e) => e.kind === 'screen'), open);
    for (const d of desks) items.push({ key: `desk-${d.key}`, label: d.label, group: 'Desk', keywords: 'desk', onSelect: () => navigate(entryOf(d), { replace }) });
    // Before the desks' pages, so "refresh" and Enter does it (a part of Price lists answers to the word too)
    if (refreshOffered) items.push({ key: 'cmd-refresh', label: 'Refresh this screen', hint: keyHint('refresh'), group: 'Command', keywords: 'reload update read again latest', onSelect: () => void refreshNow() });
    items.push(...pickItemsOf(catalogue.filter((e) => e.kind !== 'screen'), open));
    if ((me?.companies.length ?? 0) > 1) items.push({ key: 'cmd-book', label: 'Switch book', group: 'Command', keywords: 'company ctl fs f3', onSelect: () => setPicker('book') });
    if (switchesGodown) items.push({ key: 'cmd-godown', label: 'Switch godown', hint: keyHint('switchGodown'), group: 'Command', keywords: 'warehouse store location ctrl f3', onSelect: () => setPicker('godown') });
    for (const r of me?.roles ?? []) {
      if (r.code !== me?.actingRole) items.push({ key: `cmd-role-${r.code}`, label: `Act as ${r.name}`, group: 'Command', keywords: 'role switch acting', onSelect: () => void switchRole(r.code, r.name) });
    }
    items.push({ key: 'cmd-out', label: 'Sign out', group: 'Command', keywords: 'log out logout exit', onSelect: () => void signOutSafely() });
    return items;
  }, [picker, me, activeCompany, catalogue, desks, navigate, switchBook, switchRole, signOutSafely, entryOf, refreshOffered, refreshNow, godown, switchesGodown]);

  const closePicker = useCallback(() => setPicker(null), []);
  const closeHelp = useCallback(() => setHelpIds(null), []);

  const dialogs = (
    <>
      <PickerDialog
        key={picker ?? 'closed'} // "Switch book" chosen in Go To opens a fresh list, not the old search
        open={picker !== null}
        title={picker ? PICKER_TITLE[picker] : ''}
        placeholder={picker === 'book' ? 'Type the book' : picker === 'godown' ? 'Type the godown' : 'Type a screen, a desk or a command'}
        items={pickItems}
        onClose={closePicker}
        footnote={picksPlace ? undefined : 'Enter opens it. Esc closes.'}
        search={picksPlace ? undefined : searchScreens}
      />
      <HelpOverlay open={helpIds !== null} ids={helpIds ?? []} onClose={closeHelp} />
    </>
  );

  return { openPicker: setPicker, switchRole, signOutSafely, screen, dialogs };
}

/** The right of the top bar: Refresh, the bell, the book (F3), the acting role, the account menu. */
export function TopBarControls({ shell }: { shell: ShellCommands }) {
  const me = useSession((s) => s.me);
  const activeCompany = useSession((s) => s.activeCompany);
  const navigate = useNavigate();
  if (!me) return null;
  const acting = me.roles.find((r) => r.code === me.actingRole);
  const h = 'h-8';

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
    // On a phone the acting-role switch lives here (the top bar has no room for it)
    ...(me.roles.length > 1 ? [{ key: 'act-h', kind: 'heading' as const, label: `Acting as ${acting?.name ?? me.actingRole}` }, ...roleItems.map((r) => ({ ...r, key: `act-${r.key}` })), { key: 'act-sep', kind: 'separator' as const, label: '' }] : []),
    { key: 'account', label: 'My account', text: 'My account', hint: 'Password and signed-in devices', icon: <UserRound className="h-4 w-4" />, onSelect: () => navigate('/account') },
    { key: 'keys', label: 'Keyboard shortcuts', text: 'Keyboard shortcuts', hint: 'F1 shows the keys for this screen', icon: <KeyRound className="h-4 w-4" />, onSelect: () => navigate('/help/shortcuts') },
    { key: 'guides', label: 'Blog', text: 'Blog', hint: 'Posts from the office: how-tos, news and updates', icon: <BookOpen className="h-4 w-4" />, onSelect: () => navigate('/blogs') },
    { key: 'sep', kind: 'separator', label: '' },
    { key: 'out', label: 'Sign out', text: 'Sign out', icon: <LogOut className="h-4 w-4" />, onSelect: () => void shell.signOutSafely() },
    // The version left this menu on 13 Dec 2026 (owner: a menu holds actions): the copyright and version are the quiet
    // about line in the sidebars' foot and at the foot of My account (components/AboutLine.tsx)
  ];

  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <RefreshButton screen={shell.screen} />
      <FrameReads>
        <NotificationBell />
      </FrameReads>
      <Tooltip content={me.companies.length > 1 ? `Switch book (F3). Now: ${activeCompany ? companyName(activeCompany) : ''}` : activeCompany ? companyName(activeCompany) : null} side="bottom">
        <button
          type="button"
          onClick={() => (me.companies.length > 1 ? shell.openPicker('book') : undefined)}
          aria-disabled={me.companies.length < 2 || undefined}
          aria-label={`Book: ${activeCompany ? companyName(activeCompany) : ''}${me.companies.length > 1 ? '. Switch book (F3)' : ''}`}
          className={cx(
            'group inline-flex items-center justify-center rounded-xl focus-visible:outline-none aria-disabled:cursor-default',
            h,
            // A finger needs 48 px, as the bell has (the godown, security and driver desks run on phones). Only the area
            // grows: the pill inside keeps its size, so on a touch screen it does not fill the whole top bar
            '[@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:min-w-[48px]',
          )}
        >
          <span
            className={cx(
              'inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 text-sm font-semibold text-slate-700 group-focus-visible:ring-2 group-focus-visible:ring-brand-500 sm:px-3',
              // One book: nothing to switch to, so no hover
              me.companies.length > 1 && 'group-hover:bg-slate-200',
              h,
            )}
          >
            <span className="font-mono text-xs">{activeCompany}</span>
            <span className="hidden whitespace-nowrap font-normal text-slate-600 xl:inline">{activeCompany ? companyName(activeCompany) : ''}</span>
            {me.companies.length > 1 && <kbd className="kbd hidden sm:inline">F3</kbd>}
          </span>
        </button>
      </Tooltip>
      {me.roles.length > 1 ? (
        <div className="hidden sm:block">
        <Menu
          label={
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="hidden text-slate-500 xl:inline">Acting as</span>
              <span className="max-w-[9rem] truncate lg:max-w-none">{acting?.name ?? me.actingRole}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </span>
          }
          buttonClassName={cx('inline-flex items-center rounded-xl px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100', h)}
          items={[{ key: 'h', kind: 'heading', label: 'Act as' }, ...roleItems]}
        />
        </div>
      ) : (
        <span className="hidden px-2 text-sm text-slate-500 sm:inline">{acting?.name ?? me.actingRole}</span>
      )}
      <Menu
        ariaLabel={`${me.fullName}: account menu`}
        label={
          <span className="inline-flex items-center gap-2">
            <Avatar name={me.fullName} className="h-7 w-7" />
            <span className="hidden max-w-[10rem] truncate whitespace-nowrap text-sm font-medium text-slate-900 xl:inline">{me.fullName}</span>
            <ChevronDown className="hidden h-4 w-4 text-slate-400 md:inline" />
          </span>
        }
        buttonClassName="inline-flex h-9 items-center justify-center rounded-xl px-1.5 hover:bg-slate-100 [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:min-w-[48px]"
        items={profileItems}
      />
    </div>
  );
}
