// What the Tally console's tabs share: the panel, the states' looks, a voucher as debit and credit lines, one job whole, the job
// list, and the page bar of a list read by cursor.
import { ChevronDown, Download } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { PlainLine, TallyJobRowView, TallyRows } from '../../../api/tallyViews';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, Modal, Pagination, SectionTitle, SkeletonForm, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../../components/ui';
import { useAction, useTallyJob } from '../../../hooks/useApi';
import { keysetBar, useLearnNext, type KeysetPages } from '../../../hooks/useKeysetPages';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { formatINR } from '../../../lib/format';
import { formatBusinessDate, formatInstant, now } from '../../../lib/time';
import { confirmFinal, type FinalRequest } from '../../../store/confirm';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import type { TallyJobState } from '../../../types';
import { howToFixOf, offersRetry, tallyCodeWords } from '../../../domain/tallyCodes';
import { NumberPendingChip } from '../../../components/DocNo';
import { Disclosure } from '../../../components/Disclosure';
import { NUMBER_PENDING } from '../../../lib/docNo';
import { age } from './PauseButton';

export const STATE_TONE: Record<TallyJobState, Tone> = { QUEUED: 'blue', HELD: 'slate', SENDING: 'indigo', SYNCED: 'emerald', VERIFIED: 'teal', FAILED: 'rose', DLQ: 'rose', DRIFT: 'amber', SUPERSEDED: 'slate', RESOLVED: 'slate', WITHDRAWN: 'slate' };
export const STATE_ORDER: { key: TallyJobState; label: string }[] = [
  { key: 'QUEUED', label: 'Queued' },
  { key: 'HELD', label: 'Held' },
  { key: 'SENDING', label: 'Sending' },
  { key: 'SYNCED', label: 'In Tally' },
  { key: 'VERIFIED', label: 'Verified' },
  { key: 'FAILED', label: 'Failed' },
  { key: 'DLQ', label: 'Needs a person' },
  { key: 'DRIFT', label: 'Differs' },
  { key: 'SUPERSEDED', label: 'Replaced' },
  { key: 'RESOLVED', label: 'Resolved' },
  { key: 'WITHDRAWN', label: 'Withdrawn, not sent' },
];

/** The words of a section that opens and closes. */
export const SUMMARY = 'text-sm font-semibold text-slate-600';
/** A date field's label above it. */
export const DATE_LABEL = 'block text-xs font-semibold text-slate-500';

