// The draft's sections in the editor (contract section 14): the outline on the left, 100 a page by the service's cursor
// (virtualised when long), the guide's size against its caps (500 sections, 2,000,000 characters), and for each section open,
// move (drag it, or Alt+Up and Alt+Down on its row, or the arrows) and remove (from the draft only: published versions keep
// theirs). Also "Import" (a long pasted document split at its h2 headings, sent 50 sections a request with a progress line) and
// the whole-post preview (every draft section in turn, in the reader's renderer), opened from the page header since 13 Dec 2026.
import { ArrowDown, ArrowUp, FileInput, GripVertical, Plus, Trash2 } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { BOOK_LIMITS, guideRefusal, type ApiDraftOutline, type ApiSectionPage } from '../../../api/blogs';
import { ArticleBody } from '../../../components/ArticleBody';
import { LoadMore } from '../../../components/LoadMore';
import { ErrorRef, LoadFailed } from '../../../components/messages';
import { Badge, Button, Dialog, ErrorBox, Notice, cx } from '../../../components/ui';
import { KindBadge } from '../../help/guideParts';
import { confirmDelete } from '../../../store/confirm';
import { TextArea } from '../../../components/TextArea';
import { blockSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { importInBatches, keepLoading, splitDocument } from '../../../domain/guideSections';
import { useDraftOutline, useGuideActions } from '../../../hooks/useGuides';
import { useRows } from '../../../hooks/useInfiniteKeyset';
import { countOf } from '../../../lib/format';
import { toast } from '../../../store/toast';

const outlineId = (s: ApiDraftOutline) => s.id;
/** A row's move and remove buttons: 28 px under a mouse, 44 px under a finger. */
const ROW_BUTTON = 'inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-100 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11';
const NOUN = ['section', 'sections'] as const;

/** Where a section dropped on row `targetIndex` goes: after the row before it (null: first). */
export function afterForDrop(rows: readonly { id: string }[], dragged: string, targetIndex: number): string | null | undefined {
  const from = rows.findIndex((r) => r.id === dragged);
  if (from < 0 || from === targetIndex) return undefined;
  const without = rows.filter((r) => r.id !== dragged);
  const at = from < targetIndex ? targetIndex - 1 : targetIndex;
  return at <= 0 ? null : without[at - 1].id;
}

/** Where a section moved one place up or down goes: after which section (null: first); undefined at either end. */
export function afterForStep(rows: readonly { id: string }[], id: string, delta: -1 | 1): string | null | undefined {
  const i = rows.findIndex((r) => r.id === id);
  const to = i + delta;
  if (i < 0 || to < 0 || to >= rows.length) return undefined;
  const without = rows.filter((r) => r.id !== id);
  return to === 0 ? null : without[to - 1].id;
}

export interface SectionOutlineProps {
  guideId: string;
  openId: string | null;
  onOpen: (id: string | 'new', afterSectionId?: string | null) => void;
  /** The guide's totals from the service (its size against the caps). */
  totalLength: number | null | undefined;
  sectionCount: number | null | undefined;
  /** The open section has changes not saved yet (a dot on its row). */
  openDirty?: boolean;
  /** The list's own scroll box height (the side panel keeps it shorter, so the settings under it stay in reach). */
  boxClassName?: string;
}

export function SectionOutline({ guideId, openId, onOpen, totalLength, sectionCount, openDirty = false, boxClassName = 'max-h-[calc(100dvh-16rem)]' }: SectionOutlineProps) {
  const actions = useGuideActions();
  const list = useDraftOutline(guideId);
  const rows = useRows(list.data, outlineId);
  const box = useRef<HTMLDivElement>(null);
  const dragged = useRef<string | null>(null);
  const [importing, setImporting] = useState(false);
  const count = sectionCount ?? rows.length;
  const chars = totalLength ?? rows.reduce((n, r) => n + (r.textLength ?? 0), 0);
  const full = count >= BOOK_LIMITS.sections;

  const move = useCallback(
    async (id: string, after: string | null | undefined) => {
      if (after === undefined) return;
      try {
        await actions.moveSection(guideId, id, after);
      } catch (e) {
        toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not moved' });
      }
    },
    [actions, guideId],
  );
  const step = useCallback((id: string, delta: -1 | 1) => void move(id, afterForStep(rows, id, delta)), [move, rows]);
  const drop = useCallback((targetIndex: number) => {
    const id = dragged.current;
    dragged.current = null;
    if (id) void move(id, afterForDrop(rows, id, targetIndex));
  }, [move, rows]);
  const remove = useCallback(
    async (s: ApiDraftOutline) => {
      // D2-50: taken off the draft only (the published post and earlier versions keep it), so Remove, not Delete
      const ok = await confirmDelete({ what: 'section', name: s.title, referenced: false, verb: 'Remove', effect: 'It goes from the draft. The published post keeps it until the next publish, and earlier versions keep it.' });
      if (!ok) return;
      try {
        await actions.removeSection(guideId, s.id);
        toast.info(`${s.title} removed from the draft.`);
      } catch (e) {
        toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Not removed' });
      }
    },
    [actions, guideId],
  );

  return (
    // Blog redesign (13 Dec 2026): "Preview" of the whole post moved to the page header, beside Save draft and Publish
    <nav aria-label="Sections" className="card space-y-3 p-4">
      <div>
        <div className="flex items-center gap-2">
          <h2 className="text-title-sm font-semibold text-slate-900">Sections</h2>
          {list.data && <Badge>{count.toLocaleString('en-IN')}</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          {count.toLocaleString('en-IN')} of {BOOK_LIMITS.sections} · {chars.toLocaleString('en-IN')} of {BOOK_LIMITS.guideChars.toLocaleString('en-IN')} characters
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" offline="pause" disabled={full} tooltip={full ? `A post has at most ${BOOK_LIMITS.sections} sections` : 'A new section after the open one'} onClick={() => onOpen('new', openId ?? rows[rows.length - 1]?.id ?? null)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add section
        </Button>
        <Button size="sm" variant="secondary" offline="pause" tooltip="Paste a long document: it is split into sections at its ## headings" onClick={() => setImporting(true)}>
          <FileInput className="h-3.5 w-3.5" aria-hidden="true" /> Import
        </Button>
      </div>
      {list.error && !list.data ? (
        <LoadFailed error={list.error} onRetry={list.refetch} what="the sections" />
      ) : !list.data ? (
        <div className="space-y-2" role="status" aria-label="Loading the sections…">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600">No sections yet. Add the first one, or import a document.</p>
      ) : (
        <div ref={box} className={cx('scroll-thin -mx-1 overflow-y-auto overscroll-contain px-1', boxClassName)}>
          <ol aria-label="Sections in order">
            <VirtualList rows={rows} scrollRef={box} estimate={44} getKey={outlineId} spacer={blockSpacer}>
              {(s, measure) => <OutlineRow key={s.id} row={s} index={rows.indexOf(s)} count={rows.length} open={s.id === openId} dirty={s.id === openId && openDirty} onOpen={onOpen} onStep={step} onRemove={remove} onDragStart={(id) => (dragged.current = id)} onDrop={drop} measure={measure} />}
            </VirtualList>
          </ol>
          <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} />
        </div>
      )}
      {importing && <ImportDialog guideId={guideId} room={BOOK_LIMITS.sections - count} onClose={() => setImporting(false)} />}
    </nav>
  );
}

interface RowProps {
  row: ApiDraftOutline;
  index: number;
  count: number;
  open: boolean;
  dirty: boolean;
  onOpen: (id: string) => void;
  onStep: (id: string, delta: -1 | 1) => void;
  onRemove: (s: ApiDraftOutline) => void;
  onDragStart: (id: string) => void;
  onDrop: (index: number) => void;
  measure?: RowMeasure;
}

const OutlineRow = memo(
  function OutlineRow({ row: s, index, count, open, dirty, onOpen, onStep, onRemove, onDragStart, onDrop, measure = {} }: RowProps) {
    const [over, setOver] = useState(false);
    return (
      <li
        {...measure}
        draggable
        onDragStart={(e: DragEvent) => {
          e.dataTransfer.effectAllowed = 'move';
          onDragStart(s.id);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          onDrop(index);
        }}
        className={cx('group flex items-center gap-1 rounded-lg border-t-2 py-0.5', over ? 'border-brand-500' : 'border-transparent')}
      >
        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300" aria-hidden="true" />
        <button
          type="button"
          onClick={() => onOpen(s.id)}
          onKeyDown={(e) => {
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
              e.preventDefault();
              onStep(s.id, e.key === 'ArrowUp' ? -1 : 1);
            }
          }}
          aria-current={open ? 'true' : undefined}
          aria-label={`Section ${index + 1} of ${count}: ${s.title}. Alt+Up or Alt+Down moves it`}
          className={cx(
            'flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:py-2.5',
            open ? 'bg-brand-50 font-semibold text-brand-800 ring-1 ring-inset ring-brand-200' : 'text-slate-700 hover:bg-slate-100',
          )}
        >
          <span className={cx('mt-px inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-md px-1 font-mono text-[11px]', open ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500')}>{index + 1}</span>
          <span className="min-w-0 flex-1 break-words">{s.title}</span>
          {dirty && (
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" title="Not saved">
              <span className="sr-only">, not saved</span>
            </span>
          )}
        </button>
        <span className="flex shrink-0 transition-opacity duration-fast sm:opacity-40 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 [@media(pointer:coarse)]:opacity-100">
          <button type="button" className={ROW_BUTTON} disabled={index === 0} onClick={() => onStep(s.id, -1)} aria-label={`Move ${s.title} up`}>
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button type="button" className={ROW_BUTTON} disabled={index === count - 1} onClick={() => onStep(s.id, 1)} aria-label={`Move ${s.title} down`}>
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button type="button" className={cx(ROW_BUTTON, 'text-rose-700 hover:bg-rose-50')} onClick={() => onRemove(s)} aria-label={`Remove ${s.title}`}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      </li>
    );
  },
  (a, b) => a.row === b.row && a.index === b.index && a.count === b.count && a.open === b.open && a.dirty === b.dirty && a.onOpen === b.onOpen && a.onStep === b.onStep && a.onRemove === b.onRemove && a.onDrop === b.onDrop && sameMeasure(a.measure, b.measure),
);

/** Whether two rows' measure props are the same (the object is new each render of a virtualised list). */
function sameMeasure(a: RowMeasure | undefined, b: RowMeasure | undefined) {
  return a?.ref === b?.ref && a?.['data-index'] === b?.['data-index'] && a?.['data-virtual-row'] === b?.['data-virtual-row'];
}

/** A long document pasted, split at its h2 headings into sections, sent 50 a request in turn with a progress line. */
function ImportDialog({ guideId, room, onClose }: { guideId: string; room: number; onClose: () => void }) {
  const actions = useGuideActions();
  const [text, setText] = useState('');
  const sections = useMemo(() => (text.trim() ? splitDocument(text) : []), [text]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const tooMany = sections.length > room;
  const run = async () => {
    if (!sections.length || tooMany) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setProblem(null);
    setProgress({ done: 0, total: sections.length });
    try {
      const done = await importInBatches(sections, (batch) => actions.importSections(guideId, batch), (d, t) => setProgress({ done: d, total: t }), ctl.signal);
      if (!ctl.signal.aborted) {
        toast.success(`${countOf(done, 'section')} imported into the draft.`);
        onClose();
      }
    } catch (e) {
      setProblem(guideRefusal(e) ?? (e as Error).message);
    }
  };
  const busy = progress !== null && progress.done < progress.total && !problem;
  return (
    <Dialog
      open
      size="lg"
      title="Import a long document"
      subtitle="Paste it here. A line starting ## starts a new section; ### is a sub-heading; blank lines part paragraphs; lines starting - or 1. are lists."
      dirty={!!text}
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {busy ? 'Stop' : 'Cancel'}
          </Button>
          <Button disabled={!sections.length || tooMany} busy={busy} busyLabel="Importing…" onClick={() => void run()}>
            Import {sections.length ? countOf(sections.length, 'section') : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label htmlFor="guide-import" className="sr-only">
          The document
        </label>
        <TextArea id="guide-import" mono minRows={10} maxRows={24} value={text} onChange={(e) => setText(e.target.value)} data-autofocus />
        <p className="text-sm text-slate-700">
          {sections.length ? `${countOf(sections.length, 'section')} found, sent ${BOOK_LIMITS.importBatch} at a time.` : 'Nothing to import yet.'}
          {tooMany && ` The post has room for ${room.toLocaleString('en-IN')} more.`}
        </p>
        {progress && (
          <div role="status" aria-live="polite" className="space-y-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
            </div>
            <p className="text-xs text-slate-600">
              {progress.done.toLocaleString('en-IN')} of {progress.total.toLocaleString('en-IN')} sections imported
            </p>
          </div>
        )}
        {problem && <ErrorBox>Stopped: {problem}</ErrorBox>}
      </div>
    </Dialog>
  );
}

export interface PreviewGuideProps {
  guideId: string;
  total: number;
  /** The post's title, summary and category as they stand in the editor (saved or not): the reader page's top. */
  title: string;
  summary: string;
  kind: string;
  /** Changes not saved yet are not in the sections drawn: said at the top. */
  unsaved: boolean;
  onClose: () => void;
}

/**
 * The whole draft as readers will see it once published: the page's top, then every section with its blocks, part by part in order
 * (GET .../sections?withBlocks=true, paged by size: section 16.7), in the reader's renderer; reading stops when the dialog closes.
 */
export function PreviewGuideDialog({ guideId, total, title, summary, kind, unsaved, onClose }: PreviewGuideProps) {
  const q = useInfiniteQuery({
    queryKey: ['guide-preview', guideId],
    queryFn: async ({ pageParam, signal }): Promise<ApiSectionPage> => (await import('../../../api/blogs')).listDraftSectionsWithBlocks(guideId, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor || undefined,
    staleTime: 30_000,
    gcTime: 0,
  });
  useEffect(() => {
    if (keepLoading({ hasNextPage: !!q.hasNextPage, isFetching: q.isFetching, failed: q.isFetchNextPageError, stopped: false })) void q.fetchNextPage();
  }, [q]);
  const sections = useMemo(() => (q.data?.pages ?? []).flatMap((p) => p.items), [q.data]);
  return (
    <Dialog open size="xl" title="Preview" subtitle={`${sections.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} sections drawn. Readers see the published version until you publish.`} onClose={onClose}>
      <div className="mx-auto max-w-[70ch]">
        {unsaved && <Notice tone="info">Changes not saved yet are not in the sections below. Save the draft to see them here.</Notice>}
        <header className="mb-8 mt-4 border-b border-slate-200 pb-6">
          <KindBadge kind={kind} />
          <h1 className="mt-3 break-words font-display text-headline-sm font-bold text-slate-900">{title.trim() || 'Untitled post'}</h1>
          {summary.trim() && <p className="mt-3 break-words text-base leading-7 text-slate-600">{summary.trim()}</p>}
        </header>
        {q.error && !q.data ? (
          <LoadFailed error={q.error} onRetry={() => void q.refetch()} what="the sections" />
        ) : !q.data ? (
          <div className="space-y-3" role="status" aria-label="Loading the sections…">
            <div className="h-7 w-2/3 animate-pulse rounded bg-slate-100" />
            <div className="h-4 animate-pulse rounded bg-slate-100" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100" />
          </div>
        ) : sections.length === 0 ? (
          <p className="text-sm text-slate-600">No sections saved yet: the post has nothing to read.</p>
        ) : (
          sections.map((s) => (
            <section key={s.id} className="mt-8 first:mt-0">
              <h2 className="font-display text-title-lg font-semibold text-slate-900">{s.title}</h2>
              <ArticleBody blocks={s.blocks} anchorPrefix={`pv-${s.id}-`} className="mt-4" />
            </section>
          ))
        )}
        {q.isFetchNextPageError && (
          <p className="mt-4 text-sm text-rose-700" role="alert">
            A section did not load.{' '}
            <button type="button" className="font-semibold underline" onClick={() => void q.fetchNextPage()}>
              Retry
            </button>
            <ErrorRef error={q.error} />
          </p>
        )}
      </div>
    </Dialog>
  );
}
