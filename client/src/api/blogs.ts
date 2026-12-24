// The guides (blogs) on support-service (web 0.1.0, 26 Nov 2026; choice-doc plans/0.1.0/SUPPORT-SERVICE-CONTRACT.md). Readers:
// the published guides, signed in (every visibility the person may read) or without a session (the `public` routes: published
// PUBLIC guides only, no book, never a refresh). Managers (blog:post_manage): every article in any status, drafts with an
// optimistic `version`, publish and unpublish, the revisions, a guide's books and its chosen readers (people and auth's staff
// groups, 0.2.0).
// A guide's body is an array of blocks with a few inline marks, never HTML (components/ArticleBody.tsx draws it).
import { z } from 'zod';
import { buildUrl, download, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { ApiError, errorFromResponse, isApiError, UNREACHABLE_MESSAGE } from './errors';

const text = z.string().nullish();

// ---------------------------------------------------------------- code lists (the contract's, no screen: decision lists)

/**
 * A post's category (contract sections 17 to 19: `kind`, labelled "Category" on screen; a decision list, no screen), default
 * General. The fixed subject list (`topic`) is gone: subjects are tags. Length is not a category: any post short enough comes
 * with `shortText` and is read whole in the list.
 */
export const GUIDE_KINDS = ['GENERAL', 'GUIDE', 'WHATS_NEW', 'NEWS', 'DAILY', 'MONTHLY', 'POLICY', 'PEOPLE'] as const;
export type GuideKind = (typeof GUIDE_KINDS)[number];
export const KIND_LABEL: Readonly<Record<GuideKind, string>> = {
  GENERAL: 'General',
  GUIDE: 'Guide',
  WHATS_NEW: "What's new",
  NEWS: 'News',
  DAILY: 'Daily update',
  MONTHLY: 'Monthly update',
  POLICY: 'Policies & benefits',
  PEOPLE: 'People & celebrations',
};
/** A category's words; one this app does not know yet shows as the service wrote it, none (an older server) as General. */
export const kindLabel = (k: string | null | undefined) => (k ? (KIND_LABEL[k as GuideKind] ?? k) : KIND_LABEL.GENERAL);
/** Daily and monthly updates show their date first. */
export const isDatedKind = (k: string | null | undefined) => k === 'DAILY' || k === 'MONTHLY';

export const GUIDE_STATUSES = ['DRAFT', 'PUBLISHED', 'UNPUBLISHED'] as const;
export type GuideStatus = (typeof GUIDE_STATUSES)[number];

/** Who reads a published guide (contract sections 8 and 9). */
export const GUIDE_VISIBILITIES = ['STAFF', 'PUBLIC', 'RESTRICTED'] as const;
export type GuideVisibility = (typeof GUIDE_VISIBILITIES)[number];
export const VISIBILITY_LABEL: Readonly<Record<GuideVisibility, string>> = { STAFF: 'Signed-in staff', PUBLIC: 'Public', RESTRICTED: 'Chosen readers' };
/** The books a post can be for (0.2.0), as support's BOOK_CODES: the codes X-Company-Id carries (real/companies.ts names them). */
export const GUIDE_BOOKS = ['CTL', 'FS'] as const;

// ---------------------------------------------------------------- the body

const HeadingSchema = z.object({ type: z.literal('heading'), level: z.union([z.literal(2), z.literal(3)]), text: z.string() });
const ParagraphSchema = z.object({ type: z.literal('paragraph'), text: z.string() });
const ListSchema = z.object({ type: z.literal('list'), ordered: z.boolean(), items: z.array(z.string()) });
const CalloutSchema = z.object({ type: z.literal('callout'), tone: z.enum(['info', 'warning', 'danger']), title: text, text: z.string() });
const CodeSchema = z.object({ type: z.literal('code'), language: text, text: z.string() });
const TableSchema = z.object({ type: z.literal('table'), header: z.array(z.string()), rows: z.array(z.array(z.string())) });
const DividerSchema = z.object({ type: z.literal('divider') });
/**
 * A screenshot (contract section 11 A): an uploaded image by id, its alt text (required) and an optional caption. `width` and
 * `height` (the upload's answer) let the page keep the picture's space before it loads; see the report: the contract should
 * name them on the block.
 */
const ImageSchema = z.object({ type: z.literal('image'), imageId: z.string(), alt: z.string(), caption: text, width: z.number().nullish(), height: z.number().nullish() });
const BlockSchema = z.discriminatedUnion('type', [HeadingSchema, ParagraphSchema, ListSchema, CalloutSchema, CodeSchema, TableSchema, DividerSchema, ImageSchema]);
export type ArticleBlock = z.infer<typeof BlockSchema>;
export type BlockType = ArticleBlock['type'];
export type CalloutTone = z.infer<typeof CalloutSchema>['tone'];

/** The blocks this app can draw; one it does not know (a newer service) is left out, never drawn as raw data. */
// z.any(), not z.unknown(): the client types a schema by what it reads in (ZodType<T>), and any[] goes into ArticleBlock[]
export const BodySchema = z.array(z.any()).transform((list) =>
  list.flatMap((raw) => {
    const r = BlockSchema.safeParse(raw);
    return r.success ? [r.data] : [];
  }),
);

// ---------------------------------------------------------------- articles

const GuideRowSchema = z.object({
  /** Left out by the public routes, which carry no ids of people (an article's own id may come). */
  id: text,
  slug: z.string(),
  title: z.string(),
  summary: text,
  /** Its category (section 17); left out by a server older than it (shown as General). `topic` (removed, section 18) is not read: an older server still sends it and it is dropped. */
  kind: text,
  /** Only on a post short enough (section 19: one section, at most 1,000 characters and 1 picture): its whole text, plain, read in the list. */
  shortText: text,
  /** With `shortText`: its one picture, if it has one, to show in the list (the service fills width and height). */
  shortImage: z.object({ imageId: z.string(), alt: z.string(), caption: text, width: z.number().nullish(), height: z.number().nullish() }).nullish(),
  visibility: text,
  status: text,
  publishedAt: text,
  lastPublishedAt: text,
  updatedAt: text,
  updatedByName: text,
  /** Search results (section 11 B): what matched, the title or the text; a text match carries up to 160 characters of plain text around the first matching word. */
  match: text,
  snippet: text,
  /** A guide in a series (section 10): its series and its place. */
  seriesKey: text,
  seriesPart: z.number().nullish(),
  /** Its tags (section 12), for the chips. */
  tags: z.array(z.object({ id: text, slug: z.string(), name: z.string() })).nullish(),
});
export type ApiGuideRow = z.infer<typeof GuideRowSchema>;
const Neighbour = z.object({ slug: z.string(), title: z.string() }).nullish();
/** A section in a guide's outline (section 14): its heading, its size, and its sub-headings (h3, at most 30) with their anchors. */
const OutlineSchema = z.object({
  id: z.string(),
  position: z.number(),
  title: z.string(),
  textLength: z.number(),
  subheadings: z.array(z.object({ text: z.string(), anchor: z.string() })).nullish(),
});
export type ApiOutlineSection = z.infer<typeof OutlineSchema>;
/** A section's body as readers get it, page by page. */
const SectionSchema = z.object({
  id: z.string(),
  position: z.number(),
  title: z.string(),
  blocks: BodySchema,
  textLength: z.number().nullish(),
  /** Manage only: the section's own version (two people editing two sections never collide). */
  version: z.number().nullish(),
  /** Manage writes only (0.2.0 part 5-8d): the guide's draftVersion after this write (domain/draftVersions.ts). */
  draftVersion: z.number().nullish(),
  updatedAt: text,
  updatedByName: text,
});
export type ApiSection = z.infer<typeof SectionSchema>;
/** A page of sections, with the published revision it comes from (section 16.8: never mixed with another). */
const SectionPageSchema = z.object({ items: z.array(SectionSchema), nextCursor: z.string().nullish(), revisionId: text, pagination: z.object({}).passthrough().nullish() });
export type ApiSectionPage = z.infer<typeof SectionPageSchema>;

const GuideSchema = GuideRowSchema.extend({
  /** The published revision's sections, titles only (section 14): the bodies come page by page. */
  outline: z.array(OutlineSchema),
  totalLength: z.number().nullish(),
  sectionCount: z.number().nullish(),
  /** The published revision readers see (section 16.8): its outline and its sections pages carry the same id. */
  revisionId: text,
  /** Its series (section 16.4): the guides before and after this one. */
  series: z.object({ key: text, previous: Neighbour, next: Neighbour }).nullish(),
  /** The signed-in reader's own answer to "Was this guide helpful?", if they gave one. */
  myFeedback: z.object({ helpful: z.boolean(), note: text }).nullish(),
});
export type ApiGuide = z.infer<typeof GuideSchema>;

/** How many published posts link to a guide (0.2.0 part 5-8e), counted up to 1,000. */
const LinkedFromSchema = z.object({ count: z.number(), capped: z.boolean() });
export type ApiLinkedFrom = z.infer<typeof LinkedFromSchema>;

/**
 * Sent on every manager's read (support's managerView); read by the editor and the list since the blog redesign (13 Dec 2026):
 * published with changes readers do not have yet, and published but not republished for 180 days.
 */
const ManageState = { hasUnpublishedChanges: z.boolean().nullish(), stale: z.boolean().nullish() };

const ManagedSchema = GuideRowSchema.extend({
  /** The books it is for (0.2.0); empty or absent: every book. */
  bookIds: z.array(z.string()).nullish(),
  totalLength: z.number().nullish(),
  sectionCount: z.number().nullish(),
  id: z.string(),
  status: z.string(),
  version: z.number(),
  /** Raised by every section write; publish, restore and delete send it back (0.2.0 part 5-8d, domain/draftVersions.ts). */
  draftVersion: z.number().nullish(),
  createdAt: text,
  createdBy: text,
  createdByName: text,
  updatedBy: text,
  helpfulCount: z.number().nullish(),
  notHelpfulCount: z.number().nullish(),
  /** The addresses it had before, newest first (0.2.0 part 5-8e): they still open it. */
  oldSlugs: z.array(z.string()).nullish(),
  /** Publish only (5-8e): its links to guide addresses that open no published post (a warning; it is published). */
  linkWarnings: z.object({ notFound: z.array(z.string()), notFoundCount: z.number() }).nullish(),
  /** Publish only (0.2.0 part 5-10): whether its readers were told (in their notifications; by e-mail for a policy). */
  readersTold: z.boolean().nullish(),
  /** Unpublish only (5-8e): how many published posts link to it. */
  linkedFrom: LinkedFromSchema.nullish(),
  ...ManageState,
});
export type ApiManagedGuide = z.infer<typeof ManagedSchema>;
const ManagedRowSchema = GuideRowSchema.extend({ id: z.string(), status: z.string(), version: z.number().nullish(), helpfulCount: z.number().nullish(), notHelpfulCount: z.number().nullish(), sectionCount: z.number().nullish(), ...ManageState });
export type ApiManagedRow = z.infer<typeof ManagedRowSchema>;

/** A keyset page as every service answers it: the rows, the next page's cursor, and a total only where the list counts. */
const cursorPage = <T extends z.ZodTypeAny>(row: T) =>
  z.object({
    items: z.array(row),
    pagination: z.object({ totalItems: z.number().nullish(), totalCapped: z.boolean().nullish(), limit: z.number().nullish() }).passthrough().nullish(),
    nextCursor: z.string().nullish(),
  });
// `searchId` (0.2.0 part 5-20b, D2-59 B12): on the first page of a signed-in reader's search only; a guide opened from the
// answer is told back by it (sendSearchClick). A manager's search, a later page and the public list carry none.
const GuidePageSchema = cursorPage(GuideRowSchema).extend({ searchId: text });
export type ApiGuidePage = z.infer<typeof GuidePageSchema>;
const ManagedPageSchema = cursorPage(ManagedRowSchema);
export type ApiManagedPage = z.infer<typeof ManagedPageSchema>;

const RevisionSchema = z.object({
  version: z.number(),
  title: z.string(),
  summary: text,
  kind: text,
  visibility: text,
  publishedBy: text,
  publishedByName: text,
  publishedAt: z.string(),
});
export type ApiRevision = z.infer<typeof RevisionSchema>;
const RevisionPageSchema = cursorPage(RevisionSchema);
export type ApiRevisionPage = z.infer<typeof RevisionPageSchema>;

/** The search the service takes: title words, 3 letters at least (shorter is not sent). */
export const SEARCH_MIN = 3;
/** A list's page: 1 to 50 rows on the readers' and the manage list. */
export const GUIDE_PAGE_MAX = 50;

export interface GuideQuery {
  q?: string;
  /** Its category (a GUIDE_KINDS code); sent as `kind`. */
  kind?: string;
  /** Tag slugs (1 to 5): a guide must have every one (section 12). */
  tags?: readonly string[];
  from?: string;
  to?: string;
}
export interface ManageQuery extends GuideQuery {
  status?: string;
  /** Published guides not republished for at least this many days (section 11 E: 180, "Review"). */
  staleDays?: number;
}

/** Exactly the keys the route takes; a filter left out (or a search under 3 letters) is not sent. */
export function guideQuery(q: ManageQuery, cursor: string | undefined, limit: number, max = GUIDE_PAGE_MAX) {
  const search = q.q?.trim() ?? '';
  return {
    limit: Math.min(max, Math.max(1, Math.floor(limit))),
    ...(cursor ? { cursor } : {}),
    ...(search.length >= SEARCH_MIN ? { q: search.slice(0, 100) } : {}),
    ...(q.kind ? { kind: q.kind } : {}),
    // Sent as one comma-separated value (the client's query takes no lists): see the report
    ...(q.tags?.length ? { tag: q.tags.slice(0, TAG_FILTER_MAX).join(',') } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.staleDays ? { staleDays: q.staleDays } : {}),
    ...(q.from ? { from: q.from } : {}),
    ...(q.to ? { to: q.to } : {}),
  };
}

/** Readers, signed in: GET /blogs. */
export const listGuides = (q: GuideQuery, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.blogs.list, { query: guideQuery(q, cursor, limit), signal, schema: GuidePageSchema });
export const getGuide = (slug: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.blogs.one, { slug }), { signal, schema: GuideSchema });

