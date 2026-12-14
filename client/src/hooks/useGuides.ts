// The guides' reads and writes (api/blogs.ts, a chunk of its own; web 0.1.0, 26 Nov 2026). Signed in, every read goes through
// useSourced (the lists through useLiveInfinite, part by part: hooks/useInfiniteKeyset.ts), keyed [LIVE, book, name, ...] for liveCache's `guides` scope; without a session the reader screens read the public
// routes under their own key (outside LIVE: no book, nothing a write here could change for them). Filters and the cursor are in
// every key, so a filter change is a new read and Back shows the last answer at once.
import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { AudienceChange, ApiDraftOutline, ApiFindHit, ApiLinkedFromRow, ApiSearchMiss, ApiSection, SearchMissQuery, SectionFields, ApiAudience, ApiFeedback, ApiTag, ApiTagPage, TagQuery, ApiGuide, ApiGuideRow, ApiManagedGuide, ApiManagedRow, ApiRevision, GuideFields, GuideQuery, ManageQuery } from '../api/blogs';
import { useLiveInfinite, useOpenInfinite, type CursorPage } from './useInfiniteKeyset';
import { allows } from '../auth/can';
import { ROUTES } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { forgetDraft, knownDraftVersion, noteDraftOpened, noteDraftWrite } from '../domain/draftVersions';
import { invalidateLive } from './liveCache';
import { retryRead } from './readPolicy';
import { LIVE, useSourced } from './useApi';

const load = () => import('../api/blogs');
type Api = Awaited<ReturnType<typeof load>>;

/** Signed in with a book open: the signed-in routes; anything else reads the public ones. */
export const useSignedIn = () => useSession((s) => s.status === 'signed-in' && !!s.activeCompany);

const queryKeyOf = (q: GuideQuery) => [q.q?.trim() ?? '', q.kind ?? '', (q.tags ?? []).join(','), q.from ?? '', q.to ?? ''];

/** The readers' list, part by part: GET /blogs signed in (every guide the person may read), else GET /blogs/public (public guides only). */
export function useGuideList(q: GuideQuery, limit: number) {
  const signedIn = useSignedIn();
  const staff = useLiveInfinite<ApiGuideRow>({
    route: 'GET /blogs',
    key: ['guides', ...queryKeyOf(q), limit],
    fetch: async (cursor, signal) => (await load()).listGuides(q, cursor, limit, signal),
    enabled: signedIn,
    keepPrevious: true,
  });
  const open = useOpenInfinite<ApiGuideRow>({
    key: ['public-guides', ...queryKeyOf(q), limit],
    fetch: async (cursor, signal) => (await load()).listPublicGuides(q, cursor, limit, signal),
    enabled: !signedIn,
    keepPrevious: true,
  });
  return signedIn ? staff : open;
}


/** One guide to read: GET /blogs/:slug signed in, else GET /blogs/public/:slug. */
export function useGuide(slug: string | undefined): UseQueryResult<ApiGuide, Error> {
  const signedIn = useSignedIn();
  const staff = useSourced<ApiGuide, ApiGuide>({
    route: 'GET /blogs/:slug',
    key: ['guide', slug],
    live: async (_b, signal) => (await load()).getGuide(slug!, signal),
    adapt: (g) => g,
    enabled: signedIn && !!slug,
    noRetry: true,
  });
  const open = useQuery({
    queryKey: ['public-guide', slug],
    queryFn: async ({ signal }) => (await load()).getPublicGuide(slug!, signal),
    enabled: !signedIn && !!slug,
    staleTime: 60_000,
    retry: retryRead,
  });
  return signedIn ? staff : open;
}

/** Related posts (0.2.0 part 5-8e): GET /blogs/:slug/related signed in, else GET /blogs/public/:slug/related; only for a tagged post. */
export function useRelatedGuides(slug: string, enabled: boolean): UseQueryResult<ApiGuideRow[], Error> {
  const signedIn = useSignedIn();
  const staff = useSourced<ApiGuideRow[], { items: ApiGuideRow[] }>({
    route: 'GET /blogs/:slug/related',
    key: ['guide-related', slug],
    live: async (_b, signal) => (await load()).getRelatedGuides(slug, true, signal),
    adapt: (r) => r.items,
    enabled: signedIn && enabled,
    noRetry: true,
  });
  const open = useQuery({
    queryKey: ['public-guide-related', slug],
    queryFn: async ({ signal }) => (await (await load()).getRelatedGuides(slug, false, signal)).items,
    enabled: !signedIn && enabled,
    staleTime: 60_000,
    retry: retryRead,
  });
  return signedIn ? staff : open;
}

