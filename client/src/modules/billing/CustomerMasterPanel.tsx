// A2: the customer's channel (invoice series and default price level) and collection owner, on the customer ledger.
// Billing or the supervisor changes the default channel (with a reason); the supervisor changes the owner (with a
// reason). Both are audited; an owner change is a Tally group change that A5's sync applies later.
import { Hash, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Modal, Segmented } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOwners } from '../../hooks/useApi';
import { api } from '../../services/api';
import { CHANNEL_LABEL, CHANNEL_SOURCE_LABEL, CHANNELS } from '../../services/channels';
import { ownerLabel, UNASSIGNED, UNASSIGNED_GROUP } from '../../services/owners';
import type { CustomerView } from '../../services/views';
import { toast } from '../../store/toast';
import type { Channel } from '../../types';

export function CustomerMasterPanel({ customer: c }: { customer: CustomerView }) {
  const actor = useActor();
  const { data: ownerData } = useOwners();
  const owners = ownerData?.owners ?? [];
  const canChannel = actor.can(DEMO_ACCESS.customerManage);
  const canOwner = actor.can(DEMO_ACCESS.ownerAssign);
  const [edit, setEdit] = useState<'channel' | 'owner' | null>(null);
  const [channel, setChannel] = useState<Channel>(c.channel);
  const [owner, setOwner] = useState(c.ownerId ?? UNASSIGNED);
  const [reason, setReason] = useState('');
  const saveChannel = useAction(() => api.setCustomerChannel(c.id, channel, reason, actor.id));
  const saveOwner = useAction(() => api.assignOwner([c.id], owner === UNASSIGNED ? null : owner, reason, actor.id));
  const open = (what: 'channel' | 'owner') => {
    setChannel(c.channel);
    setOwner(c.ownerId ?? UNASSIGNED);
    setReason('');
    setEdit(what);
  };
  const done = (msg: string) => {
    toast.success(msg);
    setEdit(null);
  };

  return (
    <section className="card grid gap-4 p-5 sm:grid-cols-2">
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Hash className="h-3.5 w-3.5" /> Channel · invoice series
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">{CHANNEL_LABEL[c.channel]}</span>
          <Badge tone="indigo">{c.seriesPrefix}-</Badge>
          {c.channelSource && <span className="text-xs text-slate-500">{CHANNEL_SOURCE_LABEL[c.channelSource]}</span>}
          {canChannel && !c.sisterCompany && (
            <Button size="sm" variant="ghost" onClick={() => open('channel')}>
              Change
            </Button>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500">Picks the invoice series and the default price level. Billing can bill one order on another channel, with a reason.</p>
      </div>
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <UserRound className="h-3.5 w-3.5" /> Collection owner
        </div>
        {c.sisterCompany ? (
          <span className="text-sm text-slate-500">None (the sister company's ledger)</span>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className={c.owner ? 'text-sm font-semibold text-slate-900' : 'text-sm text-slate-500'}>{ownerLabel(c.owner)}</span>
              {canOwner && owners.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => open('owner')}>
                  Change
                </Button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Tally group: <span className="font-mono">{c.tallyGroup ?? UNASSIGNED_GROUP}</span>
              {c.tallyGroupPending && (
                <>
                  {' '}→ <span className="font-mono">{c.tallyGroupPending}</span> <Badge tone="amber">at the next Tally sync (A5)</Badge>
                </>
              )}
            </p>
          </>
        )}
      </div>

      <Modal
        open={edit === 'channel'}
        onClose={() => setEdit(null)}
        title={`Channel for ${c.name}`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button disabled={channel === c.channel || reason.trim().length < 3 || saveChannel.isPending} onClick={() => saveChannel.mutate(undefined, { onSuccess: () => done(`${c.name} is now ${CHANNEL_LABEL[channel]}.`) })}>
              Save channel
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <Segmented<Channel> value={channel} onChange={setChannel} options={CHANNELS.map((ch) => ({ value: ch, label: CHANNEL_LABEL[ch] }))} />
          <input className="input" placeholder="Reason (audited)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="text-xs text-slate-500">New orders follow it: their invoice series and default price level. Invoices already issued keep their numbers.</p>
        </div>
      </Modal>

      <Modal
        open={edit === 'owner'}
        onClose={() => setEdit(null)}
        title={`Collection owner for ${c.name}`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              disabled={owner === (c.ownerId ?? UNASSIGNED) || reason.trim().length < 3 || saveOwner.isPending}
              onClick={() => saveOwner.mutate(undefined, { onSuccess: () => done(`${c.name}: owner ${ownerLabel(owners.find((o) => o.id === owner))}.`) })}
            >
              Save owner
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <select aria-label="Owner" className="input" value={owner} onChange={(e) => setOwner(e.target.value)}>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {ownerLabel(o)}
              </option>
            ))}
            <option value={UNASSIGNED}>Unassigned</option>
          </select>
          <input className="input" placeholder="Reason (audited)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="text-xs text-slate-500">This moves the ledger to another Tally group: it is recorded now and synced to Tally in A5.</p>
        </div>
      </Modal>
    </section>
  );
}
