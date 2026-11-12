// A1: Purchase → Incoming from the sister company. Each invoice the sister issued to this company arrives here,
// pre-filled from that invoice (number, date, lines, rates, GST, total). Purchase receives it — a PO from the
// sister and a receiving note for the godown to inspect — and, once inspected, enters it as the supplier bill
// through the ordinary 3-way check. No stock or ledger moves in this book until then (as Tally books it).
import { ArrowDownToLine, CheckCircle2, FileCheck2, PackageCheck, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, Button, EmptyState, PageHeader, type Tone } from '../../components/ui';
import { DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useGodowns, useIncoming, useItems, useUsers } from '../../hooks/useApi';
import { formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { INCOMING_STAGE_LABEL, type IncomingStage } from '../../services/intercompany';
import { heldByName } from '../../services/roles';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';

const STAGE_TONE: Record<IncomingStage, Tone> = { NEW: 'amber', AWAITING_INSPECTION: 'blue', TO_BILL: 'violet', BILLED: 'emerald' };
const NONE: never[] = [];

export default function Incoming() {
  const { data: rows = NONE } = useIncoming();
  const waiting = rows.filter((r) => r.stage !== 'BILLED').length;
  return (
    <div className="max-w-5xl">
      <PageHeader
        eyebrow="Purchase"
        title="Incoming from the sister company"
        subtitle="Invoices the sister company issued to us, pre-filled from its invoice. Receive them into a godown, let the godown inspect, then enter the bill (3-way check)."
        actions={waiting ? <Badge tone="amber">{waiting} open</Badge> : undefined}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<Truck className="h-6 w-6" />} title="Nothing incoming" hint="A sale to this company in the sister company's book appears here as soon as it is invoiced." />
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => (
            <IncomingCard key={r.id} row={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

type Row = Awaited<ReturnType<typeof api.incoming>>[number];

function IncomingCard({ row }: { row: Row }) {
  const actor = useActor();
  const { data: godowns = NONE } = useGodowns();
  const { data: users = NONE } = useUsers();
  const { data: items = NONE } = useItems('');
  const active = godowns.filter((g) => g.active !== false);
  const checkers = users.filter((u) => heldByName(u, DEMO_BY_NAME.goodsInspector));
  const [godownId, setGodownId] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('');
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const receive = useAction(() =>
    api.receiveIncoming(
      row.id,
      { godownId: godownId || active[0]?.id || '', assignedTo: assignedTo || checkers[0]?.id || '', items: Object.entries(chosen).map(([lineNo, itemId]) => ({ lineNo: Number(lineNo), itemId })) },
      actor.id,
    ),
  );
  const bill = useAction((note: string | undefined) => api.billIncoming(row.id, note, actor.id));

  const unmatched = row.lines.filter((l, i) => !row.matches[i] && !chosen[l.lineNo]);
  const enterBill = async () => {
    const note = await askNote({
      title: `Enter ${row.invoiceNo} as the supplier bill?`,
      message: 'The 3-way check compares the invoice with the PO and what the godown accepted. Any difference you explain here is noted; otherwise it waits for the supervisor.',
      label: 'Note on differences (optional)',
      required: false,
      confirmLabel: 'Enter bill',
    });
    if (note === null) return;
    bill.mutate(note || undefined, { onSuccess: (b) => toast.success(`${row.invoiceNo} entered as ${b.billRef}${b.flags.length ? ' — the 3-way check flagged differences' : ' — matches'}.`) });
  };

  return (
    <li className="card tint-order overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-order-200 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <b className="font-mono text-slate-900">{row.invoiceNo}</b>
            <Badge tone={STAGE_TONE[row.stage]}>{INCOMING_STAGE_LABEL[row.stage]}</Badge>
          </div>
          <div className="mt-0.5 text-xs text-slate-600">
            From <b>{row.sellerName}</b> ({row.fromCompany}) · {row.invoiceDate}
            {row.irn && ' · IRN'}
            {row.ewbNo && ` · e-Way Bill ${row.ewbNo}`}
            {row.vehicleNo && ` · ${row.vehicleNo}`}
          </div>
          {(row.poNo || row.grnNo || row.billRef) && (
            <div className="mt-1 flex flex-wrap gap-2 text-xs">
              {row.poNo && <span className="font-mono text-slate-600">{row.poNo}</span>}
              {row.grnNo && (
                <Link to="/purchase/receiving" className="font-mono text-brand-700 hover:underline">
                  {row.grnNo}
                </Link>
              )}
              {row.billRef && (
                <Link to="/purchase/bills" className="font-mono text-brand-700 hover:underline">
                  {row.billRef}
                </Link>
              )}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold tabular-nums text-slate-900">{formatINR(row.grandTotal)}</div>
          <div className="text-[11px] text-slate-500">
            Taxable {formatINR(row.subtotal)} · GST {formatINR(row.cgstAmount + row.sgstAmount + row.igstAmount)}
          </div>
        </div>
      </div>
      <div className="overflow-x-auto bg-white">
        <table className="w-full min-w-[620px] text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-3 py-1.5">Invoice line</th>
              <th className="px-3 py-1.5">Our product</th>
              <th className="px-3 py-1.5 text-right">Qty</th>
              <th className="px-3 py-1.5 text-right">Rate</th>
              <th className="px-3 py-1.5 text-right">GST</th>
              <th className="px-3 py-1.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {row.lines.map((l, i) => {
              const ours = itemById.get(chosen[l.lineNo] ?? row.matches[i] ?? '');
              return (
                <tr key={l.lineNo}>
                  <td className="px-3 py-1.5">
                    <div className="font-medium text-slate-900">{l.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {l.sku} · HSN {l.hsnCode}
                    </div>
                  </td>
                  <td className="px-3 py-1.5">
                    {row.stage === 'NEW' && !row.matches[i] ? (
                      <div className="min-w-[220px]">
                        <Combobox
                          options={items}
                          value={ours ?? null}
                          getKey={(x) => x.id}
                          getLabel={(x) => x.name}
                          filter={(x, q) => tokenMatch(q, x.sku, x.name, x.shortCode)}
                          placeholder="Choose our product…"
                          renderOption={(x) => <span>{x.name}</span>}
                          onSelect={(x) => setChosen({ ...chosen, [l.lineNo]: x.id })}
                        />
                      </div>
                    ) : (
                      <span className="text-slate-700">{ours?.name ?? '—'}</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {formatQty(l.qty, Number.isInteger(l.qty) ? 0 : 3)} {l.uom}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(l.rate)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{l.gstRate}%</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(l.taxableAmount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end justify-end gap-3 border-t border-order-200 p-4">
        {row.stage === 'NEW' && (
          <>
            <label className="text-xs">
              <span className="label">Arrives at</span>
              <select className="input min-h-[40px]" value={godownId || active[0]?.id || ''} onChange={(e) => setGodownId(e.target.value)}>
                {active.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="label">Inspected by</span>
              <select className="input min-h-[40px]" value={assignedTo || checkers[0]?.id || ''} onChange={(e) => setAssignedTo(e.target.value)}>
                {checkers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName.split(' (')[0]}
                  </option>
                ))}
              </select>
            </label>
            <Button disabled={receive.isPending || unmatched.length > 0} title={unmatched.length ? 'Choose our product for every line first' : undefined} onClick={() => receive.mutate(undefined, { onSuccess: (r) => toast.success(`Received as ${r.grnNo}: the godown inspects it next.`) })}>
              <ArrowDownToLine className="h-4 w-4" /> Receive
            </Button>
          </>
        )}
        {row.stage === 'AWAITING_INSPECTION' && (
          <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
            <PackageCheck className="h-4 w-4" /> Waiting for the godown to inspect {row.grnNo}.
          </span>
        )}
        {row.stage === 'TO_BILL' && (
          <Button disabled={bill.isPending} onClick={() => void enterBill()}>
            <FileCheck2 className="h-4 w-4" /> Enter bill from this invoice
          </Button>
        )}
        {row.stage === 'BILLED' && (
          <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> Billed as {row.billRef}.
          </span>
        )}
      </div>
    </li>
  );
}