/** No session: GET /blogs/public, no book and never a refresh (a 401 here is shown, it is not a session that ran out). */
const OPEN = { company: null, noRefresh: true } as const;
export const listPublicGuides = (q: GuideQuery, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.blogs.publicList, { ...OPEN, query: guideQuery(q, cursor, limit), signal, schema: GuidePageSchema });
export const getPublicGuide = (slug: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.blogs.publicOne, { slug }), { ...OPEN, signal, schema: GuideSchema });

/** Up to 5 other posts the reader may read sharing a tag with this one, the most tags in common first (0.2.0 part 5-8e). */
const RelatedSchema = z.object({ items: z.array(GuideRowSchema.extend({ sharedTags: z.number().nullish() })) });
export const getRelatedGuides = (slug: string, signedIn: boolean, signal?: AbortSignal) =>
  request(pathOf(signedIn ? ENDPOINTS.blogs.related : ENDPOINTS.blogs.publicRelated, { slug }), { ...(signedIn ? {} : OPEN), signal, schema: RelatedSchema });

/** Managers: every article, any status. */
export const listManagedGuides = (q: ManageQuery, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.blogs.manage, { query: guideQuery(q, cursor, limit), signal, schema: ManagedPageSchema });
export const getManagedGuide = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.blogs.manageOne, { id }), { signal, schema: ManagedSchema });
export const listRevisions = (id: string, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.revisions, { id }), { query: { limit: Math.min(GUIDE_PAGE_MAX, Math.max(1, limit)), ...(cursor ? { cursor } : {}) }, signal, schema: RevisionPageSchema });

