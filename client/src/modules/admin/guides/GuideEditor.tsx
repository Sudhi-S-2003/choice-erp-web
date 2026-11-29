// Blog > Manage posts > a post (/admin/blogs/new, /admin/blogs/:id; web 0.1.0, blog:post_manage; contract sections 8 to 15).
// A guide is stored as sections (section 14). Left: the draft's sections (open, add, move by drag or keys, remove, import a long
// document, preview the whole guide; virtualised when long). Right: the guide's details (title, address checked as typed and
// fixed once published, summary, category, tags, series, who reads it: Signed-in staff, Public with a confirm, or Chosen readers),
// saved with the guide's version (409 ARTICLE_CHANGED said in words, with Reload); under them the one open section in the block
// editor, saved with its own version (SectionEditor.tsx). Publish publishes every section (asked first; refused while anything
// is unsaved); Unpublish takes a guide down with a reason (never deleted); the published versions can be loaded back into the
// draft; what readers said is listed.
// Renders: the details' keystrokes re-render this form only (the outline and the open section are their own memoized parts).
import { CloudOff, CloudUpload, Eye, FileQuestion, Save } from 'lucide-react';
import { useCallback, useId, useMemo, useReducer, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { GUIDE_KINDS, guideNotFound, guideRefusal, guidesUnavailable, KIND_LABEL, TAGS_PER_GUIDE, VISIBILITY_LABEL, type ApiAudience, type ApiManagedGuide, type GuideFields, type GuideKind, type GuideVisibility } from '../../../api/blogs';
import { isApiError } from '../../../api/errors';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { Disclosure } from '../../../components/Disclosure';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, Notice, EmptyState, ErrorBox, PageHeader, Segmented, Select, SkeletonForm, confirm, cx } from '../../../components/ui';
import { TextArea } from '../../../components/TextArea';
import { GUIDE_LIMITS, slugProblem, titleProblem } from '../../../domain/guides';
import { useActor } from '../../../hooks/useActor';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useDraftSection, useGuideActions, useGuideAudienceList, useManagedGuide, type AudiencePage } from '../../../hooks/useGuides';
import { hasUnsavedChanges, okToDiscardChanges, useUnsavedGuard } from '../../../hooks/useUnsavedGuard';
import { useKeys } from '../../../keyboard/useKeys';
import { formatInstant } from '../../../lib/time';
import { askReason } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { editorPath, guidePath, GuidesUnavailable, SECONDARY_LINK, VisibilityBadge } from '../../help/guideParts';
import { AudiencePicker, audienceProblem } from './AudiencePicker';
import { FeedbackPanel, RevisionsPanel } from './GuidePanels';
import { SectionEditor } from './SectionEditor';
import { SectionOutline } from './SectionOutline';
import { TagPicker } from './TagPicker';
import { audienceChangeOf, audienceFrom, changedFields, editorFromGuide, editorReducer, fieldsOf, newEditorState, type EditorAction, type EditorState } from './editorModel';
import { GuideStatusBadge } from './GuideList';

const BACK = 'inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]';
const KIND_OPTIONS = GUIDE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));
const VISIBILITY_OPTIONS = (['STAFF', 'PUBLIC', 'RESTRICTED'] as const).map((v) => ({ value: v, label: VISIBILITY_LABEL[v] }));

export default function GuideEditor() {
  const { id } = useParams();
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.guidesManage);
  const guide = useManagedGuide(may ? id : undefined);
  const restricted = guide.data?.visibility === 'RESTRICTED';
  // The groups and the first 100 people (section 13); more people load from the picker
  const audienceList = useGuideAudienceList(id, may && restricted);
  const audience = useMemo(() => audienceOfFirst(audienceList.data?.pages[0] as AudiencePage | undefined), [audienceList.data]);
  const back = (
    <Link to="/admin/blogs" className={BACK}>
      Back to the blog
    </Link>
  );
  if (!may) {
    return (
      <div className="space-y-4">
        {back}
        <Notice tone="neutral">Your role cannot write posts. Ask the supervisor if you need it.</Notice>
      </div>
    );
  }
  if (!id) return <Editor key="new" guide={null} audience={undefined} />;
  const failed = guide.error ?? (restricted ? audienceList.error : null);
  if (failed && (!guide.data || (restricted && !audience))) {
    return (
      <div className="space-y-4">
        {back}
        {guidesUnavailable(failed) ? (
          <GuidesUnavailable />
        ) : guideNotFound(failed) ? (
          <EmptyState icon={FileQuestion} title="No such post" description="The address may be wrong. Posts are never deleted: pick it from the list." />
        ) : (
          <LoadFailed error={failed} onRetry={() => void Promise.all([guide.refetch(), audienceList.refetch()])} what="this post" />
        )}
      </div>
    );
  }
  if (!guide.data || (restricted && !audience)) return <SkeletonForm fields={8} />;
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

