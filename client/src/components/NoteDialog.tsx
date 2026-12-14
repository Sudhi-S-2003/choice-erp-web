// The app's note dialog (store/noteDialog.ts): a reason or note for approve / reject / cancel / recheck, on the one
// confirmation host. A bottom sheet on phones with 48px targets; Shift+Enter adds a line, Esc cancels (the shared Dialog
// closes only this one). Enter in the field confirms a required reason (typing one is deliberate); on an optional note or
// the last step of a final post (`review`) it moves to Cancel instead, so a bare Enter never confirms. Out of the field,
// N cancels, and on a final step F confirms (D2-50, the keys of `confirmFinal`).
import { useEffect, useRef, useState } from 'react';
import { keyHint } from '../keyboard/keys';
import { noteEnter, useNoteDialog, type NoteRequest } from '../store/noteDialog';
import { confirmAnswer } from './ConfirmDialog';
import { ButtonKey } from './ButtonKey';
import { Dialog } from './Dialog';
import { FinalReviewView } from './FinalReview';
import { Button, TextArea } from './ui';

export function NoteDialog() {
  const { request, close } = useNoteDialog();
  if (!request) return null;
  return <NoteBox request={request} close={close} />;
}

/** The box itself, from the store's request (rendered by the tests too). */
export function NoteBox({ request, close }: { request: NoteRequest; close: (note: string | null) => void }) {
  const [note, setNote] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setNote(request.initial ?? ''), [request]);

  const trimmed = note.trim();
  const blocked = request.required !== false && !trimmed;
  const confirm = () => !blocked && close(trimmed);
  const touch = 'min-h-[48px] sm:min-h-0';
  const final = Boolean(request.review);

  return (
    <Dialog
      open
      onClose={() => close(null)}
      size={final ? 'md' : 'sm'}
      role={final || request.tone === 'danger' ? 'alertdialog' : 'dialog'}
      title={request.title}
      subtitle={request.message}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLTextAreaElement) return;
        const answer = confirmAnswer(final ? 'final' : 'plain', e);
        if (answer === 'no' || (answer === 'yes' && final)) {
          e.preventDefault();
          e.stopPropagation();
          if (answer === 'no') close(null);
          else confirm();
        }
      }}
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" className={touch} onClick={() => close(null)} data-confirm-cancel>
            Cancel
          </Button>
          <Button variant={final ? 'warning' : request.tone ?? 'primary'} className={touch} disabled={blocked} onClick={confirm} data-confirm-yes>
            {request.confirmLabel ?? 'Confirm'}
            {final && <ButtonKey>{keyHint('confirmFinal')}</ButtonKey>}
          </Button>
        </>
      }
    >
      {request.review && (
        <div className="mb-4">
          <FinalReviewView review={request.review} />
        </div>
      )}
      <label className="block">
        <span className="label">
          {request.label ?? 'Note'}
          {request.required === false && <span className="ml-1 normal-case tracking-normal text-slate-400">(optional)</span>}
        </span>
        <TextArea
          data-autofocus
          minRows={3}
          large
          className="sm:text-sm"
          placeholder={request.placeholder}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (noteEnter(request) === 'confirm') confirm();
              else cancelRef.current?.focus();
            }
          }}
        />
      </label>
    </Dialog>
  );
}
