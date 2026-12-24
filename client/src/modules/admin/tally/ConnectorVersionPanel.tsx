// Tally sync → Connections → Connector version (0.2.0 part 5-8c, D2-58; laid out again on the owner's feedback, 9 Dec 2026): at the
// top, the connector this book's Tally PC runs against the latest and the required version in one line ("Your connector: X. Latest:
// Y. Required: Z or later.") with its badge and the service's update text (the same words as the connection card's and the
// setup's); below it, the versions (ConnectorVersionHistory.tsx, "Versions"), searched, filtered and a page at a time on the server
// since 0.3.0 (owner, 23 Dec 2026). GET /tally/connector/versions
// (tally:manage, as the setup and the pairings); the list is tally-sync's CONNECTOR_VERSIONS, the same entries as the connector's
// CHANGELOG.md. Part 5-8b's guide names the line and the badges with exactly these words: keep them.
import { VERSION_FILTERS, type ApiConnectorVersions } from '../../../api/tallyAdmin';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { Badge, SkeletonTable } from '../../../components/ui';
import { useKeysetPages, useLearnNext } from '../../../hooks/useKeysetPages';
import { oneOf, text, useListFilters } from '../../../hooks/useListFilters';
import { useConnectorVersions } from '../../../hooks/useTally';
import { formatInstant } from '../../../lib/time';
import { ConnectorVersionHistory, type ConnectorVersionHistoryProps } from './ConnectorVersionHistory';
import { CursorBar, pageOf, Panel } from './parts';

/** The one line: your connector, the latest, the required version. */
export function versionLine(v: Pick<ApiConnectorVersions, 'yours' | 'paired' | 'latest' | 'minimum'>): string {
  const yours = v.yours ?? (v.paired ? 'not heard from yet' : 'none paired yet');
  return `Your connector: ${yours}. Latest: ${v.latest}. Required: ${v.minimum} or later.`;
}

const SHOW_LABEL: Record<(typeof VERSION_FILTERS)[number], string> = { NEWER: 'Newer than yours', REQUIRED: 'Required' };

export function ConnectorVersionPanel() {
  const f = useListFilters({ q: text('version'), show: oneOf(VERSION_FILTERS, 'versions') });
  const search = f.values.q.trim();
  const pages = useKeysetPages(`${search}|${f.values.show}`, 10);
  const q = useConnectorVersions({ search, show: f.values.show || undefined }, pageOf(pages));
  const v = q.data;
  useLearnNext(pages, v, !q.isPlaceholderData);
  return (
    <Panel title="Connector version">
      {q.error && !v ? (
        <LoadFailed error={q.error} onRetry={q.refetch} what="the connector’s versions" />
      ) : !v ? (
        <SkeletonTable columns={2} rows={2} tableOnly label="Loading the connector’s versions…" />
      ) : (
        <ConnectorVersionBody
          v={v}
          filtered={f.active > 0}
          onClear={f.clear}
          filters={
            <SearchFilterBar
              search={{ value: f.values.q, onChange: (value) => f.set('q', value), placeholder: 'Version, or what changed', label: 'Search the versions' }}
              filters={[
                {
                  id: 'show',
                  label: 'Show',
                  value: f.values.show,
                  onChange: (value) => f.set('show', value as (typeof VERSION_FILTERS)[number] | ''),
                  allLabel: 'Every version',
                  options: VERSION_FILTERS.map((k) => ({ value: k, label: SHOW_LABEL[k] })),
                },
              ]}
              onClear={f.clear}
              keysName="Versions"
            />
          }
          pager={<CursorBar pages={pages} rows={v.versions.length} nextCursor={v.nextCursor} noun="versions" loading={q.isFetching} keyboard={false} />}
        />
      )}
    </Panel>
  );
}

/** The panel's content for one answer: the line, its badge and notice, then the versions. */
export function ConnectorVersionBody({ v, today, ...list }: { v: ApiConnectorVersions; today?: string } & Pick<ConnectorVersionHistoryProps, 'filters' | 'pager' | 'filtered' | 'onClear'>) {
  const u = v.update;
  return (
    <div className="space-y-5 text-sm text-slate-700">
      <div>
        <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
          <span className="break-words">{versionLine(v)}</span>
          {u?.state === 'REQUIRED' && <Badge tone="rose">Update required</Badge>}
          {u?.state === 'AVAILABLE' && <Badge tone="blue">Update available</Badge>}
          {u?.state === 'CURRENT' && <Badge tone="emerald">Up to date</Badge>}
        </p>
        {v.heardAt && <p className="mt-1 text-xs text-slate-500">Heard {formatInstant(v.heardAt)}.</p>}
        {/* The same words as the connection card and the setup: the service's connectorUpdateOf */}
        {u && u.state !== 'CURRENT' && <p className={`mt-2 rounded-lg p-2 ${u.state === 'REQUIRED' ? 'bg-rose-50 text-rose-800' : 'bg-slate-50 text-slate-700'}`}>{u.text}</p>}
      </div>
      <ConnectorVersionHistory versions={v.versions} yours={v.yours} latest={v.latest} newer={v.newer} today={today} {...list} />
    </div>
  );
}
