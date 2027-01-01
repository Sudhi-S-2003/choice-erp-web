// The devices list's own rules, without React: what a device is called and when it was last used.
import type { SessionRow } from '../../api/staff';

/** "Chrome on Windows", or what the server kept when the browser's own name was not stored. */
export const deviceLabel = (s: Pick<SessionRow, 'deviceName' | 'browser'>) => s.deviceName || s.browser || 'A device';

/** When it was last used: its last renewal or role change, or the sign-in itself. */
export const lastUsed = (s: Pick<SessionRow, 'lastActivityAt' | 'loginAt'>) => s.lastActivityAt ?? s.loginAt;

/** "Forgot 2 remembered devices.", or that there was none to forget. */
export const rememberedForgottenMessage = (count: number | undefined) =>
  count === undefined ? 'Remembered devices forgotten.' : count === 0 ? 'No device was remembered.' : `Forgot ${count === 1 ? '1 remembered device' : `${count.toLocaleString('en-IN')} remembered devices`}.`;
