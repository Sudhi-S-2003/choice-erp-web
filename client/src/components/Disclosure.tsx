// A section that opens and closes, in place of <details>/<summary>, whose marker and behaviour differ by browser.
//
//   <Disclosure summary={`Settled · ${settled.length}`} summaryClassName="text-sm font-semibold text-slate-600">
//     <ul className="mt-2 space-y-3">…</ul>
//   </Disclosure>
//
// - The summary is a real button (Enter or Space, a click or a tap) with a chevron that turns as it opens, and it says
//   whether it is open (aria-expanded) and what it opens (aria-controls). 48 px tall on touch screens.
// - The panel opens and closes smoothly by its own height (a CSS grid row from 0fr to 1fr), short and quiet, and at once
//   for a person who asks for less motion (prefers-reduced-motion). Closed, its content is hidden from the keyboard and
//   from screen readers, and the content keeps its state while closed.
// - Open on its own (`defaultOpen`), or held by the screen (`open` with `onOpenChange`).
import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface DisclosureProps {
  /** The line that opens it: words, or a row of its own (wrap two parts in one element to spread them out). */
  summary: ReactNode;
  children: ReactNode;
  /** Open at first (when the screen does not hold `open`). */
  defaultOpen?: boolean;
  /** Held by the screen: open or closed. Pass `onOpenChange` with it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The whole section's classes (a margin, a tint, a ring). */
  className?: string;
  /** The summary button's classes (its text size, weight and colour, padding). */
  summaryClassName?: string;
  /** The panel's classes (the content's spacing, such as `pt-2`: put the gap here, not on the section below the summary). */
  panelClassName?: string;
}

/** React 18's types do not know `inert` yet; React passes the attribute as it is. */
const INERT = { inert: '' } as Record<string, string>;

export function Disclosure({ summary, children, defaultOpen = false, open, onOpenChange, className, summaryClassName, panelClassName }: DisclosureProps) {
  const id = useId();
  const buttonId = `${id}-summary`;
  const panelId = `${id}-panel`;
  const [own, setOwn] = useState(defaultOpen);
  const isOpen = open ?? own;

  const toggle = () => {
    if (open === undefined) setOwn(!isOpen);
    onOpenChange?.(!isOpen);
  };

  return (
    <div className={className}>
      <button
        type="button"
        id={buttonId}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={toggle}
        className={cx(
          'flex w-full items-center gap-1.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]',
          summaryClassName,
        )}
      >
        <ChevronRight
          className={cx('h-4 w-4 shrink-0 text-slate-400 transition-transform duration-fast ease-standard motion-reduce:transition-none', isOpen && 'rotate-90')}
          aria-hidden
        />
        <span className="min-w-0 flex-1">{summary}</span>
      </button>
      <div
        id={panelId}
        // Closed: no height, and (once the closing has run) hidden, so Tab and screen readers skip what is inside; inert
        // too, where the browser has it, from the moment it closes. Opening shows the content at once (only the height
        // moves), so a Tab or a focus straight after opening reaches it; closing hides it when the height has gone.
        {...(isOpen ? {} : INERT)}
        className={cx(
          'grid duration-base ease-standard motion-reduce:transition-none',
          isOpen ? 'visible grid-rows-[1fr] transition-[grid-template-rows]' : 'invisible grid-rows-[0fr] transition-[grid-template-rows,visibility]',
        )}
      >
        {/* The spacing goes inside the clipped box: a margin or padding on it would still show when closed */}
        {/* relative: hidden text for screen readers inside is absolute, and only a positioned box clips it; without it a closed
            section still stretched the page (24 Dec 2026, owner: empty page under the closed history) */}
        <div className="relative min-h-0 overflow-hidden">
          <div className={panelClassName}>{children}</div>
        </div>
      </div>
    </div>
  );
}