/** The manage list, part by part: GET /blogs/manage, every status (blog:post_manage). */
export const useManagedGuideList = (q: ManageQuery, limit: number) =>
  useLiveInfinite<ApiManagedRow>({
    route: 'GET /blogs/manage',
    key: ['guides-manage', ...queryKeyOf(q), q.status ?? '', limit],
    fetch: async (cursor, signal) => (await load()).listManagedGuides(q, cursor, limit, signal),
  });


/** One article to edit, any status. */
export const useManagedGuide = (id: string | undefined) =>
  useSourced<ApiManagedGuide, ApiManagedGuide>({
    route: 'GET /blogs/manage/:id',
    key: ['guide-manage', id],
    live: async (_b, signal) => (await load()).getManagedGuide(id!, signal),
    adapt: (g) => g,
    enabled: !!id,
    noRetry: true,
  });

/** A guide's chosen readers, part by part: the groups with the first part, then 100 people a part (only for a RESTRICTED one). */
export type AudiencePage = CursorPage<ApiAudience['people'][number]> & { groups: ApiAudience['groups'] };
export const useGuideAudienceList = (id: string | undefined, enabled: boolean) =>
  useLiveInfinite<ApiAudience['people'][number]>({
    route: 'GET /blogs/manage/:id/audience',
    key: ['guide-audience', id],
    fetch: async (cursor, signal) => {
      const a = await (await load()).listAudience(id!, cursor, signal);
      const part: AudiencePage = { items: a.people, nextCursor: a.nextCursor, groups: a.groups };
      return part;
    },
    enabled: enabled && !!id,
  });

/** The published versions, newest first, part by part. */
export const useGuideRevisionList = (id: string | undefined, limit: number, enabled = true) =>
  useLiveInfinite<ApiRevision>({
    route: 'GET /blogs/manage/:id/revisions',
    key: ['guide-revisions', id, limit],
    fetch: async (cursor, signal) => (await load()).listRevisions(id!, cursor, limit, signal),
    enabled: enabled && !!id,
  });


/** One published version's sections with their words, part by part (0.2.0 part 5-20b): read in the restore dialog before loading it. */
export const useRevisionSections = (id: string | undefined, revision: number | null) =>
  useLiveInfinite<ApiSection>({
    route: 'GET /blogs/manage/:id/revisions/:version/sections',
    key: ['guide-revision-sections', id, revision],
    fetch: async (cursor, signal) => (await load()).listRevisionSections(id!, revision!, cursor, signal),
    enabled: !!id && revision !== null,
  });

/** The published posts linking to this one, part by part (0.2.0 part 5-20b): shown before it is taken down or deleted. */
export const useLinkedFrom = (id: string | undefined, enabled = true) =>
  useLiveInfinite<ApiLinkedFromRow>({
    route: 'GET /blogs/manage/:id/linked-from',
    key: ['guide-linked-from', id],
    fetch: async (cursor, signal) => (await load()).listLinkedFrom(id!, cursor, signal),
    enabled: enabled && !!id,
  });

/**
 * A guide opened from a search's answer, told to the service (0.2.0 part 5-20b, D2-59 B12): fire and forget. The call returns at
 * once, nothing waits for it, and a failure is never shown; once it settles it refreshes the `guideSearches` scope (the managers'
 * "found guides, none opened" list, should this browser hold it).
 */
export function useSearchClick(): (searchId: string | null | undefined) => void {
  const qc = useQueryClient();
  return useCallback(
    (searchId) => {
      if (!searchId) return;
      void load()
        .then((m) => m.sendSearchClick(searchId))
        .then(
          () => void invalidateLive(qc, 'guideSearches'),
          () => undefined,
        );
    },
    [qc],
  );
}

/** The searches that found nothing, or found guides no one opened, newest first, part by part, no total (0.2.0 part 5-20b). */
export const useSearchMisses = (q: SearchMissQuery) =>
  useLiveInfinite<ApiSearchMiss>({
    route: 'GET /blogs/manage/search-misses',
    key: ['guide-search-misses', q.kind, q.from ?? '', q.to ?? ''],
    fetch: async (cursor, signal) => (await load()).listSearchMisses(q, cursor, signal),
    keepPrevious: true,
  });

/** What readers said about a guide, part by part, newest first (helpful or not, or both). */
export const useGuideFeedbackList = (id: string | undefined, helpful: boolean | undefined, enabled: boolean) =>
  useLiveInfinite<ApiFeedback>({
    route: 'GET /blogs/manage/:id/feedback',
    key: ['guide-feedback', id, helpful ?? '', 20],
    fetch: async (cursor, signal) => (await load()).listFeedback(id!, helpful, cursor, 20, signal),
    enabled: enabled && !!id,
  });

/**
 * Staff to add, searched on the server: GET /staff/users?search= (active people, one page of 50 per term, the last answer kept
 * while the next loads), as the app's other server-searched pickers.
 */
