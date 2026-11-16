// Live mode: the screens that have moved to the real backend call it over HTTP; every other screen keeps
// running on the in-browser book until it moves too. Set in client/.env.local (see client/.env.example).

/** `live` sends the migrated calls to the real API; anything else (the default) keeps the whole app in this browser. */
export const LIVE = import.meta.env.VITE_API_MODE === 'live';

/**
 * Where API calls go. The default `/api` is the Vite dev proxy (vite.config.ts), which forwards to the staging
 * API: staging does not allow browser calls from localhost, so the browser must not call it directly.
 */
export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || '/api';
