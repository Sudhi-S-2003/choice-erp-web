// The editor's two lists under the form (web 0.1.0, contract sections 10 and 11): the published versions (each can be loaded
// into the draft, nothing overwritten until it is saved and published) and what readers said ("Was this guide helpful?"),
// both read part by part with "Load more", opened on demand so the editor asks for neither until wanted. Past 60 rows only
// the rows on screen are drawn (components/VirtualList.tsx, the page's own scroll), so a guide with thousands of answers stays light.
// Renders: a row is memoized on its row object; a filter change reads anew under its own key.
import { History, MessageSquareText, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { VISIBILITY_LABEL, type ApiFeedback, type ApiRevision, type GuideVisibility } from '../../../api/blogs';
import { LoadMore } from '../../../components/LoadMore';
import { blockSpacer, VirtualList, type RowMeasure } from '../../../components/VirtualList';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, Disclosure, Segmented } from '../../../components/ui';
import { useGuideFeedbackList, useGuideRevisionList } from '../../../hooks/useGuides';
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
