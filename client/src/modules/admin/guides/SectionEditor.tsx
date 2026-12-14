// One section of a guide in the block editor (contract section 14): its heading (the h2) and its blocks, saved with its own
// version (409 SECTION_CHANGED said in words with Reload), its own unsaved-changes guard, its size against the section caps
// (200 blocks, 60,000 characters, 30 pictures), and "Preview" beside it from 1800 px (owner, 27 Nov 2026: three columns were
// cramped at 1280 px), as a tab below. Alt+Up and Alt+Down move the block you are in; a screenshot pasted on the blocks becomes
// a picture block.
// Blog redesign (13 Dec 2026): the page header's "Save draft" (and Ctrl+S) saves this section with the post's details, through
// `handle` (the section has no Save button of its own any more); `onStatus` tells the page whether it has changes and what keeps
// it from saving. A toolbar at the top of the section, kept in view under the page header, adds a block after the one you are
// in (or at the end) and puts bold, code or a link round the words chosen in a text box (textMarks.ts).
// Renders: a keystroke changes one block in the reducer, so the form redraws that block's card and the preview that block (both
// memoized per block object); the preview reads a deferred copy.
import { Bold, Code, Eye, Link2, PencilLine, Plus } from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useReducer, useRef, useState, type ClipboardEvent, type Dispatch, type FocusEvent, type MutableRefObject, type ReactNode } from 'react';
import { BOOK_LIMITS, guideRefusal, type ApiSection, type BlockType } from '../../../api/blogs';
import { isApiError } from '../../../api/errors';
import { ArticleBody } from '../../../components/ArticleBody';
import { Badge, Button, ErrorBox, Menu, Segmented, Tooltip, cx } from '../../../components/ui';
import { bodyProblems, bodyTextLength } from '../../../domain/guides';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useGuideActions } from '../../../hooks/useGuides';
import { useUnsavedGuard } from '../../../hooks/useUnsavedGuard';
import { useKeys } from '../../../keyboard/useKeys';
import { toast } from '../../../store/toast';
import { addImageBlock, BlockCard, BLOCK_HINT, BLOCK_ICON, BLOCK_LABEL, imageFileOf, TOOLBAR_BLOCKS } from './BlockFields';
import { newBlockId, newSection, sectionFields, sectionFrom, sectionReducer, type EditorBlock, type SectionAction, type SectionState } from './editorModel';
import { putMark, takesMarks, type TextMark } from './textMarks';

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

/** Where the section stands, for the page header's Save draft: changes not saved, what keeps them back, a save running. */
export interface SectionStatus {
  dirty: boolean;
  /** Changes that cannot be saved yet: the first problem, in words. */
  problem: string | null;
  saving: boolean;
}
export const SECTION_CLEAN: SectionStatus = { dirty: false, problem: null, saving: false };
/** What the page calls to save the section: true when it is saved (or had nothing to save). */
export interface SectionHandle {
  save: () => Promise<boolean>;
}

export interface SectionEditorProps {
  guideId: string;
  /** The section as the service has it, or null for a new one. */
  section: ApiSection | null;
  /** Where a new section goes: after this one (null: at the start). */
  afterSectionId?: string | null;
  /** Its place in the post ("Section 2"), when known. */
  position?: number | null;
  /** A new section's answer carries no blocks (support's create), so none is read here. */
  onSaved: (s: Omit<ApiSection, 'blocks'>) => void;
  onReload: () => void;
  handle: MutableRefObject<SectionHandle | null>;
  onStatus: (s: SectionStatus) => void;
}

