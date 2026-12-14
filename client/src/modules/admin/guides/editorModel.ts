// The guide editor's state (web 0.1.0; contract section 14: a guide is stored as sections). Two reducers, both pure:
// - the guide's own fields (title, address, summary, category, who reads it, its books, tags, series), saved with the guide's version;
// - the one section open in the block editor (its heading and blocks, each block with an id of its own: the list key and the
//   focus target), saved with that section's own version, so two people editing two sections never collide.
// A block that did not change keeps its object, so the preview redraws only the block being typed in (ArticleBody memoizes per
// block).
import { GUIDE_BOOKS, GUIDE_KINDS, TAGS_PER_GUIDE, type ApiAudience, type ApiManagedGuide, type ApiSection, type ArticleBlock, type BlockType, type GuideFields, type GuideKind, type GuideVisibility, type SectionFields } from '../../../api/blogs';
import { GUIDE_LIMITS, slugFromTitle } from '../../../domain/guides';

let seq = 0;
/** A new block id, unique on this page (never sent to the service). */
export const newBlockId = () => `blk-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** A block in the editor: its own id, and for a table an id per row and column (stable list keys while rows move or go). */
export type EditorBlock = ArticleBlock & { id: string; keys?: { rows: string[]; cols: string[] } };

const keysFor = (rows: number, cols: number) => ({ rows: Array.from({ length: rows }, () => newBlockId()), cols: Array.from({ length: cols }, () => newBlockId()) });

export interface AudienceGroup {
  id: string;
  name: string;
  memberCount: number | null;
  capped: boolean;
  active: boolean;
}
export interface AudiencePerson {
  id: string;
  name: string;
}
export interface AudienceState {
  groups: AudienceGroup[];
  people: AudiencePerson[];
}
export interface GuideTag {
  id: string;
  name: string;
  slug: string;
}

/** The publish warning (0.2.0 part 5-8e): which links open no published post, the first few by address. */
export function brokenLinksWords(notFound: readonly string[], count: number): string {
  const shown = notFound.slice(0, 5).map((slug) => `/blogs/${slug}`);
  const more = count > shown.length ? ` and ${count - shown.length} more` : '';
  return `${count === 1 ? 'A link' : `${count} links`} in this post ${count === 1 ? 'opens' : 'open'} no published post: ${shown.join(', ')}${more}. Readers following ${count === 1 ? 'it' : 'them'} are told there is no such post.`;
}

/** After an unpublish or a delete (5-8e): how many published posts link to it, whose links now find nothing. */
export function linkedFromWords(linked: { count: number; capped: boolean } | null | undefined): string {
  if (!linked || linked.count === 0) return '';
  const n = linked.capped ? `More than ${linked.count}` : String(linked.count);
  return ` ${n} published ${linked.count === 1 && !linked.capped ? 'post links' : 'posts link'} to it: those links now find no post.`;
}

// ---------------------------------------------------------------- the guide's fields

export interface EditorState {
  slug: string;
  /** The address was typed by hand: the title no longer fills it. */
  slugTouched: boolean;
  /** Published once: the title no longer fills the address. It may still be typed: the service keeps the old one as an old address that opens the post (0.2.0 part 5-8e). */
  slugLocked: boolean;
  title: string;
  summary: string;
  /** Its category (`kind`, contract section 19), labelled "Category". */
  kind: GuideKind;
  visibility: GuideVisibility;
  /** A series (section 10): its key ('' for none) and this guide's place in it ('' for none). */
  seriesKey: string;
  seriesPart: string;
  /** Its tags (section 12), at most 10. */
  tags: GuideTag[];
  audience: AudienceState;
  /** The books it is for (0.2.0, GROUPS.md section 3), in GUIDE_BOOKS order; none: every book. A PUBLIC post has none. */
  books: string[];
}

export type EditorAction =
  | { type: 'title'; value: string }
  | { type: 'slug'; value: string }
  | { type: 'summary'; value: string }
  | { type: 'kind'; value: GuideKind }
  | { type: 'visibility'; value: GuideVisibility }
  | { type: 'series'; key: string; part: string }
  | { type: 'addTag'; tag: GuideTag }
  | { type: 'removeTag'; id: string }
  | { type: 'book'; code: string; on: boolean }
  | { type: 'addGroups'; groups: AudienceGroup[] }
  | { type: 'removeGroup'; id: string }
  | { type: 'addPeople'; people: AudiencePerson[] }
  | { type: 'removePerson'; id: string }
  | { type: 'lockSlug' }
  | { type: 'load'; state: EditorState };

export function editorReducer(s: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case 'title':
      // A new guide's address follows its title until the address is typed by hand
      return { ...s, title: a.value, slug: !s.slugTouched && !s.slugLocked ? slugFromTitle(a.value) : s.slug };
    case 'slug':
      return { ...s, slug: a.value.toLowerCase(), slugTouched: true };
    case 'summary':
      return { ...s, summary: a.value };
    case 'kind':
      return { ...s, kind: a.value };
    case 'visibility':
      // A PUBLIC post is for no book: choosing PUBLIC clears them (the service refuses a PUBLIC post with a book, 422)
      return s.visibility === a.value ? s : { ...s, visibility: a.value, books: a.value === 'PUBLIC' ? [] : s.books };
    case 'book': {
      if (s.visibility === 'PUBLIC' && a.on) return s;
      const books = GUIDE_BOOKS.filter((b) => (b === a.code ? a.on : s.books.includes(b)));
      return books.length === s.books.length && books.every((b, i) => b === s.books[i]) ? s : { ...s, books };
    }
    case 'series':
      return { ...s, seriesKey: a.key.toLowerCase(), seriesPart: a.part.replace(/[^0-9]/g, '').slice(0, 3) };
    case 'addTag':
      return s.tags.some((t) => t.id === a.tag.id) || s.tags.length >= TAGS_PER_GUIDE ? s : { ...s, tags: [...s.tags, a.tag] };
    case 'removeTag':
      return { ...s, tags: s.tags.filter((t) => t.id !== a.id) };
    case 'addGroups': {
      const have = new Set(s.audience.groups.map((g) => g.id));
      const add = a.groups.filter((g) => !have.has(g.id) && (have.add(g.id), true));
      return add.length ? { ...s, audience: { ...s.audience, groups: [...s.audience.groups, ...add] } } : s;
    }
    case 'removeGroup':
      return { ...s, audience: { ...s.audience, groups: s.audience.groups.filter((g) => g.id !== a.id) } };
    case 'addPeople': {
      const have = new Set(s.audience.people.map((p) => p.id));
      const add = a.people.filter((p) => !have.has(p.id) && (have.add(p.id), true));
      return add.length ? { ...s, audience: { ...s.audience, people: [...s.audience.people, ...add] } } : s;
    }
    case 'removePerson':
      return { ...s, audience: { ...s.audience, people: s.audience.people.filter((p) => p.id !== a.id) } };
    case 'lockSlug':
      return s.slugLocked ? s : { ...s, slugLocked: true, slugTouched: true };
    case 'load':
      return a.state;
  }
}

/** A new guide's fields. */
export function newEditorState(): EditorState {
  return { slug: '', slugTouched: false, slugLocked: false, title: '', summary: '', kind: 'GENERAL', visibility: 'STAFF', seriesKey: '', seriesPart: '', tags: [], audience: { groups: [], people: [] }, books: [] };
}

/** A category this app knows; none (an older server) or an unknown one opens as General. */
const asKind = (k: string | null | undefined): GuideKind => ((GUIDE_KINDS as readonly string[]).includes(k ?? '') ? (k as GuideKind) : 'GENERAL');

const asVisibility = (v: string | null | undefined): GuideVisibility => (v === 'PUBLIC' || v === 'RESTRICTED' ? v : 'STAFF');

/** The audience as the editor holds it, from the service's answer. */
export function audienceFrom(a: ApiAudience | undefined): AudienceState {
  if (!a) return { groups: [], people: [] };
  return {
    // A group auth could not name just now (its view unreadable) keeps its id, with words for a name
    groups: a.groups.map((g) => ({ id: g.id, name: g.name ?? 'A staff group (its name cannot be read now)', memberCount: g.memberCount ?? null, capped: g.memberCountCapped === true, active: g.active !== false })),
    people: a.people.map((p) => ({ id: p.userId, name: p.fullName || p.name || p.username || p.userId })),
  };
}

/** The editor's fields for an article as the service has it. */
export function editorFromGuide(g: ApiManagedGuide, audience?: ApiAudience): EditorState {
  return {
    slug: g.slug,
    slugTouched: true,
    slugLocked: !!g.publishedAt,
    title: g.title,
    summary: g.summary ?? '',
    kind: asKind(g.kind),
    visibility: asVisibility(g.visibility),
    seriesKey: g.seriesKey ?? '',
    seriesPart: g.seriesPart != null ? String(g.seriesPart) : '',
    tags: (g.tags ?? []).filter((t): t is { id: string; slug: string; name: string } => !!t.id).map((t) => ({ id: t.id, name: t.name, slug: t.slug })),
    audience: audienceFrom(audience),
    books: GUIDE_BOOKS.filter((b) => (g.bookIds ?? []).includes(b)),
  };
}

/**
 * Everything the service takes for the guide itself (its sections go one by one). The audience goes with a new guide only: on a
 * saved one it changes in steps (add or remove, section 16.6), so it is no part of the saved fields.
 */
export function fieldsOf(s: EditorState, withAudience = true): GuideFields {
  return {
    slug: s.slug.trim(),
    title: s.title.trim(),
    summary: s.summary.trim(),
    kind: s.kind,
    visibility: s.visibility,
    tagIds: s.tags.map((t) => t.id),
    bookIds: s.visibility === 'PUBLIC' ? [] : s.books,
    // A series only when one is named (create sends nothing for it; a PATCH sends a change, null to take a guide out of one)
    ...(s.seriesKey.trim() || s.seriesPart ? { seriesKey: s.seriesKey.trim() || null, seriesPart: s.seriesPart ? Number(s.seriesPart) : null } : {}),
    ...(withAudience && s.visibility === 'RESTRICTED' ? { audience: { groupIds: s.audience.groups.map((g) => g.id), userIds: s.audience.people.map((p) => p.id) } } : {}),
  };
}

/** Only what changed since `base` (a PATCH sends no more, so a fixed address is never sent back). */
export function changedFields(now: GuideFields, base: GuideFields): Partial<GuideFields> {
  const out: Partial<GuideFields> = {};
  const keys: (keyof GuideFields)[] = ['slug', 'title', 'summary', 'kind', 'visibility', 'audience', 'seriesKey', 'seriesPart', 'tagIds', 'bookIds'];
  for (const k of keys) if (JSON.stringify(now[k] ?? null) !== JSON.stringify(base[k] ?? null)) (out as Record<string, unknown>)[k] = now[k];
  // Out of a series: said as null (undefined would not be sent at all)
  if ('seriesKey' in out && out.seriesKey === undefined) out.seriesKey = null;
  if ('seriesPart' in out && out.seriesPart === undefined) out.seriesPart = null;
  // Going RESTRICTED needs the audience with it, even when the names did not change
  if (out.visibility === 'RESTRICTED' && !out.audience && now.audience) out.audience = now.audience;
  return out;
}

export const REACH_CAP = 1_000;

/** "Reaches about N people": the groups' members and the people named (someone in two groups counts twice: "about"). */
export function reachOf(a: AudienceState): { count: number; capped: boolean } {
  const fromGroups = a.groups.filter((g) => g.active).reduce((n, g) => n + (g.memberCount ?? 0), 0);
  // Counts stop at 1,000 (section 13): "1,000+"
  const count = fromGroups + a.people.length;
  return { count: Math.min(count, REACH_CAP), capped: count > REACH_CAP || a.groups.some((g) => g.capped) };
}

// ---------------------------------------------------------------- the section open in the block editor

export interface SectionState {
  title: string;
  blocks: EditorBlock[];
}

export type SectionAction =
  | { type: 'sectionTitle'; value: string }
  | { type: 'add'; blockType: BlockType; id: string; at?: number }
  | { type: 'update'; block: EditorBlock }
  | { type: 'move'; id: string; delta: number }
  | { type: 'remove'; id: string }
  | { type: 'restore'; block: EditorBlock; index: number }
  | { type: 'load'; state: SectionState };

/** A block of a type, empty, ready for its fields. */
export function emptyBlock(type: BlockType, id: string): EditorBlock {
  switch (type) {
    case 'heading':
      return { id, type, level: 3, text: '' };
    case 'paragraph':
      return { id, type, text: '' };
    case 'list':
      return { id, type, ordered: false, items: [''] };
    case 'callout':
      return { id, type, tone: 'info', title: '', text: '' };
    case 'code':
      return { id, type, language: '', text: '' };
    case 'table':
      return { id, type, header: ['', ''], rows: [['', '']], keys: keysFor(1, 2) };
    case 'image':
      return { id, type, imageId: '', alt: '', caption: '', width: null, height: null };
    case 'divider':
      return { id, type };
  }
}

/** The list with the item at `index` moved by `delta` (a move past either end leaves it as it is). */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length || delta === 0) return list as T[];
  const out = [...list];
  const [x] = out.splice(index, 1);
  out.splice(to, 0, x);
  return out;
}

export function sectionReducer(s: SectionState, a: SectionAction): SectionState {
  switch (a.type) {
    case 'sectionTitle':
      return { ...s, title: a.value };
    case 'add': {
      const at = a.at === undefined ? s.blocks.length : Math.max(0, Math.min(s.blocks.length, a.at));
      const blocks = [...s.blocks];
      blocks.splice(at, 0, emptyBlock(a.blockType, a.id));
      return { ...s, blocks };
    }
    case 'update': {
      const i = s.blocks.findIndex((b) => b.id === a.block.id);
      if (i < 0 || s.blocks[i] === a.block) return s;
      const blocks = [...s.blocks];
      blocks[i] = a.block;
      return { ...s, blocks };
    }
    case 'move': {
      const i = s.blocks.findIndex((b) => b.id === a.id);
      const blocks = moveItem(s.blocks, i, a.delta);
      return blocks === s.blocks ? s : { ...s, blocks };
    }
    case 'remove': {
      const blocks = s.blocks.filter((b) => b.id !== a.id);
      return blocks.length === s.blocks.length ? s : { ...s, blocks };
    }
    case 'restore': {
      if (s.blocks.some((b) => b.id === a.block.id)) return s;
      const blocks = [...s.blocks];
      blocks.splice(Math.max(0, Math.min(blocks.length, a.index)), 0, a.block);
      return { ...s, blocks };
    }
    case 'load':
      return a.state;
  }
}

/** The editor's blocks for a body from the service: each with its own id (and a table's row and column keys). */
export const blocksFrom = (body: readonly ArticleBlock[]): EditorBlock[] =>
  body.map((b) => ({ ...b, id: newBlockId(), ...(b.type === 'table' ? { keys: keysFor(b.rows.length, b.header.length) } : {}) }) as EditorBlock);

/** A section as the editor holds it. */
export const sectionFrom = (s: Pick<ApiSection, 'title' | 'blocks'>): SectionState => ({ title: s.title, blocks: blocksFrom(s.blocks) });
/** A new section's first state: its heading, and a paragraph to type in. */
export const newSection = (): SectionState => ({ title: '', blocks: [emptyBlock('paragraph', newBlockId())] });

/**
 * A block as the service takes it: no editor id or keys, a list's empty lines left out. An empty optional text (a note's
 * title, a picture's caption, a code block's language) is left out, not sent as null: the service takes a missing key or
 * text there and refuses null ("the caption must be text").
 */
export function blockForSave(b: EditorBlock): ArticleBlock {
  const { id: _id, keys: _keys, ...rest } = b;
  void _id;
  void _keys;
  const block = rest as ArticleBlock;
  if (block.type === 'list') return { ...block, items: block.items.filter((x) => x.trim()) };
  if (block.type === 'callout') {
    const { title, ...callout } = block;
    return title?.trim() ? { ...callout, title } : callout;
  }
  if (block.type === 'image') {
    const { caption, ...image } = block;
    return caption?.trim() ? { ...image, alt: image.alt.trim(), caption: caption.trim() } : { ...image, alt: image.alt.trim() };
  }
  if (block.type === 'code') {
    const { language, ...code } = block;
    return language?.trim() ? { ...code, language: language.trim() } : code;
  }
  return block;
}

/** What the service takes for a section. */
export const sectionFields = (s: SectionState): SectionFields => ({ title: s.title.trim(), blocks: s.blocks.map(blockForSave) });

/** The add or remove call an audience action stands for on a saved guide (section 16.6); null for any other action. */
export function audienceChangeOf(a: EditorAction): { add: boolean; change: { groupIds?: string[]; userIds?: string[] } } | null {
  switch (a.type) {
    case 'addGroups':
      return { add: true, change: { groupIds: a.groups.map((g) => g.id) } };
    case 'addPeople':
      return { add: true, change: { userIds: a.people.map((p) => p.id) } };
    case 'removeGroup':
      return { add: false, change: { groupIds: [a.id] } };
    case 'removePerson':
      return { add: false, change: { userIds: [a.id] } };
    default:
      return null;
  }
}

/**
 * A new post's editor (0.2.0 part 5-20b): empty, or starting from a title (a search that found nothing, `?title=`), its spaces
 * tidied and cut to the longest title, its address following it as when typed.
 */
export function newGuideState(title: string | undefined): EditorState {
  const start = newEditorState();
  const t = (title ?? '').replace(/\s+/g, ' ').trim().slice(0, GUIDE_LIMITS.title.max);
  return t ? editorReducer(start, { type: 'title', value: t }) : start;
}
