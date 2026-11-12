import { cx } from './ui';

/** The "C" mark, on the brand gradient. Shared by the demo's persona bar and the real app. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-gradient text-[13px] font-black text-white shadow-sm', className)}>C</span>
  );
}
