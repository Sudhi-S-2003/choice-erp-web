// E: supplier master — GSTIN (check digit, state code → IGST when inter-state), contact, payment terms
// and the opening payable carried from Tally — with each supplier's payable and overdue.
import { ChevronRight, Plus, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, EmptyState, Modal, PageHeader, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useSuppliers } from '../../hooks/useApi';
import { formatDate, formatINR } from '../../lib/format';
import { stateName } from '../../lib/gstStates';
import { api } from '../../services/api';
import { localDate } from '../../services/orders';
import type { SupplierView } from '../../services/payables';
import { supplierSchema } from '../../services/schemas';
import { toast } from '../../store/toast';

export default function Suppliers() {
  const { data: suppliers = [] } = useSuppliers();
  const navigate = useNavigate();
  const actor = useActor();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Suppliers"
        subtitle="Supplier master with payables. Open a supplier for the ledger, ageing and payments."
        actions={
          actor.heldCan(DEMO_ACCESS.supplierManage) && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add supplier
            </Button>
          )
        }
      />
      {suppliers.length === 0 ? (
        <EmptyState icon={<Truck className="h-7 w-7" />} title="No suppliers yet" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-3 py-3">GSTIN · state</th>
                <th className="px-3 py-3 text-right">Terms</th>
                <th className="px-3 py-3 text-right">Open POs</th>
                <th className="px-3 py-3 text-right">Payable</th>
                <th className="px-3 py-3 text-right">Overdue</th>
                <th className="px-3 py-3">Next due</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} onClick={() => navigate(`/purchase/suppliers/${s.id}`)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{s.name}</div>
                    <div className="text-xs text-slate-500">
                      {s.code} · {s.city} · {s.phone}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-mono text-xs">{s.gstin}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                      {stateName(s.stateCode)} {s.interState && <Badge tone="violet">IGST</Badge>}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{s.paymentTermsDays} d</td>
                  <td className="px-3 py-3 text-right tabular-nums">{s.openPos || '—'}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatINR(s.outstanding)}</td>
                  <td className={cx('px-3 py-3 text-right tabular-nums', s.overdue > 0 ? 'font-semibold text-rose-700' : 'text-slate-300')}>
                    {s.overdue > 0 ? formatINR(s.overdue) : '—'}
                    {s.overdue > 0 && <div className="text-xs font-normal">oldest {s.oldestOverdueDays} d</div>}
                  </td>
                  <td className="px-3 py-3 text-slate-600">{s.nextDue ? formatDate(s.nextDue) : '—'}</td>
                  <td className="px-2 py-3 text-slate-300">
                    <ChevronRight className="h-4 w-4" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SupplierForm open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

const FIELDS = [
  ['name', 'Name', 'Malabar Spices (DEMO)'],
  ['gstin', 'GSTIN', '32AAKFS7707Q1ZK'],
  ['address', 'Address', 'Market Road'],
  ['city', 'City', 'Kozhikode'],
  ['phone', 'Phone', '9847000111'],
  ['email', 'E-mail', 'orders@supplier.demo'],
] as const;

/** Add or edit a supplier. The same Zod rules as the service give field-level messages. */
export function SupplierForm({ open, onClose, supplier }: { open: boolean; onClose: () => void; supplier?: SupplierView }) {
  const actor = useActor();
  const blank = () => ({
    name: supplier?.name ?? '',
    gstin: supplier?.gstin ?? '',
    address: supplier?.address ?? '',
    city: supplier?.city ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    paymentTermsDays: String(supplier?.paymentTermsDays ?? 30),
    openingBalance: String(supplier?.openingBalance ?? 0),
    openingAsOf: supplier?.openingAsOf ?? localDate(),
  });
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (open) setF(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, supplier?.id]);
  const body = { ...f, paymentTermsDays: Number(f.paymentTermsDays), openingBalance: Number(f.openingBalance) || 0 };
  const check = supplierSchema.safeParse(body);
  const errors: Record<string, string> = {};
  if (!check.success) for (const i of check.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
  const save = useAction(() => (supplier ? api.updateSupplier(supplier.id, body, actor.id) : api.createSupplier(body, actor.id)));
  const touched = (k: string) => (f as Record<string, string>)[k] !== '';
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={supplier ? `Edit ${supplier.code}` : 'Add supplier'}
      subtitle="The GSTIN's check digit is verified; its state code decides CGST + SGST or IGST on purchases."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button disabled={!check.success || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: (s) => (toast.success(`${s.code} ${s.name} saved.`), onClose()) })}>
            Save supplier
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([k, label, ph]) => (
          <label key={k} className={k === 'name' || k === 'address' ? 'sm:col-span-2' : ''}>
            <span className="label">{label}</span>
            <input className={cx('input', k === 'gstin' && 'font-mono uppercase', touched(k) && errors[k] && 'border-rose-400')} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} />
            {touched(k) && errors[k] && <span className="mt-1 block text-xs text-rose-600">{errors[k]}</span>}
            {k === 'gstin' && f.gstin.length >= 2 && !errors.gstin && <span className="mt-1 block text-xs text-slate-500">{stateName(f.gstin.slice(0, 2))}</span>}
          </label>
        ))}
        <label>
          <span className="label">Payment terms (days)</span>
          <input type="number" min={0} className="input text-right" value={f.paymentTermsDays} onChange={(e) => setF({ ...f, paymentTermsDays: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">Opening payable ₹</span>
            <input type="number" min={0} className="input text-right" value={f.openingBalance} onChange={(e) => setF({ ...f, openingBalance: e.target.value })} />
          </label>
          <label>
            <span className="label">As of</span>
            <input type="date" className="input" value={f.openingAsOf} max={localDate()} onChange={(e) => setF({ ...f, openingAsOf: e.target.value })} />
          </label>
        </div>
      </div>
    </Modal>
  );
}
