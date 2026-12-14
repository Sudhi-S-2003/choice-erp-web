// The one way the web shows, prints and saves a printed document (0.2.0 D2-48): the server's PDF itself, so what staff see is
// exactly what is printed and e-mailed. A computer shows it in the browser's own PDF viewer (a frame: search, zoom and print
// for free); a phone draws its pages with pdf.js, loaded only when a document opens (Android Chrome shows no PDF in a frame).
// No HTML copy of a document is ever printed or saved from here.
import { Download, Printer } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../auth/session';
import { isPhone, loadDocumentPdf, printBlob, saveBlob, type DocumentRef, type LoadedPdf } from '../lib/documentPdf';
import { LoadFailed, Notice } from './messages';
import { Button } from './ui';

/** pdf.js draws each page into a canvas, at the width of the box. */
function PdfPages({ blob }: { blob: Blob }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  useEffect(() => {
    let cancelled = false;
    const host = box.current;
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
      for (let n = 1; n <= doc.numPages && !cancelled; n++) {
        const page = await doc.getPage(n);
        const width = host?.clientWidth || 360;
        const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * (window.devicePixelRatio || 1) });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = '100%';
        canvas.className = 'mb-2 rounded bg-white shadow-card';
        canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
        await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
        if (!cancelled) host?.appendChild(canvas);
      }
    })().catch((e) => !cancelled && setFailed(e instanceof Error ? e : new Error(String(e))));
    return () => {
      cancelled = true;
      host?.replaceChildren();
    };
  }, [blob]);
  return failed ? <Notice tone="neutral">The pages could not be shown here; use Print or Download to open the PDF.</Notice> : <div ref={box} className="w-full" />;
}

export function DocumentPdfView({ doc, title, height = '75vh' }: { doc: DocumentRef; title: string; height?: string }) {
  const userId = useSession((s) => s.me?.id ?? '');
  const [loaded, setLoaded] = useState<LoadedPdf | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const phone = isPhone();

  const load = useCallback(() => {
    setError(null);
    setLoaded(null);
    loadDocumentPdf(doc, userId).then(setLoaded, (e) => setError(e instanceof Error ? e : new Error(String(e))));
    // The document's key decides what is fetched
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.path, doc.docKey, JSON.stringify(doc.query ?? {}), userId]);

  useEffect(load, [load]);

  // The frame's URL lives as long as the view, then is revoked
  useEffect(() => {
    if (!loaded || phone) return;
    const next = URL.createObjectURL(loaded.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [loaded, phone]);

  if (error) return <LoadFailed error={error} onRetry={load} what={title.toLowerCase()} />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {loaded?.offline && <span className="mr-auto text-xs text-amber-700">The copy kept on this device, opened while offline.</span>}
        <Button variant="secondary" offline="ok" disabled={!loaded} onClick={() => loaded && saveBlob(loaded.blob, loaded.fileName)}>
          <Download className="h-4 w-4" /> Download
        </Button>
        <Button offline="ok" disabled={!loaded} onClick={() => loaded && printBlob(loaded.blob)}>
          <Printer className="h-4 w-4" /> Print
        </Button>
      </div>
      {!loaded ? (
        <div className="flex items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-500" style={{ height }}>
          Preparing the PDF…
        </div>
      ) : phone ? (
        <div className="rounded-xl bg-slate-100 p-2">
          <PdfPages blob={loaded.blob} />
        </div>
      ) : (
        url && <iframe title={title} src={url} className="w-full rounded-xl border border-slate-200 bg-white" style={{ height }} />
      )}
    </div>
  );
}