export function useStaffSearch(text: string, enabled = true) {
  const company = useSession((s) => s.activeCompany);
  const held = useSession((s) => s.permissions);
  return useQuery({
    queryKey: [LIVE, company, 'staff-search', text.trim()],
    queryFn: async ({ signal }) => (await import('../api/staff')).staffApi.list({ search: text.trim() || undefined, isActive: true, limit: 50, sortBy: 'name', sortOrder: 'asc' }, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /staff/users'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: retryRead,
  });
}

/** A section write's answer, its draftVersion counted for the publish (0.2.0 part 5-8d). */
const draftWrote = <T extends { draftVersion?: number | null }>(id: string, answer: T): T => (noteDraftWrite(id, answer.draftVersion), answer);
/** A publish's or a restore's answer: the guide as the service checked it under its lock, its draftVersion held from now on. */
const draftRead = <T extends { id: string; draftVersion?: number | null }>(g: T): T => (noteDraftOpened(g.id, g.draftVersion), g);

export function useGuideActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'guides');
      }
    };
    return {
      create: (body: GuideFields) => write((m) => m.createGuide(body)),
      patch: (id: string, version: number, fields: Partial<GuideFields>) => write((m) => m.patchGuide(id, version, fields)),
      /** With the draft's version this editor counted (0.2.0 part 5-8d, domain/draftVersions.ts); the answer's is the one held after. */
      publish: (id: string, version: number, tellReaders?: boolean) => write(async (m) => draftRead(await m.publishGuide(id, version, knownDraftVersion(id), tellReaders))),
      unpublish: (id: string, version: number, reason: string) => write((m) => m.unpublishGuide(id, version, reason)),
      /** A draft never published, deleted for good (its sections, tags and readers with it). */
      deleteDraft: (id: string, version: number) =>
        write(async (m) => {
          const gone = await m.deleteDraftGuide(id, version, knownDraftVersion(id));
          forgetDraft(id);
          return gone;
        }),
      /** A reader's helpful-or-not (the guide's counts and the feedback list change). */
      feedback: (slug: string, body: { helpful: boolean; note?: string }) => write((m) => m.putFeedback(slug, body)),
      /** An earlier version back into the draft (the service copies its sections). */
      restore: (id: string, revision: number, articleVersion: number) => write(async (m) => draftRead(await m.restoreRevision(id, revision, articleVersion, knownDraftVersion(id)))),
      /** An old address taken off (0.2.0 part 5-20b): it no longer opens the post. Refreshes the `guides` scope (the guide, its lists). */
      removeOldSlug: (id: string, slug: string) => write((m) => m.removeOldSlug(id, slug)),
      /** Section 16.6: chosen readers added or removed in steps. */
      audienceAdd: (id: string, change: AudienceChange) => write((m) => m.addToAudience(id, change)),
      audienceRemove: (id: string, change: AudienceChange) => write((m) => m.removeFromAudience(id, change)),
      // Every section write answers the guide's new draftVersion, counted for the publish (domain/draftVersions.ts)
      createSection: (id: string, body: SectionFields & { afterSectionId?: string | null }) => write(async (m) => draftWrote(id, await m.createSection(id, body))),
      patchSection: (id: string, sectionId: string, version: number, fields: Partial<SectionFields>) => write(async (m) => draftWrote(id, await m.patchSection(id, sectionId, version, fields))),
      moveSection: (id: string, sectionId: string, afterSectionId: string | null) => write(async (m) => draftWrote(id, await m.moveSection(id, sectionId, afterSectionId))),
      removeSection: (id: string, sectionId: string) => write(async (m) => draftWrote(id, await m.removeSection(id, sectionId))),
      /** One batch of up to 50 (the caller sends the batches in turn). */
      importSections: (id: string, sections: readonly SectionFields[]) => write(async (m) => draftWrote(id, await m.importSections(id, sections))),
    };
  }, [qc]);
}

// ---------------------------------------------------------------- tags (contract section 12)

/**
 * Active tags matching what is typed (2+ letters), one page of 20: the guides list's suggestions under the search box and its
 * tag filter, signed in or not (GET /blogs/tags, else /blogs/public/tags). The last answer stays while the next loads.
 */
