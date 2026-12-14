// The one confirmation box (store/confirm.ts), for its three kinds. Keys in one place (`confirmAnswer`):
// - a plain `confirm()`: Y or Ctrl+A say yes (Tally's Yes and Accept);
// - `confirmDelete`: D deletes or deactivates (Y and Ctrl+A do not);
// - `confirmFinal`: F posts (Y and Ctrl+A do not, so a Tally habit cannot post);
// - every kind: N or Esc say no. Enter presses the focused button only: Cancel, for a delete, a final post and any danger
//   question, so Enter on Cancel sends nothing.
import { useConfirm, type ConfirmKind, type OpenRequest } from '../store/confirm';
import { keyHint } from '../keyboard/keys';
import { ButtonKey } from './ButtonKey';
import { Dialog } from './Dialog';
import { FinalReviewView } from './FinalReview';
import { Button } from './ui';

/** The keys a confirmation answers, by physical key: yes, no, or not this box's key (Enter is never an answer). */
export function confirmAnswer(kind: ConfirmKind, e: { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): 'yes' | 'no' | null {
  if (e.altKey || e.shiftKey || e.metaKey) return null;
  if (!e.ctrlKey && e.code === 'KeyN') return 'no';
  if (kind === 'final') return !e.ctrlKey && e.code === 'KeyF' ? 'yes' : null;
  if (kind === 'delete') return !e.ctrlKey && e.code === 'KeyD' ? 'yes' : null;
  return (!e.ctrlKey && e.code === 'KeyY') || (e.ctrlKey && e.code === 'KeyA') ? 'yes' : null;
}

/** Cancel starts focused for a delete, a final post and a danger question. */
export const cancelFirst = (kind: ConfirmKind, tone: string | undefined) => kind !== 'plain' || tone === 'danger';

export function ConfirmDialog() {
  const request = useConfirm((s) => s.request);
  const sending = useConfirm((s) => s.sending);
  const failed = useConfirm((s) => s.failed);
  const settle = useConfirm((s) => s.settle);
  if (!request) return null;
  return <ConfirmBox request={request} sending={sending} failed={failed} settle={settle} />;
}

/** The box itself, from the store's state (rendered by the tests too). */
export function ConfirmBox({ request, sending, failed, settle }: { request: OpenRequest; sending: boolean; failed: boolean; settle: (ok: boolean) => void }) {
  const { kind } = request;
  const safe = cancelFirst(kind, request.tone);
  const touch = 'min-h-[48px] sm:min-h-0';
  const hint = kind === 'final' ? keyHint('confirmFinal') : kind === 'delete' ? keyHint('confirmDelete') : null;

  return (
    <Dialog
      key={request.id}
      open
      size={kind === 'final' ? 'md' : 'sm'}
      role={kind === 'plain' && !safe ? 'dialog' : 'alertdialog'}
      title={request.title}
      subtitle={request.message}
      dismissible={!sending}
      onClose={() => settle(false)}
      onKeyDown={(e) => {
        const answer = confirmAnswer(kind, e);
        if (!answer) return;
        e.preventDefault();
        e.stopPropagation();
        settle(answer === 'yes');
      }}
      footer={
        <>
          <Button variant="secondary" className={touch} disabled={sending} onClick={() => settle(false)} data-autofocus={safe ? true : undefined} data-confirm-cancel>
            {request.cancelLabel ?? 'Cancel'}
          </Button>
          <Button
            variant={request.tone ?? 'primary'}
            className={touch}
            busy={sending}
            busyLabel="Sending…"
            onClick={() => settle(true)}
            data-primary
            data-confirm-yes
            data-autofocus={safe ? undefined : true}
            offline="ok"
          >
            {request.confirmLabel}
            {hint && <ButtonKey>{hint}</ButtonKey>}
          </Button>
        </>
      }
    >
      {kind === 'final' && request.review ? <FinalReviewView review={request.review} failed={failed} /> : undefined}
    </Dialog>
  );
}
