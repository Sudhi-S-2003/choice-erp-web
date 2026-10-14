// One-click PDF downloads: renders document sheets off-screen at A4 width, rasterises each with
// html2canvas and merges them into a single jsPDF file. The libraries are loaded on first use so
// they stay out of the main bundle. Sheets must be plain props-driven components (no router or
// React Query context) because they render in a detached root.
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

/** A4 at 96 dpi. */
const PAGE_PX = 794;

/** One paint; the timeout covers background tabs, where requestAnimationFrame is paused. */
const nextFrame = () =>
  new Promise<void>((r) => {
    requestAnimationFrame(() => r());
    setTimeout(r, 50);
  });

/** Waits for fonts, async QR codes (rendered with data-pending until ready) and images. */
async function settle(host: HTMLElement) {
  await document.fonts?.ready;
  const until = Date.now() + 8000;
  while (host.querySelector('[data-pending]') && Date.now() < until) await new Promise((r) => setTimeout(r, 30));
  await Promise.all(
    Array.from(host.querySelectorAll('img')).map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))),
  );
  await nextFrame();
  await nextFrame();
}

export const pdfFileName = (...parts: string[]) => `${parts.join('_').replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`;

/**
 * Downloads `pages` as one PDF. Each entry starts on a new A4 page; a sheet taller than a page
 * continues onto the next one.
 */
export async function downloadPdf(pages: ReactNode[], fileName: string) {
  if (pages.length === 0) throw new Error('Nothing to download.');
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-${PAGE_PX * 4}px;top:0;width:${PAGE_PX}px;background:#fff;pointer-events:none;`;
  document.body.appendChild(host);
  // html2canvas measures font baselines with a 1×1 GIF <img> in the live document; Tailwind's
  // preflight `img { display: block }` skews that probe and every line of text renders low.
  const baselineFix = document.createElement('style');
  baselineFix.textContent = 'img[src^="data:image/gif;base64,R0lGOD"] { display: inline !important; }';
  document.head.appendChild(baselineFix);
  const root = createRoot(host);
  try {
    root.render(
      <>
        {pages.map((p, i) => (
          <div key={i} data-pdf-page style={{ width: PAGE_PX, padding: '36px 40px', boxSizing: 'border-box', background: '#fff' }}>
            {p}
          </div>
        ))}
      </>,
    );
    await nextFrame();
    await settle(host);

    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    let first = true;
    for (const el of Array.from(host.querySelectorAll<HTMLElement>('[data-pdf-page]'))) {
      const canvas = await html2canvas(el, {
        scale: 2,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: PAGE_PX,
        useCORS: true,
      });
      const sliceH = Math.floor((canvas.width * pageH) / pageW);
      for (let y = 0; y < canvas.height; y += sliceH) {
        const h = Math.min(sliceH, canvas.height - y);
        if (y > 0 && h < 60) break; // a sliver of bottom padding, not content
        const part = document.createElement('canvas');
        part.width = canvas.width;
        part.height = h;
        part.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        if (!first) pdf.addPage();
        first = false;
        pdf.addImage(part.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, pageW, (h * pageW) / canvas.width);
      }
    }
    pdf.save(fileName);
  } finally {
    root.unmount();
    host.remove();
    baselineFix.remove();
  }
}
