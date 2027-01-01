// Supervisor > E-mail > a template (P8 phase 3; choice-doc plans/EMAIL-TEMPLATE-ENGINE.md sections 5, 6, 8 and 12).
//
// Left: the subject, the inbox preview line, the header, the blocks (add, move, remove, a form for each), the footer and
// the values (read only on a built-in template, declared here on a custom one). The value picker puts a {{...}} where you
// are typing. Right: the problems the service finds as you type (POST .../validate, a moment after the last key), and the
// e-mail drawn with its examples (POST .../preview) in the sandboxed frame, wide, phone or dark, or its text part. Nothing
// here writes HTML.
//
// Actions: save the draft (PUT .../draft with the revision it was opened at, Ctrl+A), publish it with a change note
// (email:template_publish, Ctrl+Enter), discard it, put a built-in template's release default in it, send a test to
// yourself, the version history (view, compare, restore), the template's details (name, description, layout, on or off,
// the services that may send it) and, for a custom one, delete or archive. Alt+Up and Alt+Down move the block, row or
// column you are in; Ctrl+Space opens the value picker from a field.
import { Archive, CloudUpload, FileText, History, PauseCircle, Play, RotateCcw, Save, Send, Settings2, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { emailRefusal, issuesOf, type ApiDraft, type ApiTemplate, type ApiVariables, type ContentBody, type TemplateIssue } from '../../api/email';
import { isApiError } from '../../api/errors';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Menu } from '../../components/Menu';
import { ErrorRef, LoadFailed } from '../../components/messages';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, ButtonKey, Dialog, EmptyState, ErrorBox, PageHeader, SkeletonForm, confirm, cx } from '../../components/ui';
import { AUDIENCE_LABEL, CATEGORY_LABEL, ISSUE_RULE_LABEL, ORIGIN_LABEL } from '../../domain/email';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useDraftPreview, useDraftValidation, useEmailDraft, useEmailLayouts, useEmailTemplate, useEmailVariables } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { scrollIntoViewSmart } from '../../lib/scroll';
import { formatInstant } from '../../lib/time';
import { askNote } from '../../store/noteDialog';
import { confirmDelete, type DeleteRequest } from '../../store/confirm';
import { toast } from '../../store/toast';
import { BlockList } from './BlockForms';
import { EmailPreview } from './EmailFrame';
import { NoAccess } from './shared';
import { CallerPicks, serviceLabel } from './CallerPicks';
import { templateHistory, versionState } from './TemplateList';
import {
  addableBlocks,
  conditionOptions,
  contentFromEditor,
  dataVariables,
  editorFromContent,
  fieldId,
  hashText,
  issueWhere,
  moveItem,
  pathCandidates,
  sameContent,
  shiftFieldId,
  type EditorBlock,
  type EditorState,
} from './templateModel';
import { InsertableField, ValuePickerProvider } from './ValuePicker';
import { CustomVariables, FixedVariables } from './VariablesPanel';
import { RealValues } from './RealValues';
import { VersionHistory } from './VersionHistory';

/** The change note the service takes on a publish: 3 to 500 characters. */
export const CHANGE_NOTE_MIN = 3;
export const CHANGE_NOTE_MAX = 500;

export default function TemplateEditor() {
  const { key } = useParams();
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.emailTemplates);
  const template = useEmailTemplate(may ? key : undefined);
  const draft = useEmailDraft(may ? key : undefined);
  const catalog = useEmailVariables();
  const back = (
    <Link to="/admin/email/templates" className="inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
      Back to the templates
    </Link>
  );
  if (!may) {
    return (
      <div className="space-y-4">
        {back}
        <NoAccess what="the e-mail templates" />
      </div>
    );
  }
  const failed = template.error ?? draft.error;
  if (failed && isApiError(failed) && failed.status === 404) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={FileText} title="No such template in this book" description="It may have been deleted, or it belongs to the other book (F3 switches books)." />
      </div>
    );
  }
  if (failed && (!template.data || !draft.data)) return <LoadFailed error={failed} onRetry={() => void Promise.all([template.refetch(), draft.refetch()])} what="this template" />;
  if (!template.data || !draft.data) return <SkeletonForm fields={8} />;
  return <Editor template={template.data} draft={draft.data} catalog={catalog.data} reloadDraft={async () => (await draft.refetch()).data} />;
}

