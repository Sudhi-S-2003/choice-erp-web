// 0.2.0 piece 13a (D2-49 amended): where a document stands with Tally, shown on the document itself. A cancel or change that
// waits for Tally ("Cancel requested: waits for Tally", who, when and why) with its Withdraw, a refusal ("Tally refused: <reason>")
// and a cancel Tally confirmed ("Cancelled in Tally"). One piece for every document under the rule (receipts, supplier payments
// and bills, office cash vouchers, credit notes), so each says it the same way; the words are domain/tallyRequest.ts's. The
// e-Invoice and e-Way Bill's Tally side has its own small note (TallyAlterNoteView): the portal act is done at once there.
import { Undo2 } from 'lucide-react';
import { useMemo } from 'react';
import { tallyAlterWords, tallyRequestState, tallyStateBadge, tallyStateHeadline, type TallyAlterFields, type TallyRequestFields, type TallyRequestState } from '../domain/tallyRequest';
import { useNamesById } from '../hooks/useNames';
import { shortName } from '../lib/format';
import { formatInstant } from '../lib/time';
import { Badge, Button, cx } from './ui';

export interface TallyRequestNoteProps {
  doc: TallyRequestFields;
  /** The document is undone already (REVERSED or CANCELLED). */
  undone?: boolean;
  /** The document in words, lower case: "receipt", "payment", "voucher", "credit note", "bill". */
  noun: string;
  /** Withdraw the open request: given only when the person may and the page knows it was not handed to Tally. */
  onWithdraw?: () => void;
  withdrawing?: boolean;
  className?: string;
  /** Small text without a box, for a table row (the same words). */
  compact?: boolean;
}

/** The note, with who asked read by id (0.2.0 B2) when the answer names only an id. */
export function TallyRequestNote(props: TallyRequestNoteProps) {
  const { doc } = props;
  const lookup = !!doc.tallyRequest && !doc.tallyRequestedByName && !!doc.tallyRequestedBy;
  const staff = useNamesById('users', lookup && doc.tallyRequestedBy ? [doc.tallyRequestedBy] : []);
  const who = useMemo(() => {
    if (doc.tallyRequestedByName) return doc.tallyRequestedByName;
    const found = lookup && doc.tallyRequestedBy ? staff.get(doc.tallyRequestedBy) : undefined;
    return found ? shortName(found.fullName) : null;
  }, [doc.tallyRequestedByName, doc.tallyRequestedBy, lookup, staff]);
  return <TallyRequestNoteView {...props} who={who} />;
}

/** The note itself (no reads): `who` is the name of the person who asked, when known. */
export function TallyRequestNoteView({ doc, undone = false, noun, onWithdraw, withdrawing, className, who, compact = false }: TallyRequestNoteProps & { who?: string | null }) {
  const state = tallyRequestState(doc, undone);
  const headline = tallyStateHeadline(state);
  if (!headline) return null;
  if (compact) return <CompactNote state={state} headline={headline} who={who ?? null} onWithdraw={onWithdraw} withdrawing={withdrawing} className={className} />;
  const tone =
    state.kind === 'requested' ? 'bg-amber-50 text-amber-900 ring-amber-200' : state.kind === 'refused' ? 'bg-rose-50 text-rose-900 ring-rose-200' : 'bg-slate-50 text-slate-800 ring-slate-200';
  return (
    <div role="status" data-tally-state={state.kind} className={cx('rounded-xl px-3.5 py-3 text-sm ring-1 ring-inset', tone, className)}>
      <div className="font-semibold">{headline}</div>
      {state.kind === 'requested' && (
        <>
          {(who || state.at) && (
            <div className="mt-0.5 text-xs">
              Asked{who ? ` by ${who}` : ''}
              {state.at ? ` on ${formatInstant(state.at)}` : ''}
            </div>
          )}
          {state.reason && <div className="mt-0.5 break-words text-xs">Why: {state.reason}</div>}
          <div className="mt-1 text-xs">
            Nothing changes in the ERP until Tally confirms the {state.action === 'CANCEL' ? 'cancel' : 'change'}; the {noun} stands as it is meanwhile.
          </div>
          {onWithdraw && (
            <Button size="sm" variant="secondary" offline="pause" className="mt-2" busy={withdrawing} busyLabel="Withdrawing…" onClick={onWithdraw}>
              <Undo2 className="h-3.5 w-3.5" aria-hidden /> Withdraw request
            </Button>
          )}
        </>
      )}
      {state.kind === 'refused' && (
        <>
          {state.at && <div className="mt-0.5 text-xs">On {formatInstant(state.at)}</div>}
          <div className="mt-1 text-xs">
            The {noun} stays as it was.
            {state.final ? " Its cancel reached Tally, so it can't be asked again here: the accountant corrects it in Tally." : ''}
          </div>
        </>
      )}
      {state.kind === 'cancelled' && <div className="mt-0.5 text-xs">Tally confirmed the cancel; the {noun} keeps its number.</div>}
    </div>
  );
}

