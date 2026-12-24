// The one way the web shows a file (26 Dec 2026): every PDF, scan, photo and guide picture, on a phone, a tablet and a computer.
//   PdfPreview      a PDF: the browser's own viewer on a computer; its pages drawn here, with zoom, where a browser shows none in a page
//   PicturePreview  a picture, whole at first, with zoom
//   FilePreview     either, by the file's own type (a scanned original)
//   PictureButton   a small picture that opens large
// Each has the same bar (a note, zoom, Download, Print) and one box of one height, so only what is shown scrolls. They fetch
// nothing: hooks/useFetchedFile.ts reads a file with the session, and DocumentPdfView.tsx is the server's printed documents on this.
import { Download, ImageOff, Printer, ZoomIn, ZoomOut } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useBlobUrl } from '../hooks/useFetchedFile';
import { drawsPdf, printBlob, saveBlob, saveUrl } from '../lib/documentPdf';
import { Dialog } from './Dialog';
import { Notice } from './messages';
import { Button } from './ui';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** The height that fills a dialog, so only the file scrolls; `more` (rem) is what else the dialog holds: a switch, a footer. */
export const fillsDialog = (more = 0) => `max(18rem, calc(88dvh - ${10.5 + more}rem))`;
/** The height of a preview that stands among other parts of a page or dialog. */
export const AMONG_OTHERS = 'max(18rem, 60dvh)';
/** What a switch above the preview takes, and a dialog's row of buttons below it */
export const SWITCH_ROW = 4.5;
export const FOOTER_ROW = 4;

const BOX = 'rounded-xl border border-slate-200 bg-slate-100';
const ZOOMS = [1, 1.5, 2, 3, 4];

/** The next step of the zoom, or the last one it has. */
export const zoomStep = (zoom: number, by: 1 | -1) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + by))];

function PreviewBar({ note, zoom, onZoom, children }: { note?: ReactNode; zoom?: number; onZoom?: (zoom: number) => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {note && <span className="mr-auto w-full text-xs text-amber-700 sm:w-auto">{note}</span>}
      {zoom !== undefined && onZoom && (
        <div role="group" aria-label="Zoom" className={cx('flex items-center', !note ? 'mr-auto' : 'max-sm:mr-auto')}>
          <Button variant="ghost" offline="ok" className="px-2.5" aria-label="Zoom out" disabled={zoom === ZOOMS[0]} onClick={() => onZoom(zoomStep(zoom, -1))}>
            <ZoomOut className="h-4 w-4" aria-hidden />
          </Button>
          <Button variant="ghost" offline="ok" className="w-16 px-1 tabular-nums" aria-label={`Zoom ${zoom * 100} %. Show it whole`} onClick={() => onZoom(1)}>
            {zoom * 100}%
          </Button>
          <Button variant="ghost" offline="ok" className="px-2.5" aria-label="Zoom in" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => onZoom(zoomStep(zoom, 1))}>
            <ZoomIn className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      )}
      {children}
    </div>
  );
}

/** The box a zoomed file scrolls in, both ways (a finger, the wheel, the arrow keys); a zoom keeps its middle in the middle. */
function ZoomBox({ zoom, height, label, whole, children }: { zoom: number; height: string; label: string; whole?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(zoom);
  useLayoutEffect(() => {
    const el = box.current;
    const by = zoom / before.current;
    before.current = zoom;
    if (!el || by === 1) return;
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * by - el.clientWidth / 2;
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * by - el.clientHeight / 2;
  }, [zoom]);
  const size = `${zoom * 100}%`;
  return (
    <div
      ref={box}
      data-preview-box
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cx(BOX, 'overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500')}
      style={{ height }}
    >
      <div style={{ width: size, height: whole ? size : undefined }}>{children}</div>
    </div>
  );
}

/** The place of a file that is still on its way. */
export function PreviewWaiting({ height = fillsDialog(), children }: { height?: string; children: ReactNode }) {
  return (
    <div role="status" className="flex items-center justify-center rounded-xl bg-slate-100 px-4 text-center text-sm text-slate-600" style={{ height }}>
      {children}
    </div>
  );
}