/** Where the editor stands against the server: the draft revision it was opened at, and the content saved there. */
interface Base {
  revision: number;
  exists: boolean;
  content: ContentBody;
}

const stateOf = (d: ApiDraft, t: ApiTemplate): EditorState =>
  editorFromContent(d.content ?? { subject: '', preheader: null, header: null, blocks: [], footer: null, variables: [] }, t.origin);
const baseOf = (d: ApiDraft, s: EditorState): Base => ({ revision: d.revision, exists: d.exists, content: contentFromEditor(s) });

function Editor({ template: t, draft, catalog, reloadDraft }: { template: ApiTemplate; draft: ApiDraft; catalog: ApiVariables | undefined; reloadDraft: () => Promise<ApiDraft | undefined> }) {
  const actor = useActor();
  const email = useEmailActions();
  const navigate = useNavigate();
  const mayPublish = actor.can(DESK_ACCESS.emailPublish);
  const readOnly = t.status === 'ARCHIVED';
  const [state, setState] = useState<EditorState>(() => stateOf(draft, t));
  const [base, setBase] = useState<Base>(() => baseOf(draft, stateOf(draft, t)));
  const content = useMemo(() => contentFromEditor(state), [state]);
  const dirty = !sameContent(content, base.content);
  useUnsavedGuard(dirty && !readOnly, 'your changes to this template');

  // A newer draft on the server (another editor, another tab): taken when nothing here is unsaved, else said. A draft read
  // before this editor's own save is older, never newer: the revision only goes up
  const adopt = useCallback(
    (d: ApiDraft) => {
      const next = stateOf(d, t);
      setState(next);
      setBase(baseOf(d, next));
    },
    [t],
  );
  const newer = draft.revision > base.revision;
  useEffect(() => {
    if (newer && !dirty) adopt(draft);
  }, [newer, dirty, draft, adopt]);
  const reload = async () => {
    const d = await reloadDraft();
    if (d) adopt(d);
  };

  // The checks and the preview, a moment after the last key, keyed by the content they drew
  const json = useMemo(() => JSON.stringify(content), [content]);
  const settled = useDebouncedValue(json, 900) === json;
  const stamp = useMemo(() => hashText(json), [json]);
  const validation = useDraftValidation(t.key, settled ? content : null, stamp);
  const current = settled && !!validation.data && !validation.isPlaceholderData && !validation.isFetching;
  const preview = useDraftPreview(t.key, current && validation.data?.ok ? content : null, stamp);
  const issues = useMemo(() => ({ errors: validation.data?.errors ?? [], warnings: validation.data?.warnings ?? [] }), [validation.data]);

  const data = useMemo(() => dataVariables(state.variables), [state.variables]);
  const conditions = useMemo(() => conditionOptions(catalog, t.audience, data), [catalog, t.audience, data]);
  const lists = useMemo(() => data.filter((d) => d.type === 'list'), [data]);
  const set = <K extends keyof EditorState>(k: K, v: EditorState[K]) => setState((s) => ({ ...s, [k]: v }));
  const at = (path: string) => ({ errors: issues.errors.filter((i) => i.path === path || i.path.startsWith(`${path}.`)), warnings: issues.warnings.filter((i) => i.path === path || i.path.startsWith(`${path}.`)) });

  // ------------------------------------------------------------ the writes
  const save = useAppMutation((c: ContentBody) => email.saveDraft(t.key, base.revision, c), {
    success: 'Draft saved. It goes live when it is published.',
    quietError: true,
    onSuccess: (r, c) => setBase({ revision: r.revision, exists: true, content: c }),
  });
  const doSave = () => {
    if (readOnly || !dirty || save.isPending) return;
    save.mutate(content);
  };
  const publish = useAppMutation((note: string) => email.publish(t.key, base.revision, note), {
    success: (r) => `Version ${r.version} is live${r.warnings.length ? `, with ${r.warnings.length} warning${r.warnings.length === 1 ? '' : 's'} kept with it` : ''}.`,
    quietError: true,
    onSuccess: () => void reload(),
  });
  const publishBlocked = readOnly
    ? 'An archived template cannot be published.'
    : dirty
      ? 'Save the draft first: what is published is the saved draft.'
      : !base.exists
        ? 'There is no draft to publish: change something and save it first.'
        : current && validation.data && !validation.data.ok
          ? 'Fix the problems listed first.'
          : null;
  const doPublish = async () => {
    if (!mayPublish || publishBlocked || publish.isPending) return;
    const note = await askNote({
      title: `Publish ${t.name}?`,
      message: `The saved draft becomes version ${(t.liveVersion ?? 0) + 1} and goes live at once: e-mails made from now on use it. E-mails already made keep the version they were made with.`,
      label: 'What changed (kept with the version)',
      placeholder: 'Shorter subject; payment line moved up',
      confirmLabel: 'Publish',
    });
    if (note === null) return;
    if (note.trim().length < CHANGE_NOTE_MIN) {
      toast.error(`Not published: write what changed in at least ${CHANGE_NOTE_MIN} characters.`);
      return;
    }
    publish.mutate(note.trim().slice(0, CHANGE_NOTE_MAX));
  };
  const discard = useAction(() => email.discardDraft(t.key));
  const doDiscard = async () => {
    const ok = await confirm({
      title: `Discard the draft of ${t.name}?`,
      message: `${t.liveVersion ? `The live version ${t.liveVersion} stays as it is.` : 'Nothing has been published yet.'} The draft${dirty ? ' and your unsaved changes' : ''} cannot be got back.`,
      confirmLabel: 'Discard draft',
      tone: 'danger',
    });
    if (ok) discard.mutate(undefined, { onSuccess: () => void reload().then(() => toast.info('Draft discarded.')) });
  };
  const reset = useAction(() => email.resetDraft(t.key));
  const doReset = async () => {
    const ok = await confirm({
      title: `Put the built-in default of ${t.name} in the draft?`,
      message: `The draft${dirty ? ' and your unsaved changes are' : ' is'} replaced by the wording this release ships with. Nothing goes live until it is published.`,
      confirmLabel: 'Reset to default',
      tone: 'warning',
    });
    if (ok) reset.mutate(undefined, { onSuccess: () => void reload().then(() => toast.info('The default is in the draft. Publish it to make it live.')) });
  };
  const test = useAction(() => email.sendTest(t.key), (e) => emailRefusal(e));
  const doTest = () =>
    test.mutate(undefined, {
      onSuccess: (r) => (r.status === 'SKIPPED' ? toast.info(`Test ${r.messageNo} was not sent: ${r.reason ?? 'the address is blocked'}.`) : toast.success(`Test ${r.messageNo} is on its way to ${r.to}.`)),
    });
  const [restoring, setRestoring] = useState<number | null>(null);
  const [history, setHistory] = useState(false);
  const doRestore = async (n: number) => {
    const ok = await confirm({
      title: `Copy version ${n} into the draft?`,
      message: `${base.exists ? 'The draft is replaced' : 'It becomes the draft'}${dirty ? ', and your unsaved changes are lost' : ''}. It goes live only when the draft is published, as a new version.`,
      confirmLabel: 'Restore into the draft',
      tone: 'warning',
    });
    if (!ok) return;
    setRestoring(n);
    try {
      await email.restore(t.key, n, base.revision);
      await reload();
      setHistory(false);
      toast.success(`Version ${n} is in the draft. Publish it to make it live.`);
    } catch (e) {
      toast.error(emailRefusal(e) ?? (e as Error));
    } finally {
      setRestoring(null);
    }
  };
  const [details, setDetails] = useState(false);
  const resume = useAction(() => email.updateTemplate(t.key, { resume: true }));
  const remove = useAction(() => email.deleteTemplate(t.key), (e) => emailRefusal(e));
  const doRemove = async () => {
    // D2-50: a published template may have sent e-mails, and then it is archived (Deactivate) so the outbox keeps its
    // history; one never published has sent nothing and is deleted
    const ok = await confirmDelete(templateDeleteWords(t.name, t.liveVersion !== null));
    if (!ok) return;
    remove.mutate(undefined, {
      onSuccess: (r) => {
        if (r.deleted) {
          toast.success(`${t.name} deleted.`);
          navigate('/admin/email/templates');
        } else toast.info(`${t.name} archived: it no longer sends.`);
      },
    });
  };

  // ------------------------------------------------------------ the keys
  const moveByKey = (delta: number): boolean => {
    const active = document.activeElement as HTMLElement | null;
    const holder = active?.closest<HTMLElement>('[data-move]');
    if (!holder || readOnly) return false;
    const kind = holder.dataset.move;
    const index = Number(holder.dataset.index);
    const block = kind === 'blocks' ? index : Number(holder.parentElement?.closest<HTMLElement>('[data-move="blocks"]')?.dataset.index);
    if (!Number.isInteger(index) || !Number.isInteger(block)) return false;
    const to = index + delta;
    let from = '';
    let dest = '';
    if (kind === 'blocks') {
      if (to < 0 || to >= state.blocks.length) return true;
      set('blocks', moveItem(state.blocks, index, delta));
      from = fieldId(`blocks[${index}]`);
      dest = fieldId(`blocks[${to}]`);
    } else if (kind === 'rows' || kind === 'columns') {
      const b = state.blocks[block];
      const items = b?.type === 'details' && kind === 'rows' ? b.rows : b?.type === 'table' && kind === 'columns' ? b.columns : null;
      if (!items) return false;
      if (to < 0 || to >= items.length) return true;
      set(
        'blocks',
        state.blocks.map((x, i) => (i !== block ? x : x.type === 'details' && kind === 'rows' ? { ...x, rows: moveItem(x.rows, index, delta) } : x.type === 'table' ? { ...x, columns: moveItem(x.columns, index, delta) } : x)) as EditorBlock[],
      );
      from = fieldId(`blocks[${block}].${kind}[${index}]`);
      dest = fieldId(`blocks[${block}].${kind}[${to}]`);
    } else return false;
    // The same field, at its new place
    const id = active?.id ? shiftFieldId(active.id, from, dest) : dest;
    setTimeout(() => document.getElementById(id)?.focus(), 0);
    return true;
  };
  useKeys('Template editor', [
    { id: 'save', run: () => (readOnly || !dirty ? false : doSave()) },
    { id: 'templatePublish', run: () => (mayPublish && !publishBlocked ? void doPublish() : false) },
    { id: 'blockMove', run: (e) => moveByKey(e.key === 'ArrowUp' ? -1 : 1) },
  ]);

  const goTo = (issue: TemplateIssue) => {
    for (const path of pathCandidates(issue.path)) {
      const el = document.getElementById(fieldId(path));
      if (el) {
        scrollIntoViewSmart(el, { block: 'center' });
        el.focus({ preventScroll: true });
        return;
      }
    }
  };
  const saveRefusal = save.error ? (emailRefusal(save.error) ?? save.error.message) : null;
  const publishIssues = publish.error ? issuesOf(publish.error) : [];
  const ids = useId();

  return (
    <ValuePickerProvider catalog={catalog} audience={t.audience} data={data} disabled={readOnly}>
      <div className="space-y-4">
        <Link to="/admin/email/templates" className="inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
          Back to the templates
        </Link>
        <PageHeader
          eyebrow="E-mail template"
          title={t.name}
          subtitle={
            <>
              <span className="font-mono">{t.key}</span> · {CATEGORY_LABEL[t.category] ?? t.category} · to {AUDIENCE_LABEL[t.audience]?.toLowerCase()} · {ORIGIN_LABEL[t.origin]} · layout {t.layoutKey}
              {t.origin === 'CUSTOM' && <> · sent by {t.allowedCallers.length ? t.allowedCallers.map(serviceLabel).join(', ') : 'no service yet'}</>}
            </>
          }
        />
        {/* No area tabs here (29 Nov 2026): on an editor with unsaved work a second menu invites leaving mid-edit; "Back to the
            templates" is the way out */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
          <Badge tone={t.enabled ? 'emerald' : 'slate'} dot>
            {t.enabled ? 'On' : 'Off'}
          </Badge>
          {t.status === 'ARCHIVED' && <Badge>Archived</Badge>}
          <span>{versionState(t)}</span>
          <span className="w-full text-slate-500 sm:w-auto">{templateHistory(t)}</span>
          {dirty && !readOnly && <Badge tone="amber">Unsaved changes</Badge>}
        </div>

        {readOnly && <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">This template is archived: it can be read, not changed, and it sends nothing.</p>}
        {t.paused && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-900" role="status">
            <PauseCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              Paused {formatInstant(t.paused.at)}: {t.paused.reason ?? 'too many sends in an hour'}. Sends through the e-mail API are refused until it is resumed.
            </span>
            <Button size="sm" variant="secondary" offline="pause" busy={resume.isPending} busyLabel="Resuming…" onClick={() => resume.mutate(undefined, { onSuccess: () => toast.success(`${t.name} resumed.`) })}>
              <Play className="h-3.5 w-3.5" aria-hidden="true" /> Resume
            </Button>
          </div>
        )}
        {t.newerDefault && !readOnly && (
          <p className="rounded-xl bg-violet-50 px-4 py-2.5 text-sm text-violet-900 ring-1 ring-inset ring-violet-200">
            A newer built-in wording came with this release. This company kept its own edit; Reset to default puts the new wording in the draft.
          </p>
        )}
        {newer && dirty && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900" role="alert">
            <span className="min-w-0 flex-1">Someone saved a newer draft while you were editing. Saving now would be refused.</span>
            <Button size="sm" variant="secondary" onClick={() => void reload()}>
              Load their draft (your changes are lost)
            </Button>
          </div>
        )}

        {/* The actions, in the order of the work: save, test, publish; then the rest. Pinned under the top bar while the form
            scrolls (29 Nov 2026: about 3,600 px long, Save and Publish went out of sight by the details rows) */}
        <div
          // Pinned from 1024 px only, where it is one row; on a phone it wraps to three rows and would cover the form
          className="-mx-2 flex flex-wrap items-center gap-2 rounded-b-xl px-2 py-2 no-print lg:sticky lg:top-[var(--app-top,3rem)] lg:z-20 lg:bg-[#f2f4f5]/95 lg:backdrop-blur"
          role="toolbar"
          aria-label="Template actions"
        >
          {!readOnly && (
            <Button offline="pause" disabled={!dirty} busy={save.isPending} busyLabel="Saving…" tooltip={!dirty ? 'Nothing has changed since the last save' : undefined} onClick={doSave} data-primary>
              <Save className="h-4 w-4" aria-hidden="true" /> Save draft <ButtonKey>{keyHint('save')}</ButtonKey>
            </Button>
          )}
          {!readOnly && (
            <Button className="max-sm:hidden" variant="secondary" offline="pause" disabled={dirty} busy={test.isPending} busyLabel="Sending…" tooltip={dirty ? 'Save the draft first: the test is made from the saved draft' : 'To your own staff address only'} onClick={doTest}>
              <Send className="h-4 w-4" aria-hidden="true" /> Send a test to me
            </Button>
          )}
          {mayPublish && !readOnly && (
            <Button variant="success" offline="pause" disabled={!!publishBlocked} busy={publish.isPending} busyLabel="Publishing…" tooltip={publishBlocked ?? undefined} onClick={() => void doPublish()}>
              <CloudUpload className="h-4 w-4" aria-hidden="true" /> Publish <ButtonKey>{keyHint('templatePublish')}</ButtonKey>
            </Button>
          )}
          {/* On a phone the actions after Save and Publish are in one "More" menu (29 Nov 2026: six buttons over four rows put
              the form below the fold); from 640 px each is a button */}
          <span className="sm:hidden">
            <Menu
              label="More"
              ariaLabel="More template actions"
              align="start"
              buttonClassName="inline-flex min-h-[48px] items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"
              items={[
                ...(!readOnly ? [{ key: 'test', label: 'Send a test to me', icon: <Send className="h-4 w-4" />, onSelect: doTest, disabled: dirty || test.isPending, reason: dirty ? 'Save the draft first: the test is made from the saved draft' : undefined }] : []),
                { key: 'versions', label: 'Versions', icon: <History className="h-4 w-4" />, onSelect: () => setHistory(true) },
                ...(!readOnly ? [{ key: 'details', label: 'Details', icon: <Settings2 className="h-4 w-4" />, onSelect: () => setDetails(true) }] : []),
                ...(!readOnly && base.exists ? [{ key: 'discard', label: 'Discard draft', icon: <Undo2 className="h-4 w-4" />, onSelect: () => void doDiscard(), disabled: discard.isPending }] : []),
                ...(!readOnly && t.origin === 'SYSTEM' ? [{ key: 'reset', label: 'Reset to default', icon: <RotateCcw className="h-4 w-4" />, onSelect: () => void doReset(), disabled: reset.isPending }] : []),
                ...(!readOnly && t.origin === 'CUSTOM' && mayPublish ? [{ key: 'delete', label: 'Delete', icon: <Trash2 className="h-4 w-4" />, onSelect: () => void doRemove(), disabled: remove.isPending, tone: 'danger' as const }] : []),
              ]}
            />
          </span>
          <Button className="max-sm:hidden" variant="secondary" offline="ok" onClick={() => setHistory(true)}>
            <History className="h-4 w-4" aria-hidden="true" /> Versions
          </Button>
          {!readOnly && (
            <Button className="max-sm:hidden" variant="secondary" offline="pause" onClick={() => setDetails(true)}>
              <Settings2 className="h-4 w-4" aria-hidden="true" /> Details
            </Button>
          )}
          {!readOnly && base.exists && (
            <Button className="max-sm:hidden" variant="ghost" offline="pause" busy={discard.isPending} busyLabel="Discarding…" onClick={() => void doDiscard()}>
              <Undo2 className="h-4 w-4" aria-hidden="true" /> Discard draft
            </Button>
          )}
          {!readOnly && t.origin === 'SYSTEM' && (
            <Button className="max-sm:hidden" variant="ghost" offline="pause" busy={reset.isPending} busyLabel="Resetting…" onClick={() => void doReset()}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset to default
            </Button>
          )}
          {!readOnly && t.origin === 'CUSTOM' && mayPublish && (
            <Button variant="ghost" offline="pause" className="text-rose-700 hover:bg-rose-50 max-sm:hidden" busy={remove.isPending} busyLabel="Deleting…" onClick={() => void doRemove()}>
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
            </Button>
          )}
        </div>
        {!mayPublish && !readOnly && <p className="text-xs text-slate-600">You save drafts; a person who publishes templates checks the draft and makes it live.</p>}
        {publishBlocked && mayPublish && !readOnly && base.exists && <p className="text-xs text-slate-600">{publishBlocked}</p>}
        {saveRefusal && (
          <ErrorBox error={save.error}>
            {saveRefusal}{' '}
            {isApiError(save.error) && save.error.code === 'DRAFT_CHANGED' && (
              <button type="button" className="font-semibold underline" onClick={() => void reload()}>
                Reload the draft
              </button>
            )}
          </ErrorBox>
        )}
        {publish.error && (
          <ErrorBox error={publish.error}>
            Not published: {emailRefusal(publish.error) ?? publish.error.message}
            {publishIssues.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {publishIssues.map((i, n) => (
                  <li key={n}>
                    {issueWhere(i.path, state)}: {i.message}
                  </li>
                ))}
              </ul>
            )}
          </ErrorBox>
        )}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
          <div className="min-w-0 space-y-5">
            <section className="card space-y-4 p-5" aria-labelledby={`${ids}-top`}>
              <h2 id={`${ids}-top`} className="text-title-sm font-semibold text-slate-900">
                Subject and top
              </h2>
              <InsertableField id={fieldId('subject')} label="Subject" value={state.subject} maxLength={300} readOnly={readOnly} onChange={(v) => set('subject', v)} help="One line. Phones cut it at about 70 characters." {...at('subject')} />
              <InsertableField
                id={fieldId('preheader')}
                label="Inbox preview line (optional)"
                value={state.preheader}
                maxLength={300}
                readOnly={readOnly}
                onChange={(v) => set('preheader', v)}
                help="Shown next to the subject in the inbox, and on a locked phone: never a code."
                {...at('preheader')}
              />
              <InsertableField id={fieldId('header')} label="Header (optional)" value={state.header} maxLength={300} readOnly={readOnly} onChange={(v) => set('header', v)} help="The title at the top of the e-mail." {...at('header')} />
            </section>
            <section className="card space-y-3 p-5" aria-labelledby={`${ids}-body`}>
              <h2 id={`${ids}-body`} className="text-title-sm font-semibold text-slate-900">
                Body
              </h2>
              <BlockList blocks={state.blocks} onChange={(b) => set('blocks', b)} addable={addableBlocks(t.category)} conditions={conditions} lists={lists} issues={issues} readOnly={readOnly} />
            </section>
            <section className="card space-y-3 p-5" aria-labelledby={`${ids}-foot`}>
              <h2 id={`${ids}-foot`} className="text-title-sm font-semibold text-slate-900">
                Footer
              </h2>
              <InsertableField
                id={fieldId('footer')}
                label="This template's own line (optional)"
                multiline
                rows={2}
                value={state.footer}
                maxLength={600}
                readOnly={readOnly}
                onChange={(v) => set('footer', v)}
                help="Above the layout's small print: why the reader gets this e-mail."
                {...at('footer')}
              />
            </section>
            <section className="card space-y-3 p-5" aria-labelledby={`${ids}-values`}>
              <h2 id={`${ids}-values`} className="text-title-sm font-semibold text-slate-900">
                Values sent by the caller
              </h2>
              {state.variables.kind === 'fixed' ? (
                <FixedVariables variables={state.variables.raw} />
              ) : (
                <CustomVariables forms={state.variables.forms} onChange={(forms) => set('variables', { kind: 'custom', forms })} issues={issues} readOnly={readOnly} />
              )}
            </section>
            {/* Web 0.1.0: a real recipient's system values (POST /email/variables/resolve), for whoever may read the outbox */}
            <RealValues audience={t.audience} />
          </div>

          {/* Clear of the pinned actions above it (about 4rem under the top bar) */}
          <div className="min-w-0 space-y-5 xl:sticky xl:top-[calc(var(--app-top,3rem)+4.25rem)] xl:max-h-[calc(100dvh-var(--app-top,3rem)-5.25rem)] xl:overflow-y-auto xl:overscroll-contain scroll-thin">
            <IssuesPanel
              errors={issues.errors}
              warnings={issues.warnings}
              checking={!settled || validation.isFetching || !validation.data}
              failure={validation.error}
              where={(p) => issueWhere(p, state)}
              onGoTo={goTo}
            />
            <section className="card p-5" aria-label="Preview">
              {preview.data ? (
                <EmailPreview
                  email={preview.data}
                  onRefresh={current && validation.data?.ok ? () => void preview.refetch() : undefined}
                  refreshing={preview.isFetching}
                  title={`${t.name}: preview`}
                  note={
                    <>
                      Preview with the examples. Not sent.
                      {(preview.isPlaceholderData || preview.isFetching || !current) && <span className="ml-1 text-amber-800">Updating…</span>}
                    </>
                  }
                />
              ) : preview.error ? (
                <ErrorBox error={preview.error}>{emailRefusal(preview.error) ?? preview.error.message}</ErrorBox>
              ) : current && validation.data && !validation.data.ok ? (
                <p className="text-sm text-slate-600">The preview is drawn once the problems listed are fixed.</p>
              ) : validation.error ? (
                <p className="text-sm text-slate-600">The preview is drawn once the template can be checked. Keep typing, or try again in a moment.</p>
              ) : (
                <SkeletonForm fields={4} />
              )}
            </section>
          </div>
        </div>
      </div>
      {history && <VersionHistory templateKey={t.key} name={t.name} onRestore={(n) => void doRestore(n)} restoring={restoring} mayRestore={!readOnly} onClose={() => setHistory(false)} />}
      {details && <DetailsDialog t={t} onClose={() => setDetails(false)} />}
    </ValuePickerProvider>
  );
}

