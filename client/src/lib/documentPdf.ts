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
  /** Why an e-Invoice or e-Way Bill is our own print and not the government provider's PDF; null when it is the one asked for */
  note: string | null;
}

/** X-Own-Print of the e-Invoice and e-Way Bill PDF routes (0.3.0 part C), in words. */
const OWN_PRINT: Record<string, string> = {
  TEST: 'Our own print: this is a test document, with no government PDF.',
  CANCELLED: 'Our own print: this document is cancelled.',
  LIMIT: "Our own print: today's limit of government calls is reached. Open it tomorrow for the government PDF.",
  UNAVAILABLE: 'Our own print: the government PDF could not be fetched just now. Try again in a minute.',
};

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
    return { blob, fileName, offline: false, note: OWN_PRINT[got.headers.get('X-Own-Print') ?? ''] ?? null };
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    const kept = await deps.store.get(userId, ref.docKey).catch(() => undefined);
    if (kept) return { blob: kept.blob, fileName: kept.fileName, offline: true, note: null };
    throw new ApiError({ status: 0, code: 'NOT_KEPT', message: NOT_KEPT_MESSAGE });
  }
}

/**
 * Several PDFs as one, page after page, to look through and print together. The pages are the server's own, copied as they
 * are; the joined file is new, so the document check does not know it: what is saved or sent stays the server's own file.
 */
export async function joinPdfs(files: readonly Blob[], title: string): Promise<Blob> {
  if (files.length === 1) return files[0];
  const { PDFDocument } = await import('pdf-lib');
  const all = await PDFDocument.create();
  all.setTitle(title);
  for (const file of files) {
    const one = await PDFDocument.load(await file.arrayBuffer());
    for (const page of await all.copyPages(one, one.getPageIndices())) all.addPage(page);
  }
  return new Blob([await all.save()], { type: 'application/pdf' });
}

/**
 * Whether a PDF's pages are drawn here with pdf.js: on a phone or tablet, whose browser shows no PDF inside a page (Android) or
 * its first page only (iPad), and in a browser whose own viewer is switched off.
 */
export const drawsPdf = () => typeof window !== 'undefined' && (window.navigator?.pdfViewerEnabled === false || !!window.matchMedia?.('(pointer: coarse)').matches);

/** Saves the file under its own name. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  saveUrl(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The same for a file that already has an address (a picture on the screen). */
export function saveUrl(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Prints the PDF: on a computer through a hidden frame (the blob is same-origin, so the frame may print), on a phone or tablet by
 * opening it in its own PDF viewer, which has its print and share. The blob URL is revoked afterwards.
 */
export function printBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  if (drawsPdf()) {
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
