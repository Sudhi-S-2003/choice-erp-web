// A2: Rules & settings → World Market items (CTL). Every link between a product and its World Market (WM-) stock
// item in Tally: exact twins, normalised-name twins (flagged "check" until confirmed), links made by hand, WM-only
// products, and products holding World Market stock with no WM- item yet (A5 creates WM-<name>). The supervisor
// confirms a flagged link, unlinks a twin (it becomes a WM-only product) or links a WM-only product to a main one;
// every change is audited. The MD may view. Live: GET /inventory/items/world-market and its confirm, unlink and link.
// The links page on the server by cursor with its own search, link and check filters and order; the counts are the whole book's
// (page 1's).
import { Check, Link2, Store, Unlink } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { LoadFailed } from '../../components/messages';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, Modal, Pagination, ResultsRegion, SkeletonTable, cx } from '../../components/ui';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { oneOf, text } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import type { WmLinkView } from '../../api/adminViews';
import { WM_SORTS, type WmShow, type WmSort } from '../../api/settings';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useItemSearch } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useWorldMarketPage } from '../../hooks/useSupervisorPages';
import { formatQty } from '../../lib/format';
import { WM_LINK_LABEL } from '../../domain/worldMarket';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

type Show = WmShow;
const SHOWN = ['CHECK', 'WM_ONLY', 'NONE'] as const satisfies readonly Show[];

const LINK_TONE = { EXACT: 'emerald', NORMALISED: 'amber', MANUAL: 'indigo', WM_ONLY: 'violet', NONE: 'slate' } as const;
const PAGE_SIZES = [25, 50, 100] as const;
/** The service takes an unlink reason of 3 to 200 characters. */
const REASON_MIN = 3;
const REASON_MAX = 200;

/** The main product chosen for a WM-only item: kept by itself, whatever the next search finds. */
interface Target {
  id: string;
  name: string;
  sku: string;
  primaryUom: string;
  gstRate: number;
}

