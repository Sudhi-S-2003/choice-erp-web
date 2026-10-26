import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { serviceWorker } from './pwa/plugin';

export default defineConfig({
  // D: serviceWorker() emits sw.js (app-shell precache) on `vite build` only.
  plugins: [react(), serviceWorker()],
  server: { port: 3000 },
  test: { environment: 'node' },
});
