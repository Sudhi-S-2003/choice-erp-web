// One section of a guide in the block editor (contract section 14): its heading (the h2) and its blocks, with its own Save and its
// own version (409 SECTION_CHANGED said in words with Reload), its own unsaved-changes guard, its size against the section caps
// (200 blocks, 60,000 characters, 30 pictures), and "Preview section" beside it from 1800 px (owner, 27 Nov 2026: three columns were cramped at 1280 px), as a tab below. Alt+Up and Alt+Down
// move the block you are in; a screenshot pasted on the blocks becomes a picture block.
// Renders: a keystroke changes one block in the reducer, so the form redraws that block's card and the preview that block (both
// memoized per block object); the preview reads a deferred copy.
import { Eye, PencilLine, Save } from 'lucide-react';
import { useCallback, useDeferredValue, useId, useMemo, useReducer, useState, type ClipboardEvent } from 'react';
import { BOOK_LIMITS, guideRefusal, type ApiSection } from '../../../api/blogs';
import { isApiError } from '../../../api/errors';
import { ArticleBody } from '../../../components/ArticleBody';
import { Badge, Button, ButtonKey, ErrorBox, Segmented, cx } from '../../../components/ui';
import { bodyProblems, bodyTextLength } from '../../../domain/guides';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useGuideActions } from '../../../hooks/useGuides';
import { useUnsavedGuard } from '../../../hooks/useUnsavedGuard';
import { keyHint } from '../../../keyboard/keys';
import { useKeys } from '../../../keyboard/useKeys';
import { toast } from '../../../store/toast';
import { AddBlockMenu, addImageBlock, BlockCard, BLOCK_LABEL, imageFileOf } from './BlockFields';
import { newSection, sectionFields, sectionFrom, sectionReducer, type EditorBlock, type SectionState } from './editorModel';

/** What keeps a section from saving, in words (the service checks again). */
export function sectionProblems(s: SectionState): string[] {
  const out: string[] = [];
  if (s.title.trim().length < 2) out.push('Give the section a heading.');
  if (s.title.length > 140) out.push('A section heading is at most 140 characters.');
  const fields = sectionFields(s);
  if (fields.blocks.length > BOOK_LIMITS.sectionBlocks) out.push(`A section has at most ${BOOK_LIMITS.sectionBlocks} blocks; split it in two.`);
  const images = fields.blocks.filter((b) => b.type === 'image').length;
  if (images > BOOK_LIMITS.imagesPerSection) out.push(`A section has at most ${BOOK_LIMITS.imagesPerSection} pictures.`);
  for (const p of bodyProblems(fields.blocks)) {
    // The old whole-guide caps are now a section's (200 blocks, 60,000 characters)
    out.push(p.index === null ? p.message.replace('A post', 'A section') : `Block ${p.index + 1} (${BLOCK_LABEL[fields.blocks[p.index].type]}): ${p.message}`);
  }
  return [...new Set(out)];
}

export interface SectionEditorProps {
  guideId: string;
  /** The section as the service has it, or null for a new one. */
  section: ApiSection | null;
  /** Where a new section goes: after this one (null: at the start). */
  afterSectionId?: string | null;
  onSaved: (s: ApiSection) => void;
  onReload: () => void;
}

