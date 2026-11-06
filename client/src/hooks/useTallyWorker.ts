// A5: the simulated connector works through the open company's queue by itself, slowly, one step every few seconds, so someone
// can follow it. It only runs in a visible tab (several tabs on one book must not race), and never writes when there is nothing
// to do. It calls the simulator in this browser: no network, no ports, nothing reaches Tally.
import { useEffect } from 'react';
import { isOffline } from '../services/db';
import { tallyTick } from '../services/tally/console';

const STEP_MS = 2500;

export function useTallyWorker(active: boolean) {
  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || isOffline()) return;
      try {
        tallyTick();
      } catch {
        // A sync problem must never disturb the screen in use; the console shows the queue's state.
      }
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [active]);
}
