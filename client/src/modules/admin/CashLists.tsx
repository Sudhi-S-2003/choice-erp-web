// A4: Rules & settings → Banks & expense heads, per company. The supervisor adds, renames and retires them (a head or bank in use stays on old
// vouchers); the MD views. Demo names are invented; real names come from the local dataset. A renamed entry keeps its Tally ledger for A5.
import { Landmark, Plus, ReceiptText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Badge, Button, SectionTitle } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCashLists } from '../../hooks/useApi';
import { api } from '../../services/api';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

interface Entry {
  id: string;
  name: string;
  tallyName: string | null;
  active: boolean;
  group?: string | null;
  sampledCount?: number;
}

function ListCard({ title, icon, rows, noun, canEdit, onSave, busy }: { title: string; icon: ReactNode; rows: Entry[]; noun: string; canEdit: boolean; onSave: (body: { id?: string; name: string; active?: boolean }) => void; busy: boolean }) {
  const [q, setQ] = useState('');
  const shown = rows.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className="card p-5">
      <SectionTitle
        action={
          canEdit && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                const name = await askNote({ title: `Add a ${noun}`, label: 'Name', confirmLabel: 'Add' });
                if (name) onSave({ name });
              }}
            >
              <Plus className="h-4 w-4" /> Add
            </Button>
          )
        }
      >
        <span className="flex items-center gap-2">
          {icon} {title} · {rows.length}
        </span>
      </SectionTitle>
      {rows.length > 8 && <input className="input mb-3" placeholder={`Search ${noun}s…`} aria-label={`Search ${noun}s`} value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <span className={r.active ? 'font-medium text-slate-900' : 'text-slate-400 line-through'}>{r.name}</span>
              {r.group && <span className="ml-2 text-xs text-slate-400">{r.group}</span>}
              {!!r.sampledCount && <span className="ml-2 text-xs text-slate-400">{r.sampledCount}× in sampled cash payments</span>}
            </span>
            {canEdit && (
              <span className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="min-h-[32px] rounded px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                  onClick={async () => {
                    const name = await askNote({ title: `Rename ${r.name}`, label: 'Name', initial: r.name, confirmLabel: 'Save' });
                    if (name) onSave({ id: r.id, name });
                  }}
                >
                  Rename
                </button>
                <button type="button" className="min-h-[32px] rounded px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100" onClick={() => onSave({ id: r.id, name: r.name, active: !r.active })}>
                  {r.active ? 'Retire' : 'Use again'}
                </button>
              </span>
            )}
            {!canEdit && !r.active && <Badge>Not in use</Badge>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function CashLists() {
  const actor = useActor();
  const { data } = useCashLists();
  const canEdit = actor.can(DEMO_ACCESS.cashLists);
  const bank = useAction((body: { id?: string; name: string; active?: boolean }) => api.saveBank(body, actor.id));
  const head = useAction((body: { id?: string; name: string; active?: boolean }) => api.saveExpenseHead(body, actor.id));
  return (
    <SettingsShell wide subtitle="This company's banks for Contra vouchers and its expense heads for petty cash. Each company keeps its own lists.">
      {data && (
        <div className="grid gap-5 lg:grid-cols-2">
          <ListCard title="Banks" noun="bank" icon={<Landmark className="h-4 w-4 text-slate-400" />} rows={data.banks} canEdit={canEdit} busy={bank.isPending} onSave={(b) => bank.mutate(b, { onSuccess: () => toast.success('Bank list updated.') })} />
          <ListCard title="Expense heads" noun="head" icon={<ReceiptText className="h-4 w-4 text-slate-400" />} rows={data.heads} canEdit={canEdit} busy={head.isPending} onSave={(b) => head.mutate(b, { onSuccess: () => toast.success('Expense heads updated.') })} />
        </div>
      )}
    </SettingsShell>
  );
}
