// The guides' rules as the contract states them (choice-doc plans/0.1.0/SUPPORT-SERVICE-CONTRACT.md sections 2, 8, 9), checked
// in the editor before a save so a person reads what to fix in place; the service checks them again and is the judge. Also
// the anchors of a guide's headings, shared by the reader and its "On this page" list. Pure: no data access.
import { ALT_LIMITS, IMAGES_PER_GUIDE, type ArticleBlock } from '../api/blogs';
import { now } from '../lib/time';
import { badLinkTargets, inlineText } from '../lib/articleInline';

export const SLUG_RULE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/**
 * Addresses a guide may not take: the service's own paths under /blogs. The contract names `manage` and `public`; `images`
 * and `tags` are added here because /blogs/images/:id (section 11) and /blogs/tags (12) would hide a guide of that name, as
 * support-service's RESERVED_SLUGS. (`groups` is free since 0.2.0: the blog's own groups are gone.)
 */
export const RESERVED_SLUGS: readonly string[] = ['manage', 'public', 'images', 'tags'];

export const GUIDE_LIMITS = {
  slug: { min: 3, max: 80 },
  title: { min: 3, max: 140 },
  summary: 300,
  blocks: 200,
  text: 60_000,
  tableColumns: 8,
  tableRows: 50,
  listItems: 50,
  codeChars: 10_000,
  reason: { min: 3, max: 500 },
} as const;

/** What is wrong with an address, in words; null when it is fine. */
export function slugProblem(slug: string): string | null {
  const s = slug.trim();
  if (!s) return 'Give the post an address.';
  if (s.length < GUIDE_LIMITS.slug.min) return `The address needs at least ${GUIDE_LIMITS.slug.min} characters.`;
  if (s.length > GUIDE_LIMITS.slug.max) return `The address is at most ${GUIDE_LIMITS.slug.max} characters.`;
  if (!SLUG_RULE.test(s)) return 'Use small letters and digits, words joined by single dashes (tally-external-apps).';
  if (RESERVED_SLUGS.includes(s)) return `"${s}" is kept for the app's own pages. Choose another address.`;
  return null;
}

/** An address from a title: "How the Tally connector signs in" → "how-the-tally-connector-signs-in", cut at a word to 80. */
export function slugFromTitle(title: string): string {
  let s = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length > GUIDE_LIMITS.slug.max) {
    s = s.slice(0, GUIDE_LIMITS.slug.max);
    const cut = s.lastIndexOf('-');
    s = (cut >= GUIDE_LIMITS.slug.min ? s.slice(0, cut) : s).replace(/-+$/, '');
  }
  return s;
}

export function titleProblem(title: string): string | null {
  const t = title.trim();
  if (t.length < GUIDE_LIMITS.title.min) return `Give the post a title of at least ${GUIDE_LIMITS.title.min} characters.`;
  if (t.length > GUIDE_LIMITS.title.max) return `The title is at most ${GUIDE_LIMITS.title.max} characters.`;
  return null;
}

/** The characters of text a block holds (the service counts 60,000 in all). */
export function blockTextLength(b: ArticleBlock): number {
  switch (b.type) {
    case 'heading':
    case 'paragraph':
    case 'code':
      return b.text.length;
    case 'callout':
      return b.text.length + (b.title?.length ?? 0);
    case 'list':
      return b.items.reduce((n, x) => n + x.length, 0);
    case 'table':
      return b.header.reduce((n, x) => n + x.length, 0) + b.rows.reduce((n, r) => n + r.reduce((m, x) => m + x.length, 0), 0);
    case 'image':
      return b.alt.length + (b.caption?.length ?? 0);
    case 'divider':
      return 0;
  }
}
export const bodyTextLength = (blocks: readonly ArticleBlock[]) => blocks.reduce((n, b) => n + blockTextLength(b), 0);

/** The texts of a block that take inline marks (a code block's text is shown as it is). */
function markedTexts(b: ArticleBlock): string[] {
  switch (b.type) {
    case 'heading':
    case 'paragraph':
      return [b.text];
    case 'callout':
      return [b.title ?? '', b.text];
    case 'list':
      return b.items;
    case 'table':
      return [...b.header, ...b.rows.flat()];
    default:
      return [];
  }
}

