import { cx } from './ui';

/** The "C" mark, on the brand gradient: the sidebar, the desks' top bar and the sign-in page. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-gradient text-[13px] font-black text-white shadow-sm', className)}>C</span>
  );
}
