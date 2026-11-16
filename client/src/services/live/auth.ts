// Live mode: sign in, change the acting role, sign out (auth-staff-service /auth/*).
import { useAuth, type AuthUser } from '../../store/auth';
import type { CompanyCode, UserRole } from '../../types';
import { ROLE_LABEL } from '../roles';
import { http, request } from './http';

interface ApiRole {
  code: UserRole;
  name: string;
}

interface ApiUser {
  id: string;
  username: string;
  fullName: string;
  phone: string | null;
  role?: ApiRole;
  roles: ApiRole[];
  actingRole: UserRole | ApiRole;
  permissions: string[];
  companies: CompanyCode[];
}

// The desks this app has screens for; a custom role made on the server has none of its own (its permissions
// still apply to every call).
const KNOWN = new Set(Object.keys(ROLE_LABEL));
const known = (r: string): r is UserRole => KNOWN.has(r);

const toAuthUser = (u: ApiUser): AuthUser => ({
  id: u.id,
  username: u.username,
  fullName: u.fullName,
  phone: u.phone ?? '',
  roles: u.roles.map((r) => r.code).filter(known),
  actingRole: typeof u.actingRole === 'string' ? u.actingRole : u.actingRole.code,
  permissions: u.permissions,
  companies: u.companies,
});

const deviceType = () => (/Mobi|Android/i.test(navigator.userAgent) ? 'MOBILE' : /iPad|Tablet/i.test(navigator.userAgent) ? 'TABLET' : 'DESKTOP');

/** POST /auth/login. A temporary password answers 403 with a code the sign-in screen explains. */
export async function login(username: string, password: string, rememberMe: boolean) {
  const data = await request<{ token: string; refreshToken: string; user: ApiUser }>('POST', '/auth/login', {
    body: { username, password, rememberMe, device: { deviceName: 'Choice ERP web', deviceType: deviceType() } },
    auth: false,
  });
  const user = toAuthUser(data.user);
  useAuth.getState().signIn(data.token, data.refreshToken, user);
  return user;
}

/** POST /auth/change-temporary-password: a new person (or a reset password) sets their own before signing in. */
export async function changeTemporaryPassword(username: string, temporaryPassword: string, newPassword: string) {
  await request('POST', '/auth/change-temporary-password', { body: { username, temporaryPassword, newPassword }, auth: false });
}

/** GET /auth/me: re-reads roles, permissions and companies (a supervisor may have changed them). */
export async function me() {
  const user = toAuthUser(await http.get<ApiUser>('/auth/me'));
  useAuth.getState().setUser(user);
  return user;
}

/** POST /auth/acting-role: a new access token with that role's permissions; the old one stops working at once. */
export async function switchRole(role: UserRole) {
  const data = await http.post<{ token: string; refreshToken?: string }>('/auth/acting-role', { role });
  useAuth.getState().setTokens(data.token, data.refreshToken);
  return me();
}

/** POST /auth/logout ends this session on the server; the tokens are dropped here whatever it answers. */
export async function logout() {
  try {
    if (useAuth.getState().token) await http.post('/auth/logout');
  } catch {
    // already expired or offline: nothing left to end
  } finally {
    useAuth.getState().clear();
  }
}
