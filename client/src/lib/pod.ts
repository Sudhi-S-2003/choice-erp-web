// Proof-of-delivery media helpers (claude.md §6.4). Without cloud storage the photo is kept as
// a compressed JPEG data URL with a timestamp + GPS strip burned in, like a field camera app.

const FALLBACK_GEO = '8.5241° N, 76.9366° E (simulated · Trivandrum)';

export function getGeo(timeoutMs = 4000): Promise<string> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(FALLBACK_GEO);
    const timer = setTimeout(() => resolve(FALLBACK_GEO), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve(`${p.coords.latitude.toFixed(4)}° N, ${p.coords.longitude.toFixed(4)}° E (±${Math.round(p.coords.accuracy)} m)`);
      },
      () => {
        clearTimeout(timer);
        resolve(FALLBACK_GEO);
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

const stampLines = (invoiceNo: string | null, geo: string) => [
  `POD ${invoiceNo ?? ''} · ${new Date().toLocaleString('en-IN')}`,
  `GPS ${geo}`,
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image. Try another photo.'));
    img.src = src;
  });
}

/** Downscales a camera photo to ≤1024px, burns in the timestamp/GPS strip, returns a JPEG data URL. */
export async function processPodPhoto(file: File, invoiceNo: string | null, geo: string): Promise<string> {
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
    stamp(ctx, w, h, stampLines(invoiceNo, geo));
    return canvas.toDataURL('image/jpeg', 0.7);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Fallback for desktops without a camera: renders a signed & stamped invoice copy. */
export function mockReceiptPhoto(opts: { invoiceNo: string | null; customer: string; total: string; receiver: string; geo: string }): string {
  const w = 720;
  const h = 900;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // table surface + slightly rotated paper
  ctx.fillStyle = '#8b6f4e';
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.03);
  ctx.fillStyle = '#fdfcf7';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 18;
  ctx.fillRect(-300, -390, 600, 780);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 26px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('TAX INVOICE', -270, -340);
  ctx.font = '600 20px ui-monospace, monospace';
  ctx.fillText(opts.invoiceNo ?? '', -270, -305);
  ctx.font = '18px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(opts.customer.slice(0, 38), -270, -270);
  ctx.strokeStyle = '#cbd5e1';
  for (let y = -230; y < 120; y += 34) {
    ctx.beginPath();
    ctx.moveTo(-270, y);
    ctx.lineTo(270, y);
    ctx.stroke();
  }
  ctx.font = '700 22px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(`Grand Total  ${opts.total}`, -270, 170);
  // rubber stamp
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.75)';
  ctx.fillStyle = 'rgba(37, 99, 235, 0.75)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(150, 270, 72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = '700 18px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('RECEIVED', 104, 266);
  ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(new Date().toLocaleDateString('en-IN'), 112, 290);
  // signature scribble
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-260, 280);
  for (let i = 0; i < 9; i++) ctx.quadraticCurveTo(-240 + i * 22, 240 + (i % 2) * 70, -225 + i * 22, 280);
  ctx.stroke();
  ctx.font = 'italic 16px ui-serif, Georgia, serif';
  ctx.fillText(`Recd. by ${opts.receiver || '—'}`, -260, 320);
  ctx.restore();
  stamp(ctx, w, h, stampLines(opts.invoiceNo, opts.geo));
  return canvas.toDataURL('image/jpeg', 0.75);
}