export interface Audience {
  groupIds: string[];
  userIds: string[];
}
export interface GuideFields {
  slug: string;
  title: string;
  summary: string;
  kind: GuideKind;
  visibility: GuideVisibility;
  /** Sent only with RESTRICTED (the service ignores it otherwise). */
  audience?: Audience;
  /** A series (section 10): sent only when set. */
  seriesKey?: string | null;
  seriesPart?: number | null;
  /** Its tags by id, 0 to 10, active ones (section 12). */
  tagIds?: string[];
  /** The books it is for (0.2.0): none for every book; a PUBLIC post has none (the service refuses one with a book, 422). */
  bookIds?: string[];
}

export const createGuide = (body: GuideFields) => request(ENDPOINTS.blogs.manage, { body, schema: ManagedSchema });
/** Only the fields that changed, with the version the editor was opened at: 409 ARTICLE_CHANGED when someone saved since. */
export const patchGuide = (id: string, version: number, fields: Partial<GuideFields>) =>
  request(pathOf(ENDPOINTS.blogs.manageOne, { id }), { method: 'PATCH', body: { version, ...fields }, schema: ManagedSchema });
/** With the draft's version too (0.2.0 part 5-8d): 409 ARTICLE_CHANGED when someone saved a section since the editor read the draft. */
/**
 * Publish (contract section 14). `tellReaders` (0.2.0 part 5-10): tell the readers it is for, in their notifications (and by
 * e-mail for a policy); left out, the service tells them on a first publish only.
 */
