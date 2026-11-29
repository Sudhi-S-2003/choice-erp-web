// The guides' reads and writes (api/blogs.ts, a chunk of its own; web 0.1.0, 26 Nov 2026). Signed in, every read goes through
// useSourced (the lists through useLiveInfinite, part by part: hooks/useInfiniteKeyset.ts), keyed [LIVE, book, name, ...] for liveCache's `guides` scope; without a session the reader screens read the public
// routes under their own key (outside LIVE: no book, nothing a write here could change for them). Filters and the cursor are in
// every key, so a filter change is a new read and Back shows the last answer at once.
import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { AudienceChange, ApiDraftOutline, ApiFindHit, ApiSection, SectionFields, ApiAudience, ApiFeedback, ApiTag, ApiTagPage, TagQuery, ApiGuide, ApiGuideRow, ApiManagedGuide, ApiManagedRow, ApiMember, ApiReaderGroup, ApiReaderGroupPage, ApiRevision, GroupQuery, GuideFields, GuideQuery, ManageQuery, MemberQuery } from '../api/blogs';
import { useLiveInfinite, useOpenInfinite, type CursorPage } from './useInfiniteKeyset';
import { isApiError } from '../api/errors';
import { allows } from '../auth/can';
import { ROUTES } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { invalidateLive } from './liveCache';
import { LIVE, useSourced } from './useApi';

const load = () => import('../api/blogs');
type Api = Awaited<ReturnType<typeof load>>;

/** Retry a read only when the server could not be reached; a 404 (no such guide, or no guides service yet) is an answer. */
const retry = (failures: number, error: Error) => failures < 2 && isApiError(error) && error.isUnreachable;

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
    retry,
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


/** Reader groups (the manage page, and the audience picker's search). */
/** What readers said about a guide, part by part, newest first (helpful or not, or both). */
export const useGuideFeedbackList = (id: string | undefined, helpful: boolean | undefined, enabled: boolean) =>
  useLiveInfinite<ApiFeedback>({
    route: 'GET /blogs/manage/:id/feedback',
    key: ['guide-feedback', id, helpful ?? '', 20],
    fetch: async (cursor, signal) => (await load()).listFeedback(id!, helpful, cursor, 20, signal),
    enabled: enabled && !!id,
  });

export const useReaderGroups = (q: GroupQuery, cursor: string | undefined, limit: number, enabled = true) =>
  useSourced<ApiReaderGroupPage, ApiReaderGroupPage>({
    route: 'GET /blogs/groups',
    key: ['reader-groups', q.q?.trim() ?? '', q.active ?? '', cursor ?? '', limit],
    live: async (_b, signal) => (await load()).listReaderGroups(q, cursor, limit, signal),
    adapt: (p) => p,
    enabled,
    keepPrevious: true,
  });

/** The reader groups' manage page, part by part (by name). */
export const useReaderGroupList = (q: GroupQuery, limit: number) =>
  useLiveInfinite<ApiReaderGroup>({
    route: 'GET /blogs/groups',
    key: ['reader-groups-list', q.q?.trim() ?? '', q.active ?? '', limit],
    fetch: async (cursor, signal) => (await load()).listReaderGroups(q, cursor, limit, signal),
  });


export const useReaderGroup = (id: string | undefined) =>
  useSourced<ApiReaderGroup, ApiReaderGroup>({
    route: 'GET /blogs/groups/:id',
    key: ['reader-group', id],
    live: async (_b, signal) => (await load()).getReaderGroup(id!, signal),
    adapt: (g) => g,
    enabled: !!id,
    noRetry: true,
  });

/** A group's members, part by part (the server's cursor; the name search and the added-date range sent to it). */
export const useGroupMemberList = (id: string | undefined, q: MemberQuery, limit: number) =>
  useLiveInfinite<ApiMember>({
    route: 'GET /blogs/groups/:id/members',
    key: ['reader-group-members', id, q.q?.trim() ?? '', q.from ?? '', q.to ?? '', limit],
    fetch: async (cursor, signal) => (await load()).listMembers(id!, q, cursor, limit, signal),
    enabled: !!id,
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
    retry,
  });
}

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
      publish: (id: string, version: number) => write((m) => m.publishGuide(id, version)),
      unpublish: (id: string, version: number, reason: string) => write((m) => m.unpublishGuide(id, version, reason)),
      /** A reader's helpful-or-not (the guide's counts and the feedback list change). */
      feedback: (slug: string, body: { helpful: boolean; note?: string }) => write((m) => m.putFeedback(slug, body)),
      /** An earlier version back into the draft (the service copies its sections). */
      restore: (id: string, revision: number, articleVersion: number) => write((m) => m.restoreRevision(id, revision, articleVersion)),
      /** Section 16.6: chosen readers added or removed in steps. */
      audienceAdd: (id: string, change: AudienceChange) => write((m) => m.addToAudience(id, change)),
      audienceRemove: (id: string, change: AudienceChange) => write((m) => m.removeFromAudience(id, change)),
      createSection: (id: string, body: SectionFields & { afterSectionId?: string | null }) => write((m) => m.createSection(id, body)),
      patchSection: (id: string, sectionId: string, version: number, fields: Partial<SectionFields>) => write((m) => m.patchSection(id, sectionId, version, fields)),
      moveSection: (id: string, sectionId: string, afterSectionId: string | null) => write((m) => m.moveSection(id, sectionId, afterSectionId)),
      removeSection: (id: string, sectionId: string) => write((m) => m.removeSection(id, sectionId)),
      /** One batch of up to 50 (the caller sends the batches in turn). */
      importSections: (id: string, sections: readonly SectionFields[]) => write((m) => m.importSections(id, sections)),
    };
  }, [qc]);
}

export function useReaderGroupActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'readerGroups');
      }
    };
    return {
      create: (body: { name: string; description: string }) => write((m) => m.createReaderGroup(body)),
      patch: (id: string, version: number, body: { name?: string; description?: string }) => write((m) => m.patchReaderGroup(id, version, body)),
      deactivate: (id: string, reason: string) => write((m) => m.deactivateReaderGroup(id, reason)),
      reactivate: (id: string, reason: string) => write((m) => m.reactivateReaderGroup(id, reason)),
      addMembers: (id: string, userIds: readonly string[]) => write((m) => m.addMembers(id, userIds)),
      removeMembers: (id: string, userIds: readonly string[]) => write((m) => m.removeMembers(id, userIds)),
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
    retry,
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
