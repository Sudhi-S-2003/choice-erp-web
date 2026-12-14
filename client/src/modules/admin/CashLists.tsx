// A4: Rules & settings → Banks & expense heads, per company (GET /office-cash/lists, PUT /office-cash/banks and /heads).
// The supervisor adds, changes and retires them (a head or bank in use stays on old vouchers); the MD views. A renamed
// entry keeps its Tally ledger: the ledger a Contra or petty voucher posts to, and a head's Tally group, are fields of
// their own (0.1.0, M11).
import { Landmark, Loader2, Plus, ReceiptText } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { LoadFailed } from '../../components/messages';
import { text, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, ButtonKey, Field, Dialog, ErrorBox, SectionTitle, SkeletonTable } from '../../components/ui';
import type { CashListBody } from '../../api/settings';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useCashLists } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { confirmDelete, type DeleteRequest } from '../../store/confirm';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

interface Entry {
  id: string;
  name: string;
  active: boolean;
  tallyName?: string | null;
  group?: string | null;
  sampledCount?: number | null;
}

type EntryBody = CashListBody;
/** The services take a name of up to 120 characters. */
const NAME_MAX = 120;
/** And a Tally ledger or group name of up to 200. */
const TALLY_MAX = 200;

/** What a save did, for its message ("HDFC Bank saved."). */
const savedText = (what: string, b: EntryBody) =>
  !b.id ? `${what} ${b.name} added.` : b.active === undefined ? `${b.name} saved.` : b.active ? `${b.name} is in use again.` : `${b.name} retired; vouchers that used it keep it.`;

/** Add or change one entry: its name, the Tally ledger it posts to and, for a head, the Tally group the ledger sits under. */
function EntryDialog({ noun, entry, withGroup, onSave, onClose }: { noun: string; entry: Entry | null; withGroup: boolean; onSave: (body: EntryBody) => Promise<{ name: string }>; onClose: () => void }) {
  const start = { name: entry?.name ?? '', tallyName: entry?.tallyName ?? '', group: entry?.group ?? '' };
  const [f, setF] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = (Object.keys(start) as (keyof typeof start)[]).some((k) => f[k].trim() !== start[k]);
  const body: EntryBody = { ...(entry ? { id: entry.id } : {}), name: f.name.trim(), tallyName: f.tallyName, ...(withGroup ? { group: f.group } : {}) };
  // DUPLICATE_NAME and DUPLICATE_TALLY_NAME come as sentences, shown here
  const save = useAppMutation(() => onSave(body), { quietError: true });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (!body.name) return setProblem('Give it a name.');
    if (!dirty) return onClose();
    setProblem(null);
    save.mutate(undefined, {
      onSuccess: () => {
        toast.success(savedText(noun === 'bank' ? 'Bank' : 'Expense head', body));
        onClose();
      },
    });
  };
  useKeys('Cash list entry', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      dismissible={!save.isPending}
      title={entry ? `Change ${entry.name}` : noun === 'bank' ? 'Add a bank' : 'Add an expense head'}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="cash-list-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            {entry ? 'Save' : 'Add'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="cash-list-form" noValidate onSubmit={submit} className="grid gap-4">
        <Field label="Name">
          <input className="input" value={f.name} maxLength={NAME_MAX} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" data-autofocus />
        </Field>
        <Field label="Tally ledger (optional)" hint={noun === 'bank' ? 'The ledger a Contra posts to. Two banks cannot share one.' : 'The ledger a petty voucher debits. Two heads cannot share one.'}>
          <input className="input font-mono" value={f.tallyName} maxLength={TALLY_MAX} onChange={(e) => setF({ ...f, tallyName: e.target.value })} autoComplete="off" />
        </Field>
        {withGroup && (
          <Field label="Tally group (optional)" hint="Where the ledger sits in Tally, as Indirect Expenses.">
            <input className="input font-mono" value={f.group} maxLength={TALLY_MAX} onChange={(e) => setF({ ...f, group: e.target.value })} autoComplete="off" />
          </Field>
        )}
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <ErrorBox error={save.error} />
      </form>
    </Dialog>
  );
}