/** Wide enough to stay sharp when a phone zooms in, small enough for its memory. */
const PAGE_PIXELS = 1600;

/**
 * pdf.js, loaded only when a PDF opens, draws each page into a canvas. Only the pages near the box hold one: a trip's papers can
 * be 200 pages, more than a phone's memory takes at once. The others keep their place, so the scroll bar stays true.
 * Memoized: a zoom, or the screen around it, never draws the pages again.
 */
const PdfPages = memo(function PdfPages({ blob }: { blob: Blob }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let close: (() => void) | undefined;
    const host = box.current;
    const fail = () => !cancelled && setFailed(true);
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const opening = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
      close = () => void opening.destroy();
      const doc = await opening.promise;
      if (cancelled || !host) return close();
      const near = new Set<Element>();
      const draw = async (place: HTMLElement, n: number) => {
        const page = await doc.getPage(n);
        const pixels = Math.max(PAGE_PIXELS, (host.clientWidth || 360) * (window.devicePixelRatio || 1));
        const viewport = page.getViewport({ scale: Math.min(pixels, 2 * PAGE_PIXELS) / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = '100%';
        await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
        if (!cancelled && near.has(place)) place.replaceChildren(canvas);
      };
      const watcher = new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) {
            if (isIntersecting && !near.has(target)) {
              near.add(target);
              draw(target as HTMLElement, Number((target as HTMLElement).dataset.page)).catch(fail);
            } else if (!isIntersecting) {
              near.delete(target);
              target.replaceChildren();
            }
          }
        },
        { root: host.closest('[data-preview-box]'), rootMargin: '800px 0px' },
      );
      close = () => {
        watcher.disconnect();
        void opening.destroy();
      };
      for (let n = 1; n <= doc.numPages && !cancelled; n++) {
        const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 });
        if (cancelled) return;
        const place = document.createElement('div');
        place.dataset.page = String(n);
        place.style.aspectRatio = `${width} / ${height}`;
        place.className = 'mb-2 overflow-hidden rounded bg-white shadow-card';
        place.setAttribute('role', 'img');
        place.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
        host.appendChild(place);
        watcher.observe(place);
      }
    })().catch(fail);
    return () => {
      cancelled = true;
      close?.();
      host?.replaceChildren();
    };
  }, [blob]);
  return failed ? <Notice tone="neutral">The pages could not be shown here; use Print or Download to open the PDF.</Notice> : <div ref={box} className="p-2" />;
});

export interface PreviewFile {
  blob: Blob;
  fileName: string;
}

export interface PdfPreviewProps {
  /** Null while it is on its way */
  file: PreviewFile | null;
  title: string;
  height?: string;
  waiting?: ReactNode;
  note?: ReactNode;
  /** Said in place of a file that cannot be shown here; Download still works */
  cannotShow?: ReactNode;
  /** What Download saves, when that is not this one file (a stop's original files), and its hint */
  onDownload?: () => void;
  downloadHint?: string;
  printLabel?: string;
}

export function PdfPreview({ file, title, height = fillsDialog(), waiting = 'Preparing the PDF…', note, cannotShow, onDownload, downloadHint, printLabel = 'Print' }: PdfPreviewProps) {
  const drawn = drawsPdf();
  const url = useBlobUrl(drawn ? null : file?.blob);
  const [zoom, setZoom] = useState(1);
  return (
    <div className="space-y-2">
      <PreviewBar note={note} {...(drawn && file ? { zoom, onZoom: setZoom } : {})}>
        <Button variant="secondary" offline="ok" disabled={!file && !cannotShow} tooltip={downloadHint} onClick={onDownload ?? (() => file && saveBlob(file.blob, file.fileName))}>
          <Download className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Download</span>
        </Button>
        <Button offline="ok" disabled={!file} onClick={() => file && printBlob(file.blob)}>
          <Printer className="h-4 w-4" aria-hidden /> {printLabel}
        </Button>
      </PreviewBar>
      {cannotShow ? (
        <Notice tone="neutral">{cannotShow}</Notice>
      ) : !file || (!drawn && !url) ? (
        <PreviewWaiting height={height}>{waiting}</PreviewWaiting>
      ) : drawn ? (
        <ZoomBox zoom={zoom} height={height} label={title}>
          <PdfPages blob={file.blob} />
        </ZoomBox>
      ) : (
        // The page as wide as the box, its strip of small pages closed (the viewer's menu opens it)
        <iframe title={title} src={`${url}#navpanes=0&view=FitH`} className="block w-full rounded-xl border border-slate-200 bg-white" style={{ height }} />
      )}
    </div>
  );
}

