// Live mode: who is signed in to the real API, and the tokens that prove it. Unused in mock mode.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CompanyCode, User, UserRole } from '../types';

/** The person as the API's sign-in and /auth/me answers describe them, reduced to what the app uses. */
export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  phone: string;
  roles: UserRole[];
  /** The role the current token acts as; its permissions are the token's. */
  actingRole: UserRole;
  permissions: string[];
  companies: CompanyCode[];
}

interface AuthState {
  /** Access token (about 3 hours). */
  token: string | null;
  /** Refresh token (3 days, or 15 with Remember Me). Each one works once: the answer brings the next. */
  refreshToken: string | null;
  user: AuthUser | null;
  signIn: (token: string, refreshToken: string, user: AuthUser) => void;
  setTokens: (token: string, refreshToken?: string) => void;
  setUser: (user: AuthUser) => void;
  clear: () => void;
}

// Kept in localStorage so a reload stays signed in. Anything script on the page can read localStorage, so the
// page must stay free of injected script (no dangerouslySetInnerHTML of API text, a strict CSP when deployed).
export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      refreshToken: null,
      user: null,
      signIn: (token, refreshToken, user) => set({ token, refreshToken, user }),
      setTokens: (token, refreshToken) => set((s) => ({ token, refreshToken: refreshToken ?? s.refreshToken })),
      setUser: (user) => set({ user }),
      clear: () => set({ token: null, refreshToken: null, user: null }),
    }),
    { name: 'choice-erp-auth-v1' },
  ),
);

/** The signed-in person in the app's own User shape (for screens that look people up by id). */
export const authUserAsUser = (u: AuthUser): User => ({ id: u.id, username: u.username, fullName: u.fullName, roles: u.roles, phone: u.phone });