/** What is wrong with one block, in words (empty when it is fine). */
export function blockProblems(b: ArticleBlock): string[] {
  const out: string[] = [];
  const blank = (s: string | null | undefined) => !s || !s.trim();
  if ((b.type === 'heading' || b.type === 'paragraph' || b.type === 'code' || b.type === 'callout') && blank(b.text)) out.push('Write its text, or remove the block.');
  if (b.type === 'list' && !b.items.some((x) => !blank(x))) out.push('Write at least one item, one per line.');
  if (b.type === 'list' && b.items.filter((x) => !blank(x)).length > GUIDE_LIMITS.listItems) out.push(`A list has at most ${GUIDE_LIMITS.listItems} items; split it in two.`);
  if (b.type === 'code' && b.text.length > GUIDE_LIMITS.codeChars) out.push(`A code block holds at most ${GUIDE_LIMITS.codeChars.toLocaleString('en-IN')} characters; this one has ${b.text.length.toLocaleString('en-IN')}.`);
  if (b.type === 'image') {
    if (!b.imageId) out.push('Upload the picture, or remove the block.');
    if (b.alt.trim().length < ALT_LIMITS.min) out.push('Say what the picture shows (alt text, at least 3 characters): screen readers read it, and it shows if the picture cannot load.');
    if (b.alt.length > ALT_LIMITS.max) out.push(`The alt text is at most ${ALT_LIMITS.max} characters.`);
    if ((b.caption?.length ?? 0) > 200) out.push('The caption is at most 200 characters.');
  }
  if (b.type === 'table') {
    if (b.header.length === 0) out.push('A table needs at least one column.');
    if (b.header.length > GUIDE_LIMITS.tableColumns) out.push(`A table has at most ${GUIDE_LIMITS.tableColumns} columns.`);
    if (b.rows.length > GUIDE_LIMITS.tableRows) out.push(`A table has at most ${GUIDE_LIMITS.tableRows} rows.`);
    if (b.header.every(blank)) out.push('Name the columns in the header row.');
    if (b.rows.some((r) => r.length !== b.header.length)) out.push('Every row needs one cell per column.');
  }
  const bad = markedTexts(b).flatMap(badLinkTargets);
  if (bad.length) out.push(`A link goes to a path in the app (/admin/...) or an https:// address; this one does not: ${bad.join(', ')}.`);
  return out;
}

export interface BodyProblem {
  /** The block, counted from 0; null for the whole body. */
  index: number | null;
  message: string;
}

/** Everything the service would refuse in a body, before it is sent. */
export function bodyProblems(blocks: readonly ArticleBlock[]): BodyProblem[] {
  const out: BodyProblem[] = [];
  if (blocks.length > GUIDE_LIMITS.blocks) out.push({ index: null, message: `A post has at most ${GUIDE_LIMITS.blocks} blocks; this one has ${blocks.length}.` });
  const images = blocks.filter((b) => b.type === 'image').length;
  if (images > IMAGES_PER_GUIDE) out.push({ index: null, message: `A post has at most ${IMAGES_PER_GUIDE} pictures; this one has ${images}.` });
  const chars = bodyTextLength(blocks);
  if (chars > GUIDE_LIMITS.text) out.push({ index: null, message: `A post holds at most ${GUIDE_LIMITS.text.toLocaleString('en-IN')} characters of text; this one has ${chars.toLocaleString('en-IN')}.` });
  blocks.forEach((b, index) => blockProblems(b).forEach((message) => out.push({ index, message })));
  return out;
}

/** Every character an anchor drops: all but letters, their marks (the vowel signs and viramas of Hindi and Malayalam) and digits,
 * and the zero-width joiners those scripts use. */
const ANCHOR_DROP = /[^\p{L}\p{M}\p{N}‌‍]+/gu;

/**
 * The id of a heading's anchor from its words, in any script (0.2.0 part 5-8e, as support's article-body.ts anchorOf): "Rotate a
 * key" → "rotate-a-key", "खाता कैसे बनाएँ" → "खाता-कैसे-बनाएँ". At most 60 characters; a heading with no letter or digit is "section".
 */
export const anchorOf = (text: string) =>
  Array.from(inlineText(text).normalize('NFC').toLowerCase().replace(ANCHOR_DROP, '-').replace(/^-+|-+$/g, ''))
    .slice(0, 60)
    .join('')
    .replace(/-+$/, '') || 'section';

