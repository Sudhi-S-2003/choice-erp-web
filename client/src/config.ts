// The settings that differ between environments, read when the app starts from /config.json, so one built image can run on
// staging and production alike. Nothing secret is in it: anyone can open /config.json.
import { z } from 'zod';

const ConfigSchema = z.object({
  /** Where the API is: a path on this site (`/api`, through the dev proxy or the web server) or an absolute https address. */
  apiBaseUrl: z.string().min(1).refine((v) => v.startsWith('/') || v.startsWith('https://'), 'apiBaseUrl must be a path or an https address'),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

let current: AppConfig | null = null;

/** Loads /config.json once. A missing or malformed file stops the app with a plain message, never a half-working screen. */
export async function loadConfig(fetchImpl: typeof fetch = fetch): Promise<AppConfig> {
  const res = await fetchImpl('/config.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`The app's settings could not be loaded (config.json answered ${res.status}).`);
  const parsed = ConfigSchema.safeParse(await res.json());
  if (!parsed.success) throw new Error(`The app's settings are not valid: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  current = { apiBaseUrl: parsed.data.apiBaseUrl.replace(/\/+$/, '') };
  return current;
}

export function config(): AppConfig {
  if (!current) throw new Error('config() was called before loadConfig()');
  return current;
}

/** For tests. */
export function setConfigForTests(next: AppConfig) {
  current = next;
}
