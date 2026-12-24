// Tally sync → Connections → Connector version → Versions (0.2.0 part 5-8c, owner feedback 9 Dec 2026): every release of the
// connector, newest first, as one list in Choice's own style. Each row: the version name as its heading, when it was released
// ("last week", the exact day on hover and on keyboard focus; "Not released yet" before the tag), a Latest badge on the newest, a
// Your version marker on the one this book's Tally PC runs, Required or Optional, and what changed in plain lines. Only versions:
// never a file, a download, a checksum or a link (the owner sends the connector's files to the client by a safe route of his own).
// The list is tally-sync's CONNECTOR_VERSIONS, which GET /tally/connector/versions searches, filters and answers a page at a time
// (0.3.0). Part 5-8b's guide names "Versions", "Latest", "Your version", "Required" and "Optional": keep these words.
import { History } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import type { ApiConnectorRelease } from '../../../api/tallyAdmin';
import { FilteredEmpty } from '../../../components/FilteredEmpty';
import { Badge, EmptyState } from '../../../components/ui';
import { Tooltip } from '../../../components/Tooltip';
import { businessToday, daysBetween, formatDayLong } from '../../../lib/time';


const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A release day as people say it, seen from `today` (both `YYYY-MM-DD`): today, yesterday, 3 days ago, last week, 2 months ago. */
export function relativeDay(iso: string, today: string): string {
  const d = daysBetween(iso, today);
  if (Number.isNaN(d)) return '';
  if (d < 0) return d === -1 ? 'tomorrow' : `in ${plural(-d, 'day')}`;
  if (d === 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  if (d < 14) return 'last week';
  if (d < 30) return `${Math.floor(d / 7)} weeks ago`;
  if (d < 60) return 'last month';
  if (d < 365) return `${Math.floor(d / 30)} months ago`;
  if (d < 730) return 'last year';
  return `${Math.floor(d / 365)} years ago`;
}


export interface ConnectorVersionHistoryProps {
  /** One page, newest first, as the service sends them. */
  versions: ApiConnectorRelease[];
  /** The newest version that is out. */
  latest: string;
  /** How many are newer than yours, whatever is searched. */
  newer: number;
  /** The search and filter above the list, and the page bar below it. */
  filters?: ReactNode;
  pager?: ReactNode;
  filtered?: boolean;
  onClear?: () => void;
  /** The version this book's paired connector runs, when it has said hello. */
  yours?: string | null;
  /** The business day the relative dates are counted from (the business zone's today). */
  today?: string;
}

export function ConnectorVersionHistory({ versions, yours, latest, newer, filters, pager, filtered = false, onClear, today = businessToday() }: ConnectorVersionHistoryProps) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="text-base font-semibold text-slate-900">
        Versions
      </h3>
      <p className="mt-0.5 text-xs text-slate-500">Every version of the connector, newest first.</p>
      {/* Out of date: the rows above "Your version" are what changed since yours (no second copy of them) */}
      {newer > 0 && yours && (
        <p className="mt-2 rounded-lg bg-sky-50 p-2 text-sm text-sky-900">
          What changed since your version: {plural(newer, 'newer version')} above the one marked Your version.
        </p>
      )}
      {filters && <div className="mt-3">{filters}</div>}
      {versions.length === 0 && filtered ? (
        <FilteredEmpty compact filtered noun="versions" onClear={() => onClear?.()} empty={{ title: 'No versions listed yet' }} />
      ) : versions.length === 0 ? (
        <EmptyState compact icon={History} title="No versions listed yet" hint="The connector's versions appear here with the next Choice release." />
      ) : (
        <>
          <ol id={`${id}-list`} aria-label="Connector versions, newest first" className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
            {versions.map((r) => (
              <VersionRow key={r.version} r={r} latest={r.version === latest} mine={!!yours && r.version === yours} today={today} />
            ))}
          </ol>
          {pager}
        </>
      )}
    </section>
  );
}

function VersionRow({ r, latest, mine, today }: { r: ApiConnectorRelease; latest: boolean; mine: boolean; today: string }) {
  const id = useId();
  return (
    <li aria-labelledby={`${id}-name`} aria-describedby={`${id}-changes`} className={`py-4 ${mine ? '-mx-2 rounded-lg bg-sky-50/60 px-2' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h4 id={`${id}-name`} className="text-lg font-semibold tabular-nums text-slate-900">
          {r.version}
        </h4>
        {latest && <Badge tone="emerald">Latest</Badge>}
        {mine && <Badge tone="blue">Your version</Badge>}
        <Badge tone={r.required ? 'rose' : 'slate'}>{r.required ? 'Required' : 'Optional'}</Badge>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {r.released ? (
          <>
            Released{' '}
            <Tooltip focusable content={formatDayLong(r.released)}>
              <time dateTime={r.released} className="underline decoration-dotted underline-offset-2">
                {relativeDay(r.released, today)}
              </time>
            </Tooltip>
            {/* The exact day for a screen reader too (the tooltip is for the eye) */}
            <span className="sr-only">{` (${formatDayLong(r.released)})`}</span>
          </>
        ) : (
          'Not released yet'
        )}
        <span className="text-slate-400"> · </span>
        Works with Choice ERP {r.erpVersion} or later
      </p>
      <ul id={`${id}-changes`} className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 break-words">
        {r.changes.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </li>
  );
}
