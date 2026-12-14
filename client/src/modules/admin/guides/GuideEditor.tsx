// Blog > Manage posts > a post (/admin/blogs/new, /admin/blogs/:id; web 0.1.0, blog:post_manage; contract sections 8 to 15).
// A guide is stored as sections (section 14): the guide's details (title, address checked as typed and fixed once published,
// summary, category, tags, series, who reads it: Signed-in staff, Public with a confirm, or Chosen readers, its books) saved
// with the guide's version (409 ARTICLE_CHANGED said in words, with Reload), and the one open section in the block editor, saved
// with its own version (SectionEditor.tsx). Publish publishes every section (asked first, with "Tell readers"); Unpublish takes a
// guide down with a reason (never deleted once published; a draft never published can be deleted, 0.2.0 piece 9d); the
// published versions can be loaded back into the draft; what readers said is listed.
//
// Blog redesign (13 Dec 2026, owner's brief; a UI refactor: the same routes, reads, writes, versions and checks):
// - A header kept in view under the app's top bar: back to the posts, the title, the status (Draft, Published, "Changes not
//   published" from the service's hasUnpublishedChanges, Unpublished), when it was last saved and by whom, then Preview, Save
//   draft and Publish (Update on a published post) in that order, and a More menu (Open as a reader, Unpublish, Delete draft).
//   Save draft (Ctrl+A, the app's Save key) saves the details and the open section together; Publish saves what is not saved
//   first, then publishes, and is off when readers already have this version (the service would refuse ALREADY_PUBLISHED).
// - The writing first: the title, address and summary at the top of the page, then the open section with its toolbar. The
//   first section opens by itself; a post with none says how to start.
// - The settings (PostSettings.tsx) and the sections list in a side panel from 1280 px, kept in view with its own scroll; under
//   the writing on a smaller screen, where nothing is cut or scrolls sideways.
// Renders: the details' keystrokes re-render this form only (the outline and the open section are their own memoized parts).
import { ArrowLeft, CloudOff, CloudUpload, ExternalLink, Eye, FilePlus2, FileQuestion, Loader2, MoreHorizontal, Save, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { guideNotFound, guideRefusal, guidesUnavailable, TAGS_PER_GUIDE, type ApiAudience, type ApiManagedGuide, type GuideFields, type GuideVisibility } from '../../../api/blogs';
import { isApiError } from '../../../api/errors';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, EmptyState, ErrorBox, Menu, Notice, confirm, cx, type MenuItem } from '../../../components/ui';
import { TextArea } from '../../../components/TextArea';
import { noteDraftOpened, nextVersion } from '../../../domain/draftVersions';
import { GUIDE_LIMITS, slugProblem, titleProblem } from '../../../domain/guides';
import { useActor } from '../../../hooks/useActor';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useDraftOutline, useDraftSection, useGuideActions, useGuideAudienceList, useManagedGuide, type AudiencePage } from '../../../hooks/useGuides';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { okToDiscardChanges, useUnsavedGuard } from '../../../hooks/useUnsavedGuard';
import { keyHint } from '../../../keyboard/keys';
import { useKeys } from '../../../keyboard/useKeys';
import { formatInstant } from '../../../lib/time';
import { askReason } from '../../../store/noteDialog';
import { confirmDelete } from '../../../store/confirm';
import { toast } from '../../../store/toast';
import { BackToPosts, editorPath, guidePath, GuidesUnavailable } from '../../help/guideParts';
import { audienceProblem } from './AudiencePicker';
import { FeedbackPanel, LinkedFromNote, OldAddressesPanel, removeOldSlugQuestion, RevisionPreviewDialog, RevisionsPanel } from './GuidePanels';
import { HistoryPanel } from '../../../components/HistoryPanel';
import { PostSettings, VISIBILITY_WORDS } from './PostSettings';
import { SECTION_CLEAN, SectionEditor, type SectionHandle, type SectionStatus } from './SectionEditor';
import { PreviewGuideDialog, SectionOutline } from './SectionOutline';
import { audienceChangeOf, brokenLinksWords, changedFields, editorFromGuide, editorReducer, fieldsOf, linkedFromWords, newGuideState, type EditorAction, type EditorState } from './editorModel';
import { GuideStatusBadge } from './GuideList';

/** The side panel and its own scroll start at this width (the page is then wide enough for the writing beside 20rem). */
const WIDE = '(min-width: 1280px)';

