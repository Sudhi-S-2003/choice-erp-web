/**
 * Which tabs of a one-line strip fit beside a More button (layouts/DesktopFrame.tsx `DeskStrip`).
 *
 * Every tab shows when they all fit. Otherwise the tabs fit in order before a More button, and the open screen's tab is
 * always one of them (it takes its place in order; tabs before it give way if they must). Returns the shown indexes in
 * order; the rest go under More. `moreAlways`: More is there whatever fits (it holds other screens too), so its room is kept.
 */
export function fitTabs(widths: readonly number[], available: number, moreWidth: number, active: number, gap: number, moreAlways = false): number[] {
  const all = widths.map((_, i) => i);
  const total = widths.reduce((s, w) => s + w, 0) + gap * Math.max(0, widths.length - 1);
  if (total + (moreAlways ? gap + moreWidth : 0) <= available) return all;
  const room = available - moreWidth - gap;
  const hasActive = active >= 0 && active < widths.length;
  let used = hasActive ? widths[active] : 0;
  const shown: number[] = [];
  for (const i of all) {
    if (i === active) continue;
    const next = used + (used > 0 ? gap : 0) + widths[i];
    if (next > room) break;
    used = next;
    shown.push(i);
  }
  if (hasActive) shown.push(active);
  return shown.sort((a, b) => a - b);
}
