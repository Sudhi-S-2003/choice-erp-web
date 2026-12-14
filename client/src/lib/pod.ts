// Proof-of-delivery media helpers (claude.md §6.4). Without cloud storage the photo is kept as
// a compressed JPEG data URL with a timestamp + GPS strip burned in, like a field camera app.
import { businessZone, formatInstant, now } from './time';

/** What the strip says when the phone gave no position: never a made-up place. */
export const NO_LOCATION = 'Location unavailable';

/** The phone's position as one line ("8.5241° N, 76.9366° E (±12 m)"). */
export const geoText = (c: Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy'>) =>
  `${c.latitude.toFixed(4)}° N, ${c.longitude.toFixed(4)}° E (±${Math.round(c.accuracy)} m)`;

/**
 * The phone's position, or null when there is none: no geolocation on the device, permission denied, no fix, or no
 * answer within `timeoutMs`. The proof then goes without a position (the delivery's `geo` is optional).
 */
export function getGeo(timeoutMs = 4000): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    const timer = setTimeout(() => resolve(null), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve(geoText(p.coords));
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}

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

/** The two lines burned into the photo: what it is and when, then the position or "Location unavailable". */
export const stampLines = (title: string, geo: string | null, at: Date = now()) => [`${title} · ${stampTime(at)}`, geo ? `GPS ${geo}` : NO_LOCATION];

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
export const processPodPhoto = (file: File, ref: string | null, geo: string | null) => processPhoto(file, ref?.trim() ? `POD ${ref.trim()}` : 'POD', geo);

/** C1: the driver's cheque photo, with the same compression and stamp as the POD. */
export const processChequePhoto = (file: File, chequeNo: string, geo: string | null) => processPhoto(file, `CHEQUE ${chequeNo}`, geo);

async function processPhoto(file: File, title: string, geo: string | null): Promise<string> {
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
    stamp(ctx, w, h, stampLines(title, geo));
    return canvas.toDataURL('image/jpeg', 0.7);
  } finally {
    URL.revokeObjectURL(url);
  }
}
