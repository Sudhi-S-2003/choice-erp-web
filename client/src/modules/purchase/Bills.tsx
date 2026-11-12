// E: supplier bills with the 3-way check — PO rate × accepted quantity (receiving notes) against what the
// supplier billed. Differences need purchase's note or the supervisor's acceptance before payment.
// ?bill=<id> opens one (activity log links).
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Ban, CheckCircle2, FileCheck2, ReceiptText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, Modal, PageHeader, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useItems, useSupplierBills, useSuppliers, useUnbilledGrns } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { localDate } from '../../services/orders';
import type { BillView, ExpectedLine } from '../../services/payables';
import { GST_RATES } from '../../services/schemas';
import { toast } from '../../store/toast';
import { BillStatusBadge } from './shared';
import { askNote } from '../../store/noteDialog';
import { TallyChip } from '../../components/TallyChip';

type Filter = 'UNPAID' | 'SUPERVISOR' | 'ALL';

/** Stable empty list, so effects keyed on the expected lines do not re-run every render. */
const NO_LINES: ExpectedLine[] = [];

export default function Bills() {
  const { data: bills = [] } = useSupplierBills();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('UNPAID');
  const [entering, setEntering] = useState(false);
  const actor = useActor();
  const selected = bills.find((b) => b.id === params.get('bill')) ?? null;
  const shown = bills.filter((b) => (filter === 'UNPAID' ? b.pending > 0 : filter === 'SUPERVISOR' ? b.status === 'AWAITING_ACCEPTANCE' : true));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Supplier bills"
        subtitle="Enter the supplier's bill against inspected receiving notes. The 3-way check compares it with the PO rates and the accepted quantities."
        actions={
          actor.heldCan(DEMO_ACCESS.billWork) && (
            <Button onClick={() => setEntering(true)}>
              <FileCheck2 className="h-4 w-4" /> Enter supplier bill
            </Button>
          )
        }
      />
      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'UNPAID', label: `To pay · ${bills.filter((b) => b.pending > 0).length}` },
          { value: 'SUPERVISOR', label: `Awaiting supervisor · ${bills.filter((b) => b.status === 'AWAITING_ACCEPTANCE').length}` },
          { value: 'ALL', label: `All · ${bills.length}` },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState icon={<ReceiptText className="h-7 w-7" />} title="No supplier bills here" hint="Bills are entered once the godown has inspected the goods." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-4 py-3">Ref</th>
                <th className="px-3 py-3">Supplier · bill no.</th>
                <th className="px-3 py-3">Bill date</th>
                <th className="px-3 py-3">Due</th>
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-3 py-3 text-right">To pay</th>
                <th className="px-3 py-3">3-way check</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => (
                <tr key={b.id} onClick={() => setParams({ bill: b.id })} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="px-4 py-3 font-mono text-[13px] font-semibold">
                    {b.billRef}
                    <div><TallyChip kind="PURCHASE" docId={b.id} /></div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-slate-900">{b.supplier.name}</div>
                    <div className="text-xs text-slate-500">{b.supplierBillNo}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-600">{formatDate(b.billDate)}</td>
                  <td className={cx('px-3 py-3', b.pending > 0 && b.dueDate < localDate() ? 'font-semibold text-rose-700' : 'text-slate-600')}>{formatDate(b.dueDate)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatINR(b.total)}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{b.pending > 0 ? formatINR(b.pending) : <span className="font-normal text-slate-300">paid</span>}</td>
                  <td className="px-3 py-3">
                    <BillStatusBadge status={b.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <BillModal bill={selected} onClose={() => setParams({})} />
      <EnterBillModal open={entering} onClose={() => setEntering(false)} />
    </div>
  );
}

const diff = (a: number, b: number) => Math.abs(a - b) > 0.0005;

