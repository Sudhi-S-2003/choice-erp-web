import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The version the account menu shows (src/lib/appVersion.ts): package.json's, built into the app. The image build refuses an
 * APP_VERSION (the tag) that differs from it (Dockerfile), and the publish workflow refuses such a tag (0.2.0 part 11).
 */
const APP_VERSION: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

/**
 * Development: `/api` is forwarded to the staging API (CHOICE_API_TARGET to point elsewhere). The API's cookies are
 * SameSite=Strict, and localhost and the API's host are different sites, so the browser would never send them to the API
 * directly; through this proxy the browser sees one site. The cookies are rewritten to belong to localhost, and the auth
 * cookies' path `/auth` becomes `/api/auth`, so refresh and Remember Me still go only to the auth routes.
 * Use Chrome or Edge: they keep Secure cookies on http://localhost.
 */
const API_TARGET = process.env.CHOICE_API_TARGET ?? 'https://stg.api.choice.sudhi.online';

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        cookieDomainRewrite: '',
        cookiePathRewrite: { '/auth': '/api/auth' },
      },
    },
  },
  build: {
    // A font is always a file of its own: a small one written into the CSS (data:) is refused by the site's font-src 'self' (sws.toml)
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    rollupOptions: {
      output: {
        // The libraries change far less often than the app: in chunks of their own they stay cached across releases, and
        // a release downloads only the app's code. Every screen is already its own chunk (desks/deskRoutes.tsx, real/RealApp.tsx).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(id)) return 'react';
          if (/[\\/]node_modules[\\/](@tanstack|zod|zustand)[\\/]/.test(id)) return 'data';
          return undefined;
        },
      },
    },
  },
  test: { environment: 'node' },
});