/** The problems the service finds, as you type: errors block publishing, warnings do not. Each goes to its field. */
export function IssuesPanel({
  errors,
  warnings,
  checking,
  failure,
  where,
  onGoTo,
}: {
  errors: readonly TemplateIssue[];
  warnings: readonly TemplateIssue[];
  checking: boolean;
  failure: Error | null;
  where: (path: string) => string;
  onGoTo: (i: TemplateIssue) => void;
}) {
  const row = (i: TemplateIssue, n: number, error: boolean) => (
    <li key={`${error ? 'e' : 'w'}-${n}`} className="flex flex-wrap items-start gap-x-2 gap-y-0.5 py-1.5">
      <span className={cx('mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full', error ? 'bg-rose-500' : 'bg-amber-500')} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-slate-900">{where(i.path)}</span>
        {ISSUE_RULE_LABEL[i.rule] && <span className="text-slate-600"> · {ISSUE_RULE_LABEL[i.rule]}</span>}
        <span className="block break-words text-slate-700">{i.message}</span>
      </span>
      <button type="button" onClick={() => onGoTo(i)} className="min-h-[32px] cursor-pointer rounded-md px-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 [@media(pointer:coarse)]:min-h-[44px]">
        Go to<span className="sr-only"> {where(i.path)}</span>
      </button>
    </li>
  );
  return (
    <section className="card p-5" aria-label="Problems found" aria-live="polite">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title-sm font-semibold text-slate-900">Problems found</h2>
        <span className="text-xs text-slate-600">{checking ? 'Checking…' : errors.length || warnings.length ? `${errors.length} to fix, ${warnings.length} to look at` : 'None: it can be published.'}</span>
      </div>
      {failure && (
        <p className="text-sm text-rose-700">
          {emailRefusal(failure) ?? failure.message}
          <ErrorRef error={failure} />
        </p>
      )}
      {errors.length > 0 && (
        <div>
          <h3 className="mt-2 text-xs font-semibold uppercase tracking-wider text-rose-700">To fix before publishing</h3>
          <ul className="divide-y divide-slate-100 text-sm">{errors.map((i, n) => row(i, n, true))}</ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div>
          <h3 className="mt-2 text-xs font-semibold uppercase tracking-wider text-amber-800">To look at (publishing is still allowed)</h3>
          <ul className="divide-y divide-slate-100 text-sm">{warnings.map((i, n) => row(i, n, false))}</ul>
        </div>
      )}
    </section>
  );
}