export const publishGuide = (id: string, version: number, draftVersion: number, tellReaders?: boolean) =>
  request(pathOf(ENDPOINTS.blogs.publish, { id }), { body: { version, draftVersion, ...(tellReaders === undefined ? {} : { tellReaders }) }, schema: ManagedSchema });
export const unpublishGuide = (id: string, version: number, reason: string) => request(pathOf(ENDPOINTS.blogs.unpublish, { id }), { body: { version, reason }, schema: ManagedSchema });
/** DELETE /blogs/manage/:id?version=&draftVersion=: a draft never published, gone for good (0.2.0 piece 9d); 409 WAS_PUBLISHED for one that ever was. */
export const deleteDraftGuide = (id: string, version: number, draftVersion: number) =>
  request(pathOf(ENDPOINTS.blogs.manageOne, { id }), { method: 'DELETE', query: { version, draftVersion }, schema: z.object({ id: z.string(), deleted: z.literal(true), linkedFrom: LinkedFromSchema.nullish() }) });

/** An earlier version back into the draft (section 14: the service copies its section list in one transaction), with the guide's and the draft's versions (5-8d). */
export const restoreRevision = (id: string, revision: number, articleVersion: number, draftVersion: number) =>
  request(pathOf(ENDPOINTS.blogs.revisionRestore, { id, version: String(revision) }), { body: { version: articleVersion, draftVersion }, schema: ManagedSchema });

// ---------------------------------------------------------------- 0.2.0 part 5-20b: the 5-8e and 5-17 manager screens

/** A part of one published version's sections, in order, with their words (up to 20 a part): read before it is loaded into the draft. */
const RevisionSectionsSchema = SectionPageSchema.extend({ version: z.number().nullish() });
export type ApiRevisionSections = z.infer<typeof RevisionSectionsSchema>;
export const REVISION_SECTIONS_PAGE = 20;
export const listRevisionSections = (id: string, revision: number, cursor: string | undefined, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.revisionSections, { id, version: String(revision) }), {
    query: { limit: REVISION_SECTIONS_PAGE, ...(cursor ? { cursor } : {}) },
    signal,
    schema: RevisionSectionsSchema,
  });

/** The published posts whose text links to this one (its address or an old one), newest first. */
const LinkedFromRowSchema = z.object({ id: z.string(), slug: z.string(), title: z.string(), lastPublishedAt: text });
export type ApiLinkedFromRow = z.infer<typeof LinkedFromRowSchema>;
const LinkedFromPageSchema = cursorPage(LinkedFromRowSchema);
export type ApiLinkedFromPage = z.infer<typeof LinkedFromPageSchema>;
export const LINKED_FROM_PAGE = 10;
export const listLinkedFrom = (id: string, cursor: string | undefined, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.linkedFrom, { id }), { query: { limit: LINKED_FROM_PAGE, ...(cursor ? { cursor } : {}) }, signal, schema: LinkedFromPageSchema });

/** An old address taken off: it no longer opens the post (404 OLD_SLUG_NOT_FOUND when it was already gone). Answers what is left. */
export const removeOldSlug = (id: string, slug: string) =>
  request(pathOf(ENDPOINTS.blogs.oldSlug, { id, slug }), { method: 'DELETE', schema: z.object({ removed: z.string().nullish(), oldSlugs: z.array(z.string()) }) });

/**
 * A guide opened from a search's answer (D2-59 B12): fire and forget. Never awaited by the screen, never shown, never retried:
 * a failure (offline, an old search, a refused id) is swallowed. The service always answers 204.
 */
export function sendSearchClick(searchId: string): Promise<void> {
  try {
    return request(pathOf(ENDPOINTS.blogs.searchClick, { id: searchId }), { method: 'POST' }).then(
      () => undefined,
      () => undefined,
    );
  } catch {
    // A path that cannot be built is no reason to stop the reader
    return Promise.resolve();
  }
}

