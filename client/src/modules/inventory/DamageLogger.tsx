// Screen I.3: Standalone Ad-Hoc Damaged & Expiry Logger (prd-requirements.md §3, frontend-ui-spec.md §4.5)
import { Bug, Clock, Droplets, PackageX, ShieldOff, Box } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { shortName } from '../../components/RoleSwitcherBar';
import { Button, cx } from '../../components/ui';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useActor } from '../../hooks/useActor';
import { useAction, useDamageLogs, useGodowns, useItems } from '../../hooks/useApi';
import { round3 } from '../../lib/calc';
import { formatDateTime, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { api } from '../../services/api';
import type { ItemView } from '../../services/views';
import { toast } from '../../store/toast';
import type { DamageCategory } from '../../types';
import { ExpiryBadge } from './PickVerify';

export const DAMAGE_CATEGORIES: { value: DamageCategory; label: string; icon: ReactNode }[] = [
  { value: 'PEST_DAMAGE', label: 'Pest Damage', icon: <Bug className="h-5 w-5" /> },
  { value: 'CARTON_CRUSHED', label: 'Carton Crushed', icon: <Box className="h-5 w-5" /> },
  { value: 'LEAKING', label: 'Liquid Leaking', icon: <Droplets className="h-5 w-5" /> },
  { value: 'SEAL_BROKEN', label: 'Seal Tampered', icon: <ShieldOff className="h-5 w-5" /> },
  { value: 'EXPIRED', label: 'Expired', icon: <Clock className="h-5 w-5" /> },
];

const categoryLabel = (c: DamageCategory) => DAMAGE_CATEGORIES.find((x) => x.value === c)?.label ?? c;

export default function DamageLogger() {
  const actor = useActor();
  const { data: godowns = [] } = useGodowns();
  const { data: items = [] } = useItems('');
  const { data: logs = [] } = useDamageLogs();
  const [godownId, setGodownId] = useState('gdn-chk');
  const [itemId, setItemId] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [category, setCategory] = useState<DamageCategory | null>(null);
  const [remarks, setRemarks] = useState('');

  const item = items.find((i) => i.id === itemId) ?? null;
  const batches = item?.batches.filter((b) => b.godownId === godownId) ?? [];
  const batch = batches.find((b) => b.id === batchId) ?? null;
  const available = batch ? round3(batch.qtyPhysical - batch.qtyReservedInProgress - batch.qtyQuarantinedDamaged) : 0;
  const q = Number(qty);
  const qtyError = qty !== '' && (q <= 0 || q > available) ? `Enter between 0 and ${formatQty(available, item?.uomPrecision ?? 0)}` : null;

  const log = useAction(() => api.logDamage({ godownId, batchId, quantity: q, category, remarks }, actor.id));

  const submit = () =>
    log.mutate(undefined, {
      onSuccess: () => {
        toast.success(
          `${formatQty(q, item!.uomPrecision)} ${item!.primaryUom} quarantined from ${batch!.batchNumber}. Available: ${formatQty(available, item!.uomPrecision)} → ${formatQty(round3(available - q), item!.uomPrecision)} ${item!.primaryUom}`,
        );
        setQty('');
        setCategory(null);
        setRemarks('');
      },
    });

  return (
    <>
    <MobileHeader subtitle="Godown · I.3" title="Damage & expiry log" />
    <MobileSheet wide>
    <div className="space-y-5">
      <section className="card space-y-5 p-5">
        <p className="-mt-1 text-sm text-slate-500">Quarantine damaged or expired goods found on the shelf so billing can never sell them.</p>
        <div>
          <span className="label">Godown</span>
          <div className="grid grid-cols-2 gap-2">
            {godowns.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setGodownId(g.id);
                  setBatchId(null);
                }}
                className={cx(
                  'min-h-[48px] rounded-lg border text-sm font-semibold',
                  godownId === g.id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600',
                )}
              >
                {g.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="label">Product</span>
          <Combobox<ItemView>
            options={items.filter((i) => i.batches.some((b) => b.godownId === godownId))}
            value={item}
            getKey={(i) => i.id}
            getLabel={(i) => `${i.sku} — ${i.name}`}
            filter={(i, query) => tokenMatch(query, i.sku, i.name)}
            onSelect={(i) => {
              setItemId(i.id);
              const first = i.batches.filter((b) => b.godownId === godownId).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0];
              setBatchId(first?.id ?? null);
            }}
            placeholder="Search item name or SKU…"
            inputClassName="min-h-[48px] text-base"
            renderOption={(i) => (
              <div className="flex justify-between gap-2">
                <span className="font-medium">{i.name}</span>
                <span className="font-mono text-xs text-slate-400">{i.sku}</span>
              </div>
            )}
          />
        </div>

        {item && (
          <div>
            <span className="label">Batch</span>
            <div className="space-y-2">
              {batches.map((b) => {
                const avail = round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);
                return (
                  <label
                    key={b.id}
                    className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}
                  >
                    <input type="radio" name="batch" className="h-4 w-4" checked={batchId === b.id} onChange={() => setBatchId(b.id)} />
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold">{b.batchNumber}</span>
                        <ExpiryBadge iso={b.expiryDate} />
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        Physical {formatQty(b.qtyPhysical, item.uomPrecision)} · Reserved {formatQty(b.qtyReservedInProgress, item.uomPrecision)} · Quarantined{' '}
                        {formatQty(b.qtyQuarantinedDamaged, item.uomPrecision)} · <b className="text-slate-800">Available {formatQty(avail, item.uomPrecision)} {item.primaryUom}</b>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {batch && (
          <>
            <label className="block">
              <span className="label">Damaged quantity ({item!.primaryUom})</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step={10 ** -(item!.uomPrecision)}
                className={cx('input-lg text-right text-lg font-bold', qtyError && 'border-rose-400')}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder={formatQty(0, item!.uomPrecision)}
              />
              {qtyError && <span className="text-xs text-rose-600">{qtyError}</span>}
            </label>
            <div>
              <span className="label">Defect classification</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DAMAGE_CATEGORIES.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setCategory(c.value)}
                    className={cx(
                      'flex min-h-[56px] items-center gap-2 rounded-lg border px-3 text-left text-sm font-semibold',
                      category === c.value ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-600',
                    )}
                  >
                    {c.icon}
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="label">Remarks</span>
              <textarea className="input text-base" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Carton crushed during pallet restack. 2 packets ruptured." />
            </label>
            <Button size="xl" variant="danger" className="w-full" disabled={!q || !!qtyError || !category || log.isPending} onClick={submit}>
              <PackageX className="h-5 w-5" /> Log Damaged Stock & Quarantine
            </Button>
          </>
        )}
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Recent damage log</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-slate-400">Nothing quarantined yet.</p>
        ) : (
          <ul className="space-y-2">
            {logs.slice(0, 15).map((l) => (
              <li key={l.id} className="card px-4 py-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{l.item.name}</span>
                  <span className="font-bold tabular-nums text-rose-700">
                    −{formatQty(l.quantity, l.item.uomPrecision)} {l.item.primaryUom}
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  {categoryLabel(l.category)} · {shortGodown(l.godown.name)} · {l.batch.batchNumber} · {l.user ? shortName(l.user.fullName) : ''} · {formatDateTime(l.loggedAt)}
                </div>
                {l.remarks && <div className="text-xs italic text-slate-600">“{l.remarks}”</div>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
    </MobileSheet>
    </>
  );
}
