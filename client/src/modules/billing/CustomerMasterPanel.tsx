// A2: the customer's channel (invoice series and default price level) and collection owner, on the customer ledger.
// Billing or the supervisor changes the default channel (with a reason); the supervisor changes the owner (with a
// reason). Both are audited; an owner change is a Tally group change that A5's sync applies later.
import { useQueryClient } from '@tanstack/react-query';
import { Hash, UserRound } from 'lucide-react';
import { useState } from 'react';
import { SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, Modal, Segmented } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { LIVE, useOwners } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { CHANNEL_LABEL, CHANNEL_SOURCE_LABEL, CHANNELS } from '../../domain/channels';
import { ownerLabel, UNASSIGNED, UNASSIGNED_GROUP } from '../../domain/owners';
import type { CustomerView } from '../../domain/views';
import type { Channel } from '../../types';

const loadLive = () => import('../../api/billingLive');

export function CustomerMasterPanel({ customer: c }: { customer: CustomerView }) {
  const actor = useActor();
  const { data: ownerData } = useOwners();
  const owners = ownerData?.owners ?? [];
  const canChannel = actor.can(DESK_ACCESS.customerManage);
  const canOwner = actor.can(DESK_ACCESS.ownerAssign);
  const [edit, setEdit] = useState<'channel' | 'owner' | null>(null);
  const [channel, setChannel] = useState<Channel>(c.channel);
  const [owner, setOwner] = useState(c.ownerId ?? UNASSIGNED);
  const [reason, setReason] = useState('');
  const qc = useQueryClient();
  // A saved change closes the dialog and refreshes every live read (the ledger, the directory, the owners' totals)
  const saved = () => {
    setEdit(null);
    void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE });
  };
  // PUT /customers/:id/channel (customer:manage), with a reason: the answer names the new series
  const saveChannel = useAppMutation(async () => (await loadLive()).setCustomerChannel(c.id, channel, reason), {
    success: (r) => `${r.name} is now ${CHANNEL_LABEL[channel]} (${r.seriesPrefix}- series).`,
    failure: 'Channel not changed',
    onSuccess: saved,
  });
  // PUT /customers/owner (customer:owner_assign) with this one customer
  const saveOwner = useAppMutation(async () => (await loadLive()).assignCustomerOwner([c.id], owner === UNASSIGNED ? null : owner, reason), {
    success: (r) => `${c.name}: owner ${ownerLabel(r.owner)}.`,
    failure: 'Owner not changed',
    onSuccess: saved,
  });
  const open = (what: 'channel' | 'owner') => {
    setChannel(c.channel);
    setOwner(c.ownerId ?? UNASSIGNED);
    setReason('');
    setEdit(what);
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
                  {' '}→ <span className="font-mono">{c.tallyGroupPending}</span> <Badge tone="amber">at the next Tally sync</Badge>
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
            <Button disabled={channel === c.channel || reason.trim().length < 3} busy={saveChannel.isPending} busyLabel="Saving…" onClick={() => saveChannel.mutate()}>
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
              disabled={owner === (c.ownerId ?? UNASSIGNED) || reason.trim().length < 3}
              busy={saveOwner.isPending}
              busyLabel="Saving…"
              onClick={() => saveOwner.mutate()}
            >
              Save owner
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <SearchSelect
            ariaLabel="Owner"
            value={owner}
            onChange={setOwner}
            // Each with the Tally group the ledger moves to
            options={[...owners.map((o) => ({ value: o.id, label: ownerLabel(o), hint: o.tallyGroup })), { value: UNASSIGNED, label: 'Unassigned', hint: UNASSIGNED_GROUP }]}
          />
          <input className="input" placeholder="Reason (audited)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="text-xs text-slate-500">This moves the ledger to another Tally group: it is recorded now and reaches Tally at the next sync.</p>
        </div>
      </Modal>
    </section>
  );
}
