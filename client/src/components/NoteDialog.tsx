// The app's note dialog (store/noteDialog.ts): a reason or note for approve / reject / cancel / recheck.
// A bottom sheet on phones with 48px targets; Enter confirms, Shift+Enter adds a line, Esc cancels (the shared Dialog closes
// only this one, even over another dialog).
import { useEffect, useState } from 'react';
import { useNoteDialog } from '../store/noteDialog';
import { Dialog } from './Dialog';
import { Button, TextArea } from './ui';

export function NoteDialog() {
  const { request, close } = useNoteDialog();
  const [note, setNote] = useState('');
  useEffect(() => setNote(request?.initial ?? ''), [request]);
  if (!request) return null;

  const trimmed = note.trim();
  const blocked = request.required !== false && !trimmed;
  const confirm = () => !blocked && close(trimmed);
  const touch = 'min-h-[48px] sm:min-h-0';

  return (
    <Dialog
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
              confirm();
            }
          }}
        />
      </label>
    </Dialog>
  );
}
