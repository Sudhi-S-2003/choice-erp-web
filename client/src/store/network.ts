// D (offline mode): is this tab online? Follows the browser (`navigator.onLine` and the online / offline
// events). "Simulate offline" in the phone apps behaves exactly like a lost connection: it makes
// `navigator.onLine` read false and fires the offline event, so everything listening reacts the same
// way. The switch is per tab (sessionStorage), so a desktop tab stays online during the demo.
// The demo's in-browser book (services/db) subscribes with onOfflineChange instead of being imported here, so real mode,
// which uses this store through the shared Button, never bundles the demo's database.
import { create } from 'zustand';

const SIM_KEY = 'choice-erp-simulate-offline';
const hasWindow = typeof window !== 'undefined' && typeof navigator !== 'undefined';

/** The browser's own reading, ignoring the simulation. */
function realOnline() {
  if (!hasWindow) return true;
  const getter = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')?.get;
  return getter ? Boolean(getter.call(navigator)) : true;
}

function applySimulation(on: boolean) {
  if (!hasWindow) return;
  if (on) Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  else delete (navigator as { onLine?: boolean }).onLine;
}

function readSimulated() {
  try {
    return hasWindow && window.sessionStorage.getItem(SIM_KEY) === '1';
  } catch {
    return false;
  }
}

interface NetworkState {
  online: boolean;
  simulated: boolean;
  setSimulated: (on: boolean) => void;
}

const initiallySimulated = readSimulated();
applySimulation(initiallySimulated);

export const useNetwork = create<NetworkState>((set) => ({
  online: hasWindow ? navigator.onLine : true,
  simulated: initiallySimulated,
  setSimulated: (on) => {
    try {
      if (on) window.sessionStorage.setItem(SIM_KEY, '1');
      else window.sessionStorage.removeItem(SIM_KEY);
    } catch {
      // private mode: the switch still works for this page
    }
    applySimulation(on);
    set({ simulated: on });
    window.dispatchEvent(new Event(on || !realOnline() ? 'offline' : 'online'));
  },
}));

const reconnectListeners = new Set<() => void>();
/** Called every time the tab comes back online (the outbox replays then). */
export const onReconnect = (fn: () => void) => {
  reconnectListeners.add(fn);
  return () => reconnectListeners.delete(fn);
};

const offlineListeners = new Set<(offline: boolean) => void>();
/** Told now, and on every change, whether this tab is offline. */
export const onOfflineChange = (fn: (offline: boolean) => void) => {
  offlineListeners.add(fn);
  fn(hasWindow ? !navigator.onLine : false);
  return () => offlineListeners.delete(fn);
};

function sync() {
  const online = navigator.onLine;
  const was = useNetwork.getState().online;
  useNetwork.setState({ online });
  offlineListeners.forEach((l) => l(!online));
  if (online && !was) reconnectListeners.forEach((l) => l());
}

if (hasWindow) {
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
}

export const isOnline = () => useNetwork.getState().online;

/** The phone apps (godown, security, driver) queue their writes; desktop screens pause them. */
export const isPhoneApp = (pathname: string) => /^\/(inventory|security|driver)(\/|$)/.test(pathname);

/**
 * Desktop screens while offline: buttons that save are disabled. Read at render (every Button
 * re-renders when the connection changes), from the location so it also works outside the router.
 */
export function useWritesPaused() {
  const online = useNetwork((s) => s.online);
  return !online && hasWindow && !isPhoneApp(window.location.pathname);
}