export function SectionEditor({ guideId, section, afterSectionId = null, onSaved, onReload }: SectionEditorProps) {
  const actions = useGuideActions();
  const ids = useId();
  const [state, dispatch] = useReducer(sectionReducer, null, () => (section ? sectionFrom(section) : newSection()));
  const [base, setBase] = useState(() => ({ version: section?.version ?? 0, id: section?.id ?? null, fields: JSON.stringify(sectionFields(state)) }));
  const fields = useMemo(() => sectionFields(state), [state]);
  const dirty = useMemo(() => JSON.stringify(fields) !== base.fields, [fields, base.fields]);
  useUnsavedGuard(dirty, 'your changes to this section');
  const problems = useMemo(() => sectionProblems(state), [state]);
  const preview = useDeferredValue(state.blocks);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const chars = useMemo(() => bodyTextLength(fields.blocks), [fields.blocks]);

  const save = useAppMutation(
    async () => {
      if (!base.id) return actions.createSection(guideId, { ...fields, afterSectionId });
      const before = JSON.parse(base.fields) as typeof fields;
      return actions.patchSection(guideId, base.id, base.version, {
        ...(before.title !== fields.title ? { title: fields.title } : {}),
        ...(JSON.stringify(before.blocks) !== JSON.stringify(fields.blocks) ? { blocks: fields.blocks } : {}),
      });
    },
    {
      success: (s) => `${s.title} saved. Readers see it after the next publish.`,
      quietError: true,
      onSuccess: (s) => {
        setBase({ version: s.version ?? base.version + 1, id: s.id, fields: JSON.stringify(fields) });
        onSaved(s);
      },
    },
  );
  const blocked = !dirty ? 'Nothing has changed since the last save.' : problems.length ? 'Fix what is listed first.' : null;
  const doSave = () => {
    if (!blocked && !save.isPending) save.mutate();
  };
  const removeBlock = useCallback((b: EditorBlock, index: number) => {
    dispatch({ type: 'remove', id: b.id });
    toast.info(`Block ${index + 1} (${BLOCK_LABEL[b.type]}) removed.`, { key: `guide-remove-${b.id}`, action: { label: 'Undo', onSelect: () => dispatch({ type: 'restore', block: b, index }) } });
  }, []);
  const moveByKey = (delta: number): boolean => {
    const active = document.activeElement as HTMLElement | null;
    const holder = active?.closest<HTMLElement>('[data-block-id]');
    if (!holder) return false;
    dispatch({ type: 'move', id: holder.dataset.blockId!, delta });
    const focusId = active?.id;
    setTimeout(() => {
      const el = (focusId && document.getElementById(focusId)) || document.getElementById(holder.dataset.blockId!);
      el?.focus();
      el?.scrollIntoView({ block: 'nearest' });
    }, 0);
    return true;
  };
  useKeys('Post section', [
    { id: 'save', run: () => (blocked ? false : doSave()) },
    { id: 'blockMove', run: (e) => moveByKey(e.key === 'ArrowUp' ? -1 : 1) },
  ]);
  const onPaste = (e: ClipboardEvent) => {
    if (e.defaultPrevented) return;
    const file = imageFileOf(e.clipboardData);
    if (!file || state.blocks.length >= BOOK_LIMITS.sectionBlocks) return;
    e.preventDefault();
    addImageBlock(dispatch, file);
  };
  const changed = isApiError(save.error) && save.error.code === 'SECTION_CHANGED';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button offline="pause" disabled={!!blocked} tooltip={blocked ?? undefined} busy={save.isPending} busyLabel="Saving…" onClick={doSave}>
          <Save className="h-4 w-4" aria-hidden="true" /> Save section <ButtonKey>{keyHint('save')}</ButtonKey>
        </Button>
        {dirty && <Badge tone="amber">Unsaved changes</Badge>}
        <span className="text-xs text-slate-600">
          {fields.blocks.length} of {BOOK_LIMITS.sectionBlocks} blocks · {chars.toLocaleString('en-IN')} of {BOOK_LIMITS.sectionChars.toLocaleString('en-IN')} characters
        </span>
        <div className="ml-auto min-[1800px]:hidden">
          <Segmented
            ariaLabel="Show"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'edit', label: (<><PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> Edit</>) },
              { value: 'preview', label: (<><Eye className="h-3.5 w-3.5" aria-hidden="true" /> Preview section</>) },
            ]}
          />
        </div>
      </div>
      {save.error && (
        <ErrorBox error={save.error}>
          {guideRefusal(save.error) ?? save.error.message}{' '}
          {changed && (
            <button type="button" className="font-semibold underline" onClick={onReload}>
              Reload this section (your changes here are lost)
            </button>
          )}
        </ErrorBox>
      )}
      {problems.length > 0 && dirty && (
        <ul className="list-disc space-y-0.5 rounded-xl bg-amber-50 py-2 pl-8 pr-4 text-sm text-amber-900 ring-1 ring-inset ring-amber-200" role="status">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 min-[1800px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1800px]:items-start">
        <div className={cx('min-w-0 space-y-3', tab === 'preview' && 'hidden min-[1800px]:block')} onPaste={onPaste}>
          <div>
            <label htmlFor={`${ids}-title`} className="label">
              Section heading
            </label>
            <input id={`${ids}-title`} className="input font-display font-semibold" value={state.title} maxLength={140} onChange={(e) => dispatch({ type: 'sectionTitle', value: e.target.value })} data-autofocus={!section || undefined} />
          </div>
          {state.blocks.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">No blocks yet. Add a paragraph, or paste a screenshot.</p>}
          {state.blocks.map((b, i) => (
            <BlockCard key={b.id} block={b} index={i} count={state.blocks.length} dispatch={dispatch} onRemove={removeBlock} />
          ))}
          <AddBlockMenu dispatch={dispatch} disabled={state.blocks.length >= BOOK_LIMITS.sectionBlocks} />
        </div>
        <aside className={cx('min-w-0 min-[1800px]:sticky min-[1800px]:top-[calc(var(--app-top,56px)+1rem)] min-[1800px]:max-h-[calc(100dvh-var(--app-top,56px)-2rem)] min-[1800px]:overflow-y-auto min-[1800px]:overscroll-contain scroll-thin', tab === 'edit' && 'hidden min-[1800px]:block')} aria-label="Preview of this section">
          <div className="card p-5 sm:p-6">
            <p className="mb-4 text-label-md font-semibold uppercase text-slate-500">Preview: as readers will see it, at their line length</p>
            <h2 className="break-words font-display text-title-lg font-semibold text-slate-900">{state.title.trim() || 'The section heading'}</h2>
            <ArticleBody blocks={preview} anchorPrefix="preview-" className="mt-4" />
          </div>
        </aside>
      </div>
    </div>
  );
}
