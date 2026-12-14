// Supervisor > Parked messages (0.2.0 piece 9d, M1; N1's screen). A message from another service that a service could not handle
// is parked rather than holding up the messages behind it (each service's failed_events, infrastructure/messaging/parked-events.ts).
// This page reads one service at a time, from its own GET /<prefix>/failed-events (api/parkedMessages.ts): the service picker,
// the status chips (Parked, Replayed, Dismissed) and the topic (its exact name) are in the address bar (`?service=`, `?status=`,
// `?topic=`), the list pages by cursor on the server, newest parked first. A row opens the message: its text laid out read-only,
// why it was parked, the error, the tries and how it was closed. Replay (hand it once more to the handler that parked it) and
// Dismiss (close it unhandled, with a reason) show only with admin:settings:manage, each asked first, and read the list again
// after (hooks/liveCache.ts `parkedMessages`). A service that cannot be reached says so in its own words.
// Keys: Tab through the service, the search, the chips, the rows (Enter or Space opens one) and the page bar; [ ] PageUp
// PageDown turn the page; in the message, Tab to its buttons, Esc closes it.
import { PauseCircle, RotateCcw, ServerCrash, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DISMISS_REASON_MAX, type ApiParkedMessage } from '../../api/parkedMessages';
import { isApiError, isMissingRoute } from '../../api/errors';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { ROUTES } from '../../auth/routes.generated';
import { Dialog } from '../../components/Dialog';
import { DetailRow } from '../../components/DetailRow';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { ErrorBox } from '../../components/messages';
import { SearchFilterBar, type ChipFacet } from '../../components/SearchFilterBar';
import { Select } from '../../components/Select';
import { Badge, Button, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, confirm, type Tone } from '../../components/ui';
import {
  FIRST_PARKED_SERVICE,
  headersText,
  messageText,
  PARKED_SERVICE_LABEL,
  PARKED_SERVICES,
  PARKED_STATUS_FILTERS,
  parkedKindLabel,
  parkedKindShort,
  parkedStatusLabel,
  type ParkedService,
  type ParkedStatus,
} from '../../domain/parkedMessages';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { keysetBar, useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { parkedRoutes, useParkedActions, useParkedMessage, useParkedPage, type ParkedTarget } from '../../hooks/useParkedMessages';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';

const SERVICE_OPTIONS = PARKED_SERVICES.map((s) => ({ value: s, label: PARKED_SERVICE_LABEL[s] }));
const STATUS_TONE: Record<string, Tone> = { PARKED: 'rose', REPLAYED: 'emerald', DISMISSED: 'slate' };

/** The status chips: Parked first (what the list opens on), then Replayed and Dismissed. The service counts none. */
export function statusChips(value: string, onChange: (v: string) => void): ChipFacet {
  return { id: 'status', label: 'Status', value, allLabel: 'Parked', onChange, options: PARKED_STATUS_FILTERS.map((s) => ({ value: s, label: parkedStatusLabel(s.toUpperCase()) })) };
}

/** Why a service's list could not be read, in plain words (the other services are not affected). */
export function listProblem(label: string, e: Error): string {
  if (isApiError(e) && e.isUnreachable) return `${label} cannot be reached just now, so its parked messages cannot be shown. The other services are not affected. Try again in a minute.`;
  if (isMissingRoute(e)) return `${label} on this server is older than this screen and has no parked messages list yet.`;
  if (isApiError(e) && e.code === 'INVALID_CURSOR') return 'That page is no longer there. Go back to the first page.';
  return `${label}'s parked messages could not be read. ${e.message}`;
}

/** A replay's or dismissal's refusal in words; anything else keeps the service's own sentence. */
export function parkedRefusal(e: Error): string | null {
  if (!isApiError(e)) return null;
  if (e.code === 'NOT_PARKED') return 'Someone has already replayed or dismissed this message. The list has been read again.';
  if (e.code === 'NO_HANDLER') return "The copy of the service that took this call does not read this message's topic, so it could not replay it. Try again in a minute; if it keeps saying so, the service needs a look.";
  if (e.code === 'REPLAY_FAILED') return `${e.message}. It stays parked, with the new error and one more try counted.`;
  if (e.code === 'REASON_REQUIRED') return 'Say why the message is dismissed, in 3 letters or more.';
  if (isMissingRoute(e)) return 'This service on the server is older than this screen and cannot do that yet.';
  if (e.status === 404) return 'That message is no longer there. The list has been read again.';
  if (e.isUnreachable) return 'The service cannot be reached just now. Nothing was changed; try again in a minute.';
  return null;
}

export default function ParkedMessages() {
  const actor = useActor();
  // The service on its own, so Clear filters keeps it: it is the page's subject, not a filter
  const sv = useListFilters({ service: oneOf(PARKED_SERVICES) });
  const service: ParkedService = sv.values.service || FIRST_PARKED_SERVICE;
  const label = PARKED_SERVICE_LABEL[service];
  const f = useListFilters({ status: oneOf(PARKED_STATUS_FILTERS), topic: text('topic', 200) });
  const status = (f.values.status ? f.values.status.toUpperCase() : 'PARKED') as ParkedStatus;
  // The topic is asked for once typing pauses, not on every key
  const topic = useDebouncedValue(f.values.topic.trim());
  const routes = parkedRoutes(service);
  const mayRead = actor.can(ROUTES[routes.list].anyOf);
  const mayManage = actor.can(DESK_ACCESS.parkedMessagesManage);

  const pages = useKeysetPages(`${service}|${status}|${topic}`);
  const page = useParkedPage(service, { status, topic }, pages.cursor, pages.pageSize);
  // A page of the last service, still on screen while this one loads, is never shown as this one's
  const current = page.data?.service === service ? page.data : undefined;
  useLearnNext(pages, current, !page.isPlaceholderData);
  const rows = current?.items ?? [];
  const refreshing = page.isFetching && !!current;
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, current?.nextCursor);
  const filtered = !!(f.values.status || topic);

  const [open, setOpen] = useState<{ service: ParkedService; row: ApiParkedMessage } | null>(null);
  const { set } = f;
  const chips = useMemo(() => statusChips(f.values.status, (v) => set('status', v as (typeof PARKED_STATUS_FILTERS)[number] | '')), [f.values.status, set]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="Parked messages"
        subtitle="Messages from another service that a service could not handle. Each is set aside so the messages behind it carry on. Look at why, fix the cause, then replay it; or dismiss it with a reason when it is not to be applied."
      />
      <SearchFilterBar
        lead={
          <div className="w-full sm:w-72">
            <Select ariaLabel="Service" value={service} options={SERVICE_OPTIONS} onChange={(v) => sv.set('service', v === FIRST_PARKED_SERVICE ? '' : (v as ParkedService))} />
          </div>
        }
        search={{ value: f.values.topic, onChange: (v) => f.set('topic', v), placeholder: 'Topic, its exact name', label: 'Topic, its exact name (order-lifecycle-events)' }}
        chips={chips}
        onClear={f.clear}
        keysName="Parked messages"
      />
      {!mayRead ? (
        <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">Your role cannot read {label.toLowerCase()}&rsquo;s parked messages.</p>
      ) : (
        <ResultsRegion aria-busy={page.isFetching || undefined}>
          {page.error && !current ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
              <ServerCrash className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div className="min-w-0">
                <p>{listProblem(label, page.error)}</p>
                {isApiError(page.error) && page.error.requestId && <p className="mt-1 font-mono text-[11px] text-amber-800/70">Ref {page.error.requestId}</p>}
                <Button size="sm" variant="secondary" className="mt-2" offline="ok" onClick={() => (pages.page > 1 ? pages.setPage(1) : void page.refetch())}>
                  Try again
                </Button>
              </div>
            </div>
          ) : !current ? (
            <SkeletonTable columns={6} rows={6} tableOnly label={`Reading ${label.toLowerCase()}'s parked messages…`} />
          ) : rows.length === 0 ? (
            <FilteredEmpty
              compact
              filtered={filtered}
              noun="messages"
              onClear={f.clear}
              empty={{ icon: PauseCircle, title: `Nothing is parked in ${label.toLowerCase()}`, description: 'Every message this service was sent has been handled.' }}
            />
          ) : (
            <div className="relative space-y-2">
              <PageLoadingIndicator active={refreshing} />
              <ParkedRows rows={rows} onOpen={(row) => setOpen({ service, row })} />
              <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="messages" loading={refreshing} keyboard={!open} />
            </div>
          )}
        </ResultsRegion>
      )}
      {open && <MessageDialog service={open.service} row={open.row} mayManage={mayManage} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The list: when, the topic, why, the error, the tries and the status. A row opens the message. */
export function ParkedRows({ rows, onOpen }: { rows: readonly ApiParkedMessage[]; onOpen: (row: ApiParkedMessage) => void }) {
  return (
    <TableScroll label="Parked messages" stickyFirst className="card">
      <Table className="min-w-[880px]">
        <THead>
          <TH width="10rem">Parked</TH>
          <TH width="14rem">Topic</TH>
          <TH width="9rem">Why</TH>
          <TH>Error</TH>
          <TH numeric width="5rem">
            Tries
          </TH>
          <TH width="7rem">Status</TH>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.id} className="align-top" aria-label={`Open the message parked ${formatInstant(r.parkedAt)} on ${r.topic}`} onOpen={() => onOpen(r)}>
              <TD className="whitespace-nowrap text-xs text-slate-700">{formatInstant(r.parkedAt)}</TD>
              <TD>
                <div className="break-all font-mono text-xs text-slate-900">{r.topic}</div>
                <div className="text-[11px] text-slate-500">
                  partition {r.partition} · offset {r.kafkaOffset}
                </div>
              </TD>
              <TD className="text-xs">
                <div className="font-semibold text-slate-800">{parkedKindShort(r.kind)}</div>
                {r.errorCode && <div className="break-all font-mono text-[11px] text-slate-600">{r.errorCode}</div>}
              </TD>
              <TD className="text-xs text-slate-700">
                <div className="line-clamp-2 break-words">{r.error}</div>
              </TD>
              <TD numeric className="tabular-nums">
                {r.attempts.toLocaleString('en-IN')}
              </TD>
              <TD>
                <Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{parkedStatusLabel(r.status)}</Badge>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

/** The message opened: read again on its own (the row from the list shows at once), with Replay and Dismiss for the manager. */
function MessageDialog({ service, row, mayManage, onClose }: { service: ParkedService; row: ApiParkedMessage; mayManage: boolean; onClose: () => void }) {
  const actor = useActor();
  const read = useParkedMessage(service, row.id);
  const m = read.data ?? row;
  const label = PARKED_SERVICE_LABEL[service];
  const parked = useParkedActions();
  const replay = useAction((t: ParkedTarget) => parked.replay(t), parkedRefusal);
  const dismiss = useAction((t: ParkedTarget & { reason: string }) => parked.dismiss(t), parkedRefusal);
  const busy = replay.isPending || dismiss.isPending;

  const onReplay = async () => {
    const ok = await confirm({
      title: 'Replay this message?',
      message: `It goes once more to the part of ${label.toLowerCase()} that parked it, exactly as it came. What it already did is not done twice. Replay it once the cause is fixed: if it fails again it stays parked, with the new error.`,
      confirmLabel: 'Replay',
    });
    if (!ok) return;
    replay.mutate({ service, id: m.id }, { onSuccess: () => toast.success('The message was replayed and handled.') });
  };
  const onDismiss = async () => {
    const reason = await askReason(
      {
        title: 'Dismiss this message?',
        message: 'It is closed without being handled: what it asked for will not happen. Say why, for the record.',
        placeholder: 'Why it is not to be applied',
        confirmLabel: 'Dismiss',
        tone: 'danger',
      },
      DISMISS_REASON_MAX,
    );
    if (reason === null) return;
    dismiss.mutate({ service, id: m.id, reason }, { onSuccess: () => toast.success('The message was dismissed.') });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title="Parked message"
      subtitle={`${label} · ${m.topic}`}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Close
          </Button>
          <MessageActions status={m.status} mayManage={mayManage} replaying={replay.isPending} dismissing={dismiss.isPending} onReplay={() => void onReplay()} onDismiss={() => void onDismiss()} />
        </>
      }
    >
      {read.error && !read.data && <ErrorBox error={read.error}>The message could not be read again; this is how the list showed it. {read.error.message}</ErrorBox>}
      <MessageDetail m={m} actorId={actor.id} />
    </Dialog>
  );
}

/** Replay and Dismiss: only while the message is parked, and only for someone who may manage them. */
export function MessageActions({ status, mayManage, replaying, dismissing, onReplay, onDismiss }: { status: string; mayManage: boolean; replaying: boolean; dismissing: boolean; onReplay: () => void; onDismiss: () => void }) {
  if (!mayManage || status !== 'PARKED') return null;
  return (
    <>
      <Button variant="secondary" offline="pause" busy={dismissing} busyLabel="Dismissing…" disabled={replaying} onClick={onDismiss}>
        <XCircle className="h-4 w-4" /> Dismiss
      </Button>
      <Button offline="pause" busy={replaying} busyLabel="Replaying…" disabled={dismissing} onClick={onReplay}>
        <RotateCcw className="h-4 w-4" /> Replay
      </Button>
    </>
  );
}

/** Everything the service keeps of one message, read-only: why, the error, the tries, where it came from, and the message itself. */
export function MessageDetail({ m, actorId }: { m: ApiParkedMessage; actorId?: string }) {
  const body = messageText(m.payload);
  const headers = headersText(m.headers);
  const closedBy = m.resolvedBy && actorId && m.resolvedBy === actorId ? ' by you' : '';
  return (
    <div className="space-y-4">
      <div className="card divide-y divide-slate-100">
        <DetailRow label="Status">
          <Badge tone={STATUS_TONE[m.status] ?? 'slate'}>{parkedStatusLabel(m.status)}</Badge>
          {m.resolvedAt && (
            <span className="ml-2 text-xs text-slate-600">
              {parkedStatusLabel(m.status)} {formatInstant(m.resolvedAt)}
              {closedBy}
            </span>
          )}
        </DetailRow>
        {m.note && <DetailRow label={m.status === 'DISMISSED' ? 'Reason' : 'Note'}>{m.note}</DetailRow>}
        <DetailRow label="Why parked">{parkedKindLabel(m.kind)}</DetailRow>
        <DetailRow label="The error">
          <span className="whitespace-pre-wrap">{m.error}</span>
          {m.errorCode && <span className="mt-1 block font-mono text-xs text-slate-600">{m.errorCode}</span>}
        </DetailRow>
        <DetailRow label="Tries">{countOf(m.attempts, 'try', 'tries')}</DetailRow>
        <DetailRow label="Parked">{formatInstant(m.parkedAt)}</DetailRow>
        <DetailRow label="Came from">
          <span className="break-all font-mono text-xs">{m.topic}</span>
          <span className="block text-xs text-slate-600">
            partition {m.partition} · offset {m.kafkaOffset} · read by <span className="break-all font-mono">{m.groupId}</span>
          </span>
        </DetailRow>
        {m.key && (
          <DetailRow label="Key">
            <span className="break-all font-mono text-xs">{m.key}</span>
          </DetailRow>
        )}
      </div>
      <section aria-labelledby="parked-message-body" className="space-y-1.5">
        <h3 id="parked-message-body" className="text-sm font-semibold text-slate-800">
          The message{body && !body.json && <span className="font-normal text-slate-600"> (not JSON: shown as it came)</span>}
        </h3>
        {body ? (
          <pre tabIndex={0} aria-label="The message, read-only" className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-800 ring-1 ring-inset ring-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500">
            {body.text}
          </pre>
        ) : (
          <p className="text-sm text-slate-600">The message had no body.</p>
        )}
      </section>
      {headers && (
        <section aria-labelledby="parked-message-headers" className="space-y-1.5">
          <h3 id="parked-message-headers" className="text-sm font-semibold text-slate-800">
            Headers
          </h3>
          <pre tabIndex={0} aria-label="The message's headers, read-only" className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-800 ring-1 ring-inset ring-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500">
            {headers}
          </pre>
        </section>
      )}
    </div>
  );
}
