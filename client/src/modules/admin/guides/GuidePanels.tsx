// The editor's two lists under the form (web 0.1.0, contract sections 10 and 11): the published versions (each can be loaded
// into the draft, nothing overwritten until it is saved and published) and what readers said ("Was this guide helpful?"),
// both read part by part with "Load more", opened on demand so the editor asks for neither until wanted. Past 60 rows only
// the rows on screen are drawn (components/VirtualList.tsx, the page's own scroll), so a guide with thousands of answers stays light.
// Renders: a row is memoized on its row object; a filter change reads anew under its own key.
import { History, Link2, MessageSquareText, RotateCcw, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { VISIBILITY_LABEL, type ApiFeedback, type ApiLinkedFromRow, type ApiRevision, type ApiSection, type GuideVisibility } from '../../../api/blogs';
import { ArticleBody } from '../../../components/ArticleBody';
import { LoadMore } from '../../../components/LoadMore';
import { blockSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, Disclosure, Modal, Segmented } from '../../../components/ui';
import { useGuideFeedbackList, useGuideRevisionList, useLinkedFrom, useRevisionSections } from '../../../hooks/useGuides';
import { guidePath } from '../../help/guideParts';
import { sameMeasure, useRows } from '../../../hooks/useInfiniteKeyset';
import { countOf } from '../../../lib/format';
import { formatInstant } from '../../../lib/time';

const versionKey = (r: ApiRevision) => String(r.version);
const VERSION_NOUN = ['version', 'versions'] as const;

/** The published versions, newest first; "Load into the draft" on each. */
export function RevisionsPanel({ id, onRestore, restoring }: { id: string; onRestore: (version: number) => void; restoring: number | null }) {
  const [open, setOpen] = useState(false);
  const list = useGuideRevisionList(id, 20, open);
  const rows = useRows(list.data, versionKey);
  const box = useRef<HTMLDivElement>(null);
  return (
    <section className="card p-5">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        summary={
          <span className="inline-flex items-center gap-2 text-title-sm font-semibold text-slate-900">
            <History className="h-4 w-4" aria-hidden="true" /> Published versions
          </span>
        }
      >
        <div className="mt-3">
          {list.error && !list.data ? (
            <LoadFailed error={list.error} onRetry={list.refetch} what="the published versions" />
          ) : !list.data ? (
            <p className="text-sm text-slate-500">Loading the versions…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-slate-600">Not published yet.</p>
          ) : (
            <>
              <div ref={box} role="list" className="divide-y divide-slate-100">
                <VirtualList rows={rows} scrollRef={box} estimate={52} getKey={versionKey} spacer={blockSpacer}>
                  {(r, measure) => <RevisionRow key={r.version} row={r} onRestore={onRestore} busy={restoring === r.version} measure={measure} />}
                </VirtualList>
              </div>
              <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={VERSION_NOUN} />
            </>
          )}
        </div>
      </Disclosure>
    </section>
  );
}

interface RevisionRowProps {
  row: ApiRevision;
  onRestore: (version: number) => void;
  busy: boolean;
  measure?: RowMeasure;
}

const RevisionRow = memo(function RevisionRow({ row: r, onRestore, busy, measure = {} }: RevisionRowProps) {
  return (
    <div {...measure} role="listitem" className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <span className="font-mono text-xs font-semibold text-slate-700">Version {r.version}</span>
      <span className="min-w-0 flex-1 break-words text-slate-900">{r.title}</span>
      <span className="text-xs text-slate-600">
        {formatInstant(r.publishedAt)}
        {r.publishedByName ? ` by ${r.publishedByName}` : ''}
        {r.visibility ? ` · ${VISIBILITY_LABEL[r.visibility as GuideVisibility] ?? r.visibility}` : ''}
      </span>
      <Button size="sm" variant="ghost" offline="pause" busy={busy} busyLabel="Loading…" onClick={() => onRestore(r.version)}>
        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Load into the draft
      </Button>
    </div>
  );
}, (a, b) => a.row === b.row && a.onRestore === b.onRestore && a.busy === b.busy && sameMeasure(a.measure, b.measure));

type HelpfulFilter = 'all' | 'yes' | 'no';
const feedbackKey = (f: ApiFeedback) => `${f.userId ?? f.name ?? ''}:${f.updatedAt}`;
const FEEDBACK_NOUN = ['answer', 'answers'] as const;

/** What readers said, newest first, with the counts kept on the guide. */
export function FeedbackPanel({ id, helpful, notHelpful }: { id: string; helpful: number; notHelpful: number }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<HelpfulFilter>('all');
  const list = useGuideFeedbackList(id, filter === 'all' ? undefined : filter === 'yes', open);
  const rows = useRows(list.data, feedbackKey);
  const box = useRef<HTMLDivElement>(null);
  return (
    <section className="card p-5">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        summary={
          <span className="inline-flex flex-wrap items-center gap-2 text-title-sm font-semibold text-slate-900">
            <MessageSquareText className="h-4 w-4" aria-hidden="true" /> What readers said
            <Badge tone="emerald">
              <ThumbsUp className="h-3 w-3" aria-hidden="true" /> {countOf(helpful, 'helpful', 'helpful')}
            </Badge>
            <Badge tone="rose">
              <ThumbsDown className="h-3 w-3" aria-hidden="true" /> {countOf(notHelpful, 'not helpful', 'not helpful')}
            </Badge>
          </span>
        }
      >
        <div className="mt-3 space-y-3">
          <Segmented
            ariaLabel="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Every answer' },
              { value: 'yes', label: 'Helpful' },
              { value: 'no', label: 'Not helpful' },
            ]}
          />
          {list.error && !list.data ? (
            <LoadFailed error={list.error} onRetry={list.refetch} what="the readers' answers" />
          ) : !list.data ? (
            <p className="text-sm text-slate-500">Loading the answers…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-slate-600">No answer yet{filter === 'all' ? '' : ' of this kind'}.</p>
          ) : (
            <>
              <div ref={box} role="list" className="divide-y divide-slate-100">
                <VirtualList rows={rows} scrollRef={box} estimate={64} getKey={feedbackKey} spacer={blockSpacer}>
                  {(f, measure) => <FeedbackRow key={feedbackKey(f)} row={f} measure={measure} />}
                </VirtualList>
              </div>
              <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={FEEDBACK_NOUN} />
            </>
          )}
        </div>
      </Disclosure>
    </section>
  );
}

