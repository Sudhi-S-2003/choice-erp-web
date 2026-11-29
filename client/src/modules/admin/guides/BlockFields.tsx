// A guide's blocks in the editor (web 0.1.0): one card per block with its own fields, its place ("Block 3 of 12"), Move up,
// Move down (also Alt+Up and Alt+Down from any field in it) and Remove (with Undo in the message). No HTML anywhere: text
// takes **bold**, `code` and [words](/path or https://...), shown in the preview as the reader will see it.
// Renders: a card is memoized on its block object, its place and the stable callbacks, so typing in one block redraws that
// card only (the reducer keeps the other blocks' objects).
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type Dispatch } from 'react';
import { ALT_LIMITS, guideRefusal, imageDimensions, imageFileProblem, imageSizeProblem, uploadImage, type BlockType, type CalloutTone } from '../../../api/blogs';
import { ArticleBody } from '../../../components/ArticleBody';
import { useSession } from '../../../auth/session';
import { rememberLocalImage } from '../../../lib/guideImages';
import { Button, IconButton, Menu, MENU_BUTTON, Segmented, Select, cx } from '../../../components/ui';
import { TextArea } from '../../../components/TextArea';
import { blockProblems, GUIDE_LIMITS } from '../../../domain/guides';
import { blockForSave, newBlockId, type SectionAction, type EditorBlock } from './editorModel';

export const BLOCK_LABEL: Readonly<Record<BlockType, string>> = {
  heading: 'Heading',
  paragraph: 'Paragraph',
  list: 'List',
  callout: 'Callout',
  code: 'Code',
  table: 'Table',
  image: 'Picture',
  divider: 'Divider',
};
const BLOCK_HINT: Readonly<Record<BlockType, string>> = {
  heading: 'A section or sub-section title, with its own anchor',
  paragraph: 'Text, with bold, code and links',
  list: 'Bullets or numbered steps, one per line',
  callout: 'A note, a warning or a danger, in its colour',
  code: 'A command or a file, shown as typed, with Copy',
  table: `Up to ${GUIDE_LIMITS.tableColumns} columns and ${GUIDE_LIMITS.tableRows} rows`,
  image: 'A screenshot: upload, drop or paste it (Ctrl+V)',
  divider: 'A line between parts',
};
export const BLOCK_TYPES = Object.keys(BLOCK_LABEL) as BlockType[];
const MARKS_HINT = 'Marks: **bold**, `code`, [words](/admin/settings) or [words](https://...).';

/** The "Add a block" menu: at the end, or after a given block. */
export function AddBlockMenu({ dispatch, at, label = 'Add a block', disabled }: { dispatch: Dispatch<SectionAction>; at?: number; label?: string; disabled?: boolean }) {
  if (disabled) return null;
  const add = (t: BlockType) => {
    const id = newBlockId();
    dispatch({ type: 'add', blockType: t, id, at });
    // The new block's first field takes the focus, so typing goes on from there
    setTimeout(() => (document.querySelector<HTMLElement>(`[data-block-id="${id}"] input, [data-block-id="${id}"] textarea, [data-block-id="${id}"] button[data-first]`) ?? document.getElementById(id))?.focus(), 0);
  };
  return (
    <Menu
      label={
        <span className="inline-flex items-center gap-1.5">
          <Plus className="h-4 w-4" aria-hidden="true" /> {label}
        </span>
      }
      ariaLabel={label}
      align="start"
      buttonClassName={MENU_BUTTON}
      items={BLOCK_TYPES.map((t) => ({ key: t, label: BLOCK_LABEL[t], text: BLOCK_LABEL[t], hint: BLOCK_HINT[t], onSelect: () => add(t) }))}
    />
  );
}

export interface BlockCardProps {
  block: EditorBlock;
  index: number;
  count: number;
  dispatch: Dispatch<SectionAction>;
  onRemove: (block: EditorBlock, index: number) => void;
  readOnly?: boolean;
}

