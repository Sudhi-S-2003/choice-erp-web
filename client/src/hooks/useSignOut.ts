// Sign out of this device, asking first about what would be lost: unsaved changes on screen, then changes on this phone not synced
// yet. The account menu, Go To and My account all leave through here.
import { useCallback } from 'react';
import { useSession } from '../auth/session';
import { okToSignOutWithUnsynced } from '../store/outbox';
import { okToDiscardChanges } from './useUnsavedGuard';

export function useSignOut(): () => Promise<void> {
  const signOut = useSession((s) => s.signOut);
  return useCallback(async () => {
    if ((await okToDiscardChanges()) && (await okToSignOutWithUnsynced())) await signOut();
  }, [signOut]);
}
