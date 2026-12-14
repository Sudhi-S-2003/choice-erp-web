// Tally sync → Jobs: the console's four lists and the search, each read a page at a time by cursor; and the import file of a range
// of dates. Keys: the lists and the search from the keyboard as everywhere, [ ] PageUp PageDown turn the page.
import { Download } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { TallyJobList } from '../../../api/tally';
import type { TallyConsoleView } from '../../../api/tallyViews';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar, type ChipFacet } from '../../../components/SearchFilterBar';
import { Button, ResultsRegion, SkeletonTable } from '../../../components/ui';
import { DateRangeField, EMPTY_RANGE, type DateRange } from '../../../components/DateRangeField';
import { FilteredEmpty } from '../../../components/FilteredEmpty';
import { useAction } from '../../../hooks/useApi';
import { useDebouncedValue } from '../../../hooks/useDebounce';
import { oneOf, range as rangeFilter, text, useListFilters } from '../../../hooks/useListFilters';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useTallyJobs } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { toast } from '../../../store/toast';
import { CursorBar, DATE_LABEL, JobTable, pageOf, Panel, PersonList, useCursorList } from './parts';

const LISTS: { value: TallyJobList; label: string }[] = [
  { value: 'needs-person', label: 'Needs a person' },
  { value: 'queue', label: 'Waiting' },
  { value: 'not-checked', label: 'Not checked after a stop' },
  { value: 'recent', label: 'Latest in Tally' },
  // 0.2.0 step 4-5: the app's vouchers still waiting for Tally's number (the console's numbersWaiting), oldest first
  { value: 'numbers-waiting', label: "Waiting for Tally's number" },
];
const EMPTY: Record<TallyJobList, string> = {
  'needs-person': 'Nothing needs a person.',
  queue: 'Nothing is waiting to be sent.',
  'not-checked': 'Everything Tally confirmed was read again after it stopped.',
  recent: 'Nothing is in Tally yet.',
  'numbers-waiting': 'Every voucher Tally numbers has its number.',
};
const LIST_VALUES = LISTS.map((l) => l.value);
/** The list the panel opens on (no `list` in the address): the bar's first chip, not a filter. */
const FIRST: TallyJobList = 'needs-person';
/** The chip value while a search runs: it looks in every list, so no list chip is on. */
const SEARCHING = 'search';

/**
 * The four lists as the bar's chips, "Needs a person" first (in the bar's All place: the list it opens on), each with the
 * console's count when the console carries the whole list and no document dates narrow it; otherwise no figure. While a search
 * runs it spans every list, so no chip is on, and choosing one leaves the search for that list.
 */
export function jobListChips(data: TallyConsoleView, list: TallyJobList, searching: boolean, dated: boolean, onChange: (v: string) => void): ChipFacet {
  const whole = (rows: readonly unknown[], more: boolean) => (dated || more ? null : rows.length);
  const count: Record<TallyJobList, number | null> = {
    'needs-person': whole(data.needsPerson, data.more.needsPerson),
    queue: whole(data.queue, data.more.queue),
    'not-checked': whole(data.notChecked, data.more.notChecked),
    // The console's own count of the numbers waiting (stopped at its cap: then no figure); no document dates narrow it
    'numbers-waiting': data.numbersWaiting && !data.numbersWaiting.atLeast ? data.numbersWaiting.count : null,
    // The latest in Tally is history, not work: no figure
    recent: null,
  };
  return {
    id: 'list',
    label: 'Which jobs',
    value: searching ? SEARCHING : list,
    allValue: FIRST,
    allLabel: LISTS[0].label,
    allCount: count[FIRST],
    onChange,
    options: LISTS.slice(1).map((l) => ({ value: l.value, label: l.label, count: count[l.value] })),
  };
}