export function SectionEditor({ guideId, section, afterSectionId = null, position, onSaved, onReload, handle, onStatus }: SectionEditorProps) {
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
  const full = state.blocks.length >= BOOK_LIMITS.sectionBlocks;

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
      // One message for one Save draft: the post's details and this section say it in the same toast
      toastKey: 'guide-save',
      quietError: true,
      onSuccess: (s) => {
        setBase({ version: s.version ?? base.version + 1, id: s.id, fields: JSON.stringify(fields) });
        onSaved(s);
      },
    },
  );
  const problem = dirty && problems.length ? problems[0] : null;
  // The page's Save draft: the latest render's save (the handle is read when the button is pressed)
  handle.current = {
    save: async () => {
      if (!dirty) return true;
      if (problems.length || save.isPending) return false;
      try {
        await save.mutateAsync();
        return true;
      } catch {
        return false;
      }
    },
  };
  useEffect(() => onStatus({ dirty, problem, saving: save.isPending }), [dirty, problem, save.isPending, onStatus]);
  // Closed (another section opened, or the post saved away): nothing of it is left to save
  useEffect(() => () => onStatus(SECTION_CLEAN), [onStatus]);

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
  useKeys('Post section', [{ id: 'blockMove', run: (e) => moveByKey(e.key === 'ArrowUp' ? -1 : 1) }]);
  // The block you were last in (a new block goes after it) and the last text box that takes marks (the toolbar's marks go there;
  // its selection stays on it while the focus is on the toolbar)
  const lastField = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const [markable, setMarkable] = useState(false);
  const [after, setAfter] = useState<string | null>(null);
  const onPaste = (e: ClipboardEvent) => {
    if (e.defaultPrevented) return;
    const file = imageFileOf(e.clipboardData);
    if (!file || full) return;
    e.preventDefault();
    addImageBlock(dispatch, file, insertAt(state.blocks, after));
  };
  const onFocusIn = (e: FocusEvent) => {
    const target = e.target;
    const holder = target.closest<HTMLElement>('[data-block-id]');
    if (holder) setAfter(holder.dataset.blockId!);
    // Into a text box: it takes the marks or it does not (a heading, a caption); onto a button (a block's arrows) the last box stays
    if (takesMarks(target)) {
      lastField.current = target;
      setMarkable(true);
    } else if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
      lastField.current = null;
      setMarkable(false);
    }
  };
  const at = insertAt(state.blocks, after);
  const afterIndex = at === undefined ? null : at;
  const mark = (m: TextMark) => {
    const el = lastField.current;
    if (el && document.body.contains(el)) putMark(el, m);
  };
  const changed = isApiError(save.error) && save.error.code === 'SECTION_CHANGED';

  return (
    <div className="min-w-0">
      {/* The section's toolbar: kept in view under the page header while the blocks scroll; under 360 px (two rows of
          finger-sized buttons) it scrolls with the page, so the two bars do not take half a small phone's screen */}
      <div className="min-[360px]:sticky top-[calc(var(--app-top,49px)+var(--post-bar,0px))] z-10 -mx-px flex flex-wrap items-center gap-1 rounded-t-2xl border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-white/85 sm:px-4">
        <BlockButtons dispatch={dispatch} at={at} disabled={full || tab === 'preview'} where={afterIndex === null ? 'at the end' : `after block ${afterIndex}`} />
        <span className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" aria-hidden="true" />
        <MarkButton label="Bold: **words**" disabled={!markable || tab === 'preview'} onMark={() => mark('bold')}>
          <Bold className="h-4 w-4" aria-hidden="true" />
        </MarkButton>
        <MarkButton label="Code: `words`" disabled={!markable || tab === 'preview'} onMark={() => mark('code')}>
          <Code className="h-4 w-4" aria-hidden="true" />
        </MarkButton>
        <MarkButton label="Link: [words](address)" disabled={!markable || tab === 'preview'} onMark={() => mark('link')}>
          <Link2 className="h-4 w-4" aria-hidden="true" />
        </MarkButton>
        <div className="ml-auto min-[1800px]:hidden">
          <Segmented
            ariaLabel="Show"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'edit', label: (<><PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> <span className="max-sm:sr-only">Edit</span></>) },
              { value: 'preview', label: (<><Eye className="h-3.5 w-3.5" aria-hidden="true" /> <span className="max-sm:sr-only">Preview</span></>) },
            ]}
          />
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-6 lg:p-8">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
          <span className="font-semibold uppercase tracking-wider text-slate-500">{base.id ? (position ? `Section ${position}` : 'Section') : 'New section'}</span>
          <span>
            {fields.blocks.length} of {BOOK_LIMITS.sectionBlocks} blocks · {chars.toLocaleString('en-IN')} of {BOOK_LIMITS.sectionChars.toLocaleString('en-IN')} characters
          </span>
          {dirty && <Badge tone="amber" dot>Not saved</Badge>}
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
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 min-[1800px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1800px]:items-start">
          <div className={cx('min-w-0 space-y-3', tab === 'preview' && 'hidden min-[1800px]:block')} onPaste={onPaste} onFocus={onFocusIn}>
            <div>
              <label htmlFor={`${ids}-title`} className="sr-only">
                Section heading
              </label>
              <input
                id={`${ids}-title`}
                className="block w-full rounded-lg border-0 bg-transparent px-0 py-1 font-display text-title-lg font-semibold text-slate-900 placeholder:text-slate-400 focus:ring-0"
                value={state.title}
                maxLength={140}
                placeholder="Section heading"
                onChange={(e) => dispatch({ type: 'sectionTitle', value: e.target.value })}
                data-autofocus={!section || undefined}
              />
              <div className="h-px bg-slate-200" aria-hidden="true" />
            </div>
            {state.blocks.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600">
                <p className="font-medium text-slate-800">This section is empty</p>
                <p className="mt-1">Add a block from the toolbar above or below, or paste a screenshot.</p>
              </div>
            )}
            {state.blocks.map((b, i) => (
              <BlockCard key={b.id} block={b} index={i} count={state.blocks.length} dispatch={dispatch} onRemove={removeBlock} />
            ))}
            {!full && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2">
                <span className="text-xs font-medium text-slate-600">Add at the end:</span>
                <BlockButtons dispatch={dispatch} at={undefined} labelled where="at the end" />
              </div>
            )}
          </div>
          <aside className={cx('min-w-0 min-[1800px]:sticky min-[1800px]:top-[calc(var(--app-top,49px)+var(--post-bar,0px)+4rem)] min-[1800px]:max-h-[calc(100dvh-var(--app-top,49px)-var(--post-bar,0px)-5rem)] min-[1800px]:overflow-y-auto min-[1800px]:overscroll-contain scroll-thin', tab === 'edit' && 'hidden min-[1800px]:block')} aria-label="Preview of this section">
            <div className="rounded-xl bg-slate-50 p-5 ring-1 ring-inset ring-slate-200 sm:p-6">
              <p className="mb-4 text-label-sm font-semibold uppercase tracking-wider text-slate-500">Preview: as readers will see it, at their line length</p>
              <h2 className="break-words font-display text-title-lg font-semibold text-slate-900">{state.title.trim() || 'The section heading'}</h2>
              <ArticleBody blocks={preview} anchorPrefix="preview-" className="mt-4" />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