interface EditorProps {
  guide: ApiManagedGuide | null;
  audience: ApiAudience | undefined;
  reload?: () => Promise<{ guide: ApiManagedGuide | undefined; audience: ApiAudience | undefined }>;
  /** More of a saved guide's chosen people, a part at a time. */
  morePeople?: { has: boolean; loading: boolean; load: () => Promise<ApiAudience['people']> };
}

function Editor({ guide, audience, reload, morePeople }: EditorProps) {
  const navigate = useNavigate();
  const actions = useGuideActions();
  const ids = useId();
  const [state, dispatch] = useReducer(editorReducer, null, () => (guide ? editorFromGuide(guide, audience) : newEditorState()));
  const [base, setBase] = useState<Base>(() => baseOf(guide, state));
  const fields = useMemo(() => fieldsOf(state, !base.id), [state, base.id]);
  const dirty = useMemo(() => JSON.stringify(fields) !== JSON.stringify(base.fields), [fields, base.fields]);
  const markSaved = useUnsavedGuard(dirty, 'your changes to this post');

  // ------------------------------------------------------------ what keeps the guide's details back, in words
  const problems = useMemo(() => {
    const out: string[] = [];
    const t = titleProblem(state.title);
    if (t) out.push(t);
    const s = state.slugLocked ? null : slugProblem(state.slug);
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

  // ------------------------------------------------------------ the guide's own writes
  const adopt = useCallback((g: ApiManagedGuide, a: ApiAudience | undefined) => {
    const next = editorFromGuide(g, a);
    dispatch({ type: 'load', state: next });
    setBase(baseOf(g, next));
  }, []);
  const doReload = async () => {
    if (!reload) return;
    const r = await reload();
    if (r.guide) adopt(r.guide, r.audience);
  };
  const save = useAppMutation(async (f: GuideFields) => (base.id ? actions.patch(base.id, base.version, changedFields(f, base.fields)) : actions.create(f)), {
    success: (g) => (base.id ? 'Post details saved.' : `${g.title} made as a draft. Add its sections; readers see nothing until it is published.`),
    quietError: true,
    onSuccess: (g, f) => {
      setBase({ id: g.id, version: g.version, status: g.status, publishedAt: g.publishedAt ?? null, fields: f });
      if (!base.id) {
        markSaved();
        navigate(editorPath(g.id), { replace: true });
      }
    },
  });
  const saveBlocked = !dirty ? 'Nothing has changed since the last save.' : problems.length ? 'Fix what is listed first.' : null;
  const doSave = () => {
    if (!saveBlocked && !save.isPending) save.mutate(fields);
  };

  const publish = useAppMutation(() => actions.publish(base.id!, base.version), {
    success: (g) => `${g.title} is published: readers see every section now.`,
    quietError: true,
    onSuccess: (g) => {
      setBase((b) => ({ ...b, version: g.version, status: g.status, publishedAt: g.publishedAt ?? b.publishedAt }));
      dispatch({ type: 'lockSlug' });
    },
  });
  const doPublish = async () => {
    if (!base.id || publish.isPending) return;
    // A section or these details not saved: what is published is what is saved
    if (hasUnsavedChanges()) {
      toast.warning('Save your changes first: what is published is what is saved.');
      return;
    }
    if (problems.length) return;
    const first = !base.publishedAt;
    const ok = await confirm({
      title: `Publish ${state.title.trim() || 'this post'}?`,
      message: (
        <>
          Every section of the draft goes out together. {VISIBILITY_WORDS[state.visibility]} {first ? <>It will be at {guidePath(state.slug)}, and that address cannot change after this.</> : 'The version before is kept in the published versions.'}
        </>
      ),
      confirmLabel: 'Publish',
      tone: state.visibility === 'PUBLIC' ? 'warning' : 'primary',
    });
    if (ok) publish.mutate();
  };
  const unpublish = useAppMutation((reason: string) => actions.unpublish(base.id!, base.version, reason), {
    success: (g) => `${g.title} is taken down: readers are told there is no such post.`,
    quietError: true,
    onSuccess: (g) => setBase((b) => ({ ...b, version: g.version, status: g.status })),
  });
  const doUnpublish = async () => {
    if (!base.id || unpublish.isPending) return;
    const reason = await askReason(
      {
        title: `Take down ${state.title.trim() || 'this post'}?`,
        message: 'Readers and links to it get "no such post" until it is published again. It is kept, with its versions; posts are never deleted.',
        placeholder: 'Out of date after the new connector',
        confirmLabel: 'Unpublish',
        tone: 'warning',
      },
      GUIDE_LIMITS.reason.max,
    );
    if (reason) unpublish.mutate(reason);
  };
  const chooseVisibility = async (v: GuideVisibility) => {
    if (v === state.visibility) return;
    if (v === 'PUBLIC') {
      const ok = await confirm({
        title: 'Make this post public?',
        message: `Anyone with the link can read this post, without signing in.${base.status === 'PUBLISHED' ? ' On a published post it changes as soon as you save.' : ''}`,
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
        () => dispatch(a),
        (e: Error) => toast.error(guideRefusal(e) ?? e, { prefix: step.add ? 'Not added' : 'Not taken off' }),
      );
    },
    [base.id, actions],
  );

  // ------------------------------------------------------------ the sections: one open at a time
  const [open, setOpen] = useState<{ id: string | 'new'; after: string | null } | null>(null);
  const openSection = useCallback(async (id: string | 'new', after: string | null = null) => {
    // The open section has its own unsaved guard; switching asks first
    if (!(await okToDiscardChanges())) return;
    setOpen({ id, after });
  }, []);
  const sectionId = open && open.id !== 'new' ? open.id : null;
  const section = useDraftSection(base.id ?? undefined, sectionId);
  // A reload after SECTION_CHANGED opens the section afresh from what the service has now
  const [reloads, setReloads] = useState(0);

  // ------------------------------------------------------------ an earlier version back into the draft
  const [restoring, setRestoring] = useState<number | null>(null);
  const doRestore = async (version: number) => {
    if (!base.id || restoring !== null) return;
    const ok = await confirm({
      title: `Load version ${version} into the draft?`,
      message: 'Its sections replace the draft\'s sections (unsaved changes in the open section are lost). Nothing changes for readers until you publish.',
      confirmLabel: 'Load into the draft',
      tone: 'warning',
    });
    if (!ok) return;
    setRestoring(version);
    try {
      await actions.restore(base.id, version, base.version);
      setOpen(null);
      toast.info(`Version ${version} is in the draft. Check it, then publish.`);
    } catch (e) {
      toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not loaded' });
    } finally {
      setRestoring(null);
    }
  };

  useKeys('Post details', [{ id: 'save', run: () => (saveBlocked || open ? false : doSave()) }]);
  const writeError = save.error ?? publish.error ?? unpublish.error;
  const changed = isApiError(writeError) && writeError.code === 'ARTICLE_CHANGED';
  const title = state.title.trim() || (base.id ? 'Untitled post' : 'New post');

  return (
    <div className="space-y-4">
      <Link to="/admin/blogs" className={BACK}>
        Back to the blog
      </Link>
      <PageHeader
        eyebrow="Post"
        title={title}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <GuideStatusBadge status={base.status} />
            <VisibilityBadge visibility={state.visibility} />
            {base.publishedAt && <span>First published {formatInstant(base.publishedAt, undefined, 'date')}</span>}
            {dirty && <Badge tone="amber">Unsaved changes</Badge>}
          </span>
        }
        actions={
          base.status === 'PUBLISHED' && base.id ? (
            <Link to={guidePath(base.fields.slug)} className={SECONDARY_LINK}>
              <Eye className="h-4 w-4" aria-hidden="true" /> Open as a reader
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Post actions">
        {base.id && (
          <Button variant="success" offline="pause" disabled={problems.length > 0} tooltip={problems.length ? 'Fix what is listed first.' : undefined} busy={publish.isPending} busyLabel="Publishing…" onClick={() => void doPublish()}>
            <CloudUpload className="h-4 w-4" aria-hidden="true" /> {base.status === 'PUBLISHED' ? 'Publish changes' : 'Publish'}
          </Button>
        )}
        {base.id && base.status === 'PUBLISHED' && (
          <Button variant="ghost" offline="pause" busy={unpublish.isPending} busyLabel="Taking down…" onClick={() => void doUnpublish()}>
            <CloudOff className="h-4 w-4" aria-hidden="true" /> Unpublish
          </Button>
        )}
      </div>
      {writeError && (
        <ErrorBox error={writeError}>
          {guideRefusal(writeError) ?? writeError.message}{' '}
          {changed && reload && (
            <button type="button" className="font-semibold underline" onClick={() => void doReload()}>
              Reload their version (your changes here are lost)
            </button>
          )}
        </ErrorBox>
      )}

      <div className={base.id ? 'grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start' : undefined}>
        {base.id && (
          <div className="lg:sticky lg:top-[4.5rem]">
            <SectionOutline guideId={base.id} openId={sectionId} onOpen={(id, after) => void openSection(id, after ?? null)} totalLength={guide?.totalLength} sectionCount={guide?.sectionCount} />
          </div>
        )}
        <div className="min-w-0 space-y-5">
          <Disclosure
            defaultOpen={!base.id}
            summary={<span className="text-title-sm font-semibold text-slate-900">Post details{dirty ? ' (not saved)' : ''}</span>}
            className="card"
            summaryClassName="px-5 py-3"
            panelClassName="space-y-4 px-5 pb-5"
          >
            <TitleSlugFields state={state} dispatch={dispatch} ids={ids} />
            <div>
              <label htmlFor={`${ids}-summary`} className="label">
                Summary (optional)
              </label>
              <TextArea id={`${ids}-summary`} minRows={2} maxRows={6} maxLength={GUIDE_LIMITS.summary} value={state.summary} onChange={(e) => dispatch({ type: 'summary', value: e.target.value })} />
            </div>
            <div className="max-w-xs">
              <label htmlFor={`${ids}-kind`} className="label">
                Category
              </label>
              <Select id={`${ids}-kind`} value={state.kind} onChange={(v) => dispatch({ type: 'kind', value: v as GuideKind })} options={KIND_OPTIONS} />
            </div>
            <TagPicker id={`${ids}-tags`} tags={state.tags} dispatch={dispatch} />
            <fieldset className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
              <legend className="label">Series (optional: posts that follow one another)</legend>
              <input aria-label="Series name" className="input font-mono" value={state.seriesKey} maxLength={60} placeholder="tally-connector" spellCheck={false} onChange={(e) => dispatch({ type: 'series', key: e.target.value, part: state.seriesPart })} />
              <input aria-label="Part" className="input" inputMode="numeric" value={state.seriesPart} placeholder="Part" onChange={(e) => dispatch({ type: 'series', key: state.seriesKey, part: e.target.value })} />
            </fieldset>
            <div className="space-y-2">
              <span className="label">Who reads it</span>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented ariaLabel="Who reads it" value={state.visibility} onChange={(v) => void chooseVisibility(v)} options={VISIBILITY_OPTIONS} />
                <VisibilityBadge visibility={state.visibility} />
              </div>
              <p className="text-xs text-slate-600">{VISIBILITY_WORDS[state.visibility]}</p>
              {state.visibility === 'RESTRICTED' && (
                <AudiencePicker
                  audience={state.audience}
                  dispatch={audienceDispatch}
                  morePeople={morePeople && { has: morePeople.has, loading: morePeople.loading, load: () => void morePeople.load().then((people) => dispatch({ type: 'addPeople', people: audienceFrom({ groups: [], people, nextCursor: null }).people })) }}
                />
              )}
            </div>
            {problems.length > 0 && dirty && (
              <ul className="list-disc space-y-0.5 rounded-xl bg-amber-50 py-2 pl-8 pr-4 text-sm text-amber-900 ring-1 ring-inset ring-amber-200" role="status">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <Button offline="pause" disabled={!!saveBlocked} tooltip={saveBlocked ?? undefined} busy={save.isPending} busyLabel="Saving…" onClick={doSave}>
              <Save className="h-4 w-4" aria-hidden="true" /> {base.id ? 'Save the details' : 'Make the post'}
            </Button>
          </Disclosure>

          {base.id && (
            <section className="card p-5" aria-label="The open section">
              {!open ? (
                <p className="text-sm text-slate-600">Open a section from the list, or add one.</p>
              ) : open.id === 'new' ? (
                <SectionEditor key={`new-${open.after ?? 'start'}`} guideId={base.id} section={null} afterSectionId={open.after} onSaved={(s) => setOpen({ id: s.id, after: null })} onReload={() => undefined} />
              ) : section.error && !section.data ? (
                <LoadFailed error={section.error} onRetry={section.refetch} what="this section" />
              ) : !section.data ? (
                <SkeletonForm fields={4} />
              ) : (
                <SectionEditor key={`${section.data.id}:${reloads}`} guideId={base.id} section={section.data} onSaved={() => undefined} onReload={() => void section.refetch().then(() => setReloads((n) => n + 1))} />
              )}
            </section>
          )}

          {base.id && base.publishedAt && <RevisionsPanel id={base.id} onRestore={(v) => void doRestore(v)} restoring={restoring} />}
          {base.id && base.publishedAt && <FeedbackPanel id={base.id} helpful={guide?.helpfulCount ?? 0} notHelpful={guide?.notHelpfulCount ?? 0} />}
        </div>
      </div>
    </div>
  );
}

const VISIBILITY_WORDS: Readonly<Record<GuideVisibility, string>> = {
  STAFF: 'Everyone signed in to the app can read it.',
  PUBLIC: 'Anyone with the link can read it, without signing in.',
  RESTRICTED: 'Only the reader groups and people chosen below can read it.',
};

function TitleSlugFields({ state, dispatch, ids }: { state: EditorState; dispatch: (a: Parameters<typeof editorReducer>[1]) => void; ids: string }) {
  const slugError = state.slugLocked ? null : state.slug ? slugProblem(state.slug) : null;
  const titleError = state.title ? titleProblem(state.title) : null;
  return (
    <>
      <div>
        <label htmlFor={`${ids}-title`} className="label">
          Title
        </label>
        <input id={`${ids}-title`} className="input font-display font-semibold" value={state.title} maxLength={GUIDE_LIMITS.title.max} onChange={(e) => dispatch({ type: 'title', value: e.target.value })} aria-invalid={!!titleError || undefined} aria-describedby={titleError ? `${ids}-title-error` : undefined} data-autofocus />
        {titleError && (
          <p id={`${ids}-title-error`} className="mt-1 text-xs text-rose-700">
            {titleError}
          </p>
        )}
      </div>
      <div>
        <label htmlFor={`${ids}-slug`} className="label">
          Address
        </label>
        <div className="flex min-w-0 items-center gap-1">
          <span className="shrink-0 font-mono text-sm text-slate-600">/blogs/</span>
          <input
            id={`${ids}-slug`}
            className="input font-mono"
            value={state.slug}
            maxLength={GUIDE_LIMITS.slug.max}
            readOnly={state.slugLocked}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(e) => dispatch({ type: 'slug', value: e.target.value })}
            aria-invalid={!!slugError || undefined}
            aria-describedby={`${ids}-slug-hint`}
          />
        </div>
        <p id={`${ids}-slug-hint`} className={cx('mt-1 text-xs', slugError ? 'text-rose-700' : 'text-slate-500')} aria-live="polite">
          {state.slugLocked ? 'Fixed: the post has been published, and links in the app point at this address.' : (slugError ?? 'Small letters and digits, words joined by dashes. It follows the title until you type it; it is fixed once published.')}
        </p>
      </div>
    </>
  );
}
