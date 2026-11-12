// A2: Rules & settings → World Market items (CTL). Every link between a product and its World Market (WM-) stock
// item in Tally: exact twins, normalised-name twins (flagged "check" until confirmed), links made by hand, WM-only
// products, and products holding World Market stock with no WM- item yet (A5 creates WM-<name>). The supervisor
// confirms a flagged link, unlinks a twin (it becomes a WM-only product) or links a WM-only product to a main one;
// every change is audited. The MD may view.
import { Check, Link2, Store, Unlink } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, Button, Modal, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useItems, useWorldMarketLinks } from '../../hooks/useApi';
import { formatQty } from '../../lib/format';
import { api } from '../../services/api';
import type { ItemView } from '../../services/views';
import { WM_LINK_LABEL, type WmLinkRow } from '../../services/worldMarket';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

type Show = 'CHECK' | 'ALL' | 'WM_ONLY' | 'NONE';

const LINK_TONE = { EXACT: 'emerald', NORMALISED: 'amber', MANUAL: 'indigo', WM_ONLY: 'violet', NONE: 'slate' } as const;
const SHOW_MAX = 200;

export default function WorldMarketItems() {
  const { data } = useWorldMarketLinks();
  const { data: items = [] } = useItems('');
  const actor = useActor();
  const canEdit = actor.can(DEMO_ACCESS.worldMarketEdit);
  const [show, setShow] = useState<Show>('ALL');
  const [q, setQ] = useState('');
  const [linking, setLinking] = useState<WmLinkRow | null>(null);
  const [target, setTarget] = useState<ItemView | null>(null);
  const confirm = useAction((id: string) => api.confirmWmLink(id, actor.id));
  const unlink = useAction(({ id, reason }: { id: string; reason: string }) => api.unlinkWm(id, reason, actor.id));
  const link = useAction(({ id, targetId }: { id: string; targetId: string }) => api.linkWm(id, targetId, actor.id));

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const k = q.trim().toLowerCase();
    return all
      .filter((r) => (show === 'ALL' ? true : show === 'CHECK' ? r.check : r.link === show))
      .filter((r) => !k || `${r.item.name} ${r.mainTallyName ?? ''} ${r.wmTallyName} ${r.item.sku}`.toLowerCase().includes(k));
  }, [data, show, q]);
  // Main products a WM-only item can join: a Main Location item without a WM- twin (the service re-checks unit and GST).
  const candidates = useMemo(() => items.filter((i) => i.wmLink !== 'WM_ONLY' && !i.wmTallyName && (!linking || i.id !== linking.item.id)), [items, linking]);

  const doUnlink = async (r: WmLinkRow) => {
    const reason = await askNote({
      title: `Unlink ${r.wmTallyName} from ${r.item.name}?`,
      message: 'The WM- item becomes its own World Market-only product and takes the World Market stock with it. Only before that stock has been used.',
      label: 'Reason',
      confirmLabel: 'Unlink',
      tone: 'warning',
    });
    if (reason) unlink.mutate({ id: r.item.id, reason }, { onSuccess: (p) => toast.success(`${p.name} is now a World Market-only product.`) });
  };

  if (data && !data.applies) {
    return (
      <SettingsShell subtitle="World Market (WM-) stock items in Tally.">
        <section className="card p-5 text-sm text-slate-600">This company has no World Market godown: its Tally keeps every godown's stock in the plain stock items, so there are no WM- links to review.</section>
      </SettingsShell>
    );
  }

  const c = data?.counts;
  return (
    <SettingsShell subtitle="Each product posts its Main stock to the plain Tally item and its World Market stock to the WM- item. Review the links A5's sync will use.">
      {c && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(
            [
              ['Exact twins', c.EXACT, 'emerald'],
              ['Normalised (check)', c.NORMALISED, 'amber'],
              ['Linked by hand', c.MANUAL, 'indigo'],
              ['World Market only', c.WM_ONLY, 'violet'],
              ['No WM- item yet', c.NONE, 'slate'],
            ] as const
          ).map(([label, n, tone]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              <span className="block text-xs text-slate-500">{label}</span>
              <span className={cx('text-lg font-semibold tabular-nums', tone === 'amber' && n > 0 ? 'text-amber-700' : 'text-slate-900')}>{n}</span>
            </div>
          ))}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented<Show>
          value={show}
          onChange={setShow}
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'CHECK', label: `To check${c?.check ? ` (${c.check})` : ''}` },
            { value: 'WM_ONLY', label: 'WM-only' },
            { value: 'NONE', label: 'No WM- item' },
          ]}
        />
        <input className="input h-9 min-w-[12rem] flex-1 py-1 text-sm" placeholder="Filter by name, Tally name or SKU…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {rows.length > SHOW_MAX && <p className="mb-2 text-xs text-slate-500">Showing {SHOW_MAX} of {rows.length}: type in the filter to narrow.</p>}
      <ul className="space-y-2">
        {rows.slice(0, SHOW_MAX).map((r) => (
          <li key={r.item.id} className={cx('card p-4', r.check && 'ring-1 ring-amber-300')}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                  <Store className="h-4 w-4 text-slate-400" /> {r.item.name}
                  <Badge tone={LINK_TONE[r.link]}>{WM_LINK_LABEL[r.link]}</Badge>
                  {r.check && <Badge tone="amber">Check</Badge>}
                </div>
                <div className="mt-1 grid gap-0.5 font-mono text-[11px] text-slate-500">
                  <span>Main → {r.mainTallyName ?? '— (no Main Location item)'}</span>
                  <span>World Market → {r.wmTallyName}{r.link === 'NONE' ? ' (A5 creates it)' : ''}</span>
                </div>
                {r.note && <div className="mt-1 text-xs text-amber-800">{r.note}</div>}
                <div className="mt-1 text-xs text-slate-500">
                  {r.item.sku} · {r.item.primaryUom} · GST {r.item.gstRate}% · stock Main {formatQty(r.stockMain, r.item.uomPrecision)} · World Market {formatQty(r.stockWm, r.item.uomPrecision)}
                </div>
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  {r.check && (
                    <Button size="sm" variant="success" disabled={confirm.isPending} onClick={() => confirm.mutate(r.item.id, { onSuccess: () => toast.success(`${r.item.name}: link confirmed.`) })}>
                      <Check className="h-3.5 w-3.5" /> Confirm
                    </Button>
                  )}
                  {(r.link === 'EXACT' || r.link === 'NORMALISED' || r.link === 'MANUAL') && (
                    <Button size="sm" variant="secondary" offline="pause" onClick={() => void doUnlink(r)}>
                      <Unlink className="h-3.5 w-3.5" /> Unlink
                    </Button>
                  )}
                  {r.link === 'WM_ONLY' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      offline="pause"
                      onClick={() => {
                        setTarget(null);
                        setLinking(r);
                      }}
                    >
                      <Link2 className="h-3.5 w-3.5" /> Link to a product
                    </Button>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {data && rows.length === 0 && <p className="text-sm text-slate-500">Nothing to show.</p>}

      <Modal
        open={!!linking}
        onClose={() => setLinking(null)}
        title={linking ? `Link ${linking.wmTallyName}` : ''}
        subtitle="Its World Market stock becomes the chosen product's; the WM-only product is removed."
        footer={
          <>
            <Button variant="ghost" onClick={() => setLinking(null)}>
              Cancel
            </Button>
            <Button
              disabled={!target || link.isPending}
              onClick={() =>
                linking &&
                target &&
                link.mutate({ id: linking.item.id, targetId: target.id }, { onSuccess: (p) => (setLinking(null), toast.success(`${linking.wmTallyName} is now ${p.name}'s World Market stock.`)) })
              }
            >
              <Link2 className="h-4 w-4" /> Link
            </Button>
          </>
        }
      >
        {linking && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">
              {linking.item.primaryUom} · GST {linking.item.gstRate}%: the main product must have the same unit and GST rate, and no WM- item of its own.
            </p>
            <Combobox<ItemView>
              options={candidates}
              value={target}
              getKey={(i) => i.id}
              getLabel={(i) => `${i.sku} — ${i.name}`}
              filter={(i, query) => tokenMatch(query, i.sku, i.name, i.tallyName ?? '')}
              onSelect={setTarget}
              placeholder="Search the main product…"
              renderOption={(i) => (
                <div className="flex justify-between gap-2">
                  <span className="font-medium text-slate-900">{i.name}</span>
                  <span className={cx('text-xs', i.primaryUom === linking.item.primaryUom && i.gstRate === linking.item.gstRate ? 'text-emerald-700' : 'text-rose-600')}>
                    {i.primaryUom} · {i.gstRate}%
                  </span>
                </div>
              )}
            />
          </div>
        )}
      </Modal>
    </SettingsShell>
  );
}