export default function GuideEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const prefill = id ? undefined : (params.get('title') ?? undefined);
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const guide = useManagedGuide(may ? id : undefined);
  const restricted = guide.data?.visibility === 'RESTRICTED';
  // The groups and the first 100 people (section 13); more people load from the picker
  const audienceList = useGuideAudienceList(id, may && restricted);
  const audience = useMemo(() => audienceOfFirst(audienceList.data?.pages[0] as AudiencePage | undefined), [audienceList.data]);
  const back = <BackToPosts />;
  if (!may) {
    return (
      <div className="space-y-4">
        {back}
        <Notice tone="neutral">Your role cannot write posts. Ask the supervisor if you need it.</Notice>
      </div>
    );
  }
  // 0.2.0 part 5-20b: a new post may start from a search that found nothing (?title=, the "Searches that found nothing" screen)
  if (!id) return <Editor key="new" guide={null} audience={undefined} initialTitle={prefill} />;
  const failed = guide.error ?? (restricted ? audienceList.error : null);
  if (failed && (!guide.data || (restricted && !audience))) {
    return (
      <div className="space-y-4">
        {back}
        {guidesUnavailable(failed) ? (
          <GuidesUnavailable />
        ) : guideNotFound(failed) ? (
          <EmptyState icon={FileQuestion} title="No such post" description="The address may be wrong, or it was a draft that has been deleted. Pick the post from the list." />
        ) : (
          <LoadFailed error={failed} onRetry={() => void Promise.all([guide.refetch(), audienceList.refetch()])} what="this post" />
        )}
      </div>
    );
  }
  if (!guide.data || (restricted && !audience)) return <EditorSkeleton />;
  return (
    <Editor
      key={id}
      guide={guide.data}
      audience={audience}
      morePeople={restricted ? { has: !!audienceList.hasNextPage, loading: audienceList.isFetchingNextPage, load: async () => (((await audienceList.fetchNextPage()).data?.pages ?? []).slice(-1)[0]?.items ?? []) } : undefined}
      reload={async () => ({ guide: (await guide.refetch()).data, audience: restricted ? audienceOfFirst((await audienceList.refetch()).data?.pages[0] as AudiencePage | undefined) : undefined })}
    />
  );
}

/** The editor's shape while the post loads: the header, the writing and the side panel, so nothing jumps when it comes. */
function EditorSkeleton() {
  const bone = 'animate-pulse rounded-lg bg-slate-200/70';
  return (
    <div role="status" aria-label="Loading the post…">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className={cx(bone, 'h-3 w-24')} />
          <div className={cx(bone, 'h-7 w-64 max-w-[70vw]')} />
          <div className={cx(bone, 'h-4 w-40')} />
        </div>
        <div className="flex gap-2">
          <div className={cx(bone, 'h-9 w-24')} />
          <div className={cx(bone, 'h-9 w-28')} />
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5">
          <div className="card space-y-4 p-6 sm:p-8">
            <div className={cx(bone, 'h-9 w-3/4')} />
            <div className={cx(bone, 'h-4 w-1/2')} />
            <div className={cx(bone, 'h-16')} />
          </div>
          <div className="card space-y-3 p-6 sm:p-8">
            <div className={cx(bone, 'h-7 w-1/3')} />
            <div className={cx(bone, 'h-24')} />
            <div className={cx(bone, 'h-24')} />
          </div>
        </div>
        <div className="hidden space-y-4 xl:block">
          <div className={cx(bone, 'h-40 rounded-2xl')} />
          <div className={cx(bone, 'h-56 rounded-2xl')} />
        </div>
      </div>
    </div>
  );
}

/** Where the editor stands against the service: the version it was opened at (or last saved), and what is saved there. */
interface Base {
  id: string | null;
  version: number;
  status: string;
  publishedAt: string | null;
  fields: GuideFields;
}
// A saved guide's audience changes in steps (add or remove), so it is no part of its saved fields (section 16.6)
const baseOf = (g: ApiManagedGuide | null, s: EditorState): Base => ({ id: g?.id ?? null, version: g?.version ?? 0, status: g?.status ?? 'DRAFT', publishedAt: g?.publishedAt ?? null, fields: fieldsOf(s, !g) });

/** The audience as the editor starts with it: the groups and the first part of the people. */
const audienceOfFirst = (p: AudiencePage | undefined): ApiAudience | undefined => (p ? { groups: p.groups, people: p.items, nextCursor: p.nextCursor ?? null } : undefined);

/** A save: when, and by whom. */
interface Saved {
  at: string;
  by: string | null;
}
/** The later of two saves (the service's, read again after each write, and this page's own). */
export function laterSave(a: Saved | null, b: Saved | null): Saved | null {
  if (!a) return b;
  if (!b) return a;
  return new Date(b.at).getTime() > new Date(a.at).getTime() ? b : a;
}

interface EditorProps {
  guide: ApiManagedGuide | null;
  audience: ApiAudience | undefined;
  reload?: () => Promise<{ guide: ApiManagedGuide | undefined; audience: ApiAudience | undefined }>;
  /** More of a saved guide's chosen people, a part at a time. */
  morePeople?: { has: boolean; loading: boolean; load: () => Promise<ApiAudience['people']> };
  /** A new post's title to start with (its address follows it), from the address's `title`. */
  initialTitle?: string;
}

