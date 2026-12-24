// The devices list's own rules, without React: what a device is called, the order they show in, and how many before "Show more".
import type { SessionRow } from '../../api/staff';

/** "Chrome on Windows", or what the server kept when the browser's own name was not stored. */
export const deviceLabel = (s: Pick<SessionRow, 'deviceName' | 'browser'>) => s.deviceName || s.browser || 'A device';

/** When it was last used: its last renewal or role change, or the sign-in itself. */
export const lastUsed = (s: Pick<SessionRow, 'lastActivityAt' | 'loginAt'>) => s.lastActivityAt ?? s.loginAt;

/** This device first (the one never signed out by mistake), then the last used first. */
export function inOrder(rows: readonly SessionRow[]): SessionRow[] {
  return [...rows].sort((a, b) => Number(b.isCurrentSession) - Number(a.isCurrentSession) || Date.parse(lastUsed(b)) - Date.parse(lastUsed(a)));
}

/** Rows shown before "Show more": this device and the four last used. A list one longer shows whole: a button for one row saves nothing. */
export const FIRST_DEVICES = 5;
export const devicesShown = (count: number, all: boolean) => (all || count <= FIRST_DEVICES + 1 ? count : FIRST_DEVICES);

/** "Forgot 2 remembered devices.", or that there was none to forget. */
export const rememberedForgottenMessage = (count: number | undefined) =>
  count === undefined ? 'Remembered devices forgotten.' : count === 0 ? 'No device was remembered.' : `Forgot ${count === 1 ? '1 remembered device' : `${count.toLocaleString('en-IN')} remembered devices`}.`;