export default function WorldMarketItems() {
  const actor = useActor();
  const admin = useAdminActions();
  const canEdit = actor.can(DESK_ACCESS.worldMarketEdit);
  // The links shown and the search in the address (27 Nov 2026: lost on refresh and Back before)
  // The page by cursor, the order (the desk's, by name or by SKU: world-market.dto.ts) and the page size too (0.2.0 step 2a-2);
  // a new search, filter, order or size starts again at page 1
  const list = useServerList({ filters: { q: text(), show: oneOf(SHOWN, 'show') }, sorts: WM_SORTS, sort: { by: 'deskOrder', order: 'asc' }, pageSizes: PAGE_SIZES, defaultSize: PAGE_SIZES[0] });
  const f = list;
  const show: Show = f.values.show || 'ALL';
  const q = f.values.q;
  // One request when typing pauses, not one per key
  const search = useDebouncedValue(q.trim());
  const { data, error, isLoading, isFetching, refetch } = useWorldMarketPage({ ...list.query, search, show });
  // The link counts come with page 1 only: on a later page they are page 1's (the same cached answer)
  const first = useWorldMarketPage({ ...list.query, cursor: undefined, search, show }, !!list.cursor);
  const matching = list.count(data);
  const [linking, setLinking] = useState<WmLinkView | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [targetText, setTargetText] = useState('');
  const fieldId = useId();
  const confirm = useAction((id: string) => admin.confirmWmLink(id));
  const unlink = useAction(({ id, reason }: { id: string; reason: string }) => admin.unlinkWm(id, reason));
  const link = useAction(({ id, targetId }: { id: string; targetId: string }) => admin.linkWm(id, targetId));

  const rows = data?.rows ?? [];
  // Main products a WM-only item can join: a Main Location item without a WM- twin (the service re-checks unit and GST),
  // searched on the server as the supervisor types
  const targetSearch = useItemSearch(targetText, !!linking);
  const found = targetSearch.data?.rows;
  const candidates = useMemo(() => (found ?? []).filter((i) => i.wmLink !== 'WM_ONLY' && !i.wmTallyName && (!linking || i.id !== linking.itemId)), [found, linking]);
  const targetOptions = useMemo<SelectOption[]>(
    () =>
      candidates.map((i) => {
        const fits = !!linking && i.primaryUom === linking.primaryUom && i.gstRate === linking.gstRate;
        return { value: i.id, label: i.name, hint: `${i.sku} · ${i.primaryUom} · GST ${i.gstRate}%${fits ? '' : ' (unit or GST differs)'}` };
      }),
    [candidates, linking],
  );
  const pickTarget = (id: string) => {
    const i = candidates.find((c) => c.id === id);
    setTarget(i ? { id: i.id, name: i.name, sku: i.sku, primaryUom: i.primaryUom, gstRate: i.gstRate } : null);
  };
  // A new filter or search starts again at the first page (useServerList drops the cursor)
  const refine = (change: () => void) => change();

  const doUnlink = async (r: WmLinkView) => {
    const reason = await askNote({
      title: `Unlink ${r.wmTallyName} from ${r.name}?`,
      message: 'The WM- item becomes its own World Market-only product and takes the World Market stock with it. Only before that stock has been used.',
      label: 'Reason',
      confirmLabel: 'Unlink',
      tone: 'warning',
    });
    if (reason && (reason.length < REASON_MIN || reason.length > REASON_MAX)) return toast.error(`Not unlinked: the reason takes ${REASON_MIN} to ${REASON_MAX} characters.`);
    if (reason) unlink.mutate({ id: r.itemId, reason }, { onSuccess: (p) => toast.success(`${p.name} is now a World Market-only product.`) });
  };

  if (data && !data.applies) {
    return (
      <SettingsShell subtitle="World Market (WM-) stock items in Tally.">
        <section className="card p-5 text-sm text-slate-600">This company has no World Market godown: its Tally keeps every godown's stock in the plain stock items, so there are no WM- links to review.</section>
      </SettingsShell>
    );
  }

  const c = (list.cursor ? first.data?.counts : data?.counts) ?? undefined;
  return (
    <SettingsShell subtitle="Each product posts its Main stock to the plain Tally item and its World Market stock to the WM- item. Review the links A5's sync will use.">
      {/* 29 Nov 2026 (owner's review): five count tiles above the bar repeated the chips' counts and pushed a phone's list below
          the fold. The chips keep To check, WM-only and No WM- item with their counts; the links that are fine (exact twins,
          normalised-name twins, linked by hand) are one line under the bar. */}
      <SearchFilterBar
        className="mb-2"
        search={{ value: q, onChange: (v) => refine(() => f.set('q', v)), placeholder: 'Filter by name, Tally name or SKU…', label: 'Filter World Market items' }}
        chips={{
          id: 'show',
          label: 'Links to show',
          value: show === 'ALL' ? '' : show,
          onChange: (v) => refine(() => f.set('show', v as (typeof SHOWN)[number] | '')),
          options: [
            { value: 'CHECK', label: 'To check', count: c?.check ?? null },
            { value: 'WM_ONLY', label: 'WM-only', count: c?.WM_ONLY ?? null },
            { value: 'NONE', label: 'No WM- item', count: c?.NONE ?? null },
          ],
        }}
        filters={[
          {
            id: 'order',
            label: 'Order',
            value: list.sort.by === 'deskOrder' ? '' : list.sort.by,
            allLabel: 'To check first',
            options: [
              { value: 'name', label: 'By name' },
              { value: 'sku', label: 'By SKU' },
            ],
            onChange: (v) => list.onSort((v || 'deskOrder') as WmSort),
          },
        ]}
        count={{ total: matching.total, capped: matching.capped, noun: ['link', 'links'], loading: isLoading }}
        onClear={() => refine(f.clear)}
        keysName="World Market items"
      />
      {c && <p className="mb-3 text-xs text-slate-600">{wmLinkedLine(c)}</p>}
      {/* Everything the list shows takes this place (its first load, a failed read, the links, nothing matching, the pages),
          so a shorter answer never pulls the filter up while someone types */}
      <ResultsRegion aria-busy={isFetching || undefined}>
        {isLoading && <SkeletonTable columns={3} rows={6} widths={[2.6, 1, 1]} tableOnly label="Loading the World Market links…" />}
        {error && !data && (
          <div className="mb-4">
            <LoadFailed error={error} onRetry={refetch} what="the World Market links" />
          </div>
        )}
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.itemId} className={cx('card p-4', r.check && 'ring-1 ring-amber-300')}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                    <Store className="h-4 w-4 text-slate-400" /> {r.name}
                    <Badge tone={LINK_TONE[r.link]}>{WM_LINK_LABEL[r.link]}</Badge>
                    {r.check && <Badge tone="amber">Check</Badge>}
                  </div>
                  <div className="mt-1 grid gap-0.5 font-mono text-[11px] text-slate-500">
                    <span>Main → {r.mainTallyName ?? '— (no Main Location item)'}</span>
                    <span>World Market → {r.wmTallyName}{r.link === 'NONE' ? ' (A5 creates it)' : ''}</span>
                  </div>
                  {r.note && <div className="mt-1 text-xs text-amber-800">{r.note}</div>}
                  <div className="mt-1 text-xs text-slate-500">
                    {r.sku} · {r.primaryUom}{r.gstRate != null && ` · GST ${r.gstRate}%`} · stock Main {formatQty(r.stockMain, r.precision)} · World Market {formatQty(r.stockWm, r.precision)}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    {r.check && (
                      <Button
                        size="sm"
                        variant="success"
                       
                        busy={confirm.isPending && confirm.variables === r.itemId}
                        busyLabel="Confirming…"
                        onClick={() => confirm.mutate(r.itemId, { onSuccess: () => toast.success(`${r.name}: link confirmed.`) })}
                      >
                        <Check className="h-3.5 w-3.5" /> Confirm
                      </Button>
                    )}
                    {(r.link === 'EXACT' || r.link === 'NORMALISED' || r.link === 'MANUAL') && (
                      <Button
                        size="sm"
                        variant="secondary"
                        offline="pause"
                       
                        busy={unlink.isPending && unlink.variables?.id === r.itemId}
                        busyLabel="Unlinking…"
                        onClick={() => void doUnlink(r)}
                      >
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
                          setTargetText('');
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
        {data && rows.length === 0 && (
          <FilteredEmpty
            filtered={!!search || show !== 'ALL'}
            noun="links"
            onClear={() => refine(f.clear)}
            empty={{ icon: Store, title: 'No World Market links to review', description: 'No product has a World Market stock item in Tally or World Market stock.' }}
          />
        )}
        {data && (rows.length > 0 || !!list.cursor) && (
          <Pagination
            {...list.bar(data, isFetching)}
            noun="links"
            className="mt-3"
          />
        )}
      </ResultsRegion>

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
              disabled={!target}
              busy={link.isPending}
              busyLabel="Linking…"
              onClick={() =>
                linking &&
                target &&
                link.mutate({ id: linking.itemId, targetId: target.id }, { onSuccess: (p) => (setLinking(null), toast.success(`${linking.wmTallyName} is now ${p.name}'s World Market stock.`)) })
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
              {linking.primaryUom}
              {linking.gstRate != null && ` · GST ${linking.gstRate}%`}: the main product must have the same unit and GST rate, and no WM- item of its own.
            </p>
            <div>
              <label htmlFor={`${fieldId}-target`} className="label">
                Main product
              </label>
              <SearchSelect
                id={`${fieldId}-target`}
                value={target?.id ?? ''}
                onChange={pickTarget}
                options={targetOptions}
                onSearch={setTargetText}
                loading={targetSearch.isFetching}
                more={moreMatches(found?.length ?? 0, targetSearch.data?.total, targetSearch.data?.capped)}
                selectedLabel={target ? `${target.sku} — ${target.name}` : undefined}
                searchPlaceholder="Name, SKU, brand or code"
                placeholder="Search the main product…"
              />
              {target && (target.primaryUom !== linking.primaryUom || target.gstRate !== linking.gstRate) && (
                <p className="mt-1 text-xs text-rose-700">
                  {target.name} is {target.primaryUom} at GST {target.gstRate}%: the service refuses a link whose unit or GST rate differs.
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </SettingsShell>
  );
}

/**
 * The links the chips do not count, in one line under the bar: "Linked: 1,204 exact twins, 37 by normalised name, 5 by hand."
 * Every figure the five tiles showed is kept: the chips have To check, WM-only and No WM- item.
 */
export function wmLinkedLine(c: { EXACT: number; NORMALISED: number; MANUAL: number }): string {
  const n = (v: number) => v.toLocaleString('en-IN');
  return `Linked: ${n(c.EXACT)} exact twin${c.EXACT === 1 ? '' : 's'}, ${n(c.NORMALISED)} by normalised name, ${n(c.MANUAL)} by hand.`;
}
