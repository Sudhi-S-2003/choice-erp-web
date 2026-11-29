// A small button that is only an icon (move up, move down, remove) in an editor's toolbar or a row: a ghost `Button` whose
// name is its `label`, read by screen readers and shown in the tooltip. 27 Nov 2026: the blog and e-mail block editors each
// had their own copy. `label` is required: an icon alone names nothing. On a touch screen it is a 44 px square (the size
// `sm` grows to 44 px high, and `min-w` keeps it as wide).
// Not for the buttons inside a field (DateField's clear and calendar): those sit in the box, out of the Tab order.
import type { ReactNode } from 'react';
import { Button, cx } from './ui';

export interface IconButtonProps {
  /** What it does ("Remove row 2"): its accessible name and its tooltip. */
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  /** A removing action: rose. */
  danger?: boolean;
}

export function IconButton({ label, onClick, children, disabled, danger }: IconButtonProps) {
  return (
    <Button size="sm" variant="ghost" aria-label={label} tooltip={label} disabled={disabled} onClick={onClick} className={cx('px-2 [@media(pointer:coarse)]:min-w-[44px]', danger && 'text-rose-700 hover:bg-rose-50')}>
      {children}
    </Button>
  );
}
