// The app's note dialog (store/noteDialog.ts): a reason or note for approve / reject / cancel / recheck.
// A bottom sheet on phones with 48px targets; Enter confirms, Shift+Enter adds a line, Escape cancels.
import { useEffect, useState } from 'react';
import { useNoteDialog } from '../store/noteDialog';
import { Button, Modal } from './ui';

export function NoteDialog() {
  const { request, close } = useNoteDialog();
  const [note, setNote] = useState('');
  useEffect(() => setNote(request?.initial ?? ''), [request]);
  useEffect(() => {
    if (!request) return;
    // Capture phase, so Escape closes only this dialog and not a modal underneath it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [request, close]);
  if (!request) return null;

  const trimmed = note.trim();
  const blocked = request.required !== false && !trimmed;
  const confirm = () => !blocked && close(trimmed);
  const touch = 'min-h-[48px] sm:min-h-0';

  return (
    <Modal
      open
      onClose={() => close(null)}
      size="sm"
      title={request.title}
      subtitle={request.message}
      footer={
        <>
          <Button variant="secondary" className={touch} onClick={() => close(null)}>
            Cancel
          </Button>
          <Button variant={request.tone ?? 'primary'} className={touch} disabled={blocked} onClick={confirm}>
            {request.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <label className="block">
        <span className="label">
          {request.label ?? 'Note'}
          {request.required === false && <span className="ml-1 normal-case tracking-normal text-slate-400">(optional)</span>}
        </span>
        <textarea
          autoFocus
          rows={3}
          className="input text-base sm:text-sm"
          placeholder={request.placeholder}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              confirm();
            }
          }}
        />
      </label>
    </Modal>
  );
}
