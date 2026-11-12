// E (point 11): stock-take for the supervisor — count schedules (items, a product group or a whole godown;
// weekly / 2-weekly / 4-weekly), and the blind counts' variances to approve or reject. Only an approved
// adjustment changes physical stock; reserved and quarantined stock are never touched.
import { mainGodownId } from '../../services/lookups';
import { CalendarPlus, CheckCircle2, ClipboardList, Pause, Play, XCircle } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, PageHeader, SectionTitle, Segmented, cx, type Tone } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useGodowns, useItems, useStockTake, useUsers } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { localDate } from '../../services/orders';
import { heldByName } from '../../services/roles';
import { COUNT_STATUS_LABEL, FREQUENCY_LABEL, SCOPE_LABEL } from '../../services/stocktake';
import { DESK_DEFAULT } from '../../store/session';
import { toast } from '../../store/toast';
import type { CountFrequency, CountScope, CountStatus } from '../../types';
import { askNote } from '../../store/noteDialog';

const COUNT_TONE: Record<CountStatus, Tone> = { OPEN: 'blue', AWAITING_APPROVAL: 'amber', APPROVED: 'emerald', REJECTED: 'slate', MATCHED: 'emerald' };

export default function StockTake() {
  const { data } = useStockTake();
  const actor = useActor();
  const isAdmin = actor.can(DEMO_ACCESS.stocktakeManage);
  const toggle = useAction(({ id, active }: { id: string; active: boolean }) => api.setCountScheduleActive(id, active, actor.id));
  const approve = useAction(({ id, note }: { id: string; note: string }) => api.approveCount(id, note, actor.id));
  const reject = useAction(({ id, note }: { id: string; note: string }) => api.rejectCount(id, note, actor.id));
  if (!data) return null;
  const waiting = data.counts.filter((c) => c.status === 'AWAITING_APPROVAL');
  const history = data.counts.filter((c) => c.status !== 'AWAITING_APPROVAL');

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Supervisor" title="Stock-take" subtitle="Schedule blind counts for the godown. Counters never see the system quantity; every adjustment waits for your approval." />

      <section>
        <SectionTitle>Variances to approve · {waiting.length}</SectionTitle>
        {waiting.length === 0 ? (
          <EmptyState icon={<ClipboardList className="h-7 w-7" />} title="No count is waiting for approval" />
        ) : (
          <div className="space-y-4">
            {waiting.map((c) => (
              <div key={c.id} className="card tint-alert p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-sm font-semibold">{c.countNo}</div>
                    <div className="font-medium text-slate-900">
                      {c.name} · {c.scope}
                    </div>
                    <div className="text-xs text-slate-500">
                      Counted by {c.assigneeName} · submitted {c.submittedAt ? formatDateTime(c.submittedAt) : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={cx('font-display text-xl font-bold tabular-nums', c.varianceValue < 0 ? 'text-rose-700' : 'text-emerald-700')}>{formatINR(c.varianceValue)}</div>
                    <div className="text-xs text-slate-500">net variance at cost (est.)</div>
                  </div>
                </div>
                <table className="mt-3 w-full text-sm tabular-nums">
                  <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-1.5">Item · batch</th>
                      <th className="text-right">System</th>
                      <th className="text-right">Counted</th>
                      <th className="text-right">Variance</th>
                      <th className="text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.lines.map((l) => (
                      <tr key={l.id} className={cx('border-t border-black/5', l.variance ? 'font-semibold' : 'text-slate-500')}>
                        <td className="py-1.5">
                          {l.itemName} <span className="text-xs font-normal text-slate-500">· {l.batchNumber}</span>
                        </td>
                        <td className="text-right">{formatQty(l.systemQty ?? 0, l.precision)}</td>
                        <td className="text-right">{formatQty(l.countedQty ?? 0, l.precision)}</td>
                        <td className={cx('text-right', (l.variance ?? 0) < 0 ? 'text-rose-700' : (l.variance ?? 0) > 0 ? 'text-emerald-700' : '')}>{l.variance ? `${l.variance > 0 ? '+' : ''}${formatQty(l.variance, l.precision)} ${l.uom}` : '—'}</td>
                        <td className="text-right">{l.variance ? formatINR(l.value) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {isAdmin && (
                  <div className="mt-4 flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={reject.isPending}
                      onClick={async () => {
                        const note = await askNote({ title: `Reject ${c.countNo}?`, message: 'Stock stays as it is.', label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
                        if (note) reject.mutate({ id: c.id, note }, { onSuccess: () => toast.info(`${c.countNo} rejected; stock unchanged.`) });
                      }}
                    >
                      <XCircle className="h-4 w-4" /> Reject
                    </Button>
                    <Button
                      size="sm"
                      variant="success"
                      disabled={approve.isPending}
                      onClick={async () => {
                        const note = await askNote({ title: `Approve ${c.countNo}?`, message: 'Physical stock is adjusted to the count.', label: 'Approval note', required: false, confirmLabel: 'Approve adjustment', tone: 'success' });
                        if (note !== null) approve.mutate({ id: c.id, note }, { onSuccess: () => toast.success(`${c.countNo} approved: physical stock adjusted.`) });
                      }}
                    >
                      <CheckCircle2 className="h-4 w-4" /> Approve adjustment
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card p-5">
        <SectionTitle>Count schedules</SectionTitle>
        {data.schedules.length === 0 ? (
          <p className="text-sm text-slate-500">No schedule yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-3 py-2">Count</th>
                  <th className="px-3 py-2">Frequency</th>
                  <th className="px-3 py-2">Next due</th>
                  <th className="px-3 py-2">Counted by</th>
                  <th className="px-3 py-2 text-right">Batches</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.schedules.map((s) => (
                  <tr key={s.id} className={cx('border-t border-slate-100', !s.active && 'text-slate-400')}>
                    <td className="px-3 py-2">
                      <div className="font-medium">{s.name}</div>
                      <div className="text-xs text-slate-500">{s.scopeText}</div>
                    </td>
                    <td className="px-3 py-2">{FREQUENCY_LABEL[s.frequency]}</td>
                    <td className="px-3 py-2">
                      {formatDate(s.nextDue)} {s.active && s.nextDue <= localDate() && <Badge tone="amber">Due</Badge>}
                      {!s.active && <Badge>Paused</Badge>}
                    </td>
                    <td className="px-3 py-2">{s.assigneeName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.batches}</td>
                    <td className="px-3 py-2 text-right">
                      {isAdmin && (
                        <Button size="sm" variant="ghost" offline="pause" onClick={() => toggle.mutate({ id: s.id, active: !s.active })}>
                          {s.active ? (
                            <>
                              <Pause className="h-3.5 w-3.5" /> Pause
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" /> Resume
                            </>
                          )}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {isAdmin && <ScheduleForm groups={data.groups} />}
      </section>

      {history.length > 0 && (
        <section className="card p-5">
          <SectionTitle>Recent counts</SectionTitle>
          <ul className="divide-y divide-slate-100 text-sm">
            {history.slice(0, 15).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-mono font-semibold">{c.countNo}</span> · {c.name} <span className="text-xs text-slate-500">· {c.assigneeName}</span>
                  {c.decisionNote && <span className="block text-xs text-slate-500">“{c.decisionNote}” — {c.decidedByName}</span>}
                </span>
                <span className="flex items-center gap-2">
                  {c.status !== 'OPEN' && c.varianceValue !== 0 && <span className="tabular-nums text-slate-600">{formatINR(c.varianceValue)}</span>}
                  <Badge tone={COUNT_TONE[c.status]}>{COUNT_STATUS_LABEL[c.status]}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ScheduleForm({ groups }: { groups: string[] }) {
  const actor = useActor();
  const { data: godowns = [] } = useGodowns();
  const { data: items = [] } = useItems('');
  const { data: users = [] } = useUsers();
  const counters = users.filter((u) => heldByName(u, DEMO_BY_NAME.stockCounter));
  const blank = { name: '', godownId: mainGodownId(), scope: 'GROUP' as CountScope, itemIds: [] as string[], group: groups[0] ?? '', frequency: 'WEEKLY' as CountFrequency, startDate: localDate(), assignedTo: DESK_DEFAULT.INVENTORY };
  const [f, setF] = useState(blank);
  const create = useAction(() => api.createCountSchedule(f, actor.id));
  const valid = f.name.trim() && (f.scope !== 'ITEMS' || f.itemIds.length > 0) && (f.scope !== 'GROUP' || f.group);
  return (
    <div className="mt-5 rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
        <CalendarPlus className="h-4 w-4" /> New count schedule
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <label className="md:col-span-2">
          <span className="label">Name</span>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Frozen chicken weekly" />
        </label>
        <label>
          <span className="label">Godown</span>
          <select className="input" value={f.godownId} onChange={(e) => setF({ ...f, godownId: e.target.value })}>
            {godowns.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Counted by</span>
          <select className="input" value={f.assignedTo} onChange={(e) => setF({ ...f, assignedTo: e.target.value })}>
            {counters.map((u) => (
              <option key={u.id} value={u.id}>
                {shortName(u.fullName)}
              </option>
            ))}
          </select>
        </label>
        <div className="md:col-span-2">
          <span className="label">What to count</span>
          <Segmented<CountScope>
            value={f.scope}
            onChange={(scope) => setF({ ...f, scope })}
            options={(['GROUP', 'ITEMS', 'GODOWN'] as CountScope[]).map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
          />
        </div>
        <label>
          <span className="label">Frequency</span>
          <select className="input" value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value as CountFrequency })}>
            {(Object.keys(FREQUENCY_LABEL) as CountFrequency[]).map((k) => (
              <option key={k} value={k}>
                {FREQUENCY_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">First count on</span>
          <input type="date" className="input" value={f.startDate} min={localDate()} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </label>
        {f.scope === 'GROUP' && (
          <label className="md:col-span-2">
            <span className="label">Product group</span>
            <select className="input" value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })}>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
        )}
        {f.scope === 'ITEMS' && (
          <div className="md:col-span-4">
            <span className="label">Items</span>
            <div className="flex flex-wrap gap-2">
              {items.map((i) => (
                <label key={i.id} className={cx('flex cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 text-xs', f.itemIds.includes(i.id) ? 'border-brand-400' : 'border-slate-200')}>
                  <input type="checkbox" checked={f.itemIds.includes(i.id)} onChange={(e) => setF({ ...f, itemIds: e.target.checked ? [...f.itemIds, i.id] : f.itemIds.filter((x) => x !== i.id) })} />
                  {i.name}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-end">
        <Button disabled={!valid || create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (s) => (toast.success(`${s.name} scheduled; first count ${formatDate(s.nextDue)}.`), setF(blank)) })}>
          <CalendarPlus className="h-4 w-4" /> Schedule
        </Button>
      </div>
    </div>
  );
}