const FeedbackRow = memo(function FeedbackRow({ row: f, measure = {} }: { row: ApiFeedback; measure?: RowMeasure }) {
  return (
    <div {...measure} role="listitem" className="space-y-0.5 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={f.helpful ? 'emerald' : 'rose'}>{f.helpful ? 'Helpful' : 'Not helpful'}</Badge>
        <span className="font-medium text-slate-900">{f.fullName || f.name || 'A reader'}</span>
        <span className="text-xs text-slate-500">
          {formatInstant(f.updatedAt)}
          {f.articleVersion ? ` · on version ${f.articleVersion}` : ''}
        </span>
      </div>
      {f.note && <p className="break-words text-slate-700">{f.note}</p>}
    </div>
  );
}, (a, b) => a.row === b.row && sameMeasure(a.measure, b.measure));

// ---------------------------------------------------------------- 0.2.0 part 5-20b: the 5-8e manager screens

const sectionKey = (s: ApiSection) => s.id;
const SECTION_NOUN = ['section', 'sections'] as const;

/**
 * One published version's words, read part by part before it is loaded into the draft (GET .../revisions/:version/sections):
 * what replaces the draft is seen first. "Load into the draft" does the restore; Cancel leaves the draft as it is.
 */
export function RevisionPreviewDialog({ id, version, busy, onLoad, onClose }: { id: string; version: number | null; busy: boolean; onLoad: (version: number) => void; onClose: () => void }) {
  const list = useRevisionSections(id, version);
  const rows = useRows(list.data, sectionKey);
  return (
    <Modal
      open={version !== null}
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      title={`Version ${version ?? ''}: load it into the draft?`}
      subtitle="Its sections replace the draft's sections (unsaved changes in the open section are lost). Nothing changes for readers until you publish."
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant="warning" offline="pause" busy={busy} busyLabel="Loading…" onClick={() => version !== null && onLoad(version)}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Load into the draft
          </Button>
        </>
      }
    >
      {list.error && !list.data ? (
        <LoadFailed error={list.error} onRetry={list.refetch} what="this version's sections" />
      ) : !list.data ? (
        <p className="text-sm text-slate-500">Loading the version's sections…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-600">This version has no sections.</p>
      ) : (
        <div className="space-y-6">
          <ol className="space-y-6" aria-label={`The sections of version ${version ?? ''}`}>
            {rows.map((s) => (
              <li key={s.id}>
                <h3 className="text-title-sm font-semibold text-slate-900">{s.title}</h3>
                <ArticleBody blocks={s.blocks} anchorPrefix={`rv-${version ?? 0}-${s.id}-`} className="mt-2" />
              </li>
            ))}
          </ol>
          <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={SECTION_NOUN} />
        </div>
      )}
    </Modal>
  );
}

