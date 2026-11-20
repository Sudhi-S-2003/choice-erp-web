// A4: Rules & settings → Banks & expense heads, per company (GET /office-cash/lists, PUT /office-cash/banks and /heads).
// The supervisor adds, renames and retires them (a head or bank in use stays on old vouchers); the MD views. A renamed
// entry keeps its Tally ledger.
import { Landmark, Loader2, Plus, ReceiptText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, SectionTitle, SkeletonTable } from '../../components/ui';
import type { CashListBody } from '../../api/settings';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useCashLists } from '../../hooks/useApi';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

interface Entry {
  id: string;
  name: string;
  active: boolean;
  group?: string | null;
  sampledCount?: number | null;
}

type EntryBody = CashListBody;
/** The services take a name of up to 120 characters. */
const NAME_MAX = 120;

/** The name typed, or null (with a message) when it is too long. */
const nameOf = (typed: string | null) => {
  if (!typed) return null;
  if (typed.length <= NAME_MAX) return typed;
  toast.error(`Not saved: a name is at most ${NAME_MAX} characters (this one has ${typed.length}).`);
  return null;
};

/** What a save did, for its message ("Bank renamed to HDFC Bank."). */
const savedText = (what: string, b: EntryBody) =>
  !b.id ? `${what} ${b.name} added.` : b.active === undefined ? `${what} renamed to ${b.name}.` : b.active ? `${b.name} is in use again.` : `${b.name} retired; vouchers that used it keep it.`;

/** `pending`: the save on its way (its body), so its own button shows the spinner. */
function ListCard({ title, icon, rows, noun, canEdit, onSave, pending }: { title: string; icon: ReactNode; rows: Entry[]; noun: string; canEdit: boolean; onSave: (body: EntryBody) => void; pending: EntryBody | undefined }) {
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
              disabled={!!pending}
              busy={!!pending && !pending.id}
              busyLabel="Adding…"
              onClick={async () => {
                const name = nameOf(await askNote({ title: `Add a ${noun}`, label: 'Name', confirmLabel: 'Add' }));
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
      {/* No box of its own: the page is the one scroller (the search above narrows a long list) */}
      <ul className="divide-y divide-slate-100">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <span className={r.active ? 'font-medium text-slate-900' : 'text-slate-400 line-through'}>{r.name}</span>
              {r.group && <span className="ml-2 text-xs text-slate-400">{r.group}</span>}
              {!!r.sampledCount && <span className="ml-2 text-xs text-slate-400">{r.sampledCount}× in sampled cash payments</span>}
            </span>
            {canEdit && (
              <span className="flex shrink-0 items-center gap-1">
                {pending?.id === r.id ? (
                  <span className="inline-flex min-h-[32px] items-center gap-1 px-2 text-xs font-semibold text-slate-500" role="status">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Saving…
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!!pending}
                      className="min-h-[32px] rounded px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={async () => {
                        const name = nameOf(await askNote({ title: `Rename ${r.name}`, label: 'Name', initial: r.name, confirmLabel: 'Save' }));
                        if (name && name !== r.name) onSave({ id: r.id, name });
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={!!pending}
                      className="min-h-[32px] rounded px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={() => onSave({ id: r.id, name: r.name, active: !r.active })}
                    >
                      {r.active ? 'Retire' : 'Use again'}
                    </button>
                  </>
                )}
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
  const admin = useAdminActions();
  const { data, error, isLoading, refetch } = useCashLists();
  const canEdit = actor.can(DESK_ACCESS.cashLists);
  const bank = useAction((body: EntryBody) => admin.saveBank(body));
  const head = useAction((body: EntryBody) => admin.saveExpenseHead(body));
  return (
    <SettingsShell wide subtitle="This company's banks for Contra vouchers and its expense heads for petty cash. Each company keeps its own lists.">
      {isLoading && (
        <div className="grid gap-5 lg:grid-cols-2">
          <SkeletonTable columns={2} rows={4} widths={[2, 1]} tableOnly label="Loading the banks…" />
          <SkeletonTable columns={2} rows={4} widths={[2, 1]} tableOnly label="Loading the expense heads…" />
        </div>
      )}
      {error && !data && <LoadFailed error={error} onRetry={refetch} what="the banks and expense heads" />}
      {data && (
        // Each card as tall as its own list: a long list of heads does not stretch the banks' card beside it
        <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
          <ListCard title="Banks" noun="bank" icon={<Landmark className="h-4 w-4 text-slate-400" />} rows={data.banks} canEdit={canEdit} pending={bank.isPending ? bank.variables : undefined} onSave={(b) => bank.mutate(b, { onSuccess: () => toast.success(savedText('Bank', b)) })} />
          <ListCard title="Expense heads" noun="head" icon={<ReceiptText className="h-4 w-4 text-slate-400" />} rows={data.heads} canEdit={canEdit} pending={head.isPending ? head.variables : undefined} onSave={(b) => head.mutate(b, { onSuccess: () => toast.success(savedText('Expense head', b)) })} />
        </div>
      )}
    </SettingsShell>
  );
}
