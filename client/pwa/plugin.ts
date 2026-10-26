// D (offline mode): emits `sw.js` with the exact list of files this build produced, so the app shell
// (HTML, JS, CSS, fonts, icons and the lazy PDF chunks) is cached on first visit. Hand-written instead
// of vite-plugin-pwa: one small worker with no Workbox runtime or extra dependency tree to pin, and the
// update prompt is the app's own (src/components/Offline.tsx).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

const here = (file: string) => new URL(file, import.meta.url);

function publicFiles(dir: string): string[] {
  let out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    out = statSync(full).isDirectory() ? out.concat(publicFiles(full)) : out.concat(full);
  }
  return out;
}

export function serviceWorker(): Plugin {
  let publicDir = '';
  return {
    name: 'choice-erp-service-worker',
    apply: 'build',
    enforce: 'post', // after Vite's HTML plugin has emitted index.html
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const copied = publicDir ? publicFiles(publicDir).map((f) => relative(publicDir, f).split('\\').join('/')) : [];
      const precache = ['/', ...[...built, ...copied].map((f) => `/${f}`)].sort();
      // The version changes whenever any file name changes (build files are content-hashed) or index.html does.
      const html = bundle['index.html'];
      const htmlSource = html && html.type === 'asset' ? String(html.source) : '';
      const version = createHash('sha256').update(precache.join('\n')).update(htmlSource).digest('hex').slice(0, 12);
      const template = readFileSync(here('./service-worker.js'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache, null, 2)),
      });
    },
  };
}
