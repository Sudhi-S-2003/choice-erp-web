// The reader page's own pieces (contract sections 10 and 11 D, C): the thin reading progress bar, the page title in the browser
// tab, "Was this guide helpful?", a series' previous and next links, and the related guides.
import { ArrowLeft, ArrowRight, Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FEEDBACK_NOTE_MAX, guideRefusal, type ApiGuide, type ApiGuideRow } from '../../api/blogs';
import { Button, cx } from '../../components/ui';
import { TextArea } from '../../components/TextArea';
import { useGuideActions, useGuideList } from '../../hooks/useGuides';
import { guidePath } from './guideParts';

/** How far through the article the reader is, 0 to 1: its top at the top of the window is 0, its end at the bottom is 1. */
export function readingProgress(top: number, height: number, viewport: number): number {
  const span = height - viewport;
  if (span <= 0) return top <= 0 ? 1 : 0;
  return Math.min(1, Math.max(0, -top / span));
}

/**
 * A thin bar under the top bar that fills as the guide is read. It follows the scroll by writing its own width (one frame at a
 * time), so scrolling re-renders nothing.
 */
export function ReadingProgress({ target }: { target: React.RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const el = target.current;
      if (!el || !bar.current) return;
      const r = el.getBoundingClientRect();
      bar.current.style.transform = `scaleX(${readingProgress(r.top, r.height, window.innerHeight)})`;
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    return () => {
      window.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [target]);
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 top-[var(--app-top,56px)] z-20 h-0.5 bg-transparent" aria-hidden="true">
      <div ref={bar} className="h-full origin-left scale-x-0 bg-brand-500" />
    </div>
  );
}

/** The browser tab says the guide's title while it is open, and what it said before after. */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = `${title} · Blog · Choice ERP`;
    return () => {
      document.title = before;
    };
  }, [title]);
}

type Answer = { helpful: boolean; note: string; noteSent: boolean } | null;

/** "Was this guide helpful?" for a signed-in reader: two buttons, then an optional note, then thanks; their answer shows again. */
export function HelpfulQuestion({ guide }: { guide: Pick<ApiGuide, 'slug' | 'myFeedback'> }) {
  const actions = useGuideActions();
  const [answer, setAnswer] = useState<Answer>(() => (guide.myFeedback ? { helpful: guide.myFeedback.helpful, note: guide.myFeedback.note ?? '', noteSent: !!guide.myFeedback.note } : null));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const send = async (next: { helpful: boolean; note: string }, noteSent: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await actions.feedback(guide.slug, { helpful: next.helpful, ...(next.note.trim() ? { note: next.note.trim().slice(0, FEEDBACK_NOTE_MAX) } : {}) });
      setAnswer({ ...next, noteSent });
      setEditing(false);
    } catch (e) {
      setProblem(guideRefusal(e) ?? (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const choose = (helpful: boolean) => void send({ helpful, note: answer?.note ?? '' }, false);
  return (
    <section className="no-print max-w-[70ch] rounded-2xl bg-slate-50 p-5 ring-1 ring-inset ring-slate-200" aria-labelledby="helpful-q">
      <h2 id="helpful-q" className="font-display text-title-sm font-semibold text-slate-900">
        Was this post helpful?
      </h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {([true, false] as const).map((h) => (
          <Button key={String(h)} variant={answer?.helpful === h ? 'primary' : 'secondary'} size="sm" aria-pressed={answer?.helpful === h} disabled={busy} onClick={() => choose(h)}>
            {h ? <ThumbsUp className="h-4 w-4" aria-hidden="true" /> : <ThumbsDown className="h-4 w-4" aria-hidden="true" />} {h ? 'Yes' : 'No'}
          </Button>
        ))}
      </div>
      {answer && (!answer.noteSent || editing) && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send({ helpful: answer.helpful, note: answer.note }, true);
          }}
        >
          <label htmlFor="helpful-note" className="label">
            {answer.helpful ? 'Anything to add? (optional)' : 'What was missing? (optional)'}
          </label>
          <TextArea id="helpful-note" minRows={3} maxRows={8} maxLength={FEEDBACK_NOTE_MAX} value={answer.note} onChange={(e) => setAnswer({ ...answer, note: e.target.value })} />
          <Button type="submit" size="sm" busy={busy} busyLabel="Sending…">
            Send
          </Button>
        </form>
      )}
      <p className="mt-2 text-sm text-slate-600" aria-live="polite">
        {answer?.noteSent && !editing ? (
          <>
            <Check className="mr-1 inline h-4 w-4 text-emerald-600" aria-hidden="true" />
            Thanks. You said this post was {answer.helpful ? 'helpful' : 'not helpful'}.{' '}
            <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setEditing(true)}>
              Change your note
            </button>
          </>
        ) : answer ? (
          `Thanks: you said ${answer.helpful ? 'yes' : 'no'}. The supervisor reads these.`
        ) : null}
      </p>
      {problem && (
        <p className="mt-2 text-sm text-rose-700" role="alert">
          Not sent: {problem}
        </p>
      )}
    </section>
  );
}

const NEIGHBOUR = 'group flex min-h-[64px] flex-1 flex-col justify-center rounded-2xl p-4 ring-1 ring-slate-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

/** A series: the guides before and after this one. */
export function SeriesLinks({ previous, next }: { previous?: { slug: string; title: string } | null; next?: { slug: string; title: string } | null }) {
  if (!previous && !next) return null;
  return (
    <nav aria-label="This series" className="no-print flex max-w-[70ch] flex-col gap-3 sm:flex-row">
      {previous && (
        <Link to={guidePath(previous.slug)} className={NEIGHBOUR} rel="prev">
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Previous
          </span>
          <span className="break-words font-medium text-slate-900 group-hover:text-brand-800">{previous.title}</span>
        </Link>
      )}
      {next && (
        <Link to={guidePath(next.slug)} className={cx(NEIGHBOUR, 'sm:items-end sm:text-right')} rel="next">
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            Next <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="break-words font-medium text-slate-900 group-hover:text-brand-800">{next.title}</span>
        </Link>
      )}
    </nav>
  );
}

/** Up to 3 of the newest other posts on the same subject (its first tag) or else of its category, from the list route (4 rows, this one left out). */
export function relatedOf(rows: readonly ApiGuideRow[], slug: string): ApiGuideRow[] {
  return rows.filter((r) => r.slug !== slug).slice(0, 3);
}

export function RelatedGuides({ kind, tag, slug }: { kind: string | null; tag: string | null; slug: string }) {
  const filters = useMemo(() => (tag ? { tags: [tag] } : kind ? { kind } : {}), [kind, tag]);
  const { data } = useGuideList(filters, 4);
  const related = useMemo(() => relatedOf(data?.pages[0]?.items ?? [], slug), [data, slug]);
  if (!related.length) return null;
  return (
    <section className="no-print max-w-[70ch]" aria-labelledby="related-guides">
      <h2 id="related-guides" className="font-display text-title-sm font-semibold text-slate-900">
        Related posts
      </h2>
      <ul className="mt-2 space-y-1">
        {related.map((r) => (
          <li key={r.slug}>
            <Link to={guidePath(r.slug)} className="inline-flex min-h-[36px] items-center font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
              {r.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
