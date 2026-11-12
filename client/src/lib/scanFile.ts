// F (point 13): the original of a scanned document, kept with the scan. Without cloud storage it is a
// data URL in this browser's storage, so photos are downscaled to a readable 1400 px JPEG and PDFs are
// limited in size (Phase 2: object storage, with the URL stored instead).

export const MAX_PDF_BYTES = 1.5 * 1024 * 1024;
const MAX_SIDE = 1400;

export interface PreparedFile {
  url: string;
  mimeType: 'image/jpeg' | 'application/pdf';
}

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read that file. Try again.'));
    r.readAsDataURL(file);
  });

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not open that image. Take the photo again, or save it as JPEG or PNG.'));
    img.src = src;
  });
}

/** A photo or PDF ready to keep with the scan: a compressed JPEG, or the PDF as it is (up to 1.5 MB). */
export async function prepareScanFile(file: File): Promise<PreparedFile> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_PDF_BYTES) throw new Error(`That PDF is ${(file.size / 1024 / 1024).toFixed(1)} MB; scans up to 1.5 MB can be kept. Photograph the page instead.`);
    return { url: await readAsDataUrl(file), mimeType: 'application/pdf' };
  }
  if (!file.type.startsWith('image/')) throw new Error('Scan a photo (JPEG, PNG, WebP) or a PDF.');
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImage(src);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // transparent PNG screenshots become white, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { url: canvas.toDataURL('image/jpeg', 0.72), mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(src);
  }
}
