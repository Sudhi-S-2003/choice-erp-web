// "Which godown are you in?": asked once on a phone or computer of someone who works in several, then remembered. Never guessed, as a
// pick or a count would be recorded in the wrong building.
import { ChevronRight, Warehouse } from 'lucide-react';
import { useMemo } from 'react';
import { useSession } from '../auth/session';
import { useGodowns } from '../hooks/useApi';
import { useOpenGodown } from '../hooks/useOpenGodown';
import { useWaitingPicks } from '../hooks/useWaitingPicks';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from '../modules/inventory/PhoneSkeletons';
import { focusMainWhenReady } from './focusMain';
import { waitingText } from './GodownSwitch';

export function GodownChoice() {
  const setGodown = useSession((s) => s.setGodown);
  const godownsQ = useGodowns();
  const problem = readProblem(godownsQ);
  const { choices } = useOpenGodown();
  const ids = useMemo(() => choices.map((c) => c.id), [choices]);
  const waiting = useWaitingPicks(ids);
  if (problem === 'offline' || problem === 'failed') return <PhoneReadProblem problem={problem} query={godownsQ} what="your godowns" />;
  if (!godownsQ.data) return <PhoneCardsSkeleton cards={2} label="Loading your godowns…" />;
  if (choices.length === 0) return <p className="text-sm text-slate-600">None of your godowns is in use now. Ask the supervisor to choose another in Staff.</p>;
  return (
    <ul className="space-y-3">
      {choices.map((c, i) => (
        <li key={c.id}>
          <button
            type="button"
            autoFocus={i === 0}
            onClick={() => {
              focusMainWhenReady();
              setGodown(c.id);
            }}
            className="card tint-order flex min-h-[72px] w-full items-center gap-3 p-4 text-left hover:border-order-200 hover:bg-order-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700 ring-1 ring-inset ring-order-200">
              <Warehouse className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block break-words font-semibold text-slate-900">{c.label}</span>
              <span className="block text-xs text-slate-600">{waitingText(waiting.get(c.id))}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
