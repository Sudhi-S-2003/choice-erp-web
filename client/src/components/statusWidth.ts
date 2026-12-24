// The width of a status column, from the statuses it can show (26 Dec 2026). A list's columns have fixed widths, so a search or a
// page turn never moves them; typed by hand, a width a few pixels short broke "Warning" into two lines on Customers & dues.
// A status's words are known beforehand, so the column works its width out from the longest of them: every status on one line.

/** What a badge shows before its words: the small dot, or a 12 px icon. */
const MARK_PX = { none: 0, dot: 10, icon: 16 } as const;

/** A badge's text at its size: at most this wide (measured on every status of the app, 26 Dec 2026). */
const textPx = (label: string) => label.length * 6.4 + 6;

/** The badge's own padding, the cell's padding, and a little to spare for a browser's zoom. */
const AROUND_PX = 16 + 24 + 2;

/** The width (rem) of a column that shows one of these statuses as a badge. */
export function statusWidth(looks: Readonly<Record<string, { label: string }>>, mark: keyof typeof MARK_PX = 'none'): string {
  const longest = Math.max(...Object.values(looks).map((l) => textPx(l.label)));
  return `${Math.ceil((longest + MARK_PX[mark] + AROUND_PX) / 4) / 4}rem`;
}
