// A2: the customer's channel (invoice series and default price level) and collection owner, on the customer ledger.
// Billing or the supervisor changes the default channel (with a reason); the supervisor changes the owner (with a
// reason). Both are audited; an owner change is a Tally group change that A5's sync applies later. 0.1.0 (M3): whoever
// manages the settings marks the sister company's own ledger, or takes the mark off, with a reason.
import { useQueryClient } from '@tanstack/react-query';
import { Building2, Hash, UserRound } from 'lucide-react';
import { useState } from 'react';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, ErrorBox, Modal, Segmented } from '../../components/ui';
import { useSession } from '../../auth/session';
import { useCustomerMasterActions } from '../../hooks/useCustomerMaster';
import { useOwnerSearch } from '../../hooks/useOwners';
import { COMPANIES, companyName } from '../../real/companies';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { CUSTOMER_OWNER_SCOPES, invalidateLive } from '../../hooks/liveCache';
import { useAppMutation } from '../../hooks/useAppMutation';
import { CHANNEL_LABEL, CHANNEL_SOURCE_LABEL, CHANNELS } from '../../domain/channels';
import { ownerLabel, UNASSIGNED, UNASSIGNED_GROUP } from '../../domain/owners';
import type { CustomerView } from '../../domain/views';
import type { Channel } from '../../types';

const loadLive = () => import('../../api/billingLive');

export function CustomerMasterPanel({ customer: c }: { customer: CustomerView }) {
  const actor = useActor();
  const book = useSession((s) => s.activeCompany);
  const canChannel = actor.can(DESK_ACCESS.customerManage);
  const canOwner = actor.can(DESK_ACCESS.ownerAssign);
  const canSister = actor.can(DESK_ACCESS.customerSister);
  const [edit, setEdit] = useState<'channel' | 'owner' | 'sister' | null>(null);
  // Owners in use, searched on the server, only while the dialog is open
  const [ownerText, setOwnerText] = useState('');
  const { data: ownerPage, isFetching: ownersLoading } = useOwnerSearch(ownerText, edit === 'owner');
  const owners = ownerPage?.rows ?? [];
  const [sister, setSister] = useState<string>(c.sisterCompany ?? '');
  const master = useCustomerMasterActions();
  const [channel, setChannel] = useState<Channel>(c.channel);
  const [owner, setOwner] = useState(c.ownerId ?? UNASSIGNED);
  const [reason, setReason] = useState('');
  const qc = useQueryClient();
  // A saved change closes the dialog and refreshes the customer reads (the ledger, the directory) and the owners' totals
  const saved = () => {
    setEdit(null);
    void invalidateLive(qc, ...CUSTOMER_OWNER_SCOPES);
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
  // PUT /customers/:id/sister-company: SISTER_CUSTOMER_TAKEN, CUSTOMER_INACTIVE come as sentences, shown in the dialog
  const saveSister = useAppMutation(() => master.setSisterCompany(c.id, sister || null, reason), {
    success: (r) => (r.sisterCompany ? `${r.name} is marked as ${companyName(r.sisterCompany)}'s ledger.` : `${r.name} is no longer marked as a sister company's ledger.`),
    quietError: true,
    onSuccess: saved,
  });
  const open = (what: 'channel' | 'owner' | 'sister') => {
    setSister(c.sisterCompany ?? '');
    saveSister.reset();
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
              {canOwner && (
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
      {(c.sisterCompany || canSister) && (
        <div className="sm:col-span-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Building2 className="h-3.5 w-3.5" /> Sister company
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={c.sisterCompany ? 'text-sm font-semibold text-slate-900' : 'text-sm text-slate-500'}>{c.sisterCompany ? `${companyName(c.sisterCompany)}'s ledger` : 'An ordinary customer'}</span>
            {canSister && (
              <Button size="sm" variant="ghost" onClick={() => open('sister')}>
                Change
              </Button>
            )}
          </div>
        </div>
      )}

      <Modal
        open={edit === 'sister'}
        onClose={() => setEdit(null)}
        title={`Sister company mark of ${c.name}`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button disabled={sister === (c.sisterCompany ?? '') || reason.trim().length < 3} busy={saveSister.isPending} busyLabel="Saving…" onClick={() => saveSister.mutate()}>
              Save the mark
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <Segmented<string>
            ariaLabel="Sister company"
            value={sister}
            onChange={setSister}
            options={[{ value: '', label: 'Not a sister company' }, ...Object.entries(COMPANIES).filter(([code]) => code !== book).map(([code, co]) => ({ value: code, label: co.name }))]}
          />
          <input className="input" aria-label="Reason" placeholder="Reason (audited)" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          {sister && !c.sisterCompany && (
            <p className="text-xs text-slate-600">The sister company&apos;s ledger has no collection owner and no minimum shelf life, and is billed on the Institutional channel: those change with the mark. One customer a book.</p>
          )}
          <ErrorBox error={saveSister.error} />
        </div>
      </Modal>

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
            onSearch={setOwnerText}
            loading={ownersLoading}
            more={moreMatches(owners.length, ownerPage?.total ?? 0, ownerPage?.capped)}
            selectedLabel={owner === c.ownerId ? ownerLabel(c.owner) : undefined}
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
