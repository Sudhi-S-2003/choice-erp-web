// A guide in sections (contract section 14): pure helpers for the reader and the editor. The reader keeps every section in the
// page (no JS virtualisation: find-in-page, anchors and screen readers need it) and lets the browser skip off-screen ones with
// CSS content-visibility, sized from each section's length; these work out that size, the reading progress from the outline,
// which sections are loaded, and how a pasted document becomes sections sent in batches of 50.
import type { ArticleBlock, SectionFields } from '../api/blogs';
import { BOOK_LIMITS } from '../api/blogs';
import { blockTextLength, headingAnchors } from './guides';

/** About 70 characters a line at 28 px, plus the section's heading and spacing: the space a section keeps before it is drawn. */
export const sectionHeight = (textLength: number) => Math.round(Math.max(160, (Math.max(0, textLength) / 70) * 28 + 96));

/** How far through the guide the reader is, 0 to 1, by length: the sections before the one in view, and the part of it read. */
export function progressFromOutline(lengths: readonly number[], index: number, fraction: number): number {
  const total = lengths.reduce((n, x) => n + Math.max(0, x), 0);
  if (!total || index < 0) return 0;
  if (index >= lengths.length) return 1;
  const before = lengths.slice(0, index).reduce((n, x) => n + Math.max(0, x), 0);
  return Math.min(1, Math.max(0, (before + Math.max(0, lengths[index]) * Math.min(1, Math.max(0, fraction))) / total));
}

/** The index of the first item whose bottom is below `y` (binary search over items in page order: few rects per frame). */
export function firstBelow(count: number, bottomOf: (i: number) => number, y = 0): number {
  let lo = 0;
  let hi = count - 1;
  let found = count;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bottomOf(mid) > y) {
      found = mid;
      hi = mid - 1;
    } else lo = mid + 1;
  }
  return found;
}

/** The sections loaded so far, by id: the pages read in order, and any read from a jump (`from=`) ahead of them. */
export function loadedSections<S extends { id: string }>(pages: readonly { items: readonly S[] }[], jumps: readonly (readonly S[])[] = []): Map<string, S> {
  const out = new Map<string, S>();
  for (const p of pages) for (const s of p.items) out.set(s.id, s);
  for (const j of jumps) for (const s of j) if (!out.has(s.id)) out.set(s.id, s);
  return out;
}

/** Keep loading in the background while there is more, nothing is on its way, the last try did not fail, and the page is open. */
export const keepLoading = (q: { hasNextPage: boolean; isFetching: boolean; failed: boolean; stopped: boolean }) => q.hasNextPage && !q.isFetching && !q.failed && !q.stopped;

/** A section's heading anchors: its h3 blocks take the outline's anchors in order (the service made them); others are worked out. */
export function sectionAnchors(blocks: readonly ArticleBlock[], subheadings: readonly { anchor: string }[] | null | undefined, prefix: string): (string | null)[] {
  const own = headingAnchors(blocks, prefix);
  if (!subheadings?.length) return own;
  let n = 0;
  return blocks.map((b, i) => (b.type === 'heading' && b.level === 3 && n < subheadings.length ? subheadings[n++].anchor : own[i]));
}

// ---------------------------------------------------------------- import a long document

/** Paragraph, list and sub-heading blocks from one section's lines (blank lines between paragraphs; "- " or "1. " items). */
function blocksOf(lines: readonly string[]): ArticleBlock[] {
  const out: ArticleBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (para.length) out.push({ type: 'paragraph', text: para.join(' ') });
    para = [];
    if (list) out.push({ type: 'list', ordered: list.ordered, items: list.items });
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const h3 = /^#{3,6}\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (h3) {
      flush();
      out.push({ type: 'heading', level: 3, text: h3[1] });
    } else if (bullet || numbered) {
      const ordered = !!numbered;
      if (para.length || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
    } else {
      if (list) flush();
      para.push(line);
    }
  }
  flush();
  return out;
}

/** A section cut into parts that each keep within one section's caps (200 blocks, 60,000 characters). */
function withinCaps(title: string, blocks: ArticleBlock[]): SectionFields[] {
  const parts: SectionFields[] = [];
  let cur: ArticleBlock[] = [];
  let chars = 0;
  for (const b of blocks) {
    const len = blockTextLength(b);
    if (cur.length && (cur.length >= BOOK_LIMITS.sectionBlocks || chars + len > BOOK_LIMITS.sectionChars)) {
      parts.push({ title: parts.length ? `${title} (continued)` : title, blocks: cur });
      cur = [];
      chars = 0;
    }
    cur.push(b);
    chars += len;
  }
  parts.push({ title: parts.length ? `${title} (continued)` : title, blocks: cur });
  return parts;
}

/**
 * A long pasted document as sections: a new section at every h2 (a line starting "## "), "###" lines as sub-headings, blank lines
 * between paragraphs, "- " and "1. " lines as lists. Text before the first heading goes under `firstTitle`. A section over the
 * caps is cut into parts ("… (continued)").
 */
export function splitDocument(text: string, firstTitle = 'Introduction'): SectionFields[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const sections: { title: string; lines: string[] }[] = [];
  let cur: { title: string; lines: string[] } = { title: firstTitle, lines: [] };
  for (const line of lines) {
    const h2 = /^##\s+(.*)$/.exec(line.trim()) ?? /^#\s+(.*)$/.exec(line.trim());
    if (h2) {
      if (cur.lines.some((l) => l.trim()) || sections.length || cur.title !== firstTitle) sections.push(cur);
      cur = { title: h2[1].trim().slice(0, 140) || 'Untitled', lines: [] };
    } else cur.lines.push(line);
  }
  sections.push(cur);
  return sections.filter((s) => s.lines.some((l) => l.trim()) || s.title !== firstTitle).flatMap((s) => withinCaps(s.title, blocksOf(s.lines)));
}

/** Sections in the service's batches (50 a request). */
export function importBatches<T>(sections: readonly T[], size: number = BOOK_LIMITS.importBatch): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < sections.length; i += size) out.push(sections.slice(i, i + size));
  return out;
}

/** Sends the batches in turn, telling `onProgress` how many sections are in; stops at the first refusal or when aborted. */
export async function importInBatches<T>(sections: readonly T[], send: (batch: T[]) => Promise<unknown>, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<number> {
  let done = 0;
  for (const batch of importBatches(sections)) {
    if (signal?.aborted) break;
    await send(batch);
    done += batch.length;
    onProgress(done, sections.length);
  }
  return done;
}

// ---------------------------------------------------------------- one revision at a time (section 16.8)

/** The parts that belong to the revision on screen (a part of another one is never shown with this outline). */
export const pagesOfRevision = <P extends { revisionId?: string | null }>(pages: readonly P[], revisionId: string): P[] =>
  pages.filter((p) => !revisionId || !p.revisionId || p.revisionId === revisionId);

/** A part came from another revision than the outline: the guide was republished while it was read. */
export const revisionMixed = (pages: readonly { revisionId?: string | null }[], revisionId: string) => pages.some((p) => !!revisionId && !!p.revisionId && p.revisionId !== revisionId);
