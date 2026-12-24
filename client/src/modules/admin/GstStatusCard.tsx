// Rules & settings: the connection to the government portals (0.3.0 E11), from GET /compliance/gst-status: what it is connected
// to, today's calls against the limit, and what waits or was refused. Counts and plain words only.
import { Landmark } from 'lucide-react';
import type { ApiGstStatus } from '../../api/settings';
import { LoadFailed } from '../../components/messages';
import { Badge } from '../../components/ui';
import { useGstStatus } from '../../hooks/useApi';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';

const CONNECTION = {
  LIVE: { tone: 'emerald', text: 'Live: real tax documents' },
  TEST: { tone: 'amber', text: 'Test: sample documents only' },
  LOCAL: { tone: 'slate', text: 'Not connected: stand-ins only' },
} as const;

/** The status in short lines, the ones that need a person first. */
export function gstStatusLines(s: ApiGstStatus): { text: string; alert: boolean }[] {
  const { calls, limit } = s.today;
  const failedLast = !!s.lastFailedAt && (!s.lastOkAt || s.lastFailedAt > s.lastOkAt);
  return [
    ...(calls >= limit ? [{ text: "Today's limit is reached: new documents wait for tomorrow.", alert: true }] : []),
    ...(failedLast ? [{ text: `Last call failed ${formatInstant(s.lastFailedAt)}: ${s.lastFailure ?? 'no reason given'}.`, alert: true }] : []),
    ...(s.waiting.count ? [{ text: `${countOf(s.waiting.count, 'document')} waiting for the portal${s.waiting.oldestAt ? `, the oldest from ${formatInstant(s.waiting.oldestAt)}` : ''}.`, alert: true }] : []),
    ...(s.refused ? [{ text: `${countOf(s.refused, 'document')} refused: correct and try again from e-Invoices & e-Way Bills.`, alert: true }] : []),
    { text: `Calls today: ${calls} of ${limit}. This month: ${s.monthCalls}.`, alert: false },
    ...(s.lastOkAt && !failedLast ? [{ text: `Last answer ${formatInstant(s.lastOkAt)}.`, alert: false }] : []),
  ];
}

export function GstStatusCard() {
  const { data, error, refetch } = useGstStatus();
  if (error && !data) return <LoadFailed error={error} onRetry={refetch} what="the government portal status" />;
  if (!data) return null;
  const look = CONNECTION[data.connection];
  return (
    <section aria-label="Government portals" className="card mb-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Landmark className="h-4 w-4 text-slate-500" aria-hidden />
        <h2 className="text-sm font-semibold text-slate-900">Government portals (e-Invoice and e-Way Bill)</h2>
        <Badge tone={look.tone}>{look.text}</Badge>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {gstStatusLines(data).map((l) => (
          <li key={l.text} className={l.alert ? 'text-amber-800' : 'text-slate-600'}>
            {l.text}
          </li>
        ))}
      </ul>
    </section>
  );
}