export function useTagSearch(text: string, enabled = true) {
  const signedIn = useSignedIn();
  const company = useSession((s) => s.activeCompany);
  const q = text.trim();
  return useQuery({
    queryKey: signedIn ? [LIVE, company, 'guide-tags', q] : ['public-guide-tags', q],
    queryFn: async ({ signal }) => (await load()).listTags({ q }, signedIn, undefined, 20, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: retryRead,
  });
}

/** Active tags for the editor's picker (blog:post_manage), searched on the server. */
export const useManagedTagSearch = (text: string, enabled = true) =>
  useSourced<ApiTagPage, ApiTagPage>({
    route: 'GET /blogs/manage/tags',
    key: ['guide-tags-manage', text.trim(), 'active'],
    live: async (_b, signal) => (await load()).listManagedTags({ q: text, active: true }, undefined, 20, signal),
    adapt: (p) => p,
    enabled,
    keepPrevious: true,
  });

/** Help > Tags, part by part, with each row's counts. */
export const useManagedTagList = (q: TagQuery, limit: number) =>
  useLiveInfinite<ApiTag>({
    route: 'GET /blogs/manage/tags',
    key: ['guide-tags-list', q.q?.trim() ?? '', q.active ?? '', limit],
    fetch: async (cursor, signal) => (await load()).listManagedTags(q, cursor, limit, signal),
    keepPrevious: true,
  });

export function useTagActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'guideTags');
      }
    };
    return {
      create: (name: string) => write((m) => m.createTag(name)),
      rename: (id: string, version: number, name: string) => write((m) => m.renameTag(id, version, name)),
      deactivate: (id: string, reason: string) => write((m) => m.deactivateTag(id, reason)),
      reactivate: (id: string, reason: string) => write((m) => m.reactivateTag(id, reason)),
      merge: (id: string, intoTagId: string, version: number) => write((m) => m.mergeTag(id, intoTagId, version)),
    };
  }, [qc]);
}

// ---------------------------------------------------------------- a guide in sections (contract section 14)

/** A guide's section bodies, page by page in order (signed in, or the public route); the reader loads them all in the background. */
export function useGuideSectionPages(slug: string | undefined, revisionId: string) {
  const signedIn = useSignedIn();
  // The revision is in the key (section 16.8): parts cached from an older version are never shown with a newer outline
  const staff = useLiveInfinite<ApiSection>({
    route: 'GET /blogs/:slug/sections',
    key: ['guide-sections', slug, revisionId],
    fetch: async (cursor, signal) => (await load()).listSections(slug!, true, { cursor }, signal),
    enabled: signedIn && !!slug,
  });
  const open = useOpenInfinite<ApiSection>({
    key: ['public-guide-sections', slug, revisionId],
    fetch: async (cursor, signal) => (await load()).listSections(slug!, false, { cursor }, signal),
    enabled: !signedIn && !!slug,
  });
  return signedIn ? staff : open;
}

/** Search inside one guide, part by part, in section order. */
export function useFindInGuide(slug: string | undefined, q: string) {
  const signedIn = useSignedIn();
  const words = q.trim();
  const staff = useLiveInfinite<ApiFindHit>({
    route: 'GET /blogs/:slug/find',
    key: ['guide-find', slug, words],
    fetch: async (cursor, signal) => (await load()).findInGuide(slug!, true, words, cursor, 20, signal),
    enabled: signedIn && !!slug && words.length >= 3,
  });
  const open = useOpenInfinite<ApiFindHit>({
    key: ['public-guide-find', slug, words],
    fetch: async (cursor, signal) => (await load()).findInGuide(slug!, false, words, cursor, 20, signal),
    enabled: !signedIn && !!slug && words.length >= 3,
  });
  return signedIn ? staff : open;
}

/** The draft's outline, 100 sections a page (the editor's side list). */
export const useDraftOutline = (id: string | undefined) =>
  useLiveInfinite<ApiDraftOutline>({
    route: 'GET /blogs/manage/:id/sections',
    key: ['guide-draft-outline', id],
    fetch: async (cursor, signal) => (await load()).listDraftOutline(id!, cursor, signal),
    enabled: !!id,
  });

/** One draft section with its blocks and version. */
export const useDraftSection = (id: string | undefined, sectionId: string | null) =>
  useSourced<ApiSection, ApiSection>({
    route: 'GET /blogs/manage/:id/sections/:sectionId',
    key: ['guide-draft-section', id, sectionId],
    live: async (_b, signal) => (await load()).getDraftSection(id!, sectionId!, signal),
    adapt: (s) => s,
    enabled: !!id && !!sectionId,
    noRetry: true,
  });

const READER_QUERIES = new Set(['guide', 'public-guide', 'guide-sections', 'public-guide-sections', 'guide-find', 'public-guide-find']);
/** Whether a query key is one of a guide's reader queries (its page, its sections, its search), signed in or public. */
export function isGuideQueryOf(key: readonly unknown[], slug: string): boolean {
  const at = key[0] === LIVE ? 2 : 0;
  return READER_QUERIES.has(String(key[at])) && key[at + 1] === slug;
}

/** "Reload" after the guide changed under the reader (section 16.8): its page, sections and search read afresh. */
export function useReloadGuide(slug: string) {
  const qc = useQueryClient();
  return useCallback(() => void qc.resetQueries({ predicate: (q) => isGuideQueryOf(q.queryKey, slug) }), [qc, slug]);
}