/** Each block's anchor (headings only; null for the rest), unique in the guide: a second "Steps" is "steps-2". */
export function headingAnchors(blocks: readonly ArticleBlock[], prefix = ''): (string | null)[] {
  const seen = new Map<string, number>();
  return blocks.map((b) => {
    if (b.type !== 'heading') return null;
    const base = `${prefix}${anchorOf(b.text)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

/** The "On this page" entries: each heading's words, level and anchor. */
export function tableOfContents(blocks: readonly ArticleBlock[], anchors: readonly (string | null)[]) {
  const out: { id: string; text: string; level: 2 | 3 }[] = [];
  blocks.forEach((b, i) => {
    const id = anchors[i];
    if (b.type === 'heading' && id) out.push({ id, text: inlineText(b.text), level: b.level });
  });
  return out;
}

/** The words a reader reads in a guide (marks taken out; a code block counts, a picture's alt text does not). */
export function wordCount(blocks: readonly ArticleBlock[]): number {
  const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
  return blocks.reduce((n, b) => {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
        return n + words(inlineText(b.text));
      case 'callout':
        return n + words(inlineText(b.title ?? '')) + words(inlineText(b.text));
      case 'list':
        return n + b.items.reduce((m, x) => m + words(inlineText(x)), 0);
      case 'code':
        return n + words(b.text);
      case 'table':
        return n + [...b.header, ...b.rows.flat()].reduce((m, x) => m + words(inlineText(x)), 0);
      default:
        return n;
    }
  }, 0);
}

/** A published guide not republished for this many days is marked for review (section 11 E). */
export const REVIEW_DAYS = 180;

/** Whether a published guide is due for review on `today` (ISO instants; a guide never published is not). */
export function needsReview(status: string | null | undefined, lastPublishedAt: string | null | undefined, at: Date = now()): boolean {
  if (status !== 'PUBLISHED' || !lastPublishedAt) return false;
  const published = Date.parse(lastPublishedAt);
  return Number.isFinite(published) && at.getTime() - published >= REVIEW_DAYS * 86_400_000;
}

/**
 * The words of a search to mark in a snippet (0.2.0 part 5-20b): each word of 3 letters or more as typed, its quotes taken off;
 * a word left out with a minus (`-draft`) and the word `or` are not marked. Longest first, so a longer word wins over a part of it.
 */
export function markedWords(query: string): string[] {
  const words = new Set<string>();
  for (const raw of query.toLowerCase().split(/\s+/)) {
    if (raw.startsWith('-')) continue;
    const w = raw.replace(/^"+|"+$/g, '');
    if (w.length >= 3 && w !== 'or') words.add(w);
  }
  return [...words].sort((a, b) => b.length - a.length);
}

/**
 * A search result's snippet in parts, the words searched for marked (section 11 B): the exact words only (0.2.0 part 5-20b),
 * matched without case and never inside a longer word ("key" marks "key" and "Key", not "keys" or "monkey"), in any script.
 * The service also finds a word's other forms (5-17 stems); those are left unmarked rather than guessed. Plain text in, parts
 * out; the screen draws the marked parts in bold as elements (never HTML).
 */
export function highlightParts(snippet: string, query: string): { text: string; match: boolean }[] {
  const words = markedWords(query);
  if (!snippet) return [];
  if (!words.length) return [{ text: snippet, match: false }];
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // A letter or digit of any script on either side means the match is part of a longer word
  const re = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])(${escaped.join('|')})(?![\\p{L}\\p{N}\\p{M}])`, 'giu');
  // split with one capturing group: the odd places are the matches
  return snippet
    .split(re)
    .map((text, i) => ({ text, match: i % 2 === 1 }))
    .filter((p) => p.text !== '');
}

/** A row of the readers' list: a guide, or the small heading before the first guide found only in the text. */
export type GuideListItem<T> = { kind: 'guide'; key: string; row: T } | { kind: 'heading'; key: string };
export const TEXT_HEADING_KEY = 'heading:text';

/**
 * The list's rows with "Mentioned in the text" before the first text match that follows title matches (section 11 B: titles
 * first, then guides that only mention the words). A list of text matches alone, or one without a search, has no heading.
 */
export function withTextHeading<T extends { slug: string; match?: string | null }>(rows: readonly T[]): GuideListItem<T>[] {
  const firstText = rows.findIndex((r) => r.match === 'text');
  const out: GuideListItem<T>[] = [];
  rows.forEach((row, i) => {
    if (i === firstText && i > 0) out.push({ kind: 'heading', key: TEXT_HEADING_KEY });
    out.push({ kind: 'guide', key: row.slug, row });
  });
  return out;
}