/** The same words as small text in a table row: the headline, who and when, why, and Withdraw. */
function CompactNote({
  state,
  headline,
  who,
  onWithdraw,
  withdrawing,
  className,
}: {
  state: TallyRequestState;
  headline: string;
  who: string | null;
  onWithdraw?: () => void;
  withdrawing?: boolean;
  className?: string;
}) {
  const tone = state.kind === 'requested' ? 'text-amber-800' : state.kind === 'refused' ? 'text-rose-700' : 'text-slate-600';
  return (
    <div role="status" data-tally-state={state.kind} className={cx('mt-1 whitespace-normal font-sans text-[11px] font-normal', tone, className)}>
      <span className="font-semibold">{headline}</span>
      {state.kind === 'requested' && (who || state.at) && (
        <span className="block text-slate-600">
          {who ? `By ${who}` : 'Asked'}
          {state.at ? `, ${formatInstant(state.at)}` : ''}
        </span>
      )}
      {state.kind === 'requested' && state.reason && <span className="block break-words text-slate-600">Why: {state.reason}</span>}
      {state.kind === 'refused' && state.at && <span className="block text-slate-600">{formatInstant(state.at)}</span>}
      {state.kind === 'requested' && onWithdraw && (
        <Button size="sm" variant="ghost" offline="pause" className="mt-0.5 px-1.5 text-xs" busy={withdrawing} busyLabel="Withdrawing…" onClick={onWithdraw}>
          <Undo2 className="h-3.5 w-3.5" aria-hidden /> Withdraw request
        </Button>
      )}
    </div>
  );
}

/** The state as a small badge on a list row (nothing when there is none). */
export function TallyRequestBadge({ doc, undone = false }: { doc: TallyRequestFields; undone?: boolean }) {
  const b = tallyStateBadge(tallyRequestState(doc, undone));
  return b ? <Badge tone={b.tone}>{b.label}</Badge> : null;
}

/** An e-Invoice's or e-Way Bill's Tally side: the sale's voucher changed to match what the portal did. */
export function TallyAlterNoteView({ doc, className }: { doc: TallyAlterFields; className?: string }) {
  const w = tallyAlterWords(doc);
  if (!w) return null;
  const tone = w.tone === 'amber' ? 'bg-amber-50 text-amber-900 ring-amber-200' : w.tone === 'rose' ? 'bg-rose-50 text-rose-900 ring-rose-200' : 'bg-emerald-50 text-emerald-900 ring-emerald-200';
  return (
    <div role="status" data-tally-alter={doc.tallyAlter} className={cx('rounded-xl px-3.5 py-3 text-sm ring-1 ring-inset', tone, className)}>
      <div className="font-semibold">{w.label}</div>
      {doc.tallyAlterAt && <div className="mt-0.5 text-xs">{formatInstant(doc.tallyAlterAt)}</div>}
      {w.detail && <div className="mt-1 text-xs">{w.detail}</div>}
    </div>
  );
}