export function BillModal({ bill, onClose }: { bill: BillView | null; onClose: () => void }) {
  const actor = useActor();
  const accept = useAction((note: string) => api.acceptBill(bill!.id, note, actor.id));
  const cancel = useAction((note: string) => api.cancelBill(bill!.id, note, actor.id));
  if (!bill) return null;
  const canAccept = actor.can(DEMO_ACCESS.billAcceptDifference) && (bill.status === 'AWAITING_ACCEPTANCE' || bill.status === 'NOTED');
  const canCancel = actor.heldCan(DEMO_ACCESS.billWork) && bill.status !== 'CANCELLED' && bill.status !== 'OPENING' && bill.pending === bill.total;
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={<span className="flex flex-wrap items-center gap-2">{`${bill.billRef} · ${bill.supplier.name}`}<TallyChip kind="PURCHASE" docId={bill.id} /></span>}
      subtitle={`Supplier bill ${bill.supplierBillNo} of ${formatDate(bill.billDate)} · due ${formatDate(bill.dueDate)} · ${bill.grns.map((g) => `${g.grnNo} (${g.poNo})`).join(', ')}`}
      footer={
        <>
          {canCancel && (
            <Button
              variant="ghost"
              offline="pause"
              disabled={cancel.isPending}
              onClick={async () => {
                const note = await askNote({ title: `Cancel ${bill.billRef}?`, message: 'Its receiving notes can be billed again.', label: 'Why is it cancelled?', confirmLabel: 'Cancel bill', tone: 'danger' });
                if (note) cancel.mutate(note, { onSuccess: () => (toast.info(`${bill.billRef} cancelled; its receiving notes can be billed again.`), onClose()) });
              }}
            >
              <Ban className="h-4 w-4" /> Cancel bill
            </Button>
          )}
          {canAccept && (
            <Button
              variant="success"
              disabled={accept.isPending}
              onClick={async () => {
                const note = await askNote({ title: `Accept the difference on ${bill.billRef}?`, message: 'The bill can then be paid as billed.', label: 'Why is the difference accepted?', confirmLabel: 'Accept difference', tone: 'success' });
                if (note) accept.mutate(note, { onSuccess: () => toast.success(`${bill.billRef}: difference accepted; it can be paid.`) });
              }}
            >
              <CheckCircle2 className="h-4 w-4" /> Accept difference
            </Button>
          )}
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <BillStatusBadge status={bill.status} />
        <span className="text-slate-600">
          Total {formatINR(bill.total)} · to pay <b>{formatINR(bill.pending)}</b> · input {bill.isInterState ? `IGST ${formatINR(bill.igstAmount)}` : `CGST ${formatINR(bill.cgstAmount)} + SGST ${formatINR(bill.sgstAmount)}`}
        </span>
      </div>
      <BillLinesTable lines={bill.lines.map((l) => ({ ...l, name: l.item.name, precision: l.item.uomPrecision }))} />
      {bill.flagTexts.length > 0 && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> 3-way check differences
          </div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {bill.flagTexts.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {bill.differenceNote && <p className="mt-2 text-xs">Purchase's note: {bill.differenceNote}</p>}
          {bill.acceptedNote && (
            <p className="mt-1 text-xs">
              Accepted by {bill.acceptedByUser ? shortName(bill.acceptedByUser.fullName) : 'the supervisor'} {bill.acceptedAt ? `on ${formatDateTime(bill.acceptedAt)}` : ''}: {bill.acceptedNote}
            </p>
          )}
          {bill.status === 'AWAITING_ACCEPTANCE' && <p className="mt-2 text-xs font-semibold">Waiting for the supervisor to accept the difference before it can be paid.</p>}
        </div>
      )}
      {bill.payments.length > 0 && (
        <div className="mt-3 text-sm">
          <div className="label">Payments</div>
          {bill.payments.map((p) => (
            <div key={p.id} className="flex justify-between border-t border-slate-100 py-1.5">
              <Link to={`/purchase/payments?pay=${p.id}`} className="font-mono text-brand-700 hover:underline">
                {p.voucherNo}
              </Link>
              <span className="tabular-nums">
                {formatINR(p.amount)} · {formatDateTime(p.createdAt)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

interface LineRow {
  poLineId: string;
  name: string;
  precision: number;
  qty: number;
  rate: number;
  gstRate: number;
  lineTotal: number;
  expectedQty: number;
  expectedRate: number;
  expectedGstRate: number;
}

function BillLinesTable({ lines }: { lines: LineRow[] }) {
  const cell = (billed: string, expected: string, off: boolean) => (
    <td className={cx('px-2 py-2 text-right', off && 'bg-amber-50 font-semibold text-amber-800')}>
      {billed}
      {off && <div className="text-[11px] font-normal text-slate-500">expected {expected}</div>}
    </td>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm tabular-nums">
        <thead className="table-head">
          <tr>
            <th className="px-3 py-2">Item</th>
            <th className="px-2 py-2 text-right">Qty billed</th>
            <th className="px-2 py-2 text-right">Rate</th>
            <th className="px-2 py-2 text-right">GST</th>
            <th className="px-3 py-2 text-right">Line total</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.poLineId} className="border-t border-slate-100">
              <td className="px-3 py-2 font-medium text-slate-900">{l.name}</td>
              {cell(formatQty(l.qty, l.precision), formatQty(l.expectedQty, l.precision), diff(l.qty, l.expectedQty))}
              {cell(formatINR(l.rate), formatINR(l.expectedRate), Math.abs(l.rate - l.expectedRate) > 0.005)}
              {cell(`${l.gstRate}%`, `${l.expectedGstRate}%`, l.gstRate !== l.expectedGstRate)}
              <td className="px-3 py-2 text-right">{formatINR(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Enter a supplier bill: choose the receiving notes, key in the billed lines, see the 3-way check live. */
function EnterBillModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const actor = useActor();
  const { data: suppliers = [] } = useSuppliers();
  const { data: items = [] } = useItems('');
  const [supplierId, setSupplierId] = useState('');
  const [grnIds, setGrnIds] = useState<string[]>([]);
  const [lines, setLines] = useState<Record<string, { qty: string; rate: string; gstRate: number }>>({});
  const [head, setHead] = useState({ no: '', date: localDate(), total: '', note: '' });
  const { data: unbilled = [] } = useUnbilledGrns(supplierId);
  const { data: expected = NO_LINES } = useQuery({
    queryKey: ['expected-bill-lines', supplierId, grnIds],
    queryFn: () => api.expectedBillLines(supplierId, grnIds),
    enabled: !!supplierId && grnIds.length > 0,
    retry: false,
  });
  useEffect(() => {
    setLines(Object.fromEntries(expected.map((e) => [e.poLineId, { qty: String(e.expectedQty), rate: String(e.expectedRate), gstRate: e.expectedGstRate }])));
  }, [expected]);
  useEffect(() => {
    if (!open) {
      setSupplierId('');
      setGrnIds([]);
      setHead({ no: '', date: localDate(), total: '', note: '' });
    }
  }, [open]);

  const body = useMemo(
    () => ({
      supplierId,
      supplierBillNo: head.no || '—',
      billDate: head.date,
      grnIds,
      lines: expected.map((e) => ({ poLineId: e.poLineId, qty: Number(lines[e.poLineId]?.qty) || 0, rate: Number(lines[e.poLineId]?.rate) || 0, gstRate: lines[e.poLineId]?.gstRate ?? e.expectedGstRate })),
      supplierTotal: head.total === '' ? undefined : Number(head.total),
      note: head.note,
    }),
    [supplierId, head, grnIds, expected, lines],
  );
  const { data: check, error } = useQuery({ queryKey: ['bill-check', body], queryFn: () => api.previewBill(body), enabled: expected.length > 0, retry: false, placeholderData: (p) => p });
  const enter = useAction(() => api.enterBill({ ...body, supplierBillNo: head.no }, actor.id));
  const name = (itemId: string) => items.find((i) => i.id === itemId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Enter supplier bill"
      subtitle="Quantities and rates start from the receiving notes and the PO; change them to what the supplier billed."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            disabled={!head.no.trim() || !check || !!error || enter.isPending}
            onClick={() =>
              enter.mutate(undefined, {
                onSuccess: (b) => {
                  toast[b.status === 'AWAITING_ACCEPTANCE' ? 'warning' : 'success'](
                    `${b.billRef} entered${b.status === 'AWAITING_ACCEPTANCE' ? ' — differences wait for the supervisor' : b.status === 'NOTED' ? ' with your note on the differences' : ': matches the PO and receipts'}.`,
                  );
                  onClose();
                },
              })
            }
          >
            <FileCheck2 className="h-4 w-4" /> Enter bill
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="label">Supplier</span>
          <select
            className="input"
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setGrnIds([]);
            }}
          >
            <option value="">Choose a supplier…</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Supplier bill no.</span>
          <input className="input" value={head.no} onChange={(e) => setHead({ ...head, no: e.target.value })} placeholder="KCC/26-27/0918" />
        </label>
        <label>
          <span className="label">Bill date</span>
          <input type="date" className="input" value={head.date} max={localDate()} onChange={(e) => setHead({ ...head, date: e.target.value })} />
        </label>
      </div>
      {supplierId && (
        <div className="mt-4">
          <div className="label">Receiving notes on this bill</div>
          {unbilled.length === 0 ? (
            <p className="text-sm text-slate-500">No inspected, unbilled receiving notes for this supplier.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {unbilled.map((g) => (
                <label key={g.id} className={cx('flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm', grnIds.includes(g.id) ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                  <input type="checkbox" checked={grnIds.includes(g.id)} onChange={(e) => setGrnIds((xs) => (e.target.checked ? [...xs, g.id] : xs.filter((x) => x !== g.id)))} />
                  <span>
                    <span className="font-mono font-semibold">{g.grnNo}</span>
                    <span className="block text-xs text-slate-500">
                      {g.poNo} · {g.supplierDocNo}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {expected.length > 0 && (
        <>
          <table className="mt-4 w-full text-sm tabular-nums">
            <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2">Item</th>
                <th className="text-right">Accepted × PO rate</th>
                <th className="w-28 text-right">Qty billed</th>
                <th className="w-28 text-right">Rate billed</th>
                <th className="w-24 text-right">GST</th>
              </tr>
            </thead>
            <tbody>
              {expected.map((e) => {
                const it = name(e.itemId);
                const l = lines[e.poLineId] ?? { qty: '', rate: '', gstRate: e.expectedGstRate };
                const set = (p: Partial<typeof l>) => setLines((xs) => ({ ...xs, [e.poLineId]: { ...l, ...p } }));
                return (
                  <tr key={e.poLineId} className="border-t border-slate-100">
                    <td className="py-2">
                      <div className="font-medium text-slate-900">{it?.name}</div>
                      <div className="text-xs text-slate-500">{e.poNo}</div>
                    </td>
                    <td className="text-right text-slate-600">
                      {formatQty(e.expectedQty, it?.uomPrecision ?? 0)} × {formatINR(e.expectedRate)} · {e.expectedGstRate}%
                    </td>
                    <td className="pl-2">
                      <input type="number" min={0} className={cx('input text-right', diff(Number(l.qty), e.expectedQty) && 'border-amber-400 bg-amber-50')} value={l.qty} onChange={(x) => set({ qty: x.target.value })} aria-label={`${it?.name} quantity billed`} />
                    </td>
                    <td className="pl-2">
                      <input type="number" min={0} step="0.01" className={cx('input text-right', Math.abs(Number(l.rate) - e.expectedRate) > 0.005 && 'border-amber-400 bg-amber-50')} value={l.rate} onChange={(x) => set({ rate: x.target.value })} aria-label={`${it?.name} rate billed`} />
                    </td>
                    <td className="pl-2">
                      <select className={cx('input text-right', l.gstRate !== e.expectedGstRate && 'border-amber-400 bg-amber-50')} value={l.gstRate} onChange={(x) => set({ gstRate: Number(x.target.value) })} aria-label={`${it?.name} GST billed`}>
                        {GST_RATES.map((r) => (
                          <option key={r} value={r}>
                            {r}%
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_300px]">
            <div className="space-y-3">
              {error ? (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{(error as Error).message}</p>
              ) : check && check.flags.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4" /> 3-way check: {check.flags.length} difference(s), {formatINR(check.total - check.expectedTotal)} vs PO × accepted
                  </div>
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {check.flags.map((f, i) => (
                      <li key={i}>
                        {f.kind === 'TOTAL' ? 'Bill total' : `${{ QTY: 'Quantity', RATE: 'Rate', TAX: 'GST rate' }[f.kind]} · ${name(f.itemId ?? '')?.name}`}: expected {f.kind === 'TAX' ? `${f.expected}%` : f.kind === 'QTY' ? f.expected : formatINR(f.expected)}, billed{' '}
                        {f.kind === 'TAX' ? `${f.billed}%` : f.kind === 'QTY' ? f.billed : formatINR(f.billed)} ({f.amount >= 0 ? '+' : '−'}
                        {formatINR(Math.abs(f.amount))})
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 block">
                    <span className="label text-amber-800">Your note on the differences (or leave it for the supervisor to accept)</span>
                    <textarea className="input" rows={2} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} placeholder="Price rise agreed by phone; debit note requested for 6 damaged packs" />
                  </label>
                </div>
              ) : check ? (
                <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" /> Matches the PO rates and the accepted quantities.
                </p>
              ) : null}
              <label className="block w-60">
                <span className="label">Total on the supplier's bill (optional)</span>
                <input type="number" min={0} step="0.01" className="input text-right" value={head.total} onChange={(e) => setHead({ ...head, total: e.target.value })} placeholder={check ? String(check.total) : ''} />
              </label>
            </div>
            {check && (
              <div className="rounded-xl bg-slate-50 p-4 text-sm ring-1 ring-inset ring-slate-200">
                {[
                  ['Taxable value', check.subtotal],
                  ...(check.isInterState ? [['Input IGST', check.igstAmount]] : [['Input CGST', check.cgstAmount], ['Input SGST', check.sgstAmount]]),
                  ['Round-off', check.roundOff],
                ].map(([k, v]) => (
                  <div key={k as string} className="flex justify-between py-0.5">
                    <span className="text-slate-500">{k}</span>
                    <span className="tabular-nums">{formatINR(v as number)}</span>
                  </div>
                ))}
                <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-2">
                  <span className="font-semibold">Bill total</span>
                  <span className="font-display text-xl font-bold tabular-nums">{formatINR(check.total)}</span>
                </div>
                <div className="mt-1 text-xs text-slate-500">PO × accepted: {formatINR(check.expectedTotal)}</div>
              </div>
            )}
          </div>
        </>
      )}
      {supplierId && grnIds.length > 0 && expected.length === 0 && <Badge tone="amber">Loading the receiving notes…</Badge>}
    </Modal>
  );
}