/** Where a new block goes: after the block `after` (undefined: at the end, also when that block is gone). */
export function insertAt(blocks: readonly { id: string }[], after: string | null): number | undefined {
  if (!after) return undefined;
  const i = blocks.findIndex((b) => b.id === after);
  return i < 0 || i === blocks.length - 1 ? undefined : i + 1;
}

/** Adds a block of a kind and puts the focus in its first field, so typing goes on from there. */
function addBlock(dispatch: Dispatch<SectionAction>, type: BlockType, at: number | undefined) {
  const id = newBlockId();
  dispatch({ type: 'add', blockType: type, id, at });
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`[data-block-id="${id}"] input:not([type=file]), [data-block-id="${id}"] textarea, [data-block-id="${id}"] button[data-first]`) ?? document.getElementById(id);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest' });
  }, 0);
}

/**
 * The block kinds as buttons: icons with their name in a tooltip from 640 px (all eight on one line), an "Insert" menu on a
 * phone; with `labelled`, icon and name (the row under the blocks).
 */
const BlockButtons = memo(function BlockButtons({ dispatch, at, disabled, labelled, where }: { dispatch: Dispatch<SectionAction>; at: number | undefined; disabled?: boolean; labelled?: boolean; where: string }) {
  const buttons = TOOLBAR_BLOCKS.map((t) => {
    const Icon = BLOCK_ICON[t];
    const name = `Add ${BLOCK_LABEL[t].toLowerCase()} ${where}`;
    return labelled ? (
      <Button key={t} size="sm" variant="ghost" disabled={disabled} onClick={() => addBlock(dispatch, t, at)} aria-label={name} tooltip={BLOCK_HINT[t]}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {BLOCK_LABEL[t]}
      </Button>
    ) : (
      <Button key={t} size="sm" variant="ghost" disabled={disabled} onClick={() => addBlock(dispatch, t, at)} aria-label={name} tooltip={`${BLOCK_LABEL[t]}: ${BLOCK_HINT[t]}`} className="px-2 [@media(pointer:coarse)]:min-w-[44px]">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </Button>
    );
  });
  if (labelled) return <>{buttons}</>;
  return (
    <>
      <span className="hidden items-center gap-0.5 sm:inline-flex" role="group" aria-label={`Add a block ${where}`}>
        {buttons}
      </span>
      <span className="sm:hidden">
        {disabled ? (
          <Button size="sm" variant="secondary" disabled>
            <Plus className="h-4 w-4" aria-hidden="true" /> Insert
          </Button>
        ) : (
          <Menu
            label={
              <span className="inline-flex items-center gap-1.5">
                <Plus className="h-4 w-4" aria-hidden="true" /> Insert
              </span>
            }
            ariaLabel={`Add a block ${where}`}
            align="start"
            buttonClassName="inline-flex h-8 items-center rounded-xl bg-white px-2.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 [@media(pointer:coarse)]:h-11"
            items={TOOLBAR_BLOCKS.map((t) => ({ key: t, label: BLOCK_LABEL[t], text: BLOCK_LABEL[t], hint: BLOCK_HINT[t], onSelect: () => addBlock(dispatch, t, at) }))}
          />
        )}
      </span>
    </>
  );
});

/** A mark button: it keeps the focus (and the chosen words) in the text box when pressed with a mouse or a finger. */
function MarkButton({ label, disabled, onMark, children }: { label: string; disabled: boolean; onMark: () => void; children: ReactNode }) {
  const button = (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onMark}
      className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-xl px-2 text-slate-600 transition-colors duration-fast hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-[44px]"
    >
      {children}
    </button>
  );
  return disabled ? button : <Tooltip content={label}>{button}</Tooltip>;
}
