// Who is signed in, from GET /auth/me. Nothing secret lives here: the session itself is the API's httpOnly cookies. What is
// kept in localStorage is not secret either: the book and the godown last used per person, whether "Keep me signed in" was ticked, and
// when another tab last renewed.
import { pdfStore } from '../lib/pdfStore';
import { create } from 'zustand';
import { authApi, type DeviceType, type Me, type TimeZonePreference } from '../api/auth';
import { configureClient } from '../api/client';
import { isApiError } from '../api/errors';
import { chooseGodown, inGodown, mayOpenGodown } from './godown';
import { setTimeZones } from '../lib/time';
import { broadcast, configureRefresh, onAuthMessage, refreshSession } from './refresh';

export type SessionStatus = 'checking' | 'signed-in' | 'signed-out';
/** Why the person is on the sign-in screen: they signed out, or the session ended (expired, or ended elsewhere). */
export type EndReason = 'signed-out' | 'ended' | null;

interface SessionState {
  status: SessionStatus;
  me: Me | null;
  /** The acting role's permissions, as a Set: checked on every render, so constant time. */
  permissions: ReadonlySet<string>;
  /** The book every call names in X-Company-Id. Null until chosen, for a person with both. */
  activeCompany: string | null;
  /** The godown open in that book; null when they hold none there, or have not chosen yet. */
  activeGodown: string | null;
  accessExpiresAt: string | null;
  /** The server could not be reached while checking the session: keep checking, never show sign-in for that. */
  unreachable: boolean;
  endReason: EndReason;

  start(): Promise<void>;
  signIn(input: { username: string; password: string; rememberMe: boolean }): Promise<void>;
  signOut(): Promise<void>;
  setCompany(code: string): void;
  /** null: the one open has closed, so they choose again. */
  setGodown(id: string | null): void;
  /** Act as another role the person holds: new permissions, same session. */
  setActingRole(code: string): Promise<void>;
  /** Read `/auth/me` again without leaving the screen (another tab changed the acting role). */
  reloadMe(): Promise<void>;
  /** The person's zones changed (PATCH /auth/me/preferences answers them): taken as given, the cache kept. */
  setTimeZonePreference(p: TimeZonePreference): void;
  /** The server already ended the session (the person changed their password): forget it here and in every tab. */
  forgetEnded(): void;
}

const REMEMBER_KEY = 'choice-auth-remember';
const companyKey = (userId: string) => `choice-auth-company:${userId}`;
const godownKey = (userId: string, company: string) => `choice-auth-godown:${userId}:${company}`;
/** Renew this long before access runs out. */
const RENEW_BEFORE_MS = 2 * 60 * 1000;

const local = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // Private mode: the choice lasts for this page only
    }
  },
};

const rememberMeTicked = () => local.get(REMEMBER_KEY) === '1';

/**
 * When this browser's access cookie runs out, as the sign-in, refresh, Remember Me and acting-role answers report it. Not
 * secret (a time). Kept because `GET /auth/me`'s `currentSession` is, on auth up to 0.0.2-fix.3, the person's latest
 * session rather than this one, and its expiry is not updated on refresh: it would time the renewal wrongly.
 */
const EXPIRY_KEY = 'choice-auth-access-expires-at';
export function rememberExpiry(at: string | null) {
  local.set(EXPIRY_KEY, at);
}
function knownExpiry(me: Me): string | null {
  const stored = local.get(EXPIRY_KEY);
  if (stored && new Date(stored).getTime() > Date.now()) return stored;
  const reported = me.currentSession?.accessTokenExpiresAt ?? null;
  return reported && new Date(reported).getTime() > Date.now() ? reported : null;
}

/** The remembered book if it is still the person's; their only book; or none yet (they choose). */
export function chooseCompany(me: Pick<Me, 'companies'>, remembered: string | null): string | null {
  if (remembered && me.companies.includes(remembered)) return remembered;
  return me.companies.length === 1 ? me.companies[0] : null;
}

/** The book, and the godown open in it. */
const openIn = (me: Me, company: string | null) => ({
  activeCompany: company,
  activeGodown: company ? chooseGodown(me.godowns[company], local.get(godownKey(me.id, company))) : null,
});

