// The auth routes Stage 1 uses, with the shapes of their real answers (api-integration-doc/services/auth-staff-service).
// The login, refresh and Remember Me answers also carry the tokens, for mobile apps: the schemas below do not name them,
// so they are dropped before anything else sees the answer.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';

const RoleRef = z.object({ id: z.string(), code: z.string(), name: z.string() });

export const MeSchema = z.object({
  id: z.string(),
  username: z.string(),
  fullName: z.string(),
  phone: z.string().nullish(),
  actingRole: z.string(),
  roles: z.array(RoleRef),
  permissions: z.array(z.string()),
  companies: z.array(z.string()),
  currentSession: z
    .object({
      id: z.string(),
      accessTokenExpiresAt: z.string(),
      refreshTokenExpiresAt: z.string(),
    })
    .nullish(),
});
export type Me = z.infer<typeof MeSchema>;

const LoginSchema = z.object({
  expiresIn: z.number(),
  session: z.object({
    id: z.string(),
    accessTokenExpiresAt: z.string(),
    refreshTokenExpiresAt: z.string(),
    rememberMeExpiresAt: z.string().nullish(),
  }),
});

const RenewSchema = z.object({
  expiresIn: z.number(),
  accessTokenExpiresAt: z.string(),
  refreshTokenExpiresAt: z.string(),
});

const MessageSchema = z.object({ message: z.string().optional() }).passthrough();

/** `POST /auth/acting-role`: a new access cookie with that role's permissions (the token in the body is dropped). */
const ActingRoleSchema = z.object({ expiresIn: z.number(), actingRole: RoleRef, permissions: z.array(z.string()) });

export type DeviceType = 'DESKTOP' | 'TABLET' | 'MOBILE';

export interface LoginInput {
  username: string;
  password: string;
  rememberMe: boolean;
  device: { deviceName: string; deviceType: DeviceType };
}

export const authApi = {
  login: (input: LoginInput) => request(ENDPOINTS.auth.login, { body: input, schema: LoginSchema }),
  me: (signal?: AbortSignal) => request(ENDPOINTS.auth.me, { schema: MeSchema, signal, company: null }),
  /** `/auth/me` with no refresh after a 401: whether the cookies this browser holds right now still work. */
  meNoRefresh: () => request(ENDPOINTS.auth.me, { schema: MeSchema, company: null, noRefresh: true }),
  /** The refresh token goes as its cookie; the body stays empty. */
  refresh: () => request(ENDPOINTS.auth.refresh, { body: {}, schema: RenewSchema }),
  rememberMe: () => request(ENDPOINTS.auth.rememberMe, { body: {}, schema: RenewSchema }),
  logout: () => request(ENDPOINTS.auth.logout, { method: 'POST', schema: MessageSchema, company: null }),
  actingRole: (role: string) => request(ENDPOINTS.auth.actingRole, { body: { role }, schema: ActingRoleSchema, company: null }),
  changeTemporaryPassword: (input: { username: string; temporaryPassword: string; newPassword: string }) =>
    request(ENDPOINTS.auth.changeTemporaryPassword, { body: input, schema: MessageSchema }),
  forgotPassword: (identifier: string) => request(ENDPOINTS.auth.forgotPassword, { body: { identifier }, schema: MessageSchema }),
  resetPassword: (input: { identifier: string; code: string; newPassword: string }) =>
    request(ENDPOINTS.auth.resetPassword, { body: input, schema: MessageSchema }),
};
