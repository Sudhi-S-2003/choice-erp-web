import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { serviceWorker } from './pwa/plugin';

/**
 * A1: real data is local only. A production build resolves `realDataFiles` to the empty stub, so the
 * git-ignored dataset in src/data/real/ can never be bundled, even on a PC that has it. The dev server and
 * the tests use the real module (lazy chunks, loaded only when a real-data book is opened).
 */
function realDataLocalOnly(): Plugin {
  const stub = fileURLToPath(new URL('./src/data/realDataFiles.stub.ts', import.meta.url));
  return {
    name: 'choice-real-data-local-only',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!/(^|\/)realDataFiles(\.ts)?$/.test(source)) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      return resolved && /realDataFiles\.ts$/.test(resolved.id) ? stub : null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const target = env.VITE_API_TARGET || 'https://stg.api.choice.sudhi.online';
  return {
    // D: serviceWorker() emits sw.js (app-shell precache) on `vite build` only.
    plugins: [realDataLocalOnly(), react(), serviceWorker()],
    server: {
      port: 3000,
      // Live mode: /api/* goes to the backend from the dev server, so the browser makes same-origin calls and
      // the API's CORS list (which leaves out localhost) never applies. The browser's Origin is dropped too.
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
          secure: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (req) => req.removeHeader('origin'));
          },
        },
      },
    },
    test: { environment: 'node' },
  };
});