/** The template's details (PATCH /email/templates/:key): only what changed is sent. */
function DetailsDialog({ t, onClose }: { t: ApiTemplate; onClose: () => void }) {
  const email = useEmailActions();
  const ids = useId();
  const [f, setF] = useState({ name: t.name, description: t.description, layoutKey: t.layoutKey, enabled: t.enabled, callers: t.allowedCallers });
  const layouts = useEmailLayouts('ACTIVE', { limit: 100 });
  const layoutOptions = useMemo<SelectOption[]>(() => {
    const listed = (layouts.data?.rows ?? []).map((l) => ({ value: l.key, label: l.name, hint: `${l.key}${l.isDefault ? ' · default' : ''}` }));
    return listed.some((l) => l.value === t.layoutKey) ? listed : [{ value: t.layoutKey, label: t.layoutKey }, ...listed];
  }, [layouts.data, t.layoutKey]);
  const callersChanged = [...f.callers].sort().join(',') !== [...t.allowedCallers].sort().join(',');
  const patch = {
    ...(f.name.trim() !== t.name ? { name: f.name.trim() } : {}),
    ...(f.description.trim() !== t.description ? { description: f.description.trim() } : {}),
    ...(f.layoutKey !== t.layoutKey ? { layoutKey: f.layoutKey } : {}),
    ...(f.enabled !== t.enabled ? { enabled: f.enabled } : {}),
    ...(t.origin === 'CUSTOM' && callersChanged ? { allowedCallers: f.callers } : {}),
  };
  const changed = Object.keys(patch).length > 0;
  const problem = !f.name.trim() ? 'Give the template a name.' : null;
  const save = useAppMutation(() => email.updateTemplate(t.key, patch), { success: 'Template details saved.', quietError: true, onSuccess: onClose });
  const submit = () => {
    if (!changed || problem || save.isPending) return;
    save.mutate();
  };
  useKeys('Template details', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      size="md"
      title={`${t.name}: details`}
      subtitle="The name staff see, when it is sent, its layout and whether it sends at all."
      dirty={changed}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button disabled={!changed || !!problem} busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            <Save className="h-4 w-4" aria-hidden="true" /> Save <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <label className="block">
          <span className="label">Name</span>
          <input className="input" value={f.name} maxLength={80} data-autofocus onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">When it is sent</span>
          <input className="input" value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </label>
        <div>
          <label htmlFor={`${ids}-layout`} className="label">
            Layout
          </label>
          <SearchSelect id={`${ids}-layout`} value={f.layoutKey} onChange={(v) => setF({ ...f, layoutKey: v })} options={layoutOptions} loading={layouts.isFetching} />
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
          On: its e-mails go out (off, they are kept in the outbox as Skipped)
        </label>
        {t.origin === 'CUSTOM' && (
          <CallerPicks value={f.callers} onChange={(callers) => setF({ ...f, callers })} />
        )}
        {problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={save.error}>{emailRefusal(save.error) ?? save.error.message}</ErrorBox>}
        {t.status === 'ACTIVE' && !t.enabled && !f.enabled && (
          <p className="flex items-center gap-2 text-xs text-slate-600">
            <Archive className="h-3.5 w-3.5" aria-hidden="true" /> While it is off, its e-mails are kept in the outbox as Skipped and can be queued again once it is on.
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** The delete question for an e-mail template (D2-50): published ones are archived, never-published ones deleted. */
export const templateDeleteWords = (name: string, published: boolean): DeleteRequest => ({
  what: 'e-mail template',
  name,
  referenced: published,
  effect: published
    ? 'If anything was sent from it, it is archived so the outbox keeps its history: it stops sending and can still be read. If nothing was, it is deleted.'
    : 'It was never published, so nothing was sent from it: it is deleted.',
});
