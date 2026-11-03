import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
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

export default defineConfig({
  // D: serviceWorker() emits sw.js (app-shell precache) on `vite build` only.
  plugins: [realDataLocalOnly(), react(), serviceWorker()],
  server: { port: 3000 },
  test: { environment: 'node' },
});
