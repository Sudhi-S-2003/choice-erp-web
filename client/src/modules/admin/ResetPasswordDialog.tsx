// A supervisor's password reset (0.2.0 D2-14): one dialog, one choice. "Send a code by e-mail" mails a one-time code to the
// person's own address (security.admin_reset_code: valid 30 minutes, works once, never copied) and the person sets their own
// password; nothing changes until they use it. "Show a temporary password" is the reset as it was: shown to the supervisor
// once, every session ended. With no address on file only the temporary password is offered, and the dialog says why.
// A password is never e-mailed: the e-mail carries a code, and the temporary password is only ever on this screen.
import { KeyRound } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '../../components/Dialog';
import { Button } from '../../components/ui';

export type ResetMethod = 'TEMPORARY_PASSWORD' | 'EMAIL_CODE';

/** How long the e-mailed code works (auth RESET_CODE.ADMIN_TTL_SECONDS, 30 minutes). */
export const ADMIN_CODE_MINUTES = 30;

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

interface Props {
  fullName: string;
  /** The person's own address, or null: then only the temporary password is offered */
  email: string | null | undefined;
  busy?: boolean;
  onClose: () => void;
  onChoose: (method: ResetMethod) => void;
}

/** The choices the dialog offers, the e-mailed code first when there is an address to send it to. */
export function resetChoices(email: string | null | undefined): ResetMethod[] {
  return email ? ['EMAIL_CODE', 'TEMPORARY_PASSWORD'] : ['TEMPORARY_PASSWORD'];
}

export function ResetPasswordDialog({ fullName, email, busy = false, onClose, onChoose }: Props) {
  const ids = useId();
  const choices = resetChoices(email);
  const [choice, setChoice] = useState<ResetMethod>(choices[0]);
  const words: Record<ResetMethod, { name: string; hint: string }> = {
    EMAIL_CODE: {
      name: 'Send a code by e-mail',
      hint: `A one-time code goes to ${email ?? ''}. It works once, for ${ADMIN_CODE_MINUTES} minutes, and they set a new password of their own. Until then their current password still works and they stay signed in.`,
    },
    TEMPORARY_PASSWORD: {
      name: 'Show a temporary password',
      hint: 'Shown to you once, to give them in person or by phone. They are signed out on every device and choose their own password when they next sign in.',
    },
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onChoose(choice);
  };

  return (
    <Dialog
      open
      size="md"
      title={`Reset ${fullName}'s password?`}
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} variant="danger" busy={busy} busyLabel={choice === 'EMAIL_CODE' ? 'Sending the code…' : 'Resetting…'}>
            <KeyRound className="h-4 w-4" /> {choice === 'EMAIL_CODE' ? 'Send code' : 'Reset password'}
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="space-y-3">
        <fieldset>
          <legend className="label">How they get back in</legend>
          <div className="space-y-2">
            {choices.map((c, i) => {
              const on = choice === c;
              return (
                <div key={c} className={cx('rounded-xl ring-1 ring-inset', on ? 'bg-brand-50/60 ring-brand-300' : 'ring-slate-200')}>
                  <label className="flex min-h-[48px] cursor-pointer items-start gap-3 px-3 py-2.5">
                    <input
                      type="radio"
                      name={`${ids}-choice`}
                      value={c}
                      checked={on}
                      onChange={() => setChoice(c)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-labelledby={`${ids}-${c}-name`}
                      aria-describedby={`${ids}-${c}-hint`}
                      data-autofocus={i === 0 ? '' : undefined}
                    />
                    <span className="min-w-0">
                      <span id={`${ids}-${c}-name`} className="block text-sm font-semibold text-slate-900">
                        {words[c].name}
                      </span>
                      <span id={`${ids}-${c}-hint`} className="block text-xs text-slate-600">
                        {words[c].hint}
                      </span>
                    </span>
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>
        {!email && <p className="text-xs text-slate-600">There is no e-mail address on file, so no code can be sent: add one under Edit details to offer it.</p>}
        <p className="text-xs text-slate-500">A password is never sent by e-mail.</p>
      </form>
    </Dialog>
  );
}
