import { useEffect, useState } from 'react';

/** QR code image, generated client-side. Shows a placeholder marked data-pending until ready (the PDF renderer waits on it). */
export function QrCode({ value, size = 112, className }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    import('qrcode')
      .then((q) => q.toDataURL(value, { margin: 0, width: size * 2, errorCorrectionLevel: 'M' }))
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(''));
    return () => {
      live = false;
    };
  }, [value, size]);
  if (src === null) return <div data-pending style={{ width: size, height: size }} className={`bg-slate-100 ${className ?? ''}`} />;
  if (!src) return <div style={{ width: size, height: size }} className={`grid place-items-center border border-slate-300 text-[11px] text-slate-400 ${className ?? ''}`}>QR unavailable</div>;
  return <img src={src} width={size} height={size} alt="QR code" className={className} />;
}