export interface PicturePreviewProps {
  /** An address the browser can show by itself (blob, data, https) */
  url: string;
  alt: string;
  height?: string;
  /** With it, a Download button that saves under this name */
  fileName?: string;
}

export function PicturePreview({ url, alt, height = fillsDialog(), fileName }: PicturePreviewProps) {
  const [zoom, setZoom] = useState(1);
  return (
    <div className="space-y-2">
      <PreviewBar zoom={zoom} onZoom={setZoom}>
        {fileName && (
          <Button variant="secondary" offline="ok" onClick={() => saveUrl(url, fileName)}>
            <Download className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Download</span>
          </Button>
        )}
      </PreviewBar>
      <ZoomBox zoom={zoom} height={height} label={alt} whole>
        <img src={url} alt={alt} onDoubleClick={() => setZoom(zoom === 1 ? 2 : 1)} className="block h-full w-full object-contain" />
      </ZoomBox>
    </div>
  );
}

/** A file of either kind, by its own type: a picture, else a PDF. */
export function FilePreview({ file, title, height, waiting }: { file: PreviewFile | null; title: string; height?: string; waiting?: ReactNode }) {
  const picture = !!file?.blob.type.startsWith('image/');
  const url = useBlobUrl(picture ? file?.blob : null);
  if (!picture) return <PdfPreview file={file} title={title} height={height} waiting={waiting} />;
  return url && file ? <PicturePreview url={url} alt={title} height={height} fileName={file.fileName} /> : <PreviewWaiting height={height}>{waiting}</PreviewWaiting>;
}

export interface PictureButtonProps {
  /** Null while it is on its way */
  url: string | null;
  alt: string;
  /** What the large one is called; `alt` when left out */
  title?: string;
  subtitle?: string;
  fileName?: string;
  /** Said in its place when it could not load */
  failed?: ReactNode;
  onError?: () => void;
  /** `cover` fills the box and trims the edges; `contain` shows all of it */
  fit?: 'cover' | 'contain';
  /** The small one's size */
  className?: string;
  style?: CSSProperties;
}

export function PictureButton({ url, alt, title = alt, subtitle, fileName, failed, onError, fit = 'cover', className, style }: PictureButtonProps) {
  const [large, setLarge] = useState(false);
  if (failed) {
    return (
      <span className={cx('flex flex-col items-center justify-center gap-1 p-2 text-center text-xs text-slate-600', BOX, className)} style={style}>
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden />
        {failed}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setLarge(true)}
        disabled={!url}
        aria-haspopup="dialog"
        aria-label={url ? `${alt}. Open it large` : `${alt}: loading`}
        className={cx('block overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 enabled:cursor-zoom-in', BOX, className)}
        style={style}
      >
        {url ? <img src={url} alt={alt} onError={onError} className={cx('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')} /> : <span className="block h-full w-full motion-safe:animate-pulse" aria-hidden />}
      </button>
      {large && url && (
        <Dialog open size="xl" title={title} subtitle={subtitle} onClose={() => setLarge(false)}>
          <PicturePreview url={url} alt={alt} fileName={fileName} />
        </Dialog>
      )}
    </>
  );
}
