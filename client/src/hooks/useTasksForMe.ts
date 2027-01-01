// What the person has to do for others: handovers to answer, drivers' cash to receive, cash to give to billing. The bell counts it
// on every page and says it in words; it is done on Home (modules/staff/MyDesk.tsx, the same two reads, never asked twice). What only
// waits on someone else is not in it.
import { countOf, formatINR } from '../lib/format';
import { useMyCash, useMyHandovers } from './useApi';

export interface TasksForMe {
  count: number;
  words: string;
}

export function useTasksForMe(userId: string): TasksForMe {
  const { data: hand } = useMyHandovers(userId);
  const { data: cash } = useMyCash(userId);
  const answer = hand?.incoming.length ?? 0;
  const receive = cash?.toReceive.length ?? 0;
  const holding = cash?.holding ?? [];
  return {
    count: answer + receive + (holding.length ? 1 : 0),
    words: [
      answer > 0 && `${countOf(answer, 'handover')} to answer`,
      receive > 0 && `cash of ${countOf(receive, 'trip')} to receive`,
      holding.length > 0 && `${formatINR(holding.reduce((s, h) => s + h.amount, 0))} to give to billing`,
    ]
      .filter(Boolean)
      .join(', '),
  };
}