function Editor({ guide, audience, reload, morePeople, initialTitle }: EditorProps) {
  const navigate = useNavigate();
  const actions = useGuideActions();
  const ids = useId();
  const wide = useMediaQuery(WIDE);
  const phone = !useMediaQuery('(min-width: 640px)');
  const [state, dispatch] = useReducer(editorReducer, null, () => (guide ? editorFromGuide(guide, audience) : newGuideState(initialTitle)));
  const [base, setBase] = useState<Base>(() => {
    // The draft's version as opened: publish, restore and delete send it back, counted on by this editor's section writes (5-8d)
    if (guide) noteDraftOpened(guide.id, guide.draftVersion);
    // A new post is measured against an empty one: a title brought from a search that found nothing is a change to save (13 Dec 2026:
    // Create stayed off until something else was typed)
    return baseOf(guide, guide ? state : newGuideState(undefined));
  });
  const fields = useMemo(() => fieldsOf(state, !base.id), [state, base.id]);
  const dirty = useMemo(() => JSON.stringify(fields) !== JSON.stringify(base.fields), [fields, base.fields]);
  const markSaved = useUnsavedGuard(dirty, 'your changes to this post');

  // ------------------------------------------------------------ what keeps the guide's details back, in words
  const problems = useMemo(() => {
    const out: string[] = [];
    const t = titleProblem(state.title);
    if (t) out.push(t);
    const s = slugProblem(state.slug);
    if (s) out.push(s);
    if (state.summary.trim().length > GUIDE_LIMITS.summary) out.push(`The summary is at most ${GUIDE_LIMITS.summary} characters.`);
    if (state.tags.length > TAGS_PER_GUIDE) out.push(`A post has at most ${TAGS_PER_GUIDE} tags.`);
    if (state.seriesPart && !state.seriesKey.trim()) out.push('Name the series, or leave its part empty.');
    if (state.visibility === 'RESTRICTED') {
      const a = audienceProblem(state.audience);
      if (a) out.push(a);
    }
    return out;
  }, [state]);

  // ------------------------------------------------------------ the open section, as the header's Save draft sees it
  const sectionHandle = useRef<SectionHandle | null>(null);
  const [sectionStatus, setSectionStatus] = useState<SectionStatus>(SECTION_CLEAN);
  const anyDirty = dirty || sectionStatus.dirty;
  const blockedBy = (dirty && problems.length ? problems[0] : null) ?? sectionStatus.problem;

  // ------------------------------------------------------------ when it was last saved
  const [savedHere, setSavedHere] = useState<Saved | null>(null);
  const saved = laterSave(guide?.updatedAt ? { at: guide.updatedAt, by: guide.updatedByName ?? null } : null, savedHere);

  // ------------------------------------------------------------ the guide's own writes
  const adopt = useCallback((g: ApiManagedGuide, a: ApiAudience | undefined) => {
    const next = editorFromGuide(g, a);
    dispatch({ type: 'load', state: next });
    noteDraftOpened(g.id, g.draftVersion);
    setBase(baseOf(g, next));
  }, []);
  const doReload = async () => {
    if (!reload) return;
    const r = await reload();
    if (r.guide) adopt(r.guide, r.audience);
  };
  const save = useAppMutation(async (f: GuideFields) => (base.id ? actions.patch(base.id, base.version, changedFields(f, base.fields)) : actions.create(f)), {
    success: (g) => (base.id ? 'Draft saved. Readers see the changes after you publish.' : `${g.title} made as a draft. Write its sections; readers see nothing until it is published.`),
    toastKey: 'guide-save',
    quietError: true,
    onSuccess: (g, f) => {
      setBase({ id: g.id, version: g.version, status: g.status, publishedAt: g.publishedAt ?? null, fields: f });
      if (g.updatedAt) setSavedHere({ at: g.updatedAt, by: g.updatedByName ?? null });
      if (!base.id) {
        markSaved();
        navigate(editorPath(g.id), { replace: true });
      }
    },
  });
  const saving = save.isPending || sectionStatus.saving;
  /** Saves the details and the open section, what of them changed: the guide's version after it, or null when something failed. */
  const saveAll = async (): Promise<number | null> => {
    let version = base.version;
    if (dirty) {
      if (problems.length) return null;
      try {
        version = (await save.mutateAsync(fields)).version;
      } catch {
        return null;
      }
    }
    if (sectionStatus.dirty && !(await sectionHandle.current?.save())) return null;
    return version;
  };
  const saveBlocked = !anyDirty ? (base.id ? 'Every change is saved.' : 'Give the post a title first.') : blockedBy ? `Fix this first: ${blockedBy}` : null;
  const doSave = () => {
    if (!saveBlocked && !saving) void saveAll();
  };

  const publish = useAppMutation(({ tell, version }: { tell: boolean; version: number }) => actions.publish(base.id!, version, tell), {
    success: (g) => `${g.title} is published: readers see every section now.${g.readersTold ? ' Its readers are told in their notifications.' : ''}`,
    quietError: true,
    onSuccess: (g) => {
      setBase((b) => ({ ...b, version: g.version, status: g.status, publishedAt: g.publishedAt ?? b.publishedAt }));
      dispatch({ type: 'lockSlug' });
      // A warning, never a refusal (0.2.0 part 5-8e): links in the post to addresses that open no published post
      const broken = g.linkWarnings;
      if (broken && broken.notFoundCount > 0) toast.warning(brokenLinksWords(broken.notFound, broken.notFoundCount));
    },
  });
  // Readers already have this version: nothing changed since the last publish (the service would answer ALREADY_PUBLISHED)
  const upToDate = base.status === 'PUBLISHED' && guide?.hasUnpublishedChanges === false && !anyDirty;
  const republish = base.status === 'PUBLISHED';
  const publishBlocked = blockedBy ? `Fix this first: ${blockedBy}` : upToDate ? 'Readers already have this version: change something, then update.' : null;
  const doPublish = async () => {
    if (!base.id || publish.isPending || saving || publishBlocked) return;
    const first = !base.publishedAt;
    // Tell readers (0.2.0 part 5-10): on by default for a first publish, off for a republish; the box's own choice
    const tell = { readers: first };
    const name = state.title.trim() || 'this post';
    const ok = await confirm({
      title: republish ? `Update ${name}?` : `Publish ${name}?`,
      message: (
        <>
          {anyDirty && <strong className="mb-2 block font-semibold text-slate-900">Your unsaved changes are saved first.</strong>}
          Every section of the draft goes out together. {VISIBILITY_WORDS[state.visibility]} {first ? <>It will be at {guidePath(state.slug)}. If its address changes later, the old one still opens it.</> : 'The version before is kept in the published versions.'}
          <TellReadersChoice initial={first} policy={state.kind === 'POLICY'} onChange={(v) => (tell.readers = v)} />
        </>
      ),
      confirmLabel: republish ? 'Update' : 'Publish',
      tone: state.visibility === 'PUBLIC' ? 'warning' : 'primary',
    });
    if (!ok) return;
    // What is published is what is saved: anything not saved is saved first, in the same click
    const version = await saveAll();
    if (version !== null) publish.mutate({ tell: tell.readers, version });
  };
  const unpublish = useAppMutation((reason: string) => actions.unpublish(base.id!, base.version, reason), {
    success: (g) => `${g.title} is taken down: readers are told there is no such post.${linkedFromWords(g.linkedFrom)}`,
    quietError: true,
    onSuccess: (g) => setBase((b) => ({ ...b, version: g.version, status: g.status })),
  });
  const doUnpublish = async () => {
    if (!base.id || unpublish.isPending) return;
    const reason = await askReason(
      {
        title: `Take down ${state.title.trim() || 'this post'}?`,
        message: (
          <>
            Readers and links to it get "no such post" until it is published again. It is kept, with its versions; posts are never deleted.
            <LinkedFromNote id={base.id ?? ''} />
          </>
        ),
        placeholder: 'Out of date after the new connector',
        confirmLabel: 'Unpublish',
        tone: 'warning',
      },
      GUIDE_LIMITS.reason.max,
    );
    if (reason) unpublish.mutate(reason);
  };
  // A draft never published (0.2.0 piece 9d): nothing points at it, so it is deleted for good; one ever published is kept
  const neverPublished = !!base.id && base.status === 'DRAFT' && !base.publishedAt;
  const removeDraft = useAppMutation(() => actions.deleteDraft(base.id!, base.version), {
    success: (gone) => `${state.title.trim() || 'The draft'} is deleted.${linkedFromWords(gone.linkedFrom)}`,
    quietError: true,
    onSuccess: () => {
      markSaved();
      navigate('/admin/blogs');
    },
  });
  const doDeleteDraft = async () => {
    if (!neverPublished || removeDraft.isPending) return;
    const ok = await confirmDelete({
      what: 'draft',
      name: state.title.trim() || 'Untitled post',
      referenced: false,
      effect: (
        <>
          It was never published: the draft and its sections are removed for good. Pictures no other post uses go in the daily clean-up once they are a week old.
          <LinkedFromNote id={base.id ?? ''} />
        </>
      ),
    });
    if (ok) removeDraft.mutate();
  };
  const chooseVisibility = async (v: GuideVisibility) => {
    if (v === state.visibility) return;
    if (v === 'PUBLIC') {
      const ok = await confirm({
        title: 'Make this post public?',
        message: `Anyone with the link can read this post, without signing in.${state.books.length ? ' Its books are cleared: a public post is for every book.' : ''}${base.status === 'PUBLISHED' ? ' On a published post it changes as soon as you save.' : ''}`,
        confirmLabel: 'Make it public',
        tone: 'warning',
      });
      if (!ok) return;
    }
    dispatch({ type: 'visibility', value: v });
  };

  // ------------------------------------------------------------ chosen readers: a new guide sends them with its first save; a saved
  // one adds or removes them at once, in steps (section 16.6), and the chips follow when the service has them
  const audienceDispatch = useCallback(
    (a: EditorAction) => {
      const step = base.id ? audienceChangeOf(a) : null;
      if (!step || !base.id) {
        dispatch(a);
        return;
      }
      (step.add ? actions.audienceAdd : actions.audienceRemove)(base.id, step.change).then(
        (answer) => {
          dispatch(a);
          // A step that changed a row raises the guide's version (5-8d): this editor's own, so its next save is not refused
          setBase((b) => ({ ...b, version: nextVersion(b.version, answer.version) }));
        },
        (e: Error) => toast.error(guideRefusal(e) ?? e, { prefix: step.add ? 'Not added' : 'Not taken off' }),
      );
    },
    [base.id, actions],
  );

  // ------------------------------------------------------------ the sections: one open at a time; the first opens by itself
  const [open, setOpen] = useState<{ id: string | 'new'; after: string | null } | null>(null);
  const openSection = useCallback(async (id: string | 'new', after: string | null = null) => {
    // The open section has its own unsaved guard; switching asks first
    if (!(await okToDiscardChanges())) return;
    setOpen({ id, after });
  }, []);
  const outline = useDraftOutline(base.id ?? undefined);
  const firstId = outline.data?.pages[0]?.items[0]?.id ?? null;
  /** The open section's place in the post (1, 2, 3: the service's position is a sort key with gaps), when its part of the list is loaded. */
  const placeOf = (pages: readonly { items: readonly { id: string }[] }[] | undefined, id: string) => {
    const at = (pages ?? []).flatMap((p) => p.items).findIndex((s) => s.id === id);
    return at < 0 ? null : at + 1;
  };
  const noSections = !!outline.data && !firstId;
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || open || !firstId) return;
    autoOpened.current = true;
    setOpen({ id: firstId, after: null });
  }, [firstId, open]);
  const sectionId = open && open.id !== 'new' ? open.id : null;
  const section = useDraftSection(base.id ?? undefined, sectionId);
  // A reload after SECTION_CHANGED opens the section afresh from what the service has now
  const [reloads, setReloads] = useState(0);
  const [previewing, setPreviewing] = useState(false);

  // ------------------------------------------------------------ an earlier version back into the draft
  const [restoring, setRestoring] = useState<number | null>(null);
  // 0.2.0 part 5-20b: the version's words are read first, in a dialog with its own "Load into the draft" (no plain question)
  const [revision, setRevision] = useState<number | null>(null);
  const doRestore = async (version: number) => {
    if (!base.id || restoring !== null) return;
    setRestoring(version);
    try {
      await actions.restore(base.id, version, base.version);
      setOpen(null);
      autoOpened.current = false;
      setRevision(null);
      toast.info(`Version ${version} is in the draft. Check it, then publish.`);
    } catch (e) {
      toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not loaded' });
    } finally {
      setRestoring(null);
    }
  };

  // ------------------------------------------------------------ old addresses (0.2.0 part 5-20b): each still opens the post until removed
  // The list is the service's: the remove's answer until the guide is read again (the write refreshes it), then the guide's own
  const [left, setLeft] = useState<{ of: ApiManagedGuide | null; slugs: readonly string[] } | null>(null);
  const oldSlugs = left && left.of === guide ? left.slugs : (guide?.oldSlugs ?? []);
  const [removingSlug, setRemovingSlug] = useState<string | null>(null);
  const doRemoveOldSlug = async (slug: string) => {
    if (!base.id || removingSlug !== null) return;
    if (!(await confirmDelete(removeOldSlugQuestion(slug)))) return;
    setRemovingSlug(slug);
    try {
      const answer = await actions.removeOldSlug(base.id, slug);
      setLeft({ of: guide, slugs: answer.oldSlugs });
      toast.success(`${guidePath(slug)} no longer opens this post.`);
    } catch (e) {
      // Already gone (OLD_SLUG_NOT_FOUND): said, and the guide read again by the write's refresh drops it from the list
      toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not removed' });
    } finally {
      setRemovingSlug(null);
    }
  };

  // Ctrl+A (Save) saves the post and the open section from anywhere on the page
  useKeys('Post', [{ id: 'save', run: () => (saveBlocked || saving ? false : void saveAll()) }]);
  const writeError = save.error ?? publish.error ?? unpublish.error ?? removeDraft.error;
  const changed = isApiError(writeError) && writeError.code === 'ARTICLE_CHANGED';
  const title = state.title.trim() || (base.id ? 'Untitled post' : 'New post');

  // The header's height, for what sticks under it (the section toolbar, the side panel)
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = bar.current;
    const p = page.current;
    if (!b || !p || typeof ResizeObserver === 'undefined') return;
    const put = () => p.style.setProperty('--post-bar', `${b.offsetHeight}px`);
    put();
    const watch = new ResizeObserver(put);
    watch.observe(b);
    return () => watch.disconnect();
  }, []);

  const more: MenuItem[] = [
    ...(base.id && phone ? [{ key: 'preview', label: 'Preview', icon: <Eye className="h-4 w-4" aria-hidden="true" />, onSelect: () => setPreviewing(true) }] : []),
    ...(base.id && base.status === 'PUBLISHED'
      ? [
          { key: 'reader', label: 'Open as a reader', hint: `${guidePath(base.fields.slug)}, in a new tab`, icon: <ExternalLink className="h-4 w-4" aria-hidden="true" />, onSelect: () => void window.open(guidePath(base.fields.slug), '_blank', 'noopener') },
          { key: 'unpublish', label: 'Unpublish', hint: 'Take it down; it is kept with its versions', icon: <CloudOff className="h-4 w-4" aria-hidden="true" />, onSelect: () => void doUnpublish() },
        ]
      : []),
    ...(neverPublished ? [{ key: 'delete', label: 'Delete draft', hint: 'Never published: removed for good', tone: 'danger' as const, icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => void doDeleteDraft() }] : []),
  ];

  const settings = (
    <PostSettings
      state={state}
      dispatch={dispatch}
      ids={ids}
      guide={guide}
      status={base.status}
      publishedAt={base.publishedAt}
      chooseVisibility={(v) => void chooseVisibility(v)}
      audienceDispatch={audienceDispatch}
      morePeople={morePeople}
      inPanel={wide}
    />
  );
  const outlinePanel = base.id ? (
    <SectionOutline guideId={base.id} openId={sectionId} openDirty={sectionStatus.dirty} onOpen={(id, after) => void openSection(id, after ?? null)} totalLength={guide?.totalLength} sectionCount={guide?.sectionCount} boxClassName={wide ? 'max-h-[34vh]' : 'max-h-[50vh]'} />
  ) : null;

  return (
    <div ref={page}>
      {/* ------------------------------------------------ the header, kept in view under the app's top bar */}
      <div ref={bar} className="sticky top-[var(--app-top,49px)] z-30 -mx-4 -mt-6 mb-5 border-b border-slate-200/80 bg-[#f2f4f5]/95 px-4 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-[#f2f4f5]/80 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-[15rem] items-center gap-2">
            <Link
              to="/admin/blogs"
              aria-label="Back to the posts"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors duration-fast hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="hidden text-xs font-medium text-slate-500 sm:block">
                <Link to="/admin/blogs" className="hover:text-slate-800 hover:underline">
                  Posts
                </Link>{' '}
                / {base.id ? 'Edit post' : 'New post'}
              </p>
              <h1 className="truncate font-display text-title-md font-bold text-slate-900 sm:text-title-lg" title={title}>
                {title}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                {base.id ? <GuideStatusBadge status={base.status} /> : <Badge dot>New draft</Badge>}
                {republish && (guide?.hasUnpublishedChanges || anyDirty) && !upToDate && (
                  <Badge tone="blue" dot>
                    Changes not published
                  </Badge>
                )}
                <span aria-live="polite" className="inline-flex min-w-0 items-center gap-1">
                  {saving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…
                    </>
                  ) : anyDirty ? (
                    <span className="font-medium text-amber-800">Unsaved changes</span>
                  ) : saved && base.id ? (
                    <span className="truncate">
                      Saved {formatInstant(saved.at)}
                      <span className="hidden md:inline">{saved.by ? ` by ${saved.by}` : ''}</span>
                    </span>
                  ) : !base.id ? (
                    <span>Not saved yet</span>
                  ) : null}
                </span>
              </div>
            </div>
          </div>
          <div role="toolbar" aria-label="Post actions" className="flex flex-wrap items-center gap-2">
            {base.id && !phone && (
              <Button variant="secondary" offline="ok" tooltip="The whole post as readers will see it" onClick={() => setPreviewing(true)}>
                <Eye className="h-4 w-4" aria-hidden="true" /> Preview
              </Button>
            )}
            <Button variant="secondary" offline="pause" disabled={!!saveBlocked} tooltip={saveBlocked ?? `Save the post and the open section (${keyHint('save')})`} busy={saving} busyLabel="Saving…" onClick={doSave}>
              <Save className="h-4 w-4" aria-hidden="true" /> {base.id ? (phone ? 'Save' : 'Save draft') : 'Create draft'}
            </Button>
            {base.id && (
              <Button variant="success" offline="pause" disabled={!!publishBlocked} tooltip={publishBlocked ?? undefined} busy={publish.isPending} busyLabel={republish ? 'Updating…' : 'Publishing…'} onClick={() => void doPublish()}>
                <CloudUpload className="h-4 w-4" aria-hidden="true" /> {republish ? 'Update' : 'Publish'}
              </Button>
            )}
            {more.length > 0 && (
              <Menu
                label={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
                ariaLabel="More actions"
                items={more}
                width="w-64"
                buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:w-12"
              />
            )}
          </div>
        </div>
      </div>

      {writeError && (
        <div className="mb-5">
          <ErrorBox error={writeError}>
            {guideRefusal(writeError) ?? writeError.message}{' '}
            {changed && reload && (
              <button type="button" className="font-semibold underline" onClick={() => void doReload()}>
                Reload their version (your changes here are lost)
              </button>
            )}
          </ErrorBox>
        </div>
      )}

      <div className={cx('grid gap-6', wide ? 'grid-cols-[minmax(0,1fr)_20rem] items-start' : 'grid-cols-[minmax(0,1fr)]')}>
        <div className="min-w-0 space-y-5">
          <DocumentHead state={state} dispatch={dispatch} ids={ids} problems={dirty ? problems : []} isNew={!base.id} />
          {!wide && outlinePanel}

          {base.id ? (
            <section className="card" aria-label="The open section">
              {!open ? (
                noSections ? (
                  <div className="px-6 py-10 text-center">
                    <FilePlus2 className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                    <h2 className="mt-3 font-display text-title-md font-semibold text-slate-900">Write the first section</h2>
                    <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">A post is written in sections, each with a heading and its blocks: text, pictures, lists, notes and more. A long document can be imported from Sections instead.</p>
                    <Button className="mt-4" offline="pause" onClick={() => void openSection('new', null)}>
                      <FilePlus2 className="h-4 w-4" aria-hidden="true" /> Add the first section
                    </Button>
                  </div>
                ) : outline.error && !outline.data ? (
                  <div className="p-6">
                    <LoadFailed error={outline.error} onRetry={outline.refetch} what="the sections" />
                  </div>
                ) : outline.data ? (
                  <p className="px-6 py-8 text-center text-sm text-slate-600">Open a section from Sections, or add one.</p>
                ) : (
                  <SectionLoading />
                )
              ) : open.id === 'new' ? (
                <SectionEditor key={`new-${open.after ?? 'start'}`} guideId={base.id} section={null} afterSectionId={open.after} onSaved={(s) => setOpen({ id: s.id, after: null })} onReload={() => undefined} handle={sectionHandle} onStatus={setSectionStatus} />
              ) : section.error && !section.data ? (
                <div className="p-6">
                  <LoadFailed error={section.error} onRetry={section.refetch} what="this section" />
                </div>
              ) : !section.data ? (
                <SectionLoading />
              ) : (
                <SectionEditor
                  key={`${section.data.id}:${reloads}`}
                  guideId={base.id}
                  section={section.data}
                  position={placeOf(outline.data?.pages, section.data.id)}
                  onSaved={(s) => s.updatedAt && setSavedHere({ at: s.updatedAt, by: s.updatedByName ?? null })}
                  onReload={() => void section.refetch().then(() => setReloads((n) => n + 1))}
                  handle={sectionHandle}
                  onStatus={setSectionStatus}
                />
              )}
            </section>
          ) : (
            <section className="card px-6 py-8 text-center" aria-label="Next step">
              <h2 className="font-display text-title-md font-semibold text-slate-900">Next: write the post</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">Give it a title, then create the draft to start adding sections. Readers see nothing until you publish.</p>
              <Button className="mt-4" offline="pause" disabled={!!saveBlocked} tooltip={saveBlocked ?? undefined} busy={save.isPending} busyLabel="Creating…" onClick={doSave}>
                <Save className="h-4 w-4" aria-hidden="true" /> Create draft
              </Button>
            </section>
          )}

          {!wide && settings}

          {base.id && (
            <div className="space-y-4">
              <h2 className="pt-2 text-label-md font-semibold uppercase tracking-wider text-slate-500">Versions and activity</h2>
              {base.publishedAt && <RevisionsPanel id={base.id} onRestore={setRevision} restoring={restoring} />}
              <RevisionPreviewDialog id={base.id} version={revision} busy={restoring !== null} onLoad={(v) => void doRestore(v)} onClose={() => setRevision(null)} />
              <OldAddressesPanel id={base.id} oldSlugs={oldSlugs} onRemove={(s) => void doRemoveOldSlug(s)} removing={removingSlug} />
              {base.publishedAt && <FeedbackPanel id={base.id} helpful={guide?.helpfulCount ?? 0} notHelpful={guide?.notHelpfulCount ?? 0} />}
              {/* 0.2.0 part 5-20b: the post's trail (made, saved, published, taken down, restored, readers changed), blog:post_manage */}
              <HistoryPanel of={{ kind: 'guide', id: base.id }} />
            </div>
          )}
        </div>

        {wide && (
          <aside
            aria-label="Post settings"
            className="scroll-thin sticky top-[calc(var(--app-top,49px)+var(--post-bar,0px)+1.25rem)] -mr-2 max-h-[calc(100dvh-var(--app-top,49px)-var(--post-bar,0px)-2.5rem)] space-y-4 overflow-y-auto overscroll-contain pb-2 pr-2"
          >
            {outlinePanel}
            {settings}
          </aside>
        )}
      </div>

      {previewing && base.id && <PreviewGuideDialog guideId={base.id} total={guide?.sectionCount ?? 0} title={state.title} summary={state.summary} kind={state.kind} unsaved={anyDirty} onClose={() => setPreviewing(false)} />}
    </div>
  );
}