/** The godown a call names in X-Godown-Id, or null where the whole company is meant. */
export function currentGodown(): string | null {
  const { activeGodown, permissions } = useSession.getState();
  return inGodown(permissions, window.location.pathname) ? activeGodown : null;
}

/** What the person's session list shows for this browser: "Chrome on Windows", and phone, tablet or computer. */
export function describeDevice(): { deviceName: string; deviceType: DeviceType } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'another system';
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const deviceType: DeviceType = coarse && width < 768 ? 'MOBILE' : coarse && width < 1280 ? 'TABLET' : 'DESKTOP';
  return { deviceName: `${browser} on ${os}`.slice(0, 100), deviceType };
}

let renewTimer: ReturnType<typeof setTimeout> | null = null;
let onBookChange: (otherBook: boolean) => void = () => undefined;
// Set by wireSession: a renewal the server refused ends the session here at once, not at the next call that 401s
let onSessionEnded: () => void = () => undefined;
/** Renew now; a refused renewal signs this tab out. */
const renewNow = () => void refreshSession().then((outcome) => outcome === 'ended' && onSessionEnded());

function scheduleRenewal(expiresAt: string | null) {
  if (renewTimer) clearTimeout(renewTimer);
  renewTimer = null;
  if (!expiresAt) return;
  const wait = new Date(expiresAt).getTime() - Date.now() - RENEW_BEFORE_MS;
  renewTimer = setTimeout(renewNow, Math.max(wait, 0));
}

/** This tab forgets the session. The cookies are the server's to end (sign-out does). */
function forget(endReason: EndReason) {
  scheduleRenewal(null);
  rememberExpiry(null);
  // The time zones go back to the default (Asia/Kolkata) until the next person's are read
  setTimeZones();
  useSession.setState({ status: 'signed-out', me: null, permissions: new Set(), activeCompany: null, activeGodown: null, accessExpiresAt: null, unreachable: false, endReason });
  onBookChange(true);
  // The printed documents kept for an offline reprint go with the session (0.2.0 D2-48): a shared counter PC keeps none
  void pdfStore.wipe().catch(() => undefined);
}

function apply(me: Me) {
  const activeCompany = chooseCompany(me, local.get(companyKey(me.id)));
  // No time known (another browser profile, cleared storage): no early renewal; the first 401 refreshes instead
  const accessExpiresAt = knownExpiry(me);
  // P9: the company's business zone decides "today"; the person's display zone shows the times (lib/time.ts)
  setTimeZones({ business: me.businessTimeZone, display: me.displayTimeZone });
  useSession.setState({ status: 'signed-in', me, permissions: new Set(me.permissions), ...openIn(me, activeCompany), accessExpiresAt, unreachable: false, endReason: null });
  scheduleRenewal(accessExpiresAt);
  // Another person's offline copies never stay on a device someone else signs in to (0.2.0 D2-48)
  void pdfStore.wipeOthers(me.id).catch(() => undefined);
}