/** The searches that found nothing (`none`) or found guides no one opened (`no-click`). */
export type SearchMissKind = 'none' | 'no-click';
export interface SearchMissQuery {
  kind: SearchMissKind;
  /** IST days, YYYY-MM-DD. */
  from?: string;
  to?: string;
}
const SearchMissSchema = z.object({
  id: z.string(),
  at: z.string(),
  query: z.string(),
  /** How many guides it found (0 for `none`); `more` when the count stopped at its cap. */
  found: z.number().nullish(),
  more: z.boolean().nullish(),
  /** The searcher's staff groups; a group the service could not name comes with `name: null`. */
  groups: z.array(z.object({ id: z.string(), name: z.string().nullish() })).nullish(),
});
export type ApiSearchMiss = z.infer<typeof SearchMissSchema>;
const SearchMissPageSchema = cursorPage(SearchMissSchema);
export type ApiSearchMissPage = z.infer<typeof SearchMissPageSchema>;
export const SEARCH_MISS_PAGE = 20;
/** Exactly the keys the route takes; `none` is the service's default and is still sent, so the address says what is shown. */
export function searchMissQuery(q: SearchMissQuery, cursor: string | undefined) {
  return { kind: q.kind, limit: SEARCH_MISS_PAGE, ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(cursor ? { cursor } : {}) };
}
export const listSearchMisses = (q: SearchMissQuery, cursor: string | undefined, signal?: AbortSignal) =>
  request(ENDPOINTS.blogs.searchMisses, { query: searchMissQuery(q, cursor), signal, schema: SearchMissPageSchema });

// ---------------------------------------------------------------- sections (contract section 14)

/** The caps of one guide and one section (section 14; settings on the service, mirrored here to say them before a send). */
export const BOOK_LIMITS = { sections: 500, guideChars: 2_000_000, sectionBlocks: 200, sectionChars: 60_000, imagesPerSection: 30, imagesPerGuide: 1_000, importBatch: 50, sectionsPage: 20, outlinePage: 100 } as const;

/** Readers: section bodies in order, a page at a time (the service stops near 150,000 characters). Always in order: no `from=` (section 15). */
export const listSections = (slug: string, signedIn: boolean, q: { cursor?: string; limit?: number }, signal?: AbortSignal) =>
  request(pathOf(signedIn ? ENDPOINTS.blogs.sections : ENDPOINTS.blogs.publicSections, { slug }), {
    ...(signedIn ? {} : OPEN),
    query: { limit: Math.min(BOOK_LIMITS.sectionsPage, Math.max(1, q.limit ?? BOOK_LIMITS.sectionsPage)), ...(q.cursor ? { cursor: q.cursor } : {})},
    signal,
    // The service lets a browser keep these five minutes; a post published again must show at once
    cache: 'no-store',
    schema: SectionPageSchema,
  });

const FindHitSchema = z.object({ sectionId: z.string(), position: z.number(), title: z.string(), snippet: text });
export type ApiFindHit = z.infer<typeof FindHitSchema>;
const FindPageSchema = cursorPage(FindHitSchema);
/** Search inside one guide (its published sections), in section order. */
export const findInGuide = (slug: string, signedIn: boolean, q: string, cursor: string | undefined, limit = 20, signal?: AbortSignal) =>
  request(pathOf(signedIn ? ENDPOINTS.blogs.find : ENDPOINTS.blogs.publicFind, { slug }), {
    ...(signedIn ? {} : OPEN),
    query: { q: q.trim().slice(0, 100), limit: Math.min(GUIDE_PAGE_MAX, Math.max(1, limit)), ...(cursor ? { cursor } : {}) },
    signal,
    schema: FindPageSchema,
  });

const DraftOutlineSchema = z.object({ id: z.string(), position: z.number(), title: z.string(), textLength: z.number().nullish(), version: z.number().nullish(), updatedAt: text });
export type ApiDraftOutline = z.infer<typeof DraftOutlineSchema>;
const DraftOutlinePageSchema = cursorPage(DraftOutlineSchema);
export type ApiDraftOutlinePage = z.infer<typeof DraftOutlinePageSchema>;

/** Managers: the draft's sections in order, 100 a page, titles only. */
export const listDraftOutline = (id: string, cursor: string | undefined, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.draftSections, { id }), { query: { limit: BOOK_LIMITS.outlinePage, ...(cursor ? { cursor } : {}) }, signal, schema: DraftOutlinePageSchema });
export const getDraftSection = (id: string, sectionId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.blogs.draftSection, { id, sectionId }), { signal, schema: SectionSchema });
export interface SectionFields {
  title: string;
  blocks: ArticleBlock[];
}
/**
 * A new section's answer: id, position, title, textLength, imageCount, version and draftVersion, without its blocks (support's
 * sections.service create); the full schema refused it, so every new section saved but showed "not in the expected form".
 */
const CreatedSectionSchema = SectionSchema.partial({ blocks: true });
export const createSection = (id: string, body: SectionFields & { afterSectionId?: string | null }) =>
  request(pathOf(ENDPOINTS.blogs.draftSections, { id }), { body, schema: CreatedSectionSchema });
/** One section, with the version it was opened at: 409 SECTION_CHANGED when someone saved it since. */
export const patchSection = (id: string, sectionId: string, version: number, fields: Partial<SectionFields>) =>
  request(pathOf(ENDPOINTS.blogs.draftSection, { id, sectionId }), { method: 'PATCH', body: { version, ...fields }, schema: SectionSchema });
/** What a section move, remove or import answers that the editor reads: the guide's draftVersion after it (0.2.0 part 5-8d). */
const DraftWriteSchema = z.object({ draftVersion: z.number().nullish() }).passthrough();
export const moveSection = (id: string, sectionId: string, afterSectionId: string | null) => request(pathOf(ENDPOINTS.blogs.sectionMove, { id, sectionId }), { body: { afterSectionId }, schema: DraftWriteSchema });
export const removeSection = (id: string, sectionId: string) => request(pathOf(ENDPOINTS.blogs.sectionRemove, { id, sectionId }), { body: {}, schema: DraftWriteSchema });
/** Up to 50 sections in one request (a long pasted document goes in turn, batch by batch). */
export const importSections = (id: string, sections: readonly SectionFields[]) => {
  if (sections.length > BOOK_LIMITS.importBatch) throw new Error(`importSections: at most ${BOOK_LIMITS.importBatch} at once`);
  return request(pathOf(ENDPOINTS.blogs.sectionImport, { id }), { body: { sections }, schema: DraftWriteSchema });
};


