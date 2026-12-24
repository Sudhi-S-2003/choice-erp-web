/**
 * True when a screen's own file could not be downloaded: the connection dropped, or a new version was released while this
 * tab was open and the old file is gone. React keeps a failed `lazy()` for good, so only loading the page again helps.
 * The browsers' words, in order: Chrome and Edge, Firefox, Safari, then Vite for a screen's styles.
 */
export const isScreenLoadFailure = (error: unknown): boolean =>
  error instanceof Error && /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(error.message);