export const Panel = ({ title, action, children, id }: { title: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) => (
  <section id={id} className="card p-4 sm:p-5">
    <SectionTitle action={action}>{title}</SectionTitle>
    {children}
  </section>
);

export const Dot = ({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) => (
  <span className="flex items-center gap-1.5 text-sm">
    <span className={cx('h-2.5 w-2.5 rounded-full', ok ? 'bg-emerald-500' : warn ? 'bg-amber-500' : 'bg-rose-500')} aria-hidden />
    <span className="text-slate-700">{label}</span>
  </span>
);

/** A list by cursor: its place, and its answer's rows and next cursor. */
export function useCursorList<T>(pages: KeysetPages, answer: { data?: TallyRows<T>; isPlaceholderData: boolean; isFetching: boolean; isLoading: boolean; error: Error | null; refetch: () => unknown }) {
  useLearnNext(pages, answer.data, !answer.isPlaceholderData);
  const { data, isFetching, isLoading, error, refetch } = answer;
  return { pages, data, isFetching, isLoading, error, refetch, rows: data?.rows ?? [], nextCursor: data?.nextCursor ?? null };
}
/** What a page's place asks the service for. */
export const pageOf = (pages: KeysetPages) => ({ cursor: pages.cursor, limit: pages.pageSize });

/** The page bar of a list by cursor; nothing while the whole list fits its first page. */
export function CursorBar({ pages, rows, nextCursor, noun, loading, keyboard }: { pages: KeysetPages; rows: number; nextCursor: string | null; noun: string; loading: boolean; keyboard?: boolean }) {
  if (pages.page === 1 && !nextCursor) return null;
  const bar = keysetBar(pages.page, pages.pageSize, rows, nextCursor);
  return <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun={noun} loading={loading} keyboard={keyboard} />;
}

export const Plain = ({ rows }: { rows: PlainLine[] }) => (
  <TableScroll label="Tally entries">
    <Table density="compact">
      <THead>
        <TH>Line</TH>
        <TH numeric>Debit</TH>
        <TH numeric>Credit</TH>
      </THead>
      <TBody>
        {rows.map((r, i) => (
          <TR key={i} hover={false}>
            <TD>
              <div className="break-words font-medium text-slate-800">{r.label}</div>
              {r.detail && <div className="break-words text-xs text-slate-500">{r.detail}</div>}
            </TD>
            <TD numeric className="font-mono text-[13px]">
              {r.debit != null ? formatINR(r.debit) : ''}
            </TD>
            <TD numeric className="font-mono text-[13px]">
              {r.credit != null ? formatINR(r.credit) : ''}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  </TableScroll>
);

/** Fields that differ between the app and Tally, side by side. */
export const FieldsTable = ({ rows, label }: { rows: { label: string; app: string; tally: string }[]; label: string }) => (
  <TableScroll label={label}>
    <Table density="compact">
      <THead>
        <TH>Field</TH>
        <TH>App</TH>
        <TH>Tally</TH>
      </THead>
      <TBody>
        {rows.map((r, i) => (
          <TR key={i} hover={false}>
            <TD className="font-medium text-slate-800">{r.label}</TD>
            <TD className="break-words">{r.app}</TD>
            <TD className="break-words">{r.tally}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  </TableScroll>
);

const actionWord = (action: string) => (action === 'CREATE' ? 'Create' : action === 'ALTER' ? 'Alteration' : 'Cancel');

/** Close a job with a note: it will not go to Tally. */
export function useResolveJob() {
  const tally = useTallyActions();
  const run = useAction(({ id, note }: { id: string; docNo: string; note: string }) => tally.resolveJob(id, note));
  const ask = async (id: string, docNo: string) => {
    const note = await askNote({ title: `Resolve ${docNo} with a note?`, message: 'This job will not go to Tally. A later document in its series can then go.', label: 'What was decided?', confirmLabel: 'Resolve', review: { document: docNo, figures: [{ label: 'Then', value: 'It never goes to Tally' }], tally: false } });
    if (note) run.mutate({ id, docNo, note }, { onSuccess: () => toast.success(`${docNo} resolved with your note; it will not go to Tally.`) });
  };
  return { ask, busyId: run.isPending ? run.variables?.id : undefined };
}

export function JobDrawer({ id, actorId, canRun, onClose }: { id: string; actorId: string; canRun: boolean; onClose: () => void }) {
  const { data: job, error, refetch } = useTallyJob(id, actorId);
  const tally = useTallyActions();
  const resolve = useResolveJob();
  const [showXml, setShowXml] = useState(false);
  return (
    <Modal open title={job ? `${job.docNo} · ${job.kindLabel}` : 'Tally job'} onClose={onClose} size="lg">
      {!job && (error ? <LoadFailed error={error} onRetry={refetch} what="this Tally job" /> : <SkeletonForm fields={4} />)}
      {job && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={job.notChecked ? 'amber' : STATE_TONE[job.state]}>{job.stateLabel}</Badge>
            <Badge>{actionWord(job.action)}</Badge>
            {job.voucherType && <span className="text-slate-600">{job.voucherType}</span>}
            {job.docDate && <span className="text-slate-600">{formatBusinessDate(job.docDate)}</span>}
            {job.tallyId != null && <span className="font-mono text-xs text-slate-600">Tally id {job.tallyId}</span>}
          </div>
          {job.broughtIn && <p className="text-sm text-slate-600">{job.broughtIn}</p>}
          {job.notChecked && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{job.notChecked}</p>}
          {job.working && <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">{job.working}</p>}
          {job.heldReason && <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">{job.heldReason}</p>}
          {job.errorText && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{job.errorText}</p>}
          {job.errorCode && <Badge tone="amber">{tallyCodeWords(job.errorCode).label}</Badge>}
          {howToFixOf(job) && (
            <div>
              <SectionTitle>What to do</SectionTitle>
              <p className="text-sm text-slate-700">{howToFixOf(job)}</p>
            </div>
          )}
          {job.masterFields.length > 0 && (
            <div>
              <SectionTitle>What differs</SectionTitle>
              <FieldsTable rows={job.masterFields} label="What differs between the app and Tally" />
            </div>
          )}
          {job.plain.length > 0 && (
            <div>
              <SectionTitle>As debit and credit lines</SectionTitle>
              <Plain rows={job.plain} />
            </div>
          )}
          {job.dependsOn.length > 0 && (
            <div className="text-sm text-slate-600">
              {job.dependsOn.every((d) => d.state === 'SYNCED' || d.state === 'VERIFIED') ? 'Sent after' : 'Waits for'}: {job.dependsOn.map((d) => `${d.docNo} (${d.missing ? 'no job for it yet' : d.stateLabel})`).join(', ')}
            </div>
          )}
          {canRun && job.mayResolve && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" offline="pause" busy={resolve.busyId === job.id} busyLabel="Resolving…" onClick={() => void resolve.ask(job.id, job.docNo)}>
                Resolve with a note
              </Button>
              {job.state === 'HELD' && <span className="text-xs text-slate-600">It waits for something that may never come. Resolve it only once that is certain.</span>}
            </div>
          )}
          <div>
            <SectionTitle>History of this document</SectionTitle>
            {job.history.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing has been tried yet.</p>
            ) : (
              <ol className="space-y-1.5 text-sm">
                {job.history.map((h, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="font-mono text-xs text-slate-400">{formatInstant(h.at)}</span>
                    <span className="text-slate-700">{h.text}</span>
                    {h.byName && <span className="text-xs text-slate-400">({h.byName})</span>}
                  </li>
                ))}
              </ol>
            )}
          </div>
          {job.xml && (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setShowXml((v) => !v)}>
                  <ChevronDown className={cx('h-4 w-4 transition-transform', showXml && 'rotate-180')} /> {showXml ? 'Hide' : 'Show'} the exact XML
                </Button>
                <Button size="sm" variant="secondary" offline="pause" onClick={() => void tally.saveJobXml(job.id).catch((e: Error) => toast.error(e))}>
                  <Download className="h-4 w-4" /> Download XML
                </Button>
              </div>
              <p className="mt-2 text-xs text-slate-500">{job.honesty}</p>
              {showXml && <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] leading-snug text-slate-700 ring-1 ring-inset ring-slate-200 [font-variant-ligatures:none]">{xmlInLines(job.xml)}</pre>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** The XML one element a line, set in by its depth, to be read. Only the gaps between tags change; the download is the XML as sent. */
export function xmlInLines(xml: string): string {
  let depth = 0;
  return xml
    .replace(/>\s*</g, '>\n<')
    .split('\n')
    .map((line) => {
      if (line.startsWith('</')) depth = Math.max(0, depth - 1);
      const out = '  '.repeat(depth) + line;
      if (/^<[^/?!]/.test(line) && !line.endsWith('/>') && !line.includes('</')) depth++;
      return out;
    })
    .join('\n');
}

/** The empty queue's line: all is sent only when nothing waits for a person either (16 Dec 2026). */
export function queueEmptyLine(needsPerson: number): string {
  if (needsPerson === 0) return 'The queue is empty: every document that should be in Tally has been sent.';
  return `Nothing is waiting to be sent, but ${needsPerson === 1 ? 'a document needs' : 'some documents need'} a person: see below.`;
}

/** A job's document as it shows in a list: its number, or the amber chip while Tally has not given one (0.2.0 step 4-5). */
export function JobDocNo({ docNo }: { docNo: string }) {
  if (docNo === NUMBER_PENDING) return <NumberPendingChip short />;
  // "CW-10171/26-27 (ORD-2026-0002)": the order goes on a line of its own where both do not fit, each whole (23 Dec 2026: it ran
  // over the date beside it)
  const [no, app] = docNo.split(/ (?=\()/);
  return (
    <span className="font-mono text-[13px] font-semibold text-slate-900">
      <span className="inline-block max-w-full break-words">{no}</span>
      {app && (
        <>
          {' '}
          <span className="inline-block max-w-full break-words font-normal text-slate-600">{app}</span>
        </>
      )}
    </span>
  );
}

/** When, for a list: the time it reached Tally once it did, else how long it has waited since it was made (exact time on hover). */
export function jobWhen(j: Pick<TallyJobRowView, 'syncedAt' | 'createdAt' | 'state'>, at: Date = now()): { text: string; title: string } {
  if (j.syncedAt && (j.state === 'SYNCED' || j.state === 'VERIFIED')) return { text: formatInstant(j.syncedAt), title: `In Tally ${formatInstant(j.syncedAt)}` };
  return { text: `${age(Math.max(at.getTime() - new Date(j.createdAt).getTime(), 0))} ago`, title: `Made ${formatInstant(j.createdAt)}` };
}

const kindLine = (j: TallyJobRowView) => `${j.kindLabel}${j.action !== 'CREATE' ? ` · ${j.action === 'ALTER' ? 'alteration' : 'cancel'}` : ''}`;

/**
 * The jobs of a list. 18 Dec 2026 (owner: "check all tabs and ui"): from 768 px a table with the columns a person scans (the
 * document, its date, the party, the state and why, and when), read from fields the service always sent and the web dropped;
 * below 768 px the rows as before, each a button. The order is the service's (each list has one, with its index): no sorting here.
 */
export function JobTable({ rows, onOpen, empty }: { rows: TallyJobRowView[]; onOpen: (id: string) => void; empty: string }) {
  if (!rows.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <>
      <div className="hidden md:block">
        <TableScroll label="Tally jobs">
          <Table density="compact" widths={['12rem', '7rem', undefined, '13rem', '8.5rem']} flexMin="10rem">
            <THead>
              <TH>Document</TH>
              <TH>Date</TH>
              <TH>Party</TH>
              <TH>State</TH>
              <TH>When</TH>
            </THead>
            <TBody>
              {rows.map((j) => {
                const when = jobWhen(j);
                return (
                  <TR key={j.id} onOpen={() => onOpen(j.id)} aria-label={`${j.docNo}, ${j.kindLabel}, ${j.stateLabel}`}>
                    <TD>
                      <JobDocNo docNo={j.docNo} />
                      <div className="truncate text-xs text-slate-500" title={j.voucherType ? `${kindLine(j)} (${j.voucherType})` : kindLine(j)}>
                        {kindLine(j)}
                      </div>
                    </TD>
                    <TD nowrap className="text-slate-600">
                      {j.docDate ? formatBusinessDate(j.docDate) : '—'}
                    </TD>
                    <TD>
                      <div className="break-words text-slate-700">{j.party ?? '—'}</div>
                      {(j.working || j.heldReason) && <div className="break-words text-xs text-slate-500">{j.working ?? j.heldReason}</div>}
                    </TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={j.notChecked ? 'amber' : STATE_TONE[j.state]}>{j.stateLabel}</Badge>
                        {j.errorCode && <Badge tone="amber">{tallyCodeWords(j.errorCode).label}</Badge>}
                      </div>
                    </TD>
                    <TD nowrap className="text-xs text-slate-600">
                      <span title={when.title}>{when.text}</span>
                      {j.attempts > 1 && <span className="block text-slate-500">{j.attempts} tries</span>}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </TableScroll>
      </div>
      <PhoneJobRows rows={rows} onOpen={onOpen} />
    </>
  );
}

/** Below 768 px: one button a job, the document, kind and date on the first line, the party under it, the state at the end. */
function PhoneJobRows({ rows, onOpen }: { rows: TallyJobRowView[]; onOpen: (id: string) => void }) {
  return (
    <ul className="divide-y divide-slate-100 md:hidden">
      {rows.map((j) => (
        <li key={j.id}>
          <button type="button" className="flex min-h-[48px] w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-slate-50" onClick={() => onOpen(j.id)}>
            <JobDocNo docNo={j.docNo} />
            <span className="text-xs text-slate-500">
              {kindLine(j)}
              {j.docDate ? ` · ${formatBusinessDate(j.docDate)}` : ''}
            </span>
            {/* The whole party name at every width: it wraps onto its own line when the row is narrow */}
            {j.party && <span className="min-w-0 flex-1 basis-40 break-words text-xs text-slate-500">{j.party}</span>}
            {j.errorCode && <Badge tone="amber">{tallyCodeWords(j.errorCode).label}</Badge>}
            <Badge tone={j.notChecked ? 'amber' : STATE_TONE[j.state]} className="ml-auto">
              {j.stateLabel}
            </Badge>
            {(j.working || j.heldReason) && <span className="w-full text-xs text-slate-500">{j.working ?? j.heldReason}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The jobs that need a person, each with what went wrong, what to do, and what can be done here. */
export function PersonList({ rows, banks, canRun, onOpen }: { rows: TallyJobRowView[]; banks: { id: string; name: string }[]; canRun: boolean; onOpen: (id: string) => void }) {
  const tally = useTallyActions();
  const retry = useAction((id: string) => tally.retry(id));
  const fix = useAction(({ id, name }: { id: string; name: string }) => tally.fix(id, name));
  const resolve = useResolveJob();
  if (!rows.length) return <p className="text-sm text-slate-500">Nothing needs a person.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((j) => (
        <li key={j.id} className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
          <button type="button" className="flex min-h-[44px] w-full flex-wrap items-center gap-2 text-left" onClick={() => onOpen(j.id)}>
            <JobDocNo docNo={j.docNo} />
            <span className="min-w-0 break-words text-xs text-slate-500">
              {j.kindLabel}
              {j.docDate ? ` · ${formatBusinessDate(j.docDate)}` : ''}
              {j.party ? ` · ${j.party}` : ''}
            </span>
            {j.errorCode && <Badge tone="amber">{tallyCodeWords(j.errorCode).label}</Badge>}
            <Badge tone="rose" className="ml-auto">
              {j.stateLabel}
            </Badge>
          </button>
          <p className="mt-1 text-sm text-slate-800">{j.errorText ?? howToFixOf(j)}</p>
          {/* 18 Dec 2026: the how-to-fix words said the error again under it, on every card; folded under "What to do" when the
              error is shown, open where it is the only text */}
          {j.errorText && howToFixOf(j) && (
            <Disclosure summary="What to do" className="mt-1" summaryClassName="text-sm font-semibold text-brand-700" panelClassName="pt-1">
              <p className="text-sm text-slate-600">{howToFixOf(j)}</p>
            </Disclosure>
          )}
          {j.masterFields.length > 0 && <div className="mt-2"><FieldsTable rows={j.masterFields} label={`What differs on ${j.docNo}`} /></div>}
          {canRun && (
            <div className="mt-2 flex flex-wrap gap-2">
              {offersRetry(j) && (
              <Button size="sm" offline="pause" busy={retry.isPending && retry.variables === j.id} busyLabel="Retrying…" onClick={() => void confirmFinal({ ...tallyJobReview(j, 'Retry'), send: () => retry.mutateAsync(j.id, { onSuccess: () => toast.success(`${j.docNo} is back in the queue.`) }) })}>
                Retry
              </Button>
              )}
              {j.problem && (
                <Button
                  size="sm"
                  variant="secondary"
                  offline="pause"
                  busy={fix.isPending && fix.variables?.id === j.id}
                  busyLabel="Fixing…"
                  onClick={async () => {
                    const p = j.problem!;
                    const name = await askNote({
                      title: 'Fix mapping and retry',
                      message: p.kind === 'TENDER' ? `Which bank do ${p.name} payments go to? Banks: ${banks.map((b) => b.name).join(', ')}.` : `What does Tally call "${p.name}"?`,
                      label: p.kind === 'TENDER' ? 'Bank' : 'Name in Tally',
                      initial: p.tallyName ?? (p.kind === 'RENAMED' ? p.name : ''),
                      confirmLabel: 'Fix and retry',
                      review: tallyJobReview(j, 'Fix and retry'),
                    });
                    if (name) fix.mutate({ id: j.id, name }, { onSuccess: (r) => toast.success(`Fixed: ${r.freed.join(', ')} back in the queue.`) });
                  }}
                >
                  Fix mapping and retry
                </Button>
              )}
              <Button size="sm" variant="secondary" offline="pause" busy={resolve.busyId === j.id} busyLabel="Resolving…" onClick={() => void resolve.ask(j.id, j.docNo)}>
                Resolve with a note
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The review before a job goes to Tally again (D2-50): the document, its party, what it does in Tally and why it stopped. */
export function tallyJobReview(j: Pick<TallyJobRowView, 'docNo' | 'kindLabel' | 'action' | 'party' | 'errorText'>, confirmLabel: string): FinalRequest {
  return {
    title: `Send ${j.docNo} to Tally again?`,
    document: `${j.kindLabel} ${j.docNo}`,
    party: j.party ?? undefined,
    figures: [{ label: 'In Tally', value: actionWord(j.action) }, ...(j.errorText ? [{ label: 'Stopped by', value: j.errorText }] : [])],
    confirmLabel,
  };
}