function SectionLoading() {
  return (
    <div className="space-y-4 p-6 sm:p-8" role="status" aria-label="Loading the section…">
      <div className="h-8 w-1/2 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
      <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
    </div>
  );
}

/** The top of the writing: the title (large, as readers see it), the address under it, and the summary. */
function DocumentHead({ state, dispatch, ids, problems, isNew }: { state: EditorState; dispatch: (a: EditorAction) => void; ids: string; problems: string[]; isNew: boolean }) {
  const slugError = state.slug ? slugProblem(state.slug) : null;
  const titleError = state.title ? titleProblem(state.title) : null;
  return (
    <section className="card px-5 py-5 sm:px-8 sm:py-7" aria-label="Title, address and summary">
      <label htmlFor={`${ids}-title`} className="sr-only">
        Title
      </label>
      <TextArea
        id={`${ids}-title`}
        minRows={1}
        maxRows={4}
        counter={false}
        maxLength={GUIDE_LIMITS.title.max}
        value={state.title}
        placeholder="Post title"
        // One line of words: Enter goes on to the summary, and a pasted line break becomes a space
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            document.getElementById(`${ids}-summary`)?.focus();
          }
        }}
        onChange={(e) => dispatch({ type: 'title', value: e.target.value.replace(/\s*\n\s*/g, ' ') })}
        aria-invalid={!!titleError || undefined}
        aria-describedby={`${ids}-title-count${titleError ? ` ${ids}-title-error` : ''}`}
        className="!border-0 !bg-transparent !px-0 font-display !text-title-lg font-bold !leading-tight text-slate-900 !shadow-none placeholder:text-slate-300 focus:!ring-0 sm:!text-headline-sm"
        data-autofocus={isNew || undefined}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1">
        {titleError ? (
          <p id={`${ids}-title-error`} className="text-xs text-rose-700">
            {titleError}
          </p>
        ) : (
          <span />
        )}
        <span id={`${ids}-title-count`} className="text-xs tabular-nums text-slate-400">
          {state.title.trim().length} of {GUIDE_LIMITS.title.max}
        </span>
      </div>

      <div className="mt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          <label htmlFor={`${ids}-slug`} className="mr-1 text-label-sm font-semibold uppercase tracking-wider text-slate-500">
            Address
          </label>
          <span className="flex min-w-0 flex-1 basis-56 items-center gap-1">
            <span className="shrink-0 font-mono text-sm text-slate-500">/blogs/</span>
            <input
              id={`${ids}-slug`}
              className="input min-w-0 font-mono"
              value={state.slug}
              maxLength={GUIDE_LIMITS.slug.max}
              spellCheck={false}
              autoCapitalize="off"
              onChange={(e) => dispatch({ type: 'slug', value: e.target.value })}
              aria-invalid={!!slugError || undefined}
              aria-describedby={`${ids}-slug-hint`}
            />
          </span>
        </div>
        <p id={`${ids}-slug-hint`} className={cx('mt-1 text-xs', slugError ? 'text-rose-700' : 'text-slate-500')} aria-live="polite">
          {slugError ?? (state.slugLocked ? 'Published: if you change it, the old address still opens this post, so links and bookmarks keep working.' : 'Small letters and digits, words joined by dashes. It follows the title until you type it.')}
        </p>
      </div>

      <div className="mt-4">
        <label htmlFor={`${ids}-summary`} className="label">
          Summary
        </label>
        <TextArea id={`${ids}-summary`} minRows={2} maxRows={6} maxLength={GUIDE_LIMITS.summary} value={state.summary} placeholder="One or two sentences on what the post answers. Shown in the blog list and under the title." onChange={(e) => dispatch({ type: 'summary', value: e.target.value })} />
      </div>

      {problems.length > 0 && (
        <ul className="mt-4 list-disc space-y-0.5 rounded-xl bg-amber-50 py-2 pl-8 pr-4 text-sm text-amber-900 ring-1 ring-inset ring-amber-200" role="status">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The publish box's "Tell readers" choice (0.2.0 part 5-10): whether the staff who may read the post hear of it in their
 * notifications (and by e-mail for a policy). On for a first publish, off for a republish, as the service defaults; the box
 * reads it as it closes. Only readers the post is for are told: its books, and for chosen readers its groups and people.
 */
export function TellReadersChoice({ initial, policy, onChange }: { initial: boolean; policy: boolean; onChange: (tell: boolean) => void }) {
  const [tell, setTell] = useState(initial);
  const id = useId();
  return (
    <span className="mt-3 flex items-start gap-2 text-slate-700">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4"
        checked={tell}
        onChange={(e) => {
          setTell(e.target.checked);
          onChange(e.target.checked);
        }}
      />
      <label htmlFor={id}>
        Tell readers: a note in the notifications of everyone it is for{policy ? ', and an e-mail (a policy)' : ''}.
      </label>
    </span>
  );
}