export const useSession = create<SessionState>((set, get) => ({
  status: 'checking',
  me: null,
  permissions: new Set(),
  activeCompany: null,
  activeGodown: null,
  accessExpiresAt: null,
  unreachable: false,
  endReason: null,

  async start() {
    set({ status: 'checking', unreachable: false });
    try {
      apply(await authApi.me());
    } catch (e) {
      if (isApiError(e) && e.isUnreachable) set({ unreachable: true });
      else if (get().status !== 'signed-out') forget(get().endReason);
    }
  },

  async signIn({ username, password, rememberMe }) {
    const login = await authApi.login({ username: username.trim(), password, rememberMe, device: describeDevice() });
    rememberExpiry(login.session.accessTokenExpiresAt);
    local.set(REMEMBER_KEY, rememberMe ? '1' : null);
    apply(await authApi.me());
    broadcast({ type: 'signed-in' });
  },

  async signOut() {
    try {
      await authApi.logout();
    } catch {
      // Offline, or already ended: this browser forgets the session anyway, and the server's ends on its own
    }
    local.set(REMEMBER_KEY, null);
    forget('signed-out');
    broadcast({ type: 'signed-out', reason: 'signed-out' });
  },

  setCompany(code) {
    const { me, activeCompany } = get();
    if (!me || !me.companies.includes(code) || code === activeCompany) return;
    local.set(companyKey(me.id), code);
    set(openIn(me, code));
    onBookChange(true);
  },

  setGodown(id) {
    const { me, activeCompany, activeGodown } = get();
    if (!me || !activeCompany || id === activeGodown || (id && !mayOpenGodown(me.godowns[activeCompany] ?? [], id))) return;
    local.set(godownKey(me.id, activeCompany), id);
    set({ activeGodown: id });
    onBookChange(false);
  },

  async setActingRole(code) {
    const { me } = get();
    if (!me || code === me.actingRole || !me.roles.some((r) => r.code === code)) return;
    const switched = await authApi.actingRole(code);
    rememberExpiry(new Date(Date.now() + switched.expiresIn * 1000).toISOString());
    try {
      apply(await authApi.me());
    } catch (e) {
      // The cookies already carry the new role: never keep the old role's permissions on screen. Start over from /auth/me.
      const again = get().start();
      onBookChange(false);
      await again;
      broadcast({ type: 'changed' });
      throw e;
    }
    onBookChange(false); // every cached answer was read with the old role's permissions
    broadcast({ type: 'changed' });
  },

  forgetEnded() {
    local.set(REMEMBER_KEY, null);
    forget('signed-out');
    broadcast({ type: 'signed-out', reason: 'signed-out' });
  },

  setTimeZonePreference(p) {
    const { me } = get();
    if (!me) return;
    setTimeZones({ business: p.businessTimeZone, display: p.displayTimeZone });
    set({ me: { ...me, ...p } });
  },

  async reloadMe() {
    if (get().status !== 'signed-in') return;
    try {
      apply(await authApi.me());
      onBookChange(false);
    } catch {
      // A refusal here goes through the client's own refresh and sign-out handling
    }
  },
}));

/**
 * Connects the session to the client, the renewals and the other tabs. Called once at start-up. `bookChanged` empties the
 * query cache: every cached answer belongs to one book, one godown and one person. `otherBook`: another company (or nobody).
 */
export function wireSession(bookChanged: (otherBook: boolean) => void) {
  onBookChange = bookChanged;
  const get = useSession.getState;
  onSessionEnded = () => {
    if (get().status !== 'signed-in') return;
    local.set(REMEMBER_KEY, null);
    forget('ended');
    broadcast({ type: 'signed-out', reason: 'ended' });
  };

  configureClient({
    activeCompany: () => get().activeCompany,
    activeGodown: currentGodown,
    refresh: refreshSession,
    sessionEnded: () => onSessionEnded(),
    companyRejected: () => {
      const { me } = get();
      if (!me) return;
      local.set(companyKey(me.id), null);
      // The token no longer lists that book: read the account again (/auth/me sends no book) before choosing, so a book
      // taken away is not offered again and a one-book person is not put back on it
      authApi.me().then(
        (fresh) => {
          apply(fresh);
          bookChanged(true);
        },
        () => {
          useSession.setState(openIn(me, chooseCompany(me, null)));
          bookChanged(true);
        },
      );
    },
  });

  configureRefresh({
    rememberMe: rememberMeTicked,
    onRenewed: (expiresAt) => {
      rememberExpiry(expiresAt);
      useSession.setState({ accessExpiresAt: expiresAt });
      scheduleRenewal(expiresAt);
    },
  });

  onAuthMessage((message) => {
    const state = get();
    if (message.type === 'renewed' && state.status === 'signed-in') {
      useSession.setState({ accessExpiresAt: message.accessTokenExpiresAt });
      scheduleRenewal(message.accessTokenExpiresAt);
    } else if (message.type === 'signed-out' && state.status !== 'signed-out') {
      forget(message.reason);
    } else if (message.type === 'signed-in' && state.status !== 'signed-in') {
      void state.start();
    } else if (message.type === 'changed') {
      void state.reloadMe();
    }
  });

  // A laptop woken from sleep: renew at once if access ran out meanwhile
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      const { status, accessExpiresAt } = get();
      if (document.visibilityState !== 'visible' || status !== 'signed-in' || !accessExpiresAt) return;
      if (new Date(accessExpiresAt).getTime() - Date.now() < RENEW_BEFORE_MS) renewNow();
    });
  }
}
