// Where a pop-up list goes next to the control that opened it (components/Menu.tsx, components/SearchSelect.tsx): under it,
// kept inside the screen (never past either edge, an 8 px margin), and above it when there is more room there than below.
// The list is shown first, then measured, so its real size decides. It gets `data-side="below|above"`, so its entrance
// (index.css `.popover-motion`) moves away from the control, never across it.

export interface PlaceOptions {
  /** Line the list up with the control's left edge (`start`) or its right edge (`end`). */
  align?: 'start' | 'end';
  /** At least as wide as the control (a dropdown field), never wider than the screen. */
  matchWidth?: boolean;
  /** The tallest it gets (px), even with room for more: a long list scrolls inside it. */
  cap?: number;
}

export function placePopover(el: HTMLElement, anchor: HTMLElement, { align = 'start', matchWidth = false, cap = Infinity }: PlaceOptions = {}) {
  const margin = 8;
  const gap = 6;
  const viewWidth = document.documentElement.clientWidth || window.innerWidth;
  const viewHeight = window.visualViewport?.height ?? window.innerHeight;
  const r = anchor.getBoundingClientRect();
  el.style.maxWidth = `${viewWidth - margin * 2}px`;
  if (matchWidth) el.style.minWidth = `${Math.min(r.width, viewWidth - margin * 2)}px`;
  // Measure at full height: an earlier, shorter placement must not decide this one
  el.style.maxHeight = '';
  const width = Math.min(el.offsetWidth, viewWidth - margin * 2);
  const height = Math.min(el.offsetHeight, cap);
  const wanted = align === 'end' ? r.right - width : r.left;
  el.style.left = `${Math.round(Math.max(margin, Math.min(wanted, viewWidth - width - margin)))}px`;
  el.style.right = 'auto';
  const below = viewHeight - r.bottom - gap - margin;
  const above = r.top - gap - margin;
  if (height > below && above > below) {
    el.dataset.side = 'above';
    el.style.top = 'auto';
    el.style.bottom = `${Math.round(window.innerHeight - r.top + gap)}px`;
    el.style.maxHeight = `${Math.min(cap, Math.max(120, Math.floor(above)))}px`;
  } else {
    el.dataset.side = 'below';
    el.style.bottom = 'auto';
    el.style.top = `${Math.round(r.bottom + gap)}px`;
    el.style.maxHeight = `${Math.min(cap, Math.max(120, Math.floor(below)))}px`;
  }
}

/** The browser's top layer (Popover API): a list there is never clipped by a dialog, a card or a scroll box. */
export const supportsPopover = () => typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;
