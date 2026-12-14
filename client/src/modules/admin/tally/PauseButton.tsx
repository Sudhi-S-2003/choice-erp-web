// Tally sync's Pause and Resume, one button for the Overview's queue and the active pairing's card on Connections (14 Dec 2026: it
// lived on the Overview only). Both ask why, kept in the audit (0.2.0 step 3-5). Resuming lets every waiting document go to Tally,
// so its reason is the last step of the final review (D2-50); pausing sends nothing and is undone by Resume. POST /tally/pause; the
// new state shows at once on both (hooks/useTallyActions.ts patchPaused).
import { Pause, Play } from 'lucide-react';
import type { TallyConsoleView } from '../../../api/tallyViews';
import { Button } from '../../../components/ui';
import { useAction } from '../../../hooks/useApi';
import { useTallyActions } from '../../../hooks/useTallyActions';
import type { FinalRequest } from '../../../store/confirm';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';

/** The queue's figures a pause or a resume names; with the queue's first page, Send next names its document. */
export type QueueFigures = Pick<TallyConsoleView, 'company' | 'lanes' | 'oldestAgeMs'> & Partial<Pick<TallyConsoleView, 'queue'>>;

/**
 * The document Send next would hand over: the first waiting one of the queue's first page, which the console lists as tally-sync
 * picks it (masters before vouchers, then the order made; console-actions sendNext). One marked by an earlier Send next goes
 * first instead; the toast after the send names the one given.
 */
export function nextInQueue(q: QueueFigures): TallyConsoleView['queue'][number] | null {
  return q.queue?.find((r) => r.state === 'QUEUED') ?? null;
}

/** How long ago, in the console's short words: 45 s, 12 min, 3 h. */
export const age = (ms: number | null) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
};

/** The review before the queue sends (D2-50): the next document alone, or everything waiting once resumed. */
export function tallyQueueReview(what: 'next' | 'resume', q: QueueFigures): FinalRequest {
  const waiting = q.lanes.MASTER + q.lanes.VOUCHER;
  // 14 Dec 2026 (live round trip): the review said "The next document in the Tally queue"; it names it when the queue shows it
  const head = what === 'next' ? nextInQueue(q) : null;
  return {
    title: what === 'next' ? 'Send the next document to Tally?' : 'Resume Tally sync?',
    document: what === 'next' ? (head ? `${head.kindLabel} ${head.docNo}` : 'The next document in the Tally queue') : `Every waiting document (${waiting.toLocaleString('en-IN')})`,
    party: head?.party ?? q.company,
    figures: [
      { label: 'Not yet in Tally', value: `${q.lanes.MASTER.toLocaleString('en-IN')} masters, ${q.lanes.VOUCHER.toLocaleString('en-IN')} vouchers` },
      { label: 'Oldest waiting', value: age(q.oldestAgeMs) },
    ],
    confirmLabel: what === 'next' ? 'Send next' : 'Resume',
  };
}

export function PauseButton({ paused, queue }: { paused: boolean; queue: QueueFigures }) {
  const tally = useTallyActions();
  const pause = useAction(({ paused: to, note }: { paused: boolean; note: string }) => tally.pause(to, note));
  const ask = async () => {
    const done = { onSuccess: (r: { paused: boolean }) => toast.success(r.paused ? 'Tally sync paused: nothing goes to Tally until you resume it.' : 'Tally sync resumed.') };
    if (paused) {
      const { title, confirmLabel, ...review } = tallyQueueReview('resume', queue);
      const note = await askNote({ title: title ?? 'Resume Tally sync?', confirmLabel, label: 'Why is it resumed?', placeholder: 'Month end done', review });
      if (note) pause.mutate({ paused: false, note }, done);
      return;
    }
    const note = await askNote({ title: 'Pause Tally sync?', message: `Nothing goes to Tally for ${queue.company} until you resume it. What is waiting stays in the queue; the other company carries on.`, label: 'Why is it paused?', placeholder: 'Month end in Tally', confirmLabel: 'Pause', tone: 'warning' });
    if (note) pause.mutate({ paused: true, note }, done);
  };
  return (
    <Button size="sm" variant="secondary" offline="pause" busy={pause.isPending} busyLabel={paused ? 'Resuming…' : 'Pausing…'} onClick={() => void ask()}>
      {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />} {paused ? 'Resume' : 'Pause'}
    </Button>
  );
}
