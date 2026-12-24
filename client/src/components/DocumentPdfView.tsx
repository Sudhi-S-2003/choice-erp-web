// The server's printed documents (0.2.0 D2-48) in the shared preview (preview.tsx): the PDF itself, so what staff see is exactly
// what is printed and e-mailed. No HTML copy of a document is ever printed or saved from here.
import { useState } from 'react';
import { useSession } from '../auth/session';
import { useFetchedFile } from '../hooks/useFetchedFile';
import { loadDocumentPdf, type DocumentRef } from '../lib/documentPdf';
import type { DocumentChoice } from '../lib/documentRefs';
import { lowerFirst } from '../lib/format';
import { LoadFailed } from './messages';
import { fillsDialog, PdfPreview, SWITCH_ROW } from './preview';
import { Segmented } from './ui';

export function DocumentPdfView({ doc, title, height }: { doc: DocumentRef; title: string; height?: string }) {
  const userId = useSession((s) => s.me?.id ?? '');
  const { file, error, retry } = useFetchedFile(JSON.stringify([doc.path, doc.docKey, doc.query ?? {}, userId]), () => loadDocumentPdf(doc, userId));
  if (error) return <LoadFailed error={error} onRetry={retry} what={lowerFirst(title)} />;
  return <PdfPreview file={file} title={title} height={height} note={file?.offline ? 'The copy kept on this device, opened while offline.' : file?.note} />;
}

/** A document that has copies (a tax invoice's original, duplicate and triplicate): a switch, and the one chosen. */
export function DocumentCopies({ choices, title, label = 'Copy', height }: { choices: DocumentChoice[]; title: string; label?: string; height?: string }) {
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, choices.length - 1);
  const choice = choices[at];
  if (!choice) return null;
  if (choices.length === 1) return <DocumentPdfView doc={choice.doc} title={title} height={height} />;
  return (
    <div className="space-y-3">
      <Segmented ariaLabel={label} value={String(at)} options={choices.map((c, i) => ({ value: String(i), label: c.label }))} onChange={(v) => setPicked(Number(v))} />
      <DocumentPdfView doc={choice.doc} title={`${title}, ${choice.label}`} height={height ?? fillsDialog(SWITCH_ROW)} />
    </div>
  );
}