export const BlockCard = memo(function BlockCard({ block: b, index, count, dispatch, onRemove, readOnly }: BlockCardProps) {
  const problems = useMemo(() => blockProblems(blockForSave(b)), [b]);
  const set = (next: EditorBlock) => dispatch({ type: 'update', block: next });
  const fid = (part: string) => `${b.id}-${part}`;
  const problemId = fid('problems');
  const described = problems.length ? problemId : undefined;
  return (
    <section
      id={b.id}
      data-block-id={b.id}
      tabIndex={-1}
      aria-label={`Block ${index + 1} of ${count}: ${BLOCK_LABEL[b.type]}`}
      className={cx('rounded-2xl border bg-white p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', problems.length ? 'border-amber-300' : 'border-slate-200')}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label-md font-semibold uppercase text-slate-500">
          {index + 1} · {BLOCK_LABEL[b.type]}
          {b.type === 'heading' ? (b.level === 2 ? ' (section)' : ' (sub-section)') : ''}
        </span>
        {!readOnly && (
          <div className="ml-auto flex items-center gap-0.5">
            <IconButton label="Move up (Alt+Up)" disabled={index === 0} onClick={() => dispatch({ type: 'move', id: b.id, delta: -1 })}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </IconButton>
            <IconButton label="Move down (Alt+Down)" disabled={index === count - 1} onClick={() => dispatch({ type: 'move', id: b.id, delta: 1 })}>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </IconButton>
            <IconButton label="Remove block" danger onClick={() => onRemove(b, index)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </div>
      <fieldset disabled={readOnly} className="mt-3 min-w-0 space-y-3">
        <legend className="sr-only">{BLOCK_LABEL[b.type]}</legend>
        <Fields block={b} set={set} fid={fid} describedBy={described} />
      </fieldset>
      {problems.length > 0 && (
        <ul id={problemId} className="mt-2 space-y-0.5 text-xs text-amber-800">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </section>
  );
});

function Fields({ block: b, set, fid, describedBy }: { block: EditorBlock; set: (b: EditorBlock) => void; fid: (part: string) => string; describedBy?: string }) {
  switch (b.type) {
    case 'heading':
      return (
        <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <div>
            <label htmlFor={fid('level')} className="label">
              Level
            </label>
            <Select
              id={fid('level')}
              value={String(b.level)}
              onChange={(v) => set({ ...b, level: v === '3' ? 3 : 2 })}
              options={[
                { value: '2', label: 'Section' },
                { value: '3', label: 'Sub-section' },
              ]}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={fid('text')} className="label">
              Heading
            </label>
            <input id={fid('text')} className="input font-display font-semibold" value={b.text} maxLength={200} onChange={(e) => set({ ...b, text: e.target.value })} aria-describedby={describedBy} />
          </div>
        </div>
      );
    case 'paragraph':
      return (
        <div>
          <label htmlFor={fid('text')} className="label">
            Text
          </label>
          <TextArea id={fid('text')} minRows={3} maxRows={30} value={b.text} onChange={(e) => set({ ...b, text: e.target.value })} aria-describedby={[describedBy, fid('hint')].filter(Boolean).join(' ')} />
          <p id={fid('hint')} className="mt-1 text-xs text-slate-500">
            {MARKS_HINT}
          </p>
        </div>
      );
    case 'list':
      return (
        <div className="space-y-2">
          <Segmented
            ariaLabel="Kind of list"
            value={b.ordered}
            onChange={(ordered) => set({ ...b, ordered })}
            options={[
              { value: false, label: 'Bullets' },
              { value: true, label: 'Numbered steps' },
            ]}
          />
          <div>
            <label htmlFor={fid('items')} className="label">
              Items, one per line
            </label>
            <TextArea id={fid('items')} minRows={3} maxRows={30}value={b.items.join('\n')} onChange={(e) => set({ ...b, items: e.target.value.split('\n') })} aria-describedby={[describedBy, fid('hint')].filter(Boolean).join(' ')} />
            <p id={fid('hint')} className="mt-1 text-xs text-slate-500">
              Empty lines are left out. {MARKS_HINT}
            </p>
          </div>
        </div>
      );
    case 'callout':
      return (
        <>
          <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <div>
              <label htmlFor={fid('tone')} className="label">
                Kind
              </label>
              <Select
                id={fid('tone')}
                value={b.tone}
                onChange={(v) => set({ ...b, tone: v as CalloutTone })}
                options={[
                  { value: 'info', label: 'Note' },
                  { value: 'warning', label: 'Warning' },
                  { value: 'danger', label: 'Danger' },
                ]}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor={fid('title')} className="label">
                Title (optional)
              </label>
              <input id={fid('title')} className="input" value={b.title ?? ''} maxLength={200} onChange={(e) => set({ ...b, title: e.target.value })} />
            </div>
          </div>
          <div>
            <label htmlFor={fid('text')} className="label">
              Text
            </label>
            <TextArea id={fid('text')} minRows={2} maxRows={20} value={b.text} onChange={(e) => set({ ...b, text: e.target.value })} aria-describedby={describedBy} />
          </div>
        </>
      );
    case 'code':
      return (
        <>
          <div className="max-w-xs">
            <label htmlFor={fid('language')} className="label">
              Language or file (optional)
            </label>
            <input id={fid('language')} className="input font-mono" value={b.language ?? ''} maxLength={40} placeholder="PowerShell, json…" onChange={(e) => set({ ...b, language: e.target.value })} />
          </div>
          <div>
            <label htmlFor={fid('text')} className="label">
              Code, shown exactly as typed
            </label>
            <TextArea id={fid('text')} mono spellCheck={false} minRows={3} maxRows={30} value={b.text} onChange={(e) => set({ ...b, text: e.target.value })} aria-describedby={describedBy} />
          </div>
        </>
      );
    case 'table':
      return <TableFields block={b} set={set} fid={fid} />;
    case 'image':
      return <ImageFields block={b} set={set} fid={fid} describedBy={describedBy} />;
    case 'divider':
      return <p className="text-sm text-slate-600">A line between parts of the post. Nothing to fill in.</p>;
  }
}

/** A table's cells as a grid of fields: add or remove a column (up to 8) or a row (up to 50). */
function TableFields({ block: b, set, fid }: { block: Extract<EditorBlock, { type: 'table' }>; set: (b: EditorBlock) => void; fid: (part: string) => string }) {
  const cols = b.header.length;
  // Stable keys for rows and columns (editorModel keeps them with the block); a block from before them gets them on its first change
  const keys = b.keys && b.keys.rows.length === b.rows.length && b.keys.cols.length === cols ? b.keys : { rows: b.rows.map((_, i) => `r${i}`), cols: b.header.map((_, i) => `c${i}`) };
  const setHeader = (c: number, v: string) => set({ ...b, header: b.header.map((h, i) => (i === c ? v : h)) });
  const setCell = (r: number, c: number, v: string) => set({ ...b, rows: b.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });
  const addColumn = () => cols < GUIDE_LIMITS.tableColumns && set({ ...b, header: [...b.header, ''], rows: b.rows.map((r) => [...r, '']), keys: { ...keys, cols: [...keys.cols, newBlockId()] } });
  const removeColumn = (c: number) => cols > 1 && set({ ...b, header: b.header.filter((_, i) => i !== c), rows: b.rows.map((r) => r.filter((_, i) => i !== c)), keys: { ...keys, cols: keys.cols.filter((_, i) => i !== c) } });
  const addRow = () => b.rows.length < GUIDE_LIMITS.tableRows && set({ ...b, rows: [...b.rows, Array.from({ length: cols }, () => '')], keys: { ...keys, rows: [...keys.rows, newBlockId()] } });
  const removeRow = (r: number) => set({ ...b, rows: b.rows.filter((_, i) => i !== r), keys: { ...keys, rows: keys.rows.filter((_, i) => i !== r) } });
  return (
    <div className="space-y-2">
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full border-separate border-spacing-1" style={{ minWidth: `${cols * 9 + 3}rem` }}>
          <thead>
            <tr>
              {b.header.map((h, c) => (
                <th key={keys.cols[c]} scope="col" className="text-left align-bottom font-normal">
                  <div className="flex items-center gap-1">
                    <input className="input font-semibold" aria-label={`Column ${c + 1} heading`} id={fid(`h${c}`)} value={h} maxLength={120} onChange={(e) => setHeader(c, e.target.value)} />
                    {cols > 1 && (
                      <IconButton label={`Remove column ${c + 1}`} danger onClick={() => removeColumn(c)}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </IconButton>
                    )}
                  </div>
                </th>
              ))}
              <th aria-hidden="true" className="w-10" />
            </tr>
          </thead>
          <tbody>
            {b.rows.map((row, r) => (
              <tr key={keys.rows[r]}>
                {b.header.map((_, c) => (
                  <td key={keys.cols[c]}>
                    <input className="input" aria-label={`Row ${r + 1}, ${b.header[c] || `column ${c + 1}`}`} value={row[c] ?? ''} maxLength={500} onChange={(e) => setCell(r, c, e.target.value)} />
                  </td>
                ))}
                <td>
                  <IconButton label={`Remove row ${r + 1}`} danger onClick={() => removeRow(r)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={addRow} disabled={b.rows.length >= GUIDE_LIMITS.tableRows}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Row
        </Button>
        <Button size="sm" variant="secondary" onClick={addColumn} disabled={cols >= GUIDE_LIMITS.tableColumns}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Column
        </Button>
        <span className="self-center text-xs text-slate-500">
          {b.rows.length} of {GUIDE_LIMITS.tableRows} rows · {cols} of {GUIDE_LIMITS.tableColumns} columns
        </span>
      </div>
    </div>
  );
}

/** Files pasted or dropped on the body that became a new picture block, waiting for that block to upload them. */
const pending = new Map<string, File>();
/** A new picture block for `file` (a screenshot pasted in the body): the block uploads it as it appears. */
export function addImageBlock(dispatch: Dispatch<SectionAction>, file: File, at?: number) {
  const id = newBlockId();
  pending.set(id, file);
  dispatch({ type: 'add', blockType: 'image', id, at });
  return id;
}
/** The first picture in a paste or a drop, if any. */
export function imageFileOf(items: DataTransfer | null): File | null {
  if (!items) return null;
  for (const f of Array.from(items.files ?? [])) if (f.type.startsWith('image/')) return f;
  for (const it of Array.from(items.items ?? [])) if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
  return null;
}

/**
 * A picture block: choose a file, drop one on it, or paste a screenshot (Ctrl+V) while it has the focus. The upload shows its
 * progress; once done, the alt text field takes the focus, because a picture without words is refused (screen readers read
 * them, and they show when the picture cannot load).
 */
function ImageFields({ block: b, set, fid, describedBy }: { block: Extract<EditorBlock, { type: 'image' }>; set: (b: EditorBlock) => void; fid: (part: string) => string; describedBy?: string }) {
  const company = useSession((s) => s.activeCompany);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const alt = useRef<HTMLInputElement>(null);
  // The latest block and setter for the upload's answer (an upload outlives the render it started in)
  const latest = useRef({ b, set });
  latest.current = { b, set };
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const send = async (file: File) => {
    const why = imageFileProblem(file);
    if (why) {
      setProblem(why);
      return;
    }
    // Too small to read (a 1 x 1 or an icon shows as a dot): said before anything is sent
    const size = await imageDimensions(file);
    const small = size ? imageSizeProblem(size.width, size.height) : null;
    if (small) {
      setProblem(small);
      return;
    }
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setProblem(null);
    setProgress(0);
    uploadImage(file, company, (p) => setProgress(p), ctl.signal)
      .then((r) => {
        rememberLocalImage(r.id, file);
        const { b: now, set: put } = latest.current;
        put({ ...now, imageId: r.id, width: r.width, height: r.height });
        setProgress(null);
        setTimeout(() => alt.current?.focus(), 0);
      })
      .catch((e: Error) => {
        if (ctl.signal.aborted) return;
        setProgress(null);
        setProblem(guideRefusal(e) ?? e.message);
      });
  };
  // A screenshot pasted on the body made this block: upload it now
  useEffect(() => {
    const file = pending.get(b.id);
    if (!file) return;
    pending.delete(b.id);
    void send(file);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the file the block was made with
  }, [b.id]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = imageFileOf(e.dataTransfer);
    if (file) void send(file);
  };
  const onPaste = (e: ClipboardEvent) => {
    const file = imageFileOf(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    void send(file);
  };
  const altMissing = !!b.imageId && b.alt.trim().length < ALT_LIMITS.min;
  return (
    <div className="space-y-3" onPaste={onPaste}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cx('flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-3 text-sm', over ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-slate-50')}
      >
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => e.target.files?.[0] && void send(e.target.files[0])} />
        <Button size="sm" variant="secondary" data-first onClick={() => input.current?.click()} busy={progress !== null} busyLabel="Uploading…">
          <ImagePlus className="h-4 w-4" aria-hidden="true" /> {b.imageId ? 'Replace the picture' : 'Choose a picture'}
        </Button>
        <span className="text-slate-600">or drop it here, or paste a screenshot (Ctrl+V). PNG, JPEG or WebP, up to 5 MB.</span>
        {b.imageId && b.width && b.height && <span className="text-xs text-slate-500">{b.width} × {b.height} px</span>}
      </div>
      {/* The picture itself, small, drawn as readers will see it (the same image block): what was uploaded is seen at once */}
      {b.imageId && (
        <div className="max-w-xs">
          <ArticleBody blocks={[{ type: 'image', imageId: b.imageId, alt: b.alt.trim() || 'The uploaded picture', width: b.width ?? undefined, height: b.height ?? undefined }]} anchorPrefix={`thumb-${b.id}-`} />
        </div>
      )}
      {progress !== null && (
        <div className="space-y-1" role="status" aria-live="polite">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-brand-500 transition-[width] duration-fast" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <p className="text-xs text-slate-600">Uploading: {Math.round(progress * 100)}%</p>
        </div>
      )}
      {problem && (
        <p className="text-xs text-rose-700" role="alert">
          {problem}
        </p>
      )}
      {/* Short labels on one line, so the two boxes line up; what alt text is goes under its box */}
      <div className="grid gap-3 sm:grid-cols-2 sm:items-start">
        <div className="min-w-0">
          <label htmlFor={fid('alt')} className="label">
            What it shows (required)
          </label>
          <input
            ref={alt}
            id={fid('alt')}
            className="input"
            value={b.alt}
            maxLength={ALT_LIMITS.max}
            required
            aria-invalid={altMissing || undefined}
            aria-describedby={describedBy}
            placeholder="External apps screen with the New app button"
            onChange={(e) => set({ ...b, alt: e.target.value })}
          />
          <p className="mt-1 text-xs text-slate-500">Read aloud to people who cannot see it, and shown if it fails to load.</p>
        </div>
        <div className="min-w-0">
          <label htmlFor={fid('caption')} className="label">
            Caption (optional)
          </label>
          <input id={fid('caption')} className="input" value={b.caption ?? ''} maxLength={200} onChange={(e) => set({ ...b, caption: e.target.value })} />
        </div>
      </div>
    </div>
  );
}
