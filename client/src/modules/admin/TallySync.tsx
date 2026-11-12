// A5: Rules & settings → Tally sync. The supervisor runs it, the MD views it read-only; everyone else sees only the chip.
// SIMULATED: nothing is sent to Tally. The screen follows sync design §11: health, queue, needs a person, differences, the nightly
// check, search, and each job as plain debit and credit lines plus the exact XML.
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FlaskConical, Pause, Play, Search, SkipForward } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Badge, Button, EmptyState, Modal, SectionTitle, Stat, cx, type Tone } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useTallyConsole, useTallyJob, useTallySearch, useTallySister } from '../../hooks/useApi';
import { formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import type { TallyDifferenceView, TallyFault, TallyJobRow } from '../../services/tally/console';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { NightlyRun, TallyDirectKind, TallyJobState } from '../../types';
import { SettingsShell } from './SettingsPage';

const STATE_TONE: Record<TallyJobState, Tone> = { QUEUED: 'blue', HELD: 'slate', SENDING: 'indigo', SYNCED: 'emerald', VERIFIED: 'teal', FAILED: 'rose', DLQ: 'rose', DRIFT: 'amber', SUPERSEDED: 'slate', RESOLVED: 'slate' };
const STATE_ORDER: { key: TallyJobState; label: string }[] = [
  { key: 'QUEUED', label: 'Queued' }, { key: 'HELD', label: 'Held' }, { key: 'SENDING', label: 'Sending' }, { key: 'SYNCED', label: 'In Tally' }, { key: 'VERIFIED', label: 'Verified' }, { key: 'FAILED', label: 'Failed' }, { key: 'DLQ', label: 'Needs a person' }, { key: 'DRIFT', label: 'Differs' }, { key: 'SUPERSEDED', label: 'Replaced' }, { key: 'RESOLVED', label: 'Resolved' },
];

const DIRECT_KINDS: { key: TallyDirectKind; label: string }[] = [
  { key: 'SALE', label: 'A sale' }, { key: 'RECEIPT', label: 'A receipt' }, { key: 'SUPPLIER_PAYMENT', label: 'A supplier payment' }, { key: 'SUPPLIER_BILL', label: 'A supplier bill' }, { key: 'CREDIT_NOTE', label: 'A credit note' }, { key: 'PETTY_CASH', label: 'A petty cash payment' }, { key: 'CASH_TO_MD', label: 'Cash to the MD' }, { key: 'CONTRA', label: 'A Contra' }, { key: 'STOCK_JOURNAL', label: 'A Stock Journal' },
  { key: 'SALE_UNKNOWN_PARTY', label: 'A sale to a party the app does not know' }, { key: 'SALE_UNKNOWN_ITEM', label: 'A sale of an item the app does not know' }, { key: 'SALE_NO_STOCK', label: 'A sale for more stock than is available' },
];

const age = (ms: number | null) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
};

function download(fileName: string, xml: string) {
  const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  a.click();
  URL.revokeObjectURL(url);
}

