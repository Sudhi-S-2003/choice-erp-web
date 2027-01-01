// External apps on auth-staff-service (release 0.1.0, P6b): the Tally connector of each Tally PC. An admin makes one and is shown a
// one-time code for its installer (never again, whatever is asked); the installer brings the app's key. Disabled, enabled, its
// open sign-ins ended, a key retired. Every route needs auth:external_client_manage.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { cursorList, cursorQuery, type CursorQuery } from './paging';

const text = z.string().nullish();

/** The service's one type so far (auth EXTERNAL_CLIENT_TYPES). */
export const EXTERNAL_APP_TYPES = [{ value: 'TALLY_CONNECTOR', label: 'Tally connector' }] as const;

const AppSchema = z.object({
  clientId: z.string(),
  type: z.string(),
  typeLabel: z.string(),
  name: z.string(),
  companies: z.array(z.string()),
  status: z.string(),
  permissions: z.array(z.string()),
  activeKeys: z.number(),
  /** 0.2.0 step 3-4: when each active key was added, oldest first (the key's age; two after a rotate-key until the old one is retired). */
  activeKeysAddedAt: z.array(z.string()).optional(),
  lastTokenAt: text,
  lastIp: text,
  /** Refused for a while after too many bad requests. */
  lockedUntil: text,
  createdAt: z.string(),
});
export type ApiExternalApp = z.infer<typeof AppSchema>;
const AppPageSchema = cursorList(AppSchema);
export type ApiExternalAppPage = z.infer<typeof AppPageSchema>;
const AppDetailSchema = AppSchema.extend({
  tokensValidAfter: text,
  keys: z.array(z.object({ kid: z.string(), alg: text, status: z.string(), createdAt: z.string(), retiredAt: text })),
});
export type ApiExternalAppDetail = z.infer<typeof AppDetailSchema>;
const CreatedSchema = z.object({ clientId: z.string(), name: z.string(), enrollmentCode: z.string(), enrollmentExpiresAt: z.string() });
export type ApiExternalAppCreated = z.infer<typeof CreatedSchema>;

export const listExternalApps = (q: CursorQuery & { status?: string }, signal?: AbortSignal) => request(ENDPOINTS.externalClients.list, { query: { ...cursorQuery(q), status: q.status }, signal, schema: AppPageSchema });
export const getExternalApp = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.externalClients.one, { id }), { signal, schema: AppDetailSchema });
export const createExternalApp = (body: { type: string; name: string; companies: string[] }) => request(ENDPOINTS.externalClients.list, { body, schema: CreatedSchema });
const post = (path: string) => request(path, { method: 'POST', schema: z.unknown() });
export const disableExternalApp = (id: string) => post(pathOf(ENDPOINTS.externalClients.disable, { id }));
export const enableExternalApp = (id: string) => post(pathOf(ENDPOINTS.externalClients.enable, { id }));
export const endExternalAppSignIns = (id: string) => post(pathOf(ENDPOINTS.externalClients.revokeTokens, { id }));
export const retireExternalAppKey = (id: string, kid: string) => post(pathOf(ENDPOINTS.externalClients.retireKey, { id, kid }));
/**
 * PATCH /auth/external-clients/:id (0.2.0 piece 9d): the app's name and its books, either or both; its keys, type and status are
 * unchanged. A book added must be one the admin works in (403 COMPANY_NOT_ALLOWED); a book removed ends its open sign-ins.
 */
export const updateExternalApp = (id: string, body: { name?: string; companies?: string[] }) =>
  request(pathOf(ENDPOINTS.externalClients.one, { id }), { method: 'PATCH', body, schema: AppDetailSchema });