export function JobsPanel({ data, canRun, onOpen }: { data: TallyConsoleView; canRun: boolean; onOpen: (id: string) => void }) {
  // The list, the search and the document dates in the address (27 Nov 2026: lost on refresh and Back before); the list is
  // `?list=` as the overview's "See them all" links write it
  const f = useListFilters({ list: oneOf(LIST_VALUES, 'list'), q: text(), docDates: rangeFilter('docFrom', 'docTo') });
  const list: TallyJobList = f.values.list || FIRST;
  const q = f.values.q;
  // The queue is searched once typing pauses, not on every key
  const words = useDebouncedValue(q.trim());
  // Document dates narrow the lists and the search on the server (newest document first then)
  const docDates = f.values.docDates;
  const pages = useKeysetPages(`${list}|${words}|${docDates.from}~${docDates.to}`);
  // The numbers-waiting list takes no document dates (the service refuses them with it): it is always the whole list, oldest first
  const numbersList = list === 'numbers-waiting' && !words;
  const jobs = useCursorList(pages, useTallyJobs(list, words, pageOf(pages), true, numbersList ? {} : docDates));
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
  const fieldId = useId();
  const tally = useTallyActions();
  const xmlRange = useAction(() => tally.saveRangeXml(range.from, range.to));
  const searching = !!q.trim();
  const dated = !!(docDates.from || docDates.to);
  const { set } = f;
  const chips = useMemo(
    () =>
      jobListChips(data, list, searching, dated, (v) => {
        // A list chosen during a search leaves the search: both in one write (useListFilters adds the two up)
        if (searching) set('q', '');
        set('list', v === FIRST ? '' : (v as TallyJobList));
      }),
    [data, list, searching, dated, set],
  );

  return (
    <>
      <Panel title="Jobs">
        <div className="space-y-3">
          <SearchFilterBar
            search={{ value: q, onChange: (v) => f.set('q', v), placeholder: 'Document number, party or ERP reference', label: 'Search the Tally queue' }}
            dates={[{ id: 'document', label: 'Document date', value: docDates, onChange: (r) => f.set('docDates', r) }]}
            chips={chips}
            onClear={f.clear}
            keysName="Tally sync"
          />
          {/* 29 Nov 2026: the four lists were a switch that vanished while searching; now the bar's chips, always in view */}
          {searching && <p className="text-xs text-slate-600">The search looks in every list. Choose a list to leave the search.</p>}
          {numbersList && (
            <p className="text-xs text-slate-600">
              Saved in the app and sent to Tally, waiting for the number Tally gives (oldest first). Each document shows "Number pending from Tally" until then; its print and e-mail wait for it.{dated ? ' Document dates do not narrow this list.' : ''}
            </p>
          )}
          {list === 'not-checked' && !words && (
            <p className="text-xs text-slate-600">Tally confirmed these and stopped soon after; they could not be read again since. Resume the reads, or look in Tally.</p>
          )}
          <ResultsRegion aria-busy={jobs.isFetching || undefined}>
            {jobs.error && !jobs.data ? (
              <LoadFailed error={jobs.error} onRetry={jobs.refetch} what="the jobs" />
            ) : jobs.isLoading ? (
              <SkeletonTable columns={4} rows={6} tableOnly label="Loading the jobs…" />
            ) : jobs.rows.length === 0 && (!!words || (dated && !numbersList)) ? (
              <FilteredEmpty compact filtered noun="jobs" onClear={f.clear} empty={{ title: EMPTY[list] }} />
            ) : list === 'needs-person' && !words ? (
              <PersonList rows={jobs.rows} banks={data.banks} canRun={canRun} onOpen={onOpen} />
            ) : (
              <JobTable rows={jobs.rows} onOpen={onOpen} empty={EMPTY[list]} />
            )}
            <CursorBar pages={jobs.pages} rows={jobs.rows.length} nextCursor={jobs.nextCursor} noun="jobs" loading={jobs.isFetching} />
          </ResultsRegion>
        </div>
      </Panel>

      <Panel title="Import file for a range of dates">
        <div className="flex flex-wrap items-end gap-2">
          {/* Named by a label beside it, not round it: a click in its calendar must not reach the field again */}
          <div>
            <label htmlFor={`${fieldId}-range`} className={DATE_LABEL}>
              Document dates
            </label>
            <DateRangeField id={`${fieldId}-range`} label="Document dates" placeholder="Choose the first and last day" value={range} onChange={setRange} className="mt-1 w-full sm:w-[17rem]" />
          </div>
          <Button
            size="sm"
            variant="secondary"
            offline="pause"
            disabled={!range.from || !range.to}
            busy={xmlRange.isPending}
            busyLabel="Preparing the XML…"
            onClick={() => xmlRange.mutate(undefined, { onSuccess: (r) => toast.success(r.count != null ? `${r.count} vouchers downloaded.` : `${r.fileName} downloaded.`) })}
          >
            <Download className="h-4 w-4" /> Download XML for these dates
          </Button>
        </div>
        <p className="mt-2 text-xs text-slate-500">{data.xmlHonesty}</p>
      </Panel>
    </>
  );
}
