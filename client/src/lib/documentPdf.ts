// A printed document's PDF (0.2.0 D2-48): always the server's one file, the same that is printed, downloaded and e-mailed.
// The web keeps no document template of its own. Online, the PDF is fetched with the signed-in session (the owner's route
// checks the person: permission, company, and any narrower scope) and a copy is kept for an offline reprint (lib/pdfStore.ts);
// with no connection, the kept copy is used, or the person is told plainly that the document needs a connection the first time.
import { download } from '../api/client';
import { ApiError } from '../api/errors';
import { pdfStore, type PdfStore } from './pdfStore';

export interface DocumentRef {
  /** The owner's PDF route, as endpoints.ts names it */
  path: string;
  query?: Record<string, string>;
  /** What the offline copy is kept under: the document's kind, id and copy (e.g. "invoice:<orderId>:ALL") */
  docKey: string;
}

export interface LoadedPdf {
  blob: Blob;
  fileName: string;
  /** The kept copy, read while offline */
  offline: boolean;
}

export const NOT_KEPT_MESSAGE = 'This document has not been opened on this device yet: it needs a connection the first time.';

const isConnectionError = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.code === 'NETWORK' || e.code === 'OFFLINE');

export async function loadDocumentPdf(
  ref: DocumentRef,
  userId: string,
  deps: { fetch: typeof download; store: PdfStore } = { fetch: download, store: pdfStore },
): Promise<LoadedPdf> {
  try {
    const got = await deps.fetch(ref.path, { query: ref.query });
    const blob = got.blob.type === 'application/pdf' ? got.blob : new Blob([got.blob], { type: 'application/pdf' });
    const fileName = got.fileName ?? `${ref.docKey.replace(/[^A-Za-z0-9.-]+/g, '-')}.pdf`;
    await deps.store.keep(userId, ref.docKey, blob, fileName).catch(() => undefined);
    return { blob, fileName, offline: false };
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    const kept = await deps.store.get(userId, ref.docKey).catch(() => undefined);
    if (kept) return { blob: kept.blob, fileName: kept.fileName, offline: true };
    throw new ApiError({ status: 0, code: 'NOT_KEPT', message: NOT_KEPT_MESSAGE });
  }
}

/** A phone or small touch screen: its browser shows no PDF in a frame (Android Chrome), so pages are drawn with pdf.js. */
export const isPhone = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse) and (max-width: 1023px)').matches;

/** Saves the file under its own name. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Prints the PDF: on a computer through a hidden frame (the blob is same-origin, so the frame may print), on a phone by
 * opening it in the phone's own PDF viewer, which has its print and share. The blob URL is revoked afterwards.
 */
export function printBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  if (isPhone()) {
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.setAttribute('aria-hidden', 'true');
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } finally {
      // Kept until the print dialog has had the file, then removed with its URL
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    }
  };
  document.body.appendChild(frame);
}
