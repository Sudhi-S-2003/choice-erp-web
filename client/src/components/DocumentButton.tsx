// A printed document's button (0.2.0 D2-48): it opens the owner service's one PDF in a dialog (components/DocumentPdfView.tsx:
// the browser's own viewer on a computer, pdf.js pages on a phone), with Download and Print. Where a document has copies
// (a tax invoice's original, duplicate and triplicate) the dialog switches between them. The button shows only to those the
// route lets through, so nobody is offered a document the server would refuse. Offline, a copy opened before on this device
// is shown (lib/documentPdf.ts); with none, the dialog says it needs a connection the first time.
import { FileText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Permission } from '../auth/permissions.generated';
import { useSession } from '../auth/session';
import { useActor } from '../hooks/useActor';
import { loadDocumentPdf, printBlob, saveBlob, type DocumentRef, type LoadedPdf } from '../lib/documentPdf';
import type { DocumentChoice } from '../lib/documentRefs';
import { toast } from '../store/toast';
import { DocumentPdfView } from './DocumentPdfView';
import { Button, Modal, Segmented } from './ui';

/** Saves or prints a document's PDF without opening it (the kept copy offline), saying plainly what went wrong. */
export function useDocumentFile() {
  const userId = useSession((s) => s.me?.id ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (doc: DocumentRef, how: 'save' | 'print'): Promise<LoadedPdf | null> => {
    setBusy(doc.docKey);
    try {
      const got = await loadDocumentPdf(doc, userId);
      if (how === 'save') saveBlob(got.blob, got.fileName);
      else printBlob(got.blob);
      return got;
    } catch (e) {
      toast.error(e);
      return null;
    } finally {
      setBusy(null);
    }
  };
  return { busy, save: (doc: DocumentRef) => run(doc, 'save'), print: (doc: DocumentRef) => run(doc, 'print') };
}

/** The document in a dialog; with several choices (copies), a switch above it, the first chosen at the start. */
export function DocumentDialog({ open, onClose, title, choices, choiceLabel = 'Copy', children }: { open: boolean; onClose: () => void; title: ReactNode; choices: DocumentChoice[]; choiceLabel?: string; children?: ReactNode }) {
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, choices.length - 1);
  const choice = choices[at];
  const text = typeof title === 'string' ? title : choice?.label ?? 'Document';
  return (
    <Modal
      open={open && !!choice}
      onClose={() => {
        setPicked(0);
        onClose();
      }}
      size="xl"
      title={title}
    >
      {choice && (
        <div className="space-y-3">
          {children}
          {choices.length > 1 && <Segmented ariaLabel={choiceLabel} value={String(at)} options={choices.map((c, i) => ({ value: String(i), label: c.label }))} onChange={(v) => setPicked(Number(v))} />}
          <DocumentPdfView doc={choice.doc} title={choices.length > 1 ? `${text}, ${choice.label}` : text} />
        </div>
      )}
    </Modal>
  );
}

export interface DocumentButtonProps {
  /** The button's words ("Receipt PDF") */
  label: ReactNode;
  /** The dialog's title ("Receipt RCT-00012") */
  title: string;
  /** The document, or its copies to choose from */
  doc: DocumentRef | DocumentChoice[];
  /** The route's permissions (DESK_ACCESS); without one, no button */
  access: readonly Permission[];
  /** A second set the route also needs (the PO's cost view) */
  alsoNeeds?: readonly Permission[];
  icon?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'secondary' | 'primary' | 'ghost';
  className?: string;
  /**
   * What the document still waits for before it can be printed (0.2.0 step 4-5: its number from Tally, or an invoice's IRN),
   * in words (lib/docNo.ts printWaitsText); null or absent: it may be printed. While it waits the button shows, disabled, with
   * the reason as its hint and in its accessible name, so nobody is offered a print the owner service would refuse
   * (409 NUMBER_PENDING).
   */
  waitsFor?: string | null;
}

export function DocumentButton({ label, title, doc, access, alsoNeeds, icon, size = 'sm', variant = 'secondary', className, waitsFor }: DocumentButtonProps) {
  const actor = useActor();
  const [open, setOpen] = useState(false);
  if (!actor.can(access) || (alsoNeeds && !actor.can(alsoNeeds))) return null;
  if (waitsFor) {
    return (
      <Button variant={variant} size={size} offline="ok" className={className} disabled tooltip={waitsFor} data-waits-for="">
        {icon ?? <FileText className="h-4 w-4" aria-hidden />} {label}
        <span className="sr-only">: {waitsFor}</span>
      </Button>
    );
  }
  const choices = Array.isArray(doc) ? doc : [{ label: title, doc }];
  return (
    <>
      <Button variant={variant} size={size} offline="ok" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {icon ?? <FileText className="h-4 w-4" aria-hidden />} {label}
      </Button>
      <DocumentDialog open={open} onClose={() => setOpen(false)} title={title} choices={choices} />
    </>
  );
}
