// Proof-of-delivery media helpers (claude.md §6.4). Without cloud storage the photo is kept as
// a compressed JPEG data URL with a timestamp + GPS strip burned in, like a field camera app.
import { NO_LOCATION, NO_PLACE, type Place } from './place';
import { businessZone, formatInstant, now } from './time';

function stamp(ctx: CanvasRenderingContext2D, w: number, h: number, lines: string[]) {
  const fs = Math.max(14, Math.round(w / 40));
  const pad = fs * 0.6;
  const boxH = lines.length * fs * 1.35 + pad * 1.4;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, h - boxH, w, boxH);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
  lines.forEach((t, i) => ctx.fillText(t, pad, h - boxH + pad + fs * (i + 1) * 1.25 - fs * 0.2));
}

/** When the photo was taken, in the business zone and with the year: proof is read long after the day ("19 Nov 2026, 3:04 pm"). */
const stampTime = (at: Date) => formatInstant(at, businessZone(), 'dateTimeYear');

/** The two lines burned into the photo: what it is and when, then the position or why there is none. */
export const stampLines = (title: string, place: Place, at: Date = now()) => [`${title} · ${stampTime(at)}`, place.geo === null ? `${NO_LOCATION}: ${NO_PLACE[place.why]}` : `GPS ${place.geo}`];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image. Try another photo.'));
    img.src = src;
  });
}

/**
 * Downscales a camera photo to ≤1024px, burns in the timestamp/GPS strip, returns a JPEG data URL. The strip names the stop by
 * `ref`: its invoice number, or its order number while the invoice's number has not come from Tally (0.2.0 step 4-5).
 */
export const processPodPhoto = (file: File, ref: string | null, place: Place) => processPhoto(file, ref?.trim() ? `POD ${ref.trim()}` : 'POD', place);

/** C1: the driver's cheque photo, with the same compression and stamp as the POD. */
export const processChequePhoto = (file: File, chequeNo: string, place: Place) => processPhoto(file, `CHEQUE ${chequeNo}`, place);

async function processPhoto(file: File, title: string, place: Place): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please capture or choose an image.');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    stamp(ctx, w, h, stampLines(title, place));
    return canvas.toDataURL('image/jpeg', 0.7);
  } finally {
    URL.revokeObjectURL(url);
  }
}