/** `pending`: the save on its way (its body), so its own button shows the spinner. */
function ListCard({
  title,
  icon,
  rows,
  noun,
  canEdit,
  onSave,
  onWrite,
  pending,
}: {
  title: string;
  icon: ReactNode;
  rows: Entry[];
  noun: string;
  canEdit: boolean;
  onSave: (body: EntryBody) => void;
  onWrite: (body: EntryBody) => Promise<{ name: string }>;
  pending: EntryBody | undefined;
}) {
  // Each card's search in the address under its own key (27 Nov 2026: lost on refresh before)
  const f = useListFilters({ q: text(`${noun.replace(/[^A-Za-z]/g, '')}Q`) });
  const q = f.values.q;
  const [editing, setEditing] = useState<Entry | 'new' | null>(null);
  const words = q.trim().toLowerCase();
  const shown = rows.filter((r) => r.name.toLowerCase().includes(words) || (r.tallyName ?? '').toLowerCase().includes(words));
  return (
    <section className="card p-5">
      <SectionTitle
        action={
          canEdit && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!!pending}
              onClick={() => setEditing('new')}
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
      {/* A quick find over the card's own short list (two cards on the page, so not the bar with its Ctrl+F) */}
      {(rows.length > 8 || !!q) && <input type="search" className="input mb-3" placeholder={`Search ${noun}s…`} aria-label={`Search ${noun}s`} value={q} onChange={(e) => f.set('q', e.target.value)} />}
      {words && shown.length === 0 && <FilteredEmpty compact filtered noun={`${noun}s`} onClear={f.clear} empty={{ title: '' }} />}
      {/* No box of its own: the page is the one scroller (the search above narrows a long list) */}
      <ul className="divide-y divide-slate-100">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <span className={r.active ? 'font-medium text-slate-900' : 'text-slate-400 line-through'}>{r.name}</span>
              {r.group && <span className="ml-2 text-xs text-slate-400">{r.group}</span>}
              {!!r.sampledCount && <span className="ml-2 text-xs text-slate-400">{r.sampledCount}× in sampled cash payments</span>}
              <span className="block text-xs text-slate-500">{r.tallyName ? <>Tally ledger <span className="font-mono [overflow-wrap:anywhere]">{r.tallyName}</span></> : 'No Tally ledger set'}</span>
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
                      onClick={() => setEditing(r)}
                    >
                      Change<span className="sr-only"> {r.name}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!!pending}
                      className="min-h-[32px] rounded px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={async () => {
                        // Retiring asks first (D2-50): a bank or head is never deleted, vouchers that used it keep it
                        if (r.active && !(await confirmDelete(cashEntryDeleteWords(noun, r.name)))) return;
                        onSave({ id: r.id, name: r.name, active: !r.active });
                      }}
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
      {editing && <EntryDialog noun={noun} entry={editing === 'new' ? null : editing} withGroup={noun === 'head'} onSave={onWrite} onClose={() => setEditing(null)} />}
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
          <ListCard title="Banks" noun="bank" icon={<Landmark className="h-4 w-4 text-slate-400" />} rows={data.banks} canEdit={canEdit} pending={bank.isPending ? bank.variables : undefined} onWrite={(b) => admin.saveBank(b)} onSave={(b) => bank.mutate(b, { onSuccess: () => toast.success(savedText('Bank', b)) })} />
          <ListCard title="Expense heads" noun="head" icon={<ReceiptText className="h-4 w-4 text-slate-400" />} rows={data.heads} canEdit={canEdit} pending={head.isPending ? head.variables : undefined} onWrite={(b) => admin.saveExpenseHead(b)} onSave={(b) => head.mutate(b, { onSuccess: () => toast.success(savedText('Expense head', b)) })} />
        </div>
      )}
    </SettingsShell>
  );
}

/** The retire question for a bank or an expense head (D2-50): referenced by vouchers, so Deactivate. */
export const cashEntryDeleteWords = (noun: 'bank' | 'head' | string, name: string): DeleteRequest => ({
  what: noun === 'head' ? 'expense head' : noun,
  name,
  referenced: true,
  effect: noun === 'head' ? 'It leaves the petty cash form. Vouchers that used it keep it, and it can be used again.' : 'It leaves the Contra form. Vouchers that used it keep it, and it can be used again.',
});