// ---------------------------------------------------------------- "Was this guide helpful?" (section 11 C)

export const FEEDBACK_NOTE_MAX = 500;
/** The signed-in reader's answer (one per person and guide; sending again changes it). */
export const putFeedback = (slug: string, body: { helpful: boolean; note?: string }) =>
  request(pathOf(ENDPOINTS.blogs.feedback, { slug }), { method: 'PUT', body, schema: z.unknown() });

const FeedbackSchema = z.object({
  userId: text,
  name: text,
  fullName: text,
  helpful: z.boolean(),
  note: text,
  articleVersion: z.number().nullish(),
  updatedAt: z.string(),
});
export type ApiFeedback = z.infer<typeof FeedbackSchema>;
const FeedbackPageSchema = cursorPage(FeedbackSchema);
export const listFeedback = (id: string, helpful: boolean | undefined, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.feedbackList, { id }), { query: { limit: Math.min(GUIDE_PAGE_MAX, Math.max(1, limit)), ...(cursor ? { cursor } : {}), ...(helpful !== undefined ? { helpful } : {}) }, signal, schema: FeedbackPageSchema });

// ---------------------------------------------------------------- screenshots (section 11 A)

/** What the service takes: PNG, JPEG or WebP (checked by its first bytes there), at most 5 MB. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGES_PER_GUIDE = 30;
export const ALT_LIMITS = { min: 3, max: 200 } as const;

/** What is wrong with a file before it is sent, in words; null when it may go. */
export function imageFileProblem(file: Pick<File, 'type' | 'size'>): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Choose a PNG, JPEG or WebP picture (a screenshot is PNG).';
  if (file.size > IMAGE_MAX_BYTES) return 'The picture is over 5 MB. Crop it, or save it as JPEG.';
  return null;
}

/** The smallest picture worth showing: a 1 x 1 or icon-sized file reads as a dot (owner's review, 27 Nov 2026). */
export const IMAGE_MIN_SIDE = 48;

/** What is wrong with a picture's size, in words; null when it may go. */
export function imageSizeProblem(width: number, height: number): string | null {
  if (width < IMAGE_MIN_SIDE || height < IMAGE_MIN_SIDE)
    return `This picture is too small to read (${width} × ${height} px). Use one at least ${IMAGE_MIN_SIDE} px on each side, such as a screenshot.`;
  return null;
}

/** A picture file's size in pixels, or null when the browser cannot read it (the service then decides). */
export async function imageDimensions(file: Blob): Promise<{ width: number; height: number } | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bmp = await createImageBitmap(file);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  } catch {
    return null;
  }
}

const UploadedSchema = z.object({ id: z.string(), width: z.number(), height: z.number(), bytes: z.number().nullish() });
export type ApiUploadedImage = z.infer<typeof UploadedSchema>;

/**
 * Uploads one picture with its progress (fetch cannot report an upload's progress, so this one call uses XMLHttpRequest, with
 * the session's cookies and the book's header as every call). A session that ran out is refreshed once through the usual
 * client (an /auth/me call), then the upload is sent again.
 */
export async function uploadImage(file: File, company: string | null, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<ApiUploadedImage> {
  const once = () =>
    new Promise<{ status: number; body: unknown; headers: Headers }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', buildUrl(ENDPOINTS.blogs.imageUpload));
      xhr.withCredentials = true;
      xhr.setRequestHeader('Accept', 'application/json');
      if (company) xhr.setRequestHeader('X-Company-Id', company);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(1, e.loaded / e.total));
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {
          body = xhr.responseText;
        }
        const headers = new Headers();
        const retryAfter = xhr.getResponseHeader('Retry-After');
        if (retryAfter) headers.set('Retry-After', retryAfter);
        resolve({ status: xhr.status, body, headers });
      };
      xhr.onerror = () => reject(new ApiError({ status: 0, code: 'NETWORK', message: UNREACHABLE_MESSAGE }));
      xhr.onabort = () => reject(new ApiError({ status: 0, code: 'ABORTED', message: 'Cancelled.' }));
      signal?.addEventListener('abort', () => xhr.abort(), { once: true });
      const form = new FormData();
      form.append('file', file, file.name || 'screenshot.png');
      xhr.send(form);
    });
  let r = await once();
  if (r.status === 401) {
    // The usual client refreshes the session (or ends it) on its own 401; then the upload goes once more
    await request(ENDPOINTS.auth.me, { schema: z.unknown() });
    r = await once();
  }
  if (r.status < 200 || r.status >= 300) throw errorFromResponse(r.status, r.body, r.headers);
  const data = typeof r.body === 'object' && r.body !== null && 'data' in r.body ? (r.body as { data: unknown }).data : r.body;
  return UploadedSchema.parse(data);
}

/** A picture's bytes, read with the session (signed in) or from the public route; shown from a blob address. */
export async function getImageBlob(id: string, signedIn: boolean, signal?: AbortSignal): Promise<Blob> {
  const path = pathOf(signedIn ? ENDPOINTS.blogs.image : ENDPOINTS.blogs.publicImage, { id });
  return (await download(path, { signal, ...(signedIn ? {} : { company: null }) })).blob;
}

// ---------------------------------------------------------------- chosen readers (contract section 9)

