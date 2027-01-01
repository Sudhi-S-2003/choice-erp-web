// For a godown person who works in several godowns and has not said on this device which one they are in.
import { useSession } from '../auth/session';
import { GodownChoice } from '../components/GodownChoice';
import { AuthShell } from '../modules/auth/AuthShell';
import { okToSignOutWithUnsynced } from '../store/outbox';

export function ChooseGodownPage() {
  const signOut = useSession((s) => s.signOut);
  return (
    <AuthShell
      title="Which godown are you in?"
      intro="You see and record this godown's work. You can switch at the top of the screen at any time."
      footer={
        <button type="button" onClick={() => void okToSignOutWithUnsynced().then((ok) => (ok ? signOut() : undefined))} className="font-medium text-brand-700 hover:underline">
          Sign out
        </button>
      }
    >
      <GodownChoice />
    </AuthShell>
  );
}
