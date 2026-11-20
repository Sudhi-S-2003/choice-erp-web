// Mounted once at the root (real/RealApp.tsx): the dialogs that `confirm()` and `askNote()` open.
import { ConfirmDialog } from './ConfirmDialog';
import { NoteDialog } from './NoteDialog';

export function DialogHost() {
  return (
    <>
      <NoteDialog />
      <ConfirmDialog />
    </>
  );
}