// The groups are auth-staff-service's staff groups (0.2.0, GROUPS.md section 3): picked from GET /staff/groups (api/staffGroups.ts)
// and managed in Staff groups; a guide names them by id. The blog keeps no groups of its own.

const AudiencePersonSchema = z.object({ userId: z.string(), fullName: text, name: text, username: text, isActive: z.boolean().nullish(), addedAt: text });
/**
 * GET /blogs/manage/:id/audience as the service answers it (verified on staging, 27 Nov 2026): the groups, and the people as a
 * page of their own (`people: { items, pagination, nextCursor }`), with `reachesAbout`. Read into the flat form the editor
 * uses. (It had been read as `people: [...]` with `nextCursor` beside it, so every chosen-readers guide failed to open.) A
 * group's name and count come from auth: null while auth's view cannot be read.
 */
const AudienceSchema = z
  .object({
    groups: z.array(z.object({ id: z.string(), name: text, memberCount: z.number().nullish(), memberCountCapped: z.boolean().nullish(), active: z.boolean().nullish() })),
    people: z.object({ items: z.array(AudiencePersonSchema), nextCursor: z.string().nullish() }),
    reachesAbout: z.number().nullish(),
    reachesAboutCapped: z.boolean().nullish(),
  })
  .transform((a): ApiAudience => ({ groups: a.groups, people: a.people.items, nextCursor: a.people.nextCursor ?? null, reachesAbout: a.reachesAbout ?? null, reachesAboutCapped: a.reachesAboutCapped === true }));
/** A guide's audience as the editor holds it: the groups, the people loaded so far, the next people's cursor, the reach. */
export interface ApiAudience {
  groups: { id: string; name?: string | null; memberCount?: number | null; memberCountCapped?: boolean | null; active?: boolean | null }[];
  people: z.infer<typeof AudiencePersonSchema>[];
  nextCursor: string | null;
  reachesAbout?: number | null;
  reachesAboutCapped?: boolean;
}

/** The service's limits on one article's audience. */
export const AUDIENCE_MAX = { groups: 50, people: 500 } as const;
/** The most people in one add or remove call. */
export const AUDIENCE_PEOPLE_PER_CALL = 200;
/** The audience's people page: 1 to 100. */
const AUDIENCE_PAGE_MAX = 100;

/** One page of a guide's audience: its groups (with the first page) and a page of its people, 100 at most (section 13). */
export const listAudience = (id: string, cursor: string | undefined, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.audience, { id }), { query: { limit: AUDIENCE_PAGE_MAX, ...(cursor ? { cursor } : {}) }, signal, schema: AudienceSchema });

/** Audience changes in steps (section 16.6): add or remove some groups and people (idempotent; at most 50 groups, 200 people a call). */
export interface AudienceChange {
  groupIds?: string[];
  userIds?: string[];
}
const audienceBody = (c: AudienceChange) => {
  if ((c.groupIds?.length ?? 0) > AUDIENCE_MAX.groups || (c.userIds?.length ?? 0) > AUDIENCE_PEOPLE_PER_CALL) throw new Error('audience change: at most 50 groups and 200 people at once');
  return { ...(c.groupIds?.length ? { groupIds: c.groupIds } : {}), ...(c.userIds?.length ? { userIds: c.userIds } : {}) };
};
/** An audience step answers the guide's version (0.2.0 part 5-8d: a step that changed a row raises it, as a save of the details does). */
const AudienceStepSchema = z.object({ version: z.number().nullish() }).passthrough();
export const addToAudience = (id: string, c: AudienceChange) => request(pathOf(ENDPOINTS.blogs.audienceAdd, { id }), { body: audienceBody(c), schema: AudienceStepSchema });
export const removeFromAudience = (id: string, c: AudienceChange) => request(pathOf(ENDPOINTS.blogs.audienceRemove, { id }), { body: audienceBody(c), schema: AudienceStepSchema });

/** Draft sections with their blocks, paged by position and size (section 16.7): Preview guide. */
export const listDraftSectionsWithBlocks = (id: string, cursor: string | undefined, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.blogs.draftSections, { id }), { query: { withBlocks: true, limit: BOOK_LIMITS.sectionsPage, ...(cursor ? { cursor } : {}) }, signal, schema: SectionPageSchema });

/** A reader's part is from an older revision (the guide was republished while it was read: section 16.8). */
export const guideChanged = (e: unknown) => isApiError(e) && e.status === 409 && e.code === 'GUIDE_CHANGED';

// ---------------------------------------------------------------- refusals in words

/**
 * The guides service is not there: a 404 that is not the service's own "no such article" (the gateway's page, or a service
 * without the route). Until support-service is released every guide screen says "Guides are not available yet".
 */
export const guidesUnavailable = (e: unknown) => isApiError(e) && e.status === 404 && !['ARTICLE_NOT_FOUND', 'NOT_FOUND'].includes(e.code);
/** The service's own "no such guide" (a draft, an unknown slug, or one this person may not read: it never says which). */
export const guideNotFound = (e: unknown) => isApiError(e) && e.status === 404 && (e.code === 'ARTICLE_NOT_FOUND' || e.code === 'NOT_FOUND');

/** "Block 3: …" from INVALID_BODY's details (`{ index, reason }`, or a list of them), counting blocks from 1. */
export function invalidBodyWords(details: unknown): string | null {
  const one = (d: unknown) => {
    if (!d || typeof d !== 'object') return null;
    const { index, reason, message } = d as { index?: unknown; reason?: unknown; message?: unknown };
    const why = typeof reason === 'string' ? reason : typeof message === 'string' ? message : null;
    if (typeof index !== 'number' || !why) return why;
    return `Block ${index + 1}: ${why}`;
  };
  const list = Array.isArray(details) ? details : [details];
  const said = list.map(one).filter((s): s is string => !!s);
  return said.length ? said.join(' ') : null;
}

