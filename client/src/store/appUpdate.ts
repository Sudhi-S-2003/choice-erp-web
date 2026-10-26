// D (offline mode): registers the service worker (production builds only) and notices when a newer
// build has been installed and is waiting, so the app can offer "New version available — reload".
import { create } from 'zustand';

interface UpdateState {
  /** A new build is installed and waiting to take over. */
  ready: boolean;
  apply: () => void;
}

let waiting: ServiceWorker | null = null;

export const useAppUpdate = create<UpdateState>(() => ({
  ready: false,
  apply: () => {
    if (!waiting) return window.location.reload();
    waiting.postMessage('SKIP_WAITING'); // the page reloads once the new worker is in control
  },
}));

function track(reg: ServiceWorkerRegistration) {
  const offer = (sw: ServiceWorker | null) => {
    // Only an update: on the very first install there is no controller and nothing old to replace.
    if (sw && navigator.serviceWorker.controller) {
      waiting = sw;
      useAppUpdate.setState({ ready: true });
    }
  };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const sw = reg.installing;
    sw?.addEventListener('statechange', () => sw.state === 'installed' && offer(sw));
  });
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !waiting) return;
    reloading = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        track(reg);
        // Look for a new build every 30 minutes and whenever the app comes back to the foreground.
        setInterval(() => void reg.update().catch(() => undefined), 30 * 60 * 1000);
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update().catch(() => undefined));
      })
      .catch(() => undefined); // no service worker (private mode, old browser): the app still works online
  });
}
