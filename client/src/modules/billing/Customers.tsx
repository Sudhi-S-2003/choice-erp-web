// Customers & dues (blueprint Module H / K): bill-wise outstanding with ageing, the way Tally's
// "Bill-wise Details" groups it. Accepts ?bucket=D30_PLUS, ?overdue=1 and (A2) ?owner=<id>|UNASSIGNED|MINE drill-downs.
// A2: collection owners — a filter (with "My customers" for a person linked to an owner), totals by owner with
// CSV, and the supervisor's bulk assign (select or filter customers → owner, with a reason; audited).
import { BookUser, ChevronRight, Download, UserCheck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, CreditStageBadge, EmptyState, PageHeader, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOwners, useReceivables } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { csvFileName, downloadCsv, toCsv } from '../../lib/csv';
import { formatDate, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { CHANNEL_LABEL } from '../../services/channels';
import { AGE_BUCKETS, type AgeBucket } from '../../services/collections';
import { matchesOwner, ownerLabel, UNASSIGNED } from '../../services/owners';
import { toast } from '../../store/toast';
import type { CustomerType } from '../../types';

export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = { HORECA: 'HoReCa', SUPERMARKET: 'Supermarket', RETAIL: 'Retail', WALKIN: 'Walk-in' };

/** Ordinal one-hue ramp for days past due (light → dark as debt ages); text stays in ink. */
export const BUCKET_STYLE: Record<AgeBucket, { bar: string; text: string }> = {
  CURRENT: { bar: 'bg-slate-300', text: 'text-slate-600' },
  D0_7: { bar: 'bg-rose-300', text: 'text-rose-700' },
  D8_15: { bar: 'bg-rose-400', text: 'text-rose-700' },
  D16_30: { bar: 'bg-rose-600', text: 'text-rose-700' },
  D30_PLUS: { bar: 'bg-rose-800', text: 'text-rose-800' },
};

const MINE = 'MINE';

export default function Customers() {
  const { data: rows = [] } = useReceivables();
  const { data: ownerData } = useOwners();
  const owners = ownerData?.owners ?? [];
  const actor = useActor();
  // Assigning customers to collection owners.
  const supervisor = actor.can(DEMO_ACCESS.ownerAssign);
  const mine = owners.filter((o) => o.staffUserId === actor.id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const bucket = params.get('bucket') as AgeBucket | null;
  const overdueOnly = params.get('overdue') === '1';
  const owner = params.get('owner') ?? '';
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignTo, setAssignTo] = useState('');
  const [reason, setReason] = useState('');
  const assign = useAction(() => api.assignOwner([...selected], assignTo === UNASSIGNED ? null : assignTo, reason, actor.id));

  const byOwner = (c: (typeof rows)[number]['customer']) => (owner === MINE ? mine.some((o) => o.id === c.ownerId) : matchesOwner(c, owner));
  const ownerRows = rows.filter((r) => byOwner(r.customer));
  const shown = ownerRows.filter((r) => (!bucket || r.buckets.find((b) => b.key === bucket)!.amount > 0) && (!overdueOnly || r.overdueAmount > 0));
  const totals = AGE_BUCKETS.map((b) => ({ ...b, amount: round2(ownerRows.reduce((s, r) => s + r.buckets.find((x) => x.key === b.key)!.amount, 0)) }));
  const grand = round2(totals.reduce((s, t) => s + t.amount, 0));

  // Totals by owner (Unassigned last; the sister company's ledger has no owner and is left out).
  const ownerTotals = useMemo(() => {
    const ids: (string | null)[] = [...owners.map((o) => o.id), null];
    return ids.map((id) => {
      const rs = rows.filter((r) => !r.customer.sisterCompany && (r.customer.ownerId ?? null) === id);
      return {
        id,
        name: ownerLabel(id ? owners.find((o) => o.id === id) : null),
        customers: rs.filter((r) => r.customer.currentOutstanding !== 0 || r.openBills > 0).length,
        outstanding: round2(rs.reduce((s, r) => s + r.customer.currentOutstanding, 0)),
        overdue: round2(rs.reduce((s, r) => s + r.overdueAmount, 0)),
        buckets: AGE_BUCKETS.map((b) => round2(rs.reduce((s, r) => s + r.buckets.find((x) => x.key === b.key)!.amount, 0))),
      };
    });
  }, [rows, owners]);

  const exportOwners = () =>
    downloadCsv(
      csvFileName('Receivables by collection owner'),
      toCsv(
        ['Collection owner', 'Customers with dues', 'Outstanding', 'Overdue', ...AGE_BUCKETS.map((b) => (b.key === 'CURRENT' ? b.label : `${b.label} past due`))],
        ownerTotals.map((t) => [t.name, t.customers, t.outstanding, t.overdue, ...t.buckets]),
        [null, 0, 2, 2, 2, 2, 2, 2, 2],
      ),
    );

  const setOwner = (v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set('owner', v);
    else next.delete('owner');
    setParams(next);
    setSelected(new Set());
  };
  const selectable = shown.filter((r) => !r.customer.sisterCompany);
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.customer.id));
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <div>
      <PageHeader eyebrow="Collections" title="Customers & dues" subtitle="Bill-wise outstanding by age, past the due date. Open a customer for the ledger and to record a payment against old bills." />

      <section className="card mb-5 p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-sm font-semibold text-slate-900">Receivables ageing{owner ? ` · ${owner === MINE ? 'my customers' : ownerLabel(owners.find((o) => o.id === owner))}` : ''}</span>
          <span className="text-lg font-semibold tabular-nums">{formatINR(grand)}</span>
        </div>
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
          {totals
            .filter((t) => t.amount > 0)
            .map((t) => (
              <div key={t.key} className={BUCKET_STYLE[t.key].bar} style={{ width: `${(t.amount / grand) * 100}%` }} title={`${t.label}: ${formatINR(t.amount)}`} />
            ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {totals.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                const next = new URLSearchParams(owner ? { owner } : {});
                if (bucket !== t.key) next.set('bucket', t.key);
                setParams(next);
              }}
              className={cx('rounded-xl border px-3 py-2 text-left transition hover:border-brand-200', bucket === t.key ? 'border-brand-400 bg-brand-50/60' : 'border-slate-200')}
            >
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[t.key].bar)} />
                {t.key === 'CURRENT' ? t.label : `${t.label} past due`}
              </span>
              <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatINR(t.amount)}</span>
            </button>
          ))}
        </div>
      </section>

      {owners.length > 0 && (
        <section className="card mb-5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
            <span className="text-sm font-semibold text-slate-900">Totals by collection owner</span>
            <Button size="sm" variant="secondary" offline="ok" onClick={exportOwners}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2">Owner</th>
                  <th className="px-3 py-2 text-right">Customers with dues</th>
                  <th className="px-3 py-2 text-right">Outstanding</th>
                  <th className="px-3 py-2 text-right">Overdue</th>
                  <th className="px-3 py-2 text-right">30+ days</th>
                </tr>
              </thead>
              <tbody>
                {ownerTotals.map((t) => (
                  <tr
                    key={t.id ?? 'none'}
                    onClick={() => setOwner(owner === (t.id ?? UNASSIGNED) ? '' : t.id ?? UNASSIGNED)}
                    className={cx('cursor-pointer border-t border-slate-100 hover:bg-brand-50/40', owner === (t.id ?? UNASSIGNED) && 'bg-brand-50/60')}
                  >
                    <td className={cx('px-4 py-2 font-medium', t.id ? 'text-slate-900' : 'text-slate-500')}>{t.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.customers}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatINR(t.outstanding)}</td>
                    <td className={cx('px-3 py-2 text-right tabular-nums', t.overdue > 0 ? 'text-rose-700' : 'text-slate-400')}>{formatINR(t.overdue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{formatINR(t.buckets[4])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {owners.length > 0 && (
          <select aria-label="Collection owner" className="input h-9 w-auto py-1 text-sm" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All owners</option>
            {mine.length > 0 && <option value={MINE}>My customers</option>}
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {ownerLabel(o)}
              </option>
            ))}
            <option value={UNASSIGNED}>Unassigned</option>
          </select>
        )}
        {mine.length > 0 && owner !== MINE && (
          <Button size="sm" variant="secondary" onClick={() => setOwner(MINE)}>
            <UserCheck className="h-3.5 w-3.5" /> My customers
          </Button>
        )}
        {(bucket || overdueOnly) && (
          <>
            <span className="text-slate-500">Showing customers with</span>
            <Badge tone="indigo">{bucket ? `${AGE_BUCKETS.find((b) => b.key === bucket)!.label}${bucket === 'CURRENT' ? '' : ' past due'}` : 'overdue bills'}</Badge>
          </>
        )}
        {(bucket || overdueOnly || owner) && (
          <button type="button" onClick={() => {
              setSelected(new Set());
              setParams({});
            }} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear filter
          </button>
        )}
      </div>

      {supervisor && owners.length > 0 && selected.size > 0 && (
        <section className="card mb-3 flex flex-wrap items-end gap-3 p-4 ring-1 ring-brand-200">
          <div className="text-sm font-semibold text-slate-900">
            Assign {selected.size} customer(s) to
          </div>
          <select aria-label="New owner" className="input h-9 w-auto py-1 text-sm" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
            <option value="">Choose an owner…</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {ownerLabel(o)}
              </option>
            ))}
            <option value={UNASSIGNED}>Unassigned</option>
          </select>
          <input className="input h-9 min-w-[16rem] flex-1 py-1 text-sm" placeholder="Reason (audited; the Tally group changes at the next sync)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button
            size="sm"
            disabled={!assignTo || reason.trim().length < 3 || assign.isPending}
            onClick={() =>
              assign.mutate(undefined, {
                onSuccess: (r) => {
                  toast.success(`${r.changed} customer(s) now ${r.owner ? `with ${r.owner.name}` : 'unassigned'}${r.unchanged ? ` (${r.unchanged} already were)` : ''}.`);
                  setSelected(new Set());
                  setReason('');
                },
              })
            }
          >
            Assign
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Cancel
          </Button>
        </section>
      )}

      {shown.length === 0 ? (
        <EmptyState icon={<BookUser className="h-7 w-7" />} title="No customers match" hint="Clear the filter to see every account." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="table-head">
              <tr>
                {supervisor && owners.length > 0 && (
                  <th className="w-8 px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      className="h-4 w-4 rounded border-slate-300"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.customer.id)))}
                    />
                  </th>
                )}
                <th className="px-4 py-3">Customer</th>
                <th className="px-3 py-3">Owner</th>
                <th className="px-3 py-3">Standing</th>
                <th className="px-3 py-3 text-right">Outstanding / limit</th>
                {AGE_BUCKETS.map((b) => (
                  <th key={b.key} className="whitespace-nowrap px-3 py-3 text-right">
                    {b.key === 'CURRENT' ? 'Not due' : b.label.replace(' days', ' d')}
                  </th>
                ))}
                <th className="px-3 py-3">Last payment</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.customer.id} onClick={() => navigate(`/billing/customers/${r.customer.id}`)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  {supervisor && owners.length > 0 && (
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      {!r.customer.sisterCompany && (
                        <input type="checkbox" aria-label={`Select ${r.customer.name}`} className="h-4 w-4 rounded border-slate-300" checked={selected.has(r.customer.id)} onChange={() => toggle(r.customer.id)} />
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.customer.name}</div>
                    <div className="text-xs text-slate-500">
                      {r.customer.code} · {CUSTOMER_TYPE_LABEL[r.customer.customerType]} · {CHANNEL_LABEL[r.customer.channel]} ({r.customer.seriesPrefix}) · {r.customer.creditDays} days
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {r.customer.sisterCompany ? <span className="text-slate-300">—</span> : <span className={r.customer.owner ? 'text-slate-700' : 'text-slate-400'}>{ownerLabel(r.customer.owner)}</span>}
                  </td>
                  <td className="px-3 py-3">
                    <CreditStageBadge stage={r.customer.standing.stage} />
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="font-semibold">{formatINR(r.customer.currentOutstanding)}</div>
                    <div className="text-xs text-slate-400">{r.customer.creditLimit > 0 ? `of ${formatINR(r.customer.creditLimit)}` : 'cash only'}</div>
                  </td>
                  {r.buckets.map((b) => (
                    <td key={b.key} className={cx('px-3 py-3 text-right tabular-nums', b.amount > 0 ? cx('text-slate-900', b.key === 'D30_PLUS' ? 'font-bold' : 'font-medium') : 'text-slate-300')}>
                      {b.amount > 0 ? formatINR(b.amount) : '—'}
                    </td>
                  ))}
                  <td className="px-3 py-3 text-xs text-slate-500">{r.lastReceiptAt ? formatDate(r.lastReceiptAt) : '—'}</td>
                  <td className="px-2 py-3 text-slate-300">
                    <ChevronRight className="h-4 w-4" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