/** The words for a refusal of a guide or tag write; null to show the server's own sentence. */
export function guideRefusal(e: unknown): string | null {
  if (!isApiError(e)) return null;
  if (guidesUnavailable(e)) return 'The blog is not available yet: it has not been switched on for this app.';
  // Section 13: a body over 512 KB or a file over 5 MB is refused before it is read
  if (e.status === 413) return 'This is too big to send: a post holds at most 60,000 characters and a picture at most 5 MB. Shorten it, or split it into a series.';
  switch (e.code) {
    case 'GUIDE_CHANGED':
      return 'This post was updated while you were reading. Reload it to read the new version.';
    case 'SECTION_CHANGED':
      return 'Someone else saved this section after you opened it, so your save was refused. Reload the section to see theirs; what you typed here is not saved.';
    case 'ARTICLE_CHANGED':
      return 'Someone else saved this post after you opened it, so your save was refused. Reload to see their version; what you typed here is not saved.';
    case 'SLUG_TAKEN':
      return 'Another post uses this address, now or as an old address that links still open. Choose another.';
    case 'TOO_MANY_OLD_SLUGS':
      return 'This post already keeps 20 old addresses. Remove one it no longer needs, then change the address.';
    case 'OLD_SLUG_NOT_FOUND':
      return 'That is not an old address of this post any more. Reload the post.';
    case 'WAS_PUBLISHED':
      return 'This post has been published, so it is kept with its published versions. Unpublish it instead.';
    case 'ALREADY_PUBLISHED':
      return 'Nothing changed since the last publish: readers already see this version.';
    case 'PUBLIC_HAS_NO_BOOK':
      return 'A public post is for every book: clear its books, or choose who reads it again.';
    case 'NAME_TAKEN':
      return 'That name is taken already (names are compared without capitals). Choose another.';
    case 'TAG_CHANGED':
      return 'Someone else changed this tag after you opened the list. Reload it, then try again.';
    case 'INVALID_BODY':
      return invalidBodyWords(e.details) ?? e.message;
    default:
      return null;
  }
}

// ---------------------------------------------------------------- tags (contract section 12)

export const TAG_FILTER_MAX = 5;
export const TAGS_PER_GUIDE = 10;
export const TAG_NAME = { min: 2, max: 40 } as const;

const TagSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  active: z.boolean().nullish(),
  version: z.number().nullish(),
  mergedInto: text,
  /** The manage list only: the published guides with the tag, and the others (drafts and taken down); `capped`: at least so many. */
  published: z.number().nullish(),
  other: z.number().nullish(),
  capped: z.boolean().nullish(),
});
export type ApiTag = z.infer<typeof TagSchema>;
const TagPageSchema = cursorPage(TagSchema);
export type ApiTagPage = z.infer<typeof TagPageSchema>;

/** A tag's name folded as the service does: trimmed, inner spaces as one. */
export const tagName = (typed: string) => typed.trim().replace(/\s+/g, ' ');

export interface TagQuery {
  q?: string;
  active?: boolean;
}
const tagQuery = (q: TagQuery, cursor: string | undefined, limit: number) => {
  const search = q.q?.trim() ?? '';
  return {
    limit: Math.min(GUIDE_PAGE_MAX, Math.max(1, limit)),
    ...(cursor ? { cursor } : {}),
    // The service searches tags from 2 letters
    ...(search.length >= 2 ? { q: search.slice(0, TAG_NAME.max) } : {}),
    ...(q.active !== undefined ? { active: q.active } : {}),
  };
};

/** Active tags for readers (the filter and the suggestions): GET /blogs/tags signed in, else GET /blogs/public/tags. */
export const listTags = (q: TagQuery, signedIn: boolean, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  signedIn
    ? request(ENDPOINTS.blogs.tags, { query: tagQuery(q, cursor, limit), signal, schema: TagPageSchema })
    : request(ENDPOINTS.blogs.publicTags, { ...OPEN, query: tagQuery(q, cursor, limit), signal, schema: TagPageSchema });

/** Managers: every tag with its counts. */
export const listManagedTags = (q: TagQuery, cursor: string | undefined, limit: number, signal?: AbortSignal) =>
  request(ENDPOINTS.blogs.manageTags, { query: tagQuery(q, cursor, limit), signal, schema: TagPageSchema });
export const createTag = (name: string) => request(ENDPOINTS.blogs.manageTags, { body: { name: tagName(name) }, schema: TagSchema });
export const renameTag = (id: string, version: number, name: string) =>
  request(pathOf(ENDPOINTS.blogs.manageTag, { id }), { method: 'PATCH', body: { version, name: tagName(name) }, schema: TagSchema });
export const deactivateTag = (id: string, reason: string) => request(pathOf(ENDPOINTS.blogs.tagDeactivate, { id }), { body: { reason }, schema: z.unknown() });
export const reactivateTag = (id: string, reason: string) => request(pathOf(ENDPOINTS.blogs.tagReactivate, { id }), { body: { reason }, schema: z.unknown() });
export const mergeTag = (id: string, intoTagId: string, version: number) => request(pathOf(ENDPOINTS.blogs.tagMerge, { id }), { body: { intoTagId, version }, schema: z.unknown() });
