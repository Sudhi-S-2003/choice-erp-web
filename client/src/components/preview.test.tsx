// The shared preview: one bar and one box for a PDF and a picture, on a computer and on a touch screen. Drawn on the server (no
// DOM), so a blob has no address yet: what is checked is which viewer, which buttons and which words each case gets.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawsPdf } from '../lib/documentPdf';
import { FilePreview, fillsDialog, PdfPreview, PictureButton, PicturePreview, zoomStep } from './preview';

const PDF = { blob: new Blob(['%PDF'], { type: 'application/pdf' }), fileName: 'a.pdf' };
const PHOTO = { blob: new Blob(['x'], { type: 'image/jpeg' }), fileName: 'a.jpg' };
const screen = (touch: boolean, pdfViewerEnabled = true) => vi.stubGlobal('window', { navigator: { pdfViewerEnabled }, matchMedia: () => ({ matches: touch }) });
const html = renderToStaticMarkup;

afterEach(() => vi.unstubAllGlobals());

describe('a PDF', () => {
  it('is drawn here on a phone, a tablet and a browser with no viewer of its own; a computer uses its own', () => {
    screen(false);
    expect(drawsPdf()).toBe(false);
    screen(true);
    expect(drawsPdf()).toBe(true);
    screen(false, false);
    expect(drawsPdf()).toBe(true);
  });

  it('drawn here it has zoom; the browser’s own viewer has its own', () => {
    screen(true);
    expect(html(<PdfPreview file={PDF} title="Invoice" />)).toContain('aria-label="Zoom in"');
    screen(false);
    expect(html(<PdfPreview file={PDF} title="Invoice" />)).not.toContain('Zoom in');
  });

  it('on its way: the words, and Download and Print wait', () => {
    const out = html(<PdfPreview file={null} title="Invoice" />);
    expect(out).toContain('Preparing the PDF…');
    expect(out.match(/disabled=""/g)).toHaveLength(2);
  });

  it('that cannot be shown here can still be saved', () => {
    const out = html(<PdfPreview file={null} title="Papers" cannotShow="Use Download." onDownload={() => undefined} />);
    expect(out).toContain('Use Download.');
    expect(out).not.toContain('Preparing');
    expect(out.match(/disabled=""/g)).toHaveLength(1);
  });
});

describe('a picture', () => {
  it('shows whole, with zoom, and Download only when it has a name', () => {
    const out = html(<PicturePreview url="blob:a" alt="Cheque 12" />);
    expect(out).toContain('100%');
    expect(out).not.toContain('Download');
    expect(html(<PicturePreview url="blob:a" alt="Cheque 12" fileName="cheque.jpg" />)).toContain('Download');
  });

  it('zooms in steps and stops at both ends', () => {
    expect([zoomStep(1, 1), zoomStep(2, -1), zoomStep(1, -1), zoomStep(4, 1)]).toEqual([1.5, 1.5, 1, 4]);
  });

  it('the small one opens large once it is there, and says when it could not load', () => {
    expect(html(<PictureButton url="blob:a" alt="Cheque" />)).toContain('Cheque. Open it large');
    expect(html(<PictureButton url={null} alt="Cheque" />)).toContain('disabled');
    expect(html(<PictureButton url={null} alt="Cheque" failed="No photo" />)).not.toContain('<button');
  });
});

it('a scanned file is shown by its own type', () => {
  expect(html(<FilePreview file={PDF} title="Scan" />)).toContain('Print');
  expect(html(<FilePreview file={PHOTO} title="Scan" waiting="Loading…" />)).not.toContain('Print');
});

it('fills the dialog less what else stands in it', () => {
  expect(fillsDialog()).toBe('max(18rem, calc(88dvh - 10.5rem))');
  expect(fillsDialog(4.5)).toBe('max(18rem, calc(88dvh - 15rem))');
});
