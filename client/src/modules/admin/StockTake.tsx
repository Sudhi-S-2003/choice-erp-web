// E (point 11): stock-take for the supervisor — count schedules (items, a product group or a whole godown;
// weekly / 2-weekly / 4-weekly), and the blind counts' variances to approve or reject. Only an approved
// adjustment changes physical stock; reserved and quarantined stock are never touched.
// The counts waiting and the counts done are asked of the server by status, a page at a time, with its count of each; the
// schedules come a page at a time too. A decided count leaves the waiting list and its page stays on the last one there is.
// An approved count goes into stock in the background ("Going into stock" shows how far); what could not go in is held back,
// with why, and approving again tries it once more. A count's lines are a page at a time in CountDetail.
import { CalendarClock, CalendarPlus, CheckCircle2, ClipboardList, History, Pause, Pencil, Play, X, XCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Pagination } from '../../components/Pagination';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, DateField, Dialog, EmptyState, PageHeader, SectionTitle, Segmented, Select, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import type { ScheduleView } from '../../api/adminViews';
import { COUNTS_DONE, COUNTS_WAITING, countApprovedMessage } from '../../api/approvals';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useGodowns, useItemSearch, useStockTake } from '../../hooks/useApi';
import { StaffPicker } from '../../components/StaffPicker';
import { useCountPage, useSchedulePage } from '../../hooks/useSupervisorPages';
import { useTaxonOptions } from '../../hooks/useTaxa';
import { countOf, countText, formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { EMPTY_RANGE, isRangeSet, type DateRange } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { range, useListFilters } from '../../hooks/useListFilters';
import { useAdminActions } from '../../hooks/useAdminActions';
import { COUNT_STATUS_LABEL, FREQUENCY_LABEL, SCOPE_LABEL, type CountView } from '../../domain/stocktake';
import { toast } from '../../store/toast';
import type { CountFrequency, CountScope, CountStatus } from '../../types';
import { askNote } from '../../store/noteDialog';
import { confirmDelete } from '../../store/confirm';
import { batchLabel } from '../../domain/inventory';
import { stockTakeReview } from '../inventory/finalReviewsStock';
import { queueRead, useQueuePage } from './queue';
import { CountDetail, CountLines, CountProgress } from './CountDetail';

const COUNT_TONE: Record<CountStatus, Tone> = { OPEN: 'blue', AWAITING_APPROVAL: 'amber', APPROVING: 'blue', APPROVED: 'emerald', REJECTED: 'slate', MATCHED: 'emerald' };
const FREQUENCY_OPTIONS = (Object.keys(FREQUENCY_LABEL) as CountFrequency[]).map((k) => ({ value: k, label: FREQUENCY_LABEL[k] }));
const HEADER = { eyebrow: 'Supervisor', title: 'Stock-take', subtitle: 'Schedule blind counts for the godown. Counters never see the system quantity; every adjustment waits for your approval.' };

export default function StockTake() {
  const admin = useAdminActions();
  // The counts going into stock and those with variances held back (asked again while one goes in)
  const { data: overview } = useStockTake();
  const actor = useActor();
  const isAdmin = actor.can(DESK_ACCESS.stocktakeManage);
  const toggle = useAction(({ id, active }: { id: string; active: boolean }) => admin.setCountScheduleActive(id, active, actor.id));
  const approve = useAction(({ id, note }: { id: string; note: string }) => admin.approveCount(id, note, actor.id));
  const reject = useAction(({ id, note }: { id: string; note: string }) => admin.rejectCount(id, note, actor.id));
  const waitingPage = useQueuePage();
  const historyPage = useQueuePage();
  const waitingQuery = useCountPage({ status: COUNTS_WAITING, page: waitingPage.page, limit: waitingPage.size });
  // Recent counts by the day they started, schedules by their next due day: both asked of the server; a new range is page 1
  // In the address (27 Nov 2026: lost on refresh and Back before), each in the shared bar over its own list
  const f = useListFilters({ started: range('startedFrom', 'startedTo'), due: range('dueFrom', 'dueTo') });
  const { started, due } = f.values;
  const setDue = (r: DateRange) => f.set('due', r);
  const setStarted = (r: DateRange) => f.set('started', r);
  const historyQuery = useCountPage({ status: COUNTS_DONE, page: historyPage.page, limit: historyPage.size, from: started.from, to: started.to });
  const waiting = waitingQuery.data?.rows ?? [];
  const waitingTotal = waitingQuery.data?.total ?? 0;
  const history = historyQuery.data?.rows ?? [];
  const historyTotal = historyQuery.data?.total ?? 0;
  const schedulePage = useQueuePage(25);
  const schedules = useSchedulePage({ page: schedulePage.page, limit: schedulePage.size, from: due.from, to: due.to });
  const deciding = approve.isPending || reject.isPending;
  const [detail, setDetail] = useState<{ id: string; show: 'VARIANCE' | 'HELD' } | null>(null);
  const [editing, setEditing] = useState<ScheduleView | null>(null);
  const approving = overview?.approving ?? [];
  const held = overview?.held ?? [];
  // D2-50: the adjustment documents go to Tally, so the note's last step shows the review (an optional note: Enter in it
  // moves to Cancel, never approves)
  const decide = async (c: CountView, again: boolean) => {
    const note = await askNote({
      title: again ? `Approve ${c.countNo} again?` : `Approve ${c.countNo}?`,
      message: again ? 'The batches held back are tried once more.' : 'Physical stock is adjusted to the count.',
      label: 'Approval note',
      required: false,
      confirmLabel: again ? 'Approve again' : 'Approve adjustment',
      tone: 'success',
      review: stockTakeReview({ ...c, lines: c.lines.map((l) => ({ itemName: l.itemName, batch: batchLabel(l), variance: l.variance, precision: l.precision, uom: l.uom })) }, again),
    });
    if (note !== null) approve.mutate({ id: c.id, note }, { onSuccess: (r) => toast.success(countApprovedMessage({ ...r, countNo: r.countNo || c.countNo })) });
  };

  return (
    <div className="space-y-5">
      <PageHeader {...HEADER} />

      <section>
        <SectionTitle>Variances to approve{waitingQuery.data ? ` · ${countText(waitingTotal, waitingQuery.data?.capped)}` : ''}</SectionTitle>
        {queueRead(waitingQuery, 'the counts waiting for approval') ??
          (waitingTotal === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No count is waiting for approval"
              description="When a counter submits a blind count that differs from the system, it waits here with its variance until you approve or reject the adjustment."
            />
          ) : (
            <div className="relative space-y-4">
              {waiting.map((c) => (
                <div key={c.id} className="card tint-alert p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-sm font-semibold">{c.countNo}</div>
                      <div className="font-medium text-slate-900">
                        {c.name} · {c.scope}
                      </div>
                      <div className="text-xs text-slate-500">
                        Counted by {c.assigneeName} · submitted {c.submittedAt ? formatInstant(c.submittedAt) : ''}
                      </div>
                    </div>
                    {c.varianceValue !== null && (
                      <div className="text-right">
                        <div className={cx('font-display text-xl font-bold tabular-nums', c.varianceValue < 0 ? 'text-rose-700' : 'text-emerald-700')}>{formatINR(c.varianceValue)}</div>
                        <div className="text-xs text-slate-500">net variance at cost (est.)</div>
                      </div>
                    )}
                  </div>
                  <div className="mt-3">
                    <CountLines lines={c.lines} withValue={c.varianceValue !== null} />
                  </div>
                  {c.varianceLines > c.lines.length && (
                    <Button size="sm" variant="ghost" className="mt-2" onClick={() => setDetail({ id: c.id, show: 'VARIANCE' })}>
                      All {countOf(c.varianceLines, 'variance')}<span className="sr-only"> of {c.countNo}</span>
                    </Button>
                  )}
                  {isAdmin && (
                    <div className="mt-4 flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={deciding}
                        busy={reject.isPending && reject.variables?.id === c.id}
                        busyLabel="Rejecting…"
                        onClick={async () => {
                          const note = await askNote({ title: `Reject ${c.countNo}?`, message: 'Stock stays as it is.', label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
                          if (note) reject.mutate({ id: c.id, note }, { onSuccess: () => toast.info(`${c.countNo} rejected; stock unchanged.`) });
                        }}
                      >
                        <XCircle className="h-4 w-4" /> Reject<span className="sr-only"> {c.countNo}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="success"
                        disabled={deciding}
                        busy={approve.isPending && approve.variables?.id === c.id}
                        busyLabel="Approving…"
                        onClick={() => void decide(c, false)}
                      >
                        <CheckCircle2 className="h-4 w-4" /> Approve adjustment<span className="sr-only"> of {c.countNo}</span>
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              <Pagination
                page={waitingPage.page}
                pageSize={waitingPage.size}
                total={waitingTotal}
                more={waitingQuery.data?.capped}
                onPageChange={waitingPage.setPage}
                onPageSizeChange={waitingPage.setSize}
                pageSizeOptions={[10, 25, 50]}
                loading={waitingQuery.isFetching}
                noun="counts"
              />
            </div>
          ))}
      </section>

      {approving.length > 0 && (
        <section className="card p-5">
          <SectionTitle>Going into stock · {countText(overview?.approvingCount ?? approving.length)}</SectionTitle>
          <ul className="divide-y divide-slate-100">
            {approving.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm">
                    <span className="font-mono font-semibold">{c.countNo}</span> · {c.name}
                  </div>
                  <div className="mt-1 max-w-md">
                    <CountProgress count={c} />
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setDetail({ id: c.id, show: 'VARIANCE' })}>
                  View<span className="sr-only"> {c.countNo}</span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {held.length > 0 && (
        <section className="card tint-alert p-5">
          <SectionTitle>Held back from stock · {countText(overview?.heldCount ?? held.length)}</SectionTitle>
          <p className="mb-2 text-xs text-slate-600">These batches hold stock kept for orders or set aside, so the adjustment could not go in. Once the orders are picked, approve again.</p>
          <ul className="divide-y divide-slate-100">
            {held.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <span className="font-mono font-semibold">{c.countNo}</span> · {c.name}
                  <span className="block text-xs text-slate-600">{countOf(c.heldLines, 'batch', 'batches')} held back</span>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setDetail({ id: c.id, show: 'HELD' })}>
                    See why<span className="sr-only"> {c.countNo} is held back</span>
                  </Button>
                  {isAdmin && (
                    <Button size="sm" variant="success" disabled={deciding} busy={approve.isPending && approve.variables?.id === c.id} busyLabel="Approving…" onClick={() => void decide(c, true)}>
                      <CheckCircle2 className="h-4 w-4" /> Approve again<span className="sr-only"> {c.countNo}</span>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-5">
        <SectionTitle>Count schedules{schedules.data ? ` · ${countText(schedules.data.total, schedules.data.capped)}` : ''}</SectionTitle>
        <SearchFilterBar
          className="mb-3"
          dates={[
            {
              id: 'due',
              label: 'Next due',
              placeholder: 'Due any day',
              lookAhead: true,
              value: due,
              onChange: (r) => {
                setDue(r);
                schedulePage.setPage(1);
              },
            },
          ]}
          onClear={() => setDue(EMPTY_RANGE)}
          keysName="Count schedules"
        />
        {queueRead(schedules, 'the count schedules') ??
        ((schedules.data?.rows.length ?? 0) === 0 ? (
          <FilteredEmpty
            compact
            filtered={isRangeSet(due)}
            noun="schedules"
            onClear={() => setDue(EMPTY_RANGE)}
            empty={{
              icon: CalendarClock,
              title: 'No count schedule yet',
              description: isAdmin ? 'Set one up below: what to count, who counts it and how often. The counter sees it on the godown desk when it falls due.' : 'Schedules set up by the supervisor appear here with their next due date.',
            }}
          />
        ) : (
          <div className="relative">
          {/* Fixed column widths: another page of schedules never moves the columns */}
          <TableScroll label="Stock counts">
            <Table className="min-w-[58rem]">
              <THead>
                <TH>Count</TH>
                <TH width="9rem">Frequency</TH>
                <TH width="11rem">Next due</TH>
                <TH width="11rem">Counted by</TH>
                <TH numeric width="6rem">
                  Batches
                </TH>
                <TH width="12rem" />
              </THead>
              <TBody>
                {(schedules.data?.rows ?? []).map((s) => (
                  <TR key={s.id} muted={!s.active}>
                    <TD>
                      <div className="font-medium">{s.name}</div>
                      <div className="text-xs text-slate-500">{s.scopeText}</div>
                    </TD>
                    <TD>{FREQUENCY_LABEL[s.frequency]}</TD>
                    <TD>
                      {formatBusinessDate(s.nextDue)} {s.active && s.nextDue <= businessToday() && <Badge tone="amber">Due</Badge>}
                      {!s.active && <Badge>Paused</Badge>}
                    </TD>
                    <TD>{s.assigneeName}</TD>
                    <TD numeric>{countText(s.batches, s.batchesCapped)}</TD>
                    <TD align="right">
                      {isAdmin && (
                        <span className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit<span className="sr-only"> {s.name}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          offline="pause"
                          busy={toggle.isPending && toggle.variables?.id === s.id}
                          busyLabel={s.active ? 'Pausing…' : 'Resuming…'}
                          onClick={async () => {
                            // D2-50: pausing deactivates the schedule (its counts and history stay); resuming asks nothing
                            if (s.active && !(await confirmDelete({ what: 'count schedule', name: s.name, referenced: true, effect: 'No count falls due until you resume it. Its counts and their history stay.' }))) return;
                            toggle.mutate(
                              { id: s.id, active: !s.active },
                              { onSuccess: () => toast.success(s.active ? `${s.name} paused; no count falls due until you resume it.` : `${s.name} resumed.`) },
                            );
                          }}
                        >
                          {s.active ? (
                            <>
                              <Pause className="h-3.5 w-3.5" /> Pause<span className="sr-only"> {s.name}</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" /> Resume<span className="sr-only"> {s.name}</span>
                            </>
                          )}
                        </Button>
                        </span>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <Pagination page={schedulePage.page} pageSize={schedulePage.size} total={schedules.data?.total ?? 0} more={schedules.data?.capped} onPageChange={schedulePage.setPage} onPageSizeChange={schedulePage.setSize} noun="schedules" loading={schedules.isFetching} keyboard={false} />
          </div>
        ))}
        {isAdmin && (
          <div className="mt-5 rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarPlus className="h-4 w-4" /> New count schedule
            </div>
            <ScheduleForm />
          </div>
        )}
      </section>

      <section className="card p-5">
        <SectionTitle>Recent counts{historyQuery.data ? ` · ${countText(historyTotal, historyQuery.data?.capped)}` : ''}</SectionTitle>
        <SearchFilterBar
          className="mb-3"
          dates={[
            {
              id: 'started',
              label: 'Started',
              placeholder: 'Started any day',
              value: started,
              max: businessToday(),
              onChange: (r) => {
                setStarted(r);
                historyPage.setPage(1);
              },
            },
          ]}
          onClear={() => setStarted(EMPTY_RANGE)}
          keysName="Recent counts"
        />
        {queueRead(historyQuery, 'the recent counts') ??
          (historyTotal === 0 ? (
            <FilteredEmpty
              compact
              filtered={isRangeSet(started)}
              noun="counts"
              onClear={() => setStarted(EMPTY_RANGE)}
              empty={{
                icon: History,
                title: 'No other counts yet',
                description: 'Counts still open on the godown desk, counts that matched the system, and the ones you approved or rejected appear here with your note.',
              }}
            />
          ) : (
            <div className="relative">
            <ul className="divide-y divide-slate-100 text-sm">
              {history.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono font-semibold">{c.countNo}</span> · {c.name} <span className="text-xs text-slate-500">· {c.assigneeName}</span>
                    {c.decisionNote && <span className="block text-xs text-slate-500">“{c.decisionNote}” — {c.decidedByName}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    {c.heldLines > 0 && <Badge tone="amber">{countOf(c.heldLines, 'batch', 'batches')} held back</Badge>}
                    {c.status !== 'OPEN' && !!c.varianceValue && <span className="tabular-nums text-slate-600">{formatINR(c.varianceValue)}</span>}
                    <Badge tone={COUNT_TONE[c.status]}>{COUNT_STATUS_LABEL[c.status]}</Badge>
                    {c.status !== 'OPEN' && (
                      <Button size="sm" variant="ghost" onClick={() => setDetail({ id: c.id, show: 'VARIANCE' })}>
                        View<span className="sr-only"> {c.countNo}</span>
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <Pagination
              page={historyPage.page}
              pageSize={historyPage.size}
              total={historyTotal}
              more={historyQuery.data?.capped}
              onPageChange={historyPage.setPage}
              onPageSizeChange={historyPage.setSize}
              pageSizeOptions={[10, 25, 50]}
              loading={historyQuery.isFetching}
              noun="counts"
              keyboard={false}
            />
            </div>
          ))}
      </section>
      <CountDetail countId={detail?.id ?? null} show={detail?.show} onClose={() => setDetail(null)} />
      <Dialog open={!!editing} onClose={() => setEditing(null)} size="lg" title={editing ? `Change ${editing.name}` : ''} subtitle={editing ? `${editing.godownName || 'Its godown'} stays: another godown is a new schedule.` : undefined}>
        {editing && <ScheduleForm key={editing.id} schedule={editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </div>
  );
}

/** A new schedule, or a schedule's change (its godown stays; refused while a count from it runs). */
function ScheduleForm({ schedule, onDone }: { schedule?: ScheduleView; onDone?: () => void }) {
  const admin = useAdminActions();
  const actor = useActor();
  const { data: allGodowns = [] } = useGodowns();
  const godowns = useMemo(() => allGodowns.filter((g) => g.active), [allGodowns]);
  // Items are searched on the server as the supervisor types (one page of matches per pause); each item added keeps its
  // name here, so its chip stays when the next search finds other items
  const [itemText, setItemText] = useState('');
  const [itemNames, setItemNames] = useState<Record<string, string>>({});
  // No one is chosen to count until the supervisor picks; the godown starts at the main one once the list is in
  const blank = { name: '', godownId: '', scope: 'GROUP' as CountScope, itemIds: [] as string[], groupId: '', frequency: 'WEEKLY' as CountFrequency, startDate: businessToday(), nextDue: '', assignedTo: '' };
  const [f, setF] = useState(() =>
    schedule
      ? { name: schedule.name, godownId: schedule.godownId, scope: schedule.scope, itemIds: [...schedule.itemIds], groupId: schedule.groupId ?? '', frequency: schedule.frequency, startDate: schedule.startDate, nextDue: schedule.nextDue, assignedTo: schedule.assignedTo }
      : blank,
  );
  const [groupText, setGroupText] = useState('');
  const groupSearch = useTaxonOptions('GROUP', groupText, f.scope === 'GROUP');
  const godownId = f.godownId || (godowns.find((g) => g.tallyPosting === 'MAIN_LOCATION') ?? godowns[0])?.id || '';
  const save = useAction(() => (schedule ? admin.updateCountSchedule(schedule.id, f, actor.id) : admin.createCountSchedule({ ...f, godownId }, actor.id)));
  const valid = f.name.trim() && godownId && f.assignedTo && (f.scope !== 'ITEMS' || f.itemIds.length > 0) && (f.scope !== 'GROUP' || f.groupId) && (!schedule || f.nextDue >= f.startDate);
  // The searchable pickers' lists (the username and the SKU are searched too)
  const fieldId = useId();
  const godownOptions = useMemo(() => godowns.map((g) => ({ value: g.id, label: g.name })), [godowns]);
  const itemSearch = useItemSearch(itemText, f.scope === 'ITEMS');
  const found = itemSearch.data?.rows;
  const itemOptions = useMemo<SelectOption[]>(() => {
    const chosen = new Set(f.itemIds);
    return (found ?? []).filter((i) => !chosen.has(i.id)).map((i) => ({ value: i.id, label: i.name, hint: [i.sku, i.shortCode].filter(Boolean).join(' · ') || undefined }));
  }, [found, f.itemIds]);
  const chosenItems = useMemo(() => f.itemIds.map((id) => ({ id, name: itemNames[id] ?? id })), [f.itemIds, itemNames]);
  const addItem = (id: string) => {
    const item = found?.find((i) => i.id === id);
    if (!id || !item) return;
    setItemNames((names) => ({ ...names, [id]: item.name }));
    setF({ ...f, itemIds: [...f.itemIds, id] });
  };
  return (
    <div>
      <div className="grid gap-3 md:grid-cols-4">
        <label className="md:col-span-2">
          <span className="label">Name</span>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Frozen chicken weekly" />
        </label>
        {/* Pickers and the date get a label beside them, not around them: a click in the open list or the calendar must not
            reach the field again */}
        <div>
          <label htmlFor={`${fieldId}-godown`} className="label">
            Godown
          </label>
          <Select id={`${fieldId}-godown`} value={godownId} disabled={!!schedule} onChange={(id) => setF({ ...f, godownId: id })} options={godownOptions} />
        </div>
        <div>
          <label htmlFor={`${fieldId}-counter`} className="label">
            Counted by
          </label>
          {/* Whoever counts holds inventory:stocktake by name: searched on the server among those who do (the service checks again) */}
          <StaffPicker
            id={`${fieldId}-counter`}
            value={f.assignedTo}
            onChange={(assignedTo) => setF({ ...f, assignedTo })}
            holds={DESK_BY_NAME.stockCounter[0]}
            name={schedule && f.assignedTo === schedule.assignedTo ? schedule.assigneeName : undefined}
            placeholder="Choose who counts"
          />
        </div>
        <div className="md:col-span-2">
          <span className="label">What to count</span>
          <Segmented<CountScope>
            value={f.scope}
            onChange={(scope) => setF({ ...f, scope })}
            options={(['GROUP', 'ITEMS', 'GODOWN'] as CountScope[]).map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-frequency`} className="label">
            Frequency
          </label>
          <Select id={`${fieldId}-frequency`} value={f.frequency} onChange={(v) => setF({ ...f, frequency: v as CountFrequency })} options={FREQUENCY_OPTIONS} />
        </div>
        <div>
          <label htmlFor={`${fieldId}-start`} className="label">
            {schedule ? 'Started on' : 'First count on'}
          </label>
          <DateField id={`${fieldId}-start`} value={f.startDate} min={schedule ? undefined : businessToday()} onChange={(startDate) => setF({ ...f, startDate })} />
        </div>
        {schedule && (
          <div>
            <label htmlFor={`${fieldId}-next`} className="label">
              Next due
            </label>
            <DateField id={`${fieldId}-next`} value={f.nextDue} min={f.startDate} onChange={(nextDue) => setF({ ...f, nextDue })} />
          </div>
        )}
        {f.scope === 'GROUP' && (
          <div className="md:col-span-2">
            <label htmlFor={`${fieldId}-group`} className="label">
              Product group
            </label>
            <SearchSelect
              id={`${fieldId}-group`}
              value={f.groupId}
              onChange={(groupId) => setF({ ...f, groupId })}
              options={groupSearch.options}
              onSearch={setGroupText}
              loading={groupSearch.loading}
              more={moreMatches(groupSearch.options.length, groupSearch.total, groupSearch.capped)}
              selectedLabel={f.groupId && f.groupId === schedule?.groupId ? (schedule.group ?? undefined) : undefined}
              placeholder="Choose a product group"
            />
          </div>
        )}
        {f.scope === 'ITEMS' && (
          // The whole item master is too long to tick through: search and add items one by one, each shown as a chip to remove
          <div className="md:col-span-4">
            <label htmlFor={`${fieldId}-items`} className="label">
              Items{f.itemIds.length > 0 && ` · ${f.itemIds.length.toLocaleString('en-IN')} chosen`}
            </label>
            <SearchSelect
              id={`${fieldId}-items`}
              value=""
              onChange={addItem}
              options={itemOptions}
              onSearch={setItemText}
              loading={itemSearch.isFetching}
              more={moreMatches(found?.length ?? 0, itemSearch.data?.total, itemSearch.data?.capped)}
              searchPlaceholder="Name, SKU, brand or code"
              placeholder="Add an item…"
              className="md:max-w-md"
            />
            {chosenItems.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {chosenItems.map((i) => (
                  <span key={i.id} className="inline-flex items-center gap-1 rounded-lg border border-brand-400 bg-white py-1 pl-2.5 pr-1 text-xs">
                    {i.name}
                    <button
                      type="button"
                      onClick={() => setF({ ...f, itemIds: f.itemIds.filter((x) => x !== i.id) })}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:p-1.5"
                      aria-label={`Remove ${i.name}`}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-end">
        <Button
          disabled={!valid}
          busy={save.isPending}
          busyLabel={schedule ? 'Saving…' : 'Scheduling…'}
          onClick={() =>
            save.mutate(undefined, {
              onSuccess: (s) => {
                toast.success(schedule ? `${s.name} changed; next count ${formatBusinessDate(s.nextDue)}.` : `${s.name} scheduled; first count ${formatBusinessDate(s.nextDue)}.`);
                if (schedule) onDone?.();
                else setF(blank);
              },
            })
          }
        >
          <CalendarPlus className="h-4 w-4" /> {schedule ? 'Save the change' : 'Schedule'}
        </Button>
      </div>
    </div>
  );
}