const Dot = ({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) => (
  <span className="flex items-center gap-1.5 text-sm">
    <span className={cx('h-2.5 w-2.5 rounded-full', ok ? 'bg-emerald-500' : warn ? 'bg-amber-500' : 'bg-rose-500')} aria-hidden />
    <span className="text-slate-700">{label}</span>
  </span>
);

const Plain = ({ rows }: { rows: { label: string; detail: string | null; debit: number | null; credit: number | null }[] }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
          <th className="py-1 pr-2 font-semibold">Line</th>
          <th className="py-1 pr-2 text-right font-semibold">Debit</th>
          <th className="py-1 text-right font-semibold">Credit</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r, i) => (
          <tr key={i}>
            <td className="py-1.5 pr-2">
              <div className="break-words font-medium text-slate-800">{r.label}</div>
              {r.detail && <div className="text-xs text-slate-500">{r.detail}</div>}
            </td>
            <td className="py-1.5 pr-2 text-right font-mono text-[13px]">{r.debit != null ? formatINR(r.debit) : ''}</td>
            <td className="py-1.5 text-right font-mono text-[13px]">{r.credit != null ? formatINR(r.credit) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

function JobDrawer({ id, actorId, onClose }: { id: string; actorId: string; onClose: () => void }) {
  const { data: job } = useTallyJob(id, actorId);
  const [showXml, setShowXml] = useState(false);
  return (
    <Modal open title={job ? `${job.docNo} · ${job.kindLabel}` : 'Tally job'} onClose={onClose} size="lg">
      {job && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={STATE_TONE[job.state]}>{job.stateLabel}</Badge>
            <Badge>{job.action === 'CREATE' ? 'Create' : job.action === 'ALTER' ? 'Alteration' : 'Cancel'}</Badge>
            {job.voucherType && <span className="text-slate-500">{job.voucherType}</span>}
            <span className="text-slate-500">{job.docDate}</span>
            {job.tallyIds && <span className="font-mono text-xs text-slate-500">Tally id {job.tallyIds.masterId}</span>}
          </div>
          {job.heldReason && <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">{job.heldReason}</p>}
          {job.errorText && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{job.errorText}</p>}
          {job.plain.length > 0 && (
            <div>
              <SectionTitle>As debit and credit lines</SectionTitle>
              <Plain rows={job.plain} />
            </div>
          )}
          {job.dependsOn.length > 0 && (
            <div className="text-sm text-slate-600">
              Waits for: {job.dependsOn.map((d) => `${d.docNo} (${d.stateLabel})`).join(', ')}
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
                    <span className="font-mono text-xs text-slate-400">{formatDateTime(h.at)}</span>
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
                <Button size="sm" variant="secondary" onClick={() => void api.tallyXml({ jobId: job.id }, actorId).then((r) => download(r.filename, r.xml)).catch((e: Error) => toast.error(e.message))}>
                  <Download className="h-4 w-4" /> Download XML
                </Button>
              </div>
              <p className="mt-2 text-xs text-slate-500">{job.honesty}</p>
              {showXml && <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] leading-snug text-slate-700 ring-1 ring-inset ring-slate-200">{job.xml}</pre>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function JobTable({ rows, onOpen, empty }: { rows: TallyJobRow[]; onOpen: (id: string) => void; empty: string }) {
  if (!rows.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((j) => (
        <li key={j.id}>
          <button type="button" className="flex w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-slate-50" onClick={() => onOpen(j.id)}>
            <span className="min-w-[8.5rem] font-mono text-[13px] font-semibold text-slate-900">{j.docNo}</span>
            <span className="text-xs text-slate-500">{j.kindLabel}{j.action !== 'CREATE' ? ` · ${j.action === 'ALTER' ? 'alteration' : 'cancel'}` : ''}</span>
            {j.party && <span className="hidden min-w-0 flex-1 truncate text-xs text-slate-500 sm:block">{j.party}</span>}
            <Badge tone={STATE_TONE[j.state]} className="ml-auto">{j.stateLabel}</Badge>
            {j.heldReason && <span className="w-full text-xs text-slate-500">{j.heldReason}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function DifferenceCard({ d, canRun, actorId }: { d: TallyDifferenceView; canRun: boolean; actorId: string }) {
  const resend = useAction(() => api.tallyResend(d.id, actorId));
  const accept = useAction((note: string) => api.tallyAccept(d.id, note, actorId));
  const bring = useAction(() => api.tallyBringIn(d.id, actorId));
  const resolve = useAction((note: string) => api.tallyResolveDifference(d.id, note, actorId));
  const remove = useAction((note: string) => api.tallyRemoveDirect(d.id, note, actorId));
  const open = d.state === 'OPEN';
  return (
    <li className="rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={open ? 'amber' : 'slate'}>{d.kindLabel}</Badge>
        <span className="font-mono text-[13px] font-semibold">{d.docNo ?? d.number ?? 'No number in Tally'}</span>
        <span className="text-xs text-slate-500">{d.voucherType} · {d.date}{d.party ? ` · ${d.party}` : ''}</span>
        {!open && <Badge tone="emerald" className="ml-auto">{d.state === 'RESENT' ? 'Re-sent' : d.state === 'ACCEPTED' ? 'Accepted' : d.state === 'BROUGHT_IN' ? 'Brought in' : 'Resolved'}</Badge>}
      </div>
      {d.editNote && <p className="mt-1 text-sm text-slate-600">{d.editNote}</p>}
      <div className={cx('mt-3 grid grid-cols-1 gap-4', d.appLines ? 'md:grid-cols-2' : '')}>
        {d.appLines && (
          <div className="min-w-0">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">App version{d.appTotal != null ? ` · ${formatINR(d.appTotal)}` : ''}</div>
            <Plain rows={d.appLines} />
          </div>
        )}
        <div className="min-w-0">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Tally version{d.state === 'OPEN' ? '' : ' when found'} · {formatINR(d.tallyTotal)}</div>
          <Plain rows={d.tallyLines} />
        </div>
      </div>
      {d.refusedReason && open && <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">Not brought in: {d.refusedReason}</p>}
      {d.note && <p className="mt-2 text-sm text-slate-600">Note: {d.note}{d.settledByName ? ` (${d.settledByName})` : ''}</p>}
      {d.appEffect && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{d.appEffect}</p>}
      {open && canRun && (
        <div className="mt-3 flex flex-wrap gap-2">
          {d.kind !== 'DIRECT' && (
            <Button size="sm" disabled={resend.isPending} onClick={() => resend.mutate(undefined, { onSuccess: () => toast.success('The app’s version is back in the queue.') })}>
              Re-send the app’s version
            </Button>
          )}
          {d.kind !== 'DIRECT' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={accept.isPending}
              onClick={async () => {
                const note = await askNote({ title: 'Accept Tally’s version?', message: 'The difference and your note are recorded against the document. The document itself does not change.', label: 'Why is Tally’s version accepted?', confirmLabel: 'Accept' });
                if (note) accept.mutate(note, { onSuccess: () => toast.success('Accepted: recorded against the document.') });
              }}
            >
              Accept Tally’s, with a note
            </Button>
          )}
          {d.kind === 'DIRECT' && (
            <Button
              size="sm"
              disabled={bring.isPending}
              onClick={() =>
                bring.mutate(undefined, {
                  onSuccess: (r) => (r.brought ? toast.success(`${r.docNo} is in the app, marked as already in Tally.`) : toast.warning(r.reason)),
                })
              }
            >
              Bring into the app
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={resolve.isPending}
            onClick={async () => {
              const note = await askNote({ title: 'Resolve with a note?', message: d.kind === 'DIRECT' ? 'The entry stays in Tally and out of the app.' : 'Nothing changes on either side; the note is kept.', label: 'What was decided?', confirmLabel: 'Resolve' });
              if (note) resolve.mutate(note, { onSuccess: () => toast.success('Resolved with a note.') });
            }}
          >
            Resolve with a note
          </Button>
          {d.kind === 'DIRECT' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={remove.isPending}
              onClick={async () => {
                const note = await askNote({ title: 'Removed in Tally?', message: 'Use this when accounts deletes the entry in Tally (simulated).', label: 'Who removed it, and why?', confirmLabel: 'Removed' });
                if (note) remove.mutate(note, { onSuccess: () => toast.success('Removed from the simulated Tally.') });
              }}
            >
              It was removed in Tally
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function NightlyResult({ run }: { run: NightlyRun }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={run.clean ? 'emerald' : 'amber'}>{run.clean ? 'Clean' : 'Differences found'}</Badge>
        <span className="text-slate-600">{formatDateTime(run.at)}</span>
        <span className="text-xs text-slate-500">
          Compared {run.compared.voucherBuckets} type-and-date totals, {run.compared.customers} customers, {run.compared.suppliers} suppliers, {run.compared.items} stock items. {run.verified} verified.
        </span>
      </div>
      {run.vouchers.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Vouchers per type and date</div>
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-slate-400"><th className="py-1 pr-2">Type</th><th className="pr-2">Date</th><th className="pr-2 text-right">App</th><th className="pr-2 text-right">Tally</th><th>Likely cause</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {run.vouchers.map((r, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-2">{r.voucherType}</td>
                  <td className="pr-2 font-mono text-xs">{r.date}</td>
                  <td className="pr-2 text-right font-mono text-xs">{r.appCount} · {formatINR(r.appTotal)}</td>
                  <td className="pr-2 text-right font-mono text-xs">{r.tallyCount} · {formatINR(r.tallyTotal)}</td>
                  <td className="text-xs text-slate-600">{r.cause}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {run.parties.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Customer and supplier balances</div>
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-slate-400"><th className="py-1 pr-2">Party</th><th className="pr-2 text-right">App</th><th className="pr-2 text-right">Tally</th><th>Likely cause</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {run.parties.map((r, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-2">{r.name}</td>
                  <td className="pr-2 text-right font-mono text-xs">{formatINR(r.app)}</td>
                  <td className="pr-2 text-right font-mono text-xs">{formatINR(r.tally)}</td>
                  <td className="text-xs text-slate-600">{r.cause}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {run.items.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Item quantities (World Market as WM- items)</div>
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-slate-400"><th className="py-1 pr-2">Stock item</th><th className="pr-2 text-right">App</th><th className="pr-2 text-right">Tally</th><th>Likely cause</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {run.items.map((r, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-2">{r.stockItem}</td>
                  <td className="pr-2 text-right font-mono text-xs">{r.app} {r.unit}</td>
                  <td className="pr-2 text-right font-mono text-xs">{r.tally} {r.unit}</td>
                  <td className="text-xs text-slate-600">{r.cause}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!run.vouchers.length && !run.parties.length && !run.items.length && <p className="mt-2 text-sm text-slate-600">No differences in counts, totals, balances or quantities.</p>}
      {!!run.unsent?.length && (
        <div className="mt-3 text-sm text-slate-600">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">In the app, never sent to Tally (closed with a note)</div>
          <ul className="space-y-0.5">
            {run.unsent.map((u) => (
              <li key={u.docNo}><span className="font-mono text-xs font-semibold">{u.docNo}</span>{u.note ? `: ${u.note}` : ''}</li>
            ))}
          </ul>
        </div>
      )}
      {!run.clean && (run.vouchers.length > 0 || run.parties.length > 0 || run.items.length > 0) && (
        <button type="button" className="mt-2 min-h-[32px] text-sm font-semibold text-brand-700 hover:underline" onClick={() => document.getElementById('differences')?.scrollIntoView({ behavior: 'smooth' })}>
          Go to Differences with Tally to settle them
        </button>
      )}
    </div>
  );
}

const Panel = ({ title, action, children, id }: { title: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) => (
  <section id={id} className="card p-4 sm:p-5">
    <SectionTitle action={action}>{title}</SectionTitle>
    {children}
  </section>
);

export default function TallySync() {
  const actor = useActor();
  const canRun = actor.can(DEMO_ACCESS.tallyRun);
  const { data, error } = useTallyConsole(actor.id);
  const { data: sister } = useTallySister(actor.id);
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const { data: found } = useTallySearch(q, actor.id);
  const [direct, setDirect] = useState<TallyDirectKind>('SALE');
  const [range, setRange] = useState({ from: '', to: '' });
  const [target, setTarget] = useState('');
  const [start, setStart] = useState('');

  const pause = useAction((paused: boolean) => api.tallyPause(paused, actor.id));
  const next = useAction(() => api.tallySendNext(actor.id));
  const fault = useAction(({ f, on }: { f: TallyFault; on: boolean }) => api.tallyFault(f, on, actor.id));
  const enter = useAction((kind: TallyDirectKind) => api.tallyEnterDirect(kind, actor.id));
  const edit = useAction((id: string | null) => api.tallyEditVoucher(id, actor.id));
  const del = useAction((id: string | null) => api.tallyDeleteVoucher(id, actor.id));
  const retry = useAction((id: string) => api.tallyRetry(id, actor.id));
  const fix = useAction(({ id, name }: { id: string; name: string }) => api.tallyFix(id, name, actor.id));
  const resolveJob = useAction(({ id, note }: { id: string; note: string }) => api.tallyResolveJob(id, note, actor.id));
  const nightly = useAction(() => api.tallyNightly(actor.id));
  const syncStart = useAction((date: string) => api.tallySetSyncStart(date, actor.id));
  const tender = useAction(({ mode, bankId }: { mode: 'UPI' | 'BANK' | 'CARD' | 'CHEQUE'; bankId: string | null }) => api.tallySetTenderBank(mode, bankId, actor.id));

  const openDiffs = useMemo(() => data?.differences.filter((d) => d.state === 'OPEN') ?? [], [data]);
  const settledDiffs = useMemo(() => data?.differences.filter((d) => d.state !== 'OPEN') ?? [], [data]);

  if (error) return <SettingsShell wide subtitle="The Tally queue."><EmptyState icon={<AlertTriangle className="h-5 w-5" />} title="Only the supervisor and the MD see the Tally sync." /></SettingsShell>;
  if (!data) return <SettingsShell wide subtitle="The Tally queue."><div className="h-40" /></SettingsShell>;

  const h = data.health;
  const FaultButton = ({ f, on, label, offLabel }: { f: TallyFault; on: boolean; label: string; offLabel: string }) => (
    <Button size="sm" variant={on ? 'primary' : 'secondary'} disabled={!canRun || fault.isPending} onClick={() => fault.mutate({ f, on: !on })}>
      {on ? offLabel : label}
    </Button>
  );

  return (
    <SettingsShell wide subtitle={`The queue from this company's documents to its Tally (${data.tallyCompany}).`}>
      <div className="space-y-5">
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900 ring-1 ring-inset ring-amber-200" role="note">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" /> {data.banner}
        </div>
        {!canRun && <p className="text-sm text-slate-500">You are viewing this read-only. The supervisor runs the sync.</p>}

        <Panel title="Health">
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Badge tone="violet">{data.company}</Badge>
            <Dot ok={h.connector} label="Connector (simulated)" />
            <Dot ok={h.reachable} label="Tally reachable" />
            <Dot ok={h.companyOpen} label="Company open" />
            <Dot ok={!h.paused && !h.backup} warn label={h.backup ? 'Backup window' : h.paused ? 'Paused' : 'Running'} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
            <span>Last send: {h.lastSendAt ? formatDateTime(h.lastSendAt) : 'none yet'}</span>
            <span>Last read: {h.lastReadAt ? formatDateTime(h.lastReadAt) : 'none yet'}</span>
            {h.locked && <span className="text-amber-700">Tally’s books are locked up to {h.locked}</span>}
          </div>
          {h.text && <p className="mt-2 text-sm text-rose-700">{h.text}</p>}
          {sister && (
            <p className="mt-3 border-t border-slate-100 pt-2 text-sm text-slate-600">
              <Badge tone="violet">{sister.company}</Badge> {sister.reachable && sister.companyOpen ? 'Tally reachable' : 'Tally not reachable'}, {sister.pending} not yet in Tally, {sister.needsPerson} need a person. It moves only while that company is open here.
            </p>
          )}
        </Panel>

        <Panel
          title="Queue"
          action={
            canRun && (
              <span className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={pause.isPending} onClick={() => pause.mutate(!h.paused)}>
                  {h.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />} {h.paused ? 'Resume' : 'Pause'}
                </Button>
                <Button size="sm" disabled={next.isPending} onClick={() => next.mutate(undefined, { onSuccess: (r) => toast.info(r.text) })}>
                  <SkipForward className="h-4 w-4" /> Send next
                </Button>
              </span>
            )
          }
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Not yet in Tally" value={data.lanes.MASTER + data.lanes.VOUCHER} sub={`${data.lanes.MASTER} masters, ${data.lanes.VOUCHER} vouchers`} />
            <Stat label="Oldest waiting" value={age(data.oldestAgeMs)} />
            <Stat label="Average delay" value={age(data.averageDelayMs)} sub="save to In Tally" />
            <Stat label="Held by Tally" value={`${data.tallyVouchers} sent`} sub={`${data.tallyDirect} entered there`} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {STATE_ORDER.map((s) => (
              <Badge key={s.key} tone={data.counts[s.key] ? STATE_TONE[s.key] : 'slate'}>
                {s.label} {data.counts[s.key]}
              </Badge>
            ))}
          </div>
          <div className="mt-3 max-h-80 overflow-y-auto">
            <JobTable rows={data.queue} onOpen={setOpenJob} empty="The queue is empty: every document that should be in Tally has been sent." />
          </div>
        </Panel>

        <Panel title={`Needs a person · ${data.needsPerson.length}`} id="needs-a-person">
          {data.needsPerson.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing needs a person.</p>
          ) : (
            <ul className="space-y-3">
              {data.needsPerson.map((j) => (
                <li key={j.id} className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                  <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpenJob(j.id)}>
                    <span className="font-mono text-[13px] font-semibold">{j.docNo}</span>
                    <span className="text-xs text-slate-500">{j.kindLabel}{j.party ? ` · ${j.party}` : ''}</span>
                    <Badge tone="rose" className="ml-auto">{j.stateLabel}</Badge>
                  </button>
                  <p className="mt-1 text-sm text-slate-800">{j.errorText}</p>
                  {j.howToFix && <p className="text-sm text-slate-600">{j.howToFix}</p>}
                  {canRun && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate(j.id, { onSuccess: () => toast.success(`${j.docNo} is back in the queue.`) })}>Retry</Button>
                      {j.problem && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={fix.isPending}
                          onClick={async () => {
                            const name = await askNote({ title: 'Fix mapping and retry', message: j.problem!.kind === 'TENDER' ? `Which bank do ${j.problem!.name} payments go to? Banks: ${data.banks.map((b) => b.name).join(', ')}.` : `What does Tally call "${j.problem!.name}"?`, label: j.problem!.kind === 'TENDER' ? 'Bank' : 'Name in Tally', initial: j.problem!.kind === 'RENAMED' ? `${j.problem!.name} (RENAMED)` : '', confirmLabel: 'Fix and retry' });
                            if (name) fix.mutate({ id: j.id, name }, { onSuccess: (r) => toast.success(`Fixed: ${r.freed.join(', ')} back in the queue.`) });
                          }}
                        >
                          Fix mapping and retry
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={resolveJob.isPending}
                        onClick={async () => {
                          const note = await askNote({ title: `Resolve ${j.docNo} with a note?`, message: 'This job will not go to Tally. A later document in its series can then go.', label: 'What was decided?', confirmLabel: 'Resolve' });
                          if (note) resolveJob.mutate({ id: j.id, note }, { onSuccess: () => toast.success('Resolved with a note.') });
                        }}
                      >
                        Resolve with a note
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={`Differences with Tally · ${openDiffs.length}`} id="differences">
          {openDiffs.length === 0 && settledDiffs.length === 0 && <p className="text-sm text-slate-500">No differences found. Run the nightly check, or wait for the next read.</p>}
          <ul className="space-y-3">
            {openDiffs.map((d) => <DifferenceCard key={d.id} d={d} canRun={canRun} actorId={actor.id} />)}
          </ul>
          {settledDiffs.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-600">Settled · {settledDiffs.length}</summary>
              <ul className="mt-2 space-y-3">
                {settledDiffs.map((d) => <DifferenceCard key={d.id} d={d} canRun={canRun} actorId={actor.id} />)}
              </ul>
            </details>
          )}
        </Panel>

        <Panel
          title="Nightly check"
          action={canRun && (
            <Button size="sm" disabled={nightly.isPending} onClick={() => nightly.mutate(undefined, { onSuccess: (r) => (r.clean ? toast.success(`Nightly check clean: ${r.verified} verified.`) : toast.warning('Nightly check found differences: see below.')) })}>
              <CheckCircle2 className="h-4 w-4" /> Run nightly check
            </Button>
          )}
        >
          {data.nightly.length === 0 ? (
            <p className="text-sm text-slate-500">Not run yet.</p>
          ) : (
            <>
              <NightlyResult run={data.nightly[0]} />
              {data.nightly.length > 1 && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-600">Earlier runs · {data.nightly.length - 1}</summary>
                  <div className="mt-2 space-y-3">{data.nightly.slice(1).map((r) => <NightlyResult key={r.id} run={r} />)}</div>
                </details>
              )}
            </>
          )}
        </Panel>

        <Panel title="Search">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="Document number, party or ERP reference" aria-label="Search the Tally queue" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          {q.trim() && <div className="mt-2"><JobTable rows={found ?? []} onOpen={setOpenJob} empty="Nothing matches." /></div>}
          {!q.trim() && data.recent.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-600">Latest in Tally · {data.recent.length}</summary>
              <div className="mt-2"><JobTable rows={data.recent} onOpen={setOpenJob} empty="" /></div>
            </details>
          )}
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            <label className="text-xs font-semibold text-slate-500">From<input type="date" className="input mt-1" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
            <label className="text-xs font-semibold text-slate-500">To<input type="date" className="input mt-1" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
            <Button size="sm" variant="secondary" onClick={() => void api.tallyXml(range, actor.id).then((r) => { download(r.filename, r.xml); toast.success(`${r.count} vouchers downloaded.`); }).catch((e: Error) => toast.error(e.message))}>
              <Download className="h-4 w-4" /> Download XML for these dates
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">{data.xmlHonesty}</p>
        </Panel>

        {canRun && (
          <Panel title="Make a problem happen (simulated Tally)">
            <p className="mb-3 text-sm text-slate-600">Each button changes only the stand-in in this browser. Pause first if you want to follow one step at a time with Send next.</p>
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <FaultButton f="CLOSED" on={h.reachable === false} label="Tally closed" offLabel="Open Tally again" />
                <FaultButton f="COMPANY_CLOSED" on={h.reachable && !h.companyOpen} label="Company not open" offLabel="Open the company" />
                <FaultButton f="BACKUP" on={h.backup} label="Backup window" offLabel="End the backup" />
                <FaultButton f="LOCKED" on={!!h.locked} label="Lock the date" offLabel="Open the period" />
              </div>
              <div className="flex flex-wrap gap-2">
                <FaultButton f="RENAME_LEDGER" on={data.armed.renameNextLedger} label="Unknown ledger (next voucher)" offLabel="Take back: unknown ledger" />
                <FaultButton f="DUPLICATE" on={data.armed.duplicateNext} label="Duplicate number (next invoice or note)" offLabel="Take back: duplicate" />
                <FaultButton f="LOSE_REPLY" on={data.armed.loseNextReply} label="Lose the next reply" offLabel="Take back: lost reply" />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <select className="input max-w-full sm:w-auto" aria-label="Which voucher to enter directly in Tally" value={direct} onChange={(e) => setDirect(e.target.value as TallyDirectKind)}>
                  {DIRECT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
                <Button size="sm" variant="secondary" disabled={enter.isPending} onClick={() => enter.mutate(direct, { onSuccess: (r) => toast.info(`${r.voucherType} ${r.number ?? ''} entered directly in Tally. The next read finds it.`) })}>
                  Enter it directly in Tally
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select className="input max-w-full sm:w-auto" aria-label="Which voucher to change in Tally" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">The latest voucher sent</option>
                  {data.editable.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
                <Button size="sm" variant="secondary" disabled={edit.isPending} onClick={() => edit.mutate(target || null, { onSuccess: (r) => toast.info(`${r.number}: ${r.note}. The next read finds it.`) })}>
                  Edit it directly in Tally
                </Button>
                <Button size="sm" variant="secondary" disabled={del.isPending} onClick={() => del.mutate(target || null, { onSuccess: (r) => toast.info(`${r.number} deleted in Tally. The nightly check finds it.`) })}>
                  Delete it in Tally
                </Button>
              </div>
            </div>
          </Panel>
        )}

        <Panel title="Names in Tally">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Voucher types</div>
              <dl className="space-y-1 text-sm">
                {Object.entries({ 'Institutional invoice': data.mapping.voucherTypes.salesInstitutional, 'Retail invoice': data.mapping.voucherTypes.salesRetail, 'Lulu invoice': data.mapping.voucherTypes.salesLulu, 'Credit note': data.mapping.voucherTypes.creditNote, 'Supplier bill': data.mapping.voucherTypes.purchase, Receipt: data.mapping.voucherTypes.receipt, Payment: data.mapping.voucherTypes.payment, Contra: data.mapping.voucherTypes.contra, 'Stock journal': data.mapping.voucherTypes.stockJournal }).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-mono text-xs text-slate-800">{v}</dd></div>
                ))}
              </dl>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">System ledgers</div>
              <dl className="space-y-1 text-sm">
                {Object.entries({ Sales: data.mapping.ledgers.sales, 'Local purchase': data.mapping.ledgers.purchaseLocal, 'Interstate purchase': data.mapping.ledgers.purchaseInterstate, CGST: data.mapping.ledgers.cgst, SGST: data.mapping.ledgers.sgst, IGST: data.mapping.ledgers.igst, 'Round-off': data.mapping.ledgers.roundOff, Discount: data.systemLedgers.discount, Freight: data.systemLedgers.freight, 'Office cash': data.systemLedgers.officeCash, 'Cash to MD': data.systemLedgers.mdCash }).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-mono text-xs text-slate-800">{v}</dd></div>
                ))}
              </dl>
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Which bank each way of being paid goes to</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['UPI', 'BANK', 'CARD', 'CHEQUE'] as const).map((mode) => (
                <label key={mode} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-600">{mode === 'BANK' ? 'Bank transfer' : mode === 'CARD' ? 'Card' : mode === 'CHEQUE' ? 'Cheque' : 'UPI'}</span>
                  <select className="input w-52 max-w-full" aria-label={`Bank for ${mode}`} disabled={!canRun || tender.isPending} value={data.mapping.tenderBanks[mode] ?? ''} onChange={(e) => tender.mutate({ mode, bankId: e.target.value || null })}>
                    <option value="">Not set (waits for a person)</option>
                    {data.banks.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            <label className="text-xs font-semibold text-slate-500">
              Sync start date
              <input type="date" className="input mt-1" disabled={!canRun} value={start || new Date(data.syncStart).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })} onChange={(e) => setStart(e.target.value)} />
            </label>
            {canRun && (
              <Button size="sm" variant="secondary" disabled={!start || syncStart.isPending} onClick={() => syncStart.mutate(start, { onSuccess: () => toast.success('Sync start date saved.') })}>Save</Button>
            )}
            <p className="w-full text-xs text-slate-500">Only documents created on or after this date are queued, so demo history and imported opening balances are not. Moving it earlier queues the documents since then.</p>
          </div>
        </Panel>
      </div>
      {openJob && <JobDrawer id={openJob} actorId={actor.id} onClose={() => setOpenJob(null)} />}
    </SettingsShell>
  );
}