/**
 * The addresses a published post had before, newest first: each still opens it. Remove takes one off (asked first), so it no
 * longer opens the post and may be used by another. The write refreshes the `guides` scope (hooks/useGuides.ts).
 */
export function OldAddressesPanel({ id, oldSlugs, onRemove, removing }: { id: string; oldSlugs: readonly string[]; onRemove: (slug: string) => void; removing: string | null }) {
  if (oldSlugs.length === 0) return null;
  return (
    <section className="card p-5" aria-labelledby={`old-addresses-${id}`}>
      <h2 id={`old-addresses-${id}`} className="inline-flex items-center gap-2 text-title-sm font-semibold text-slate-900">
        <Link2 className="h-4 w-4" aria-hidden="true" /> Old addresses
      </h2>
      <p className="mt-1 text-xs text-slate-600">Links to these still open this post. Remove one only when nothing should point at it any more.</p>
      <ul className="mt-3 divide-y divide-slate-100">
        {oldSlugs.map((slug) => (
          <li key={slug} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-all font-mono text-xs text-slate-800">{guidePath(slug)}</span>
            <Button size="sm" variant="ghost" offline="pause" busy={removing === slug} busyLabel="Removing…" disabled={removing !== null && removing !== slug} onClick={() => onRemove(slug)} aria-label={`Remove the old address ${slug}`}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The question before an old address is removed (also read by the tests). */
export const removeOldSlugQuestion = (slug: string) => ({
  what: 'old address',
  name: guidePath(slug),
  referenced: false,
  verb: 'Remove' as const,
  effect: 'Links to it will no longer open this post, and another post may take the address. The post and its address now are not changed.',
});

const linkedKey = (r: ApiLinkedFromRow) => r.id;

/**
 * The published posts linking to this one, in a line that fits a dialog's subtitle (inline only): shown before a post is taken
 * down or a draft deleted, so the writer knows which links will open "no such post". 10 at a time, "show more" for the rest.
 */
export function LinkedFromNote({ id }: { id: string }) {
  const list = useLinkedFrom(id);
  const rows = useRows(list.data, linkedKey);
  if (list.error && !list.data) return <span className="block pt-2 text-xs text-slate-600">The posts linking to it could not be read.</span>;
  if (!list.data) return <span className="block pt-2 text-xs text-slate-500">Checking the posts that link to it…</span>;
  if (rows.length === 0) return <span className="block pt-2 text-xs text-slate-600">No published post links to it.</span>;
  return (
    <span className="block pt-2 text-xs text-slate-700">
      <span className="font-semibold">Linked from: </span>
      {rows.map((r, i) => (
        <span key={r.id}>
          {i > 0 ? ', ' : ''}
          <a href={guidePath(r.slug)} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
            {r.title}
          </a>
        </span>
      ))}
      {list.hasNextPage && (
        <>
          {' '}
          <button type="button" className="font-medium text-brand-700 hover:underline disabled:opacity-60" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? 'loading…' : 'show more'}
          </button>
        </>
      )}
      . Those links will open "no such post".
    </span>
  );
}
