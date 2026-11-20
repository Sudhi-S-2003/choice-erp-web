// D (offline mode): is this tab online? Follows the browser (`navigator.onLine` and the online / offline events).
import { create } from 'zustand';

const hasWindow = typeof window !== 'undefined' && typeof navigator !== 'undefined';

interface NetworkState {
  online: boolean;
}

export const useNetwork = create<NetworkState>(() => ({
  online: hasWindow ? navigator.onLine : true,
}));

const reconnectListeners = new Set<() => void>();
/** Called every time the tab comes back online (the outbox replays then). */
export const onReconnect = (fn: () => void) => {
  reconnectListeners.add(fn);
  return () => reconnectListeners.delete(fn);
};

function sync() {
  const online = navigator.onLine;
  const was = useNetwork.getState().online;
  useNetwork.setState({ online });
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
 * Desktop screens while offline: buttons that save are disabled. Read at render (every Button re-renders when the
 * connection changes), from the location so it also works outside the router.
 */
export function useWritesPaused() {
  const online = useNetwork((s) => s.online);
  return !online && hasWindow && !isPhoneApp(window.location.pathname);
}
