// Blueprint Module M: configurable credit / compliance rules, editable by the supervisor.
import { Building2, Hash, Landmark, PlugZap, RefreshCw, Save, Settings2, SlidersHorizontal, Store, Tags, Upload, UsersRound, Warehouse } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { SectionNav } from '../../components/SectionNav';
import type { Permission } from '../../auth/permissions.generated';
import { Button, NumberInput, PageHeader } from '../../components/ui';
import { SkeletonForm } from '../../components/LoadingStates';
import { ErrorBox, LoadFailed, Notice } from '../../components/messages';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useSettings } from '../../hooks/useApi';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import { useAdminActions } from '../../hooks/useAdminActions';
import { toast } from '../../store/toast';

const FIELDS = [
  { key: 'creditWarnPct', label: 'Credit warning at', unit: '% of limit', hint: 'Stage 1 (Warn): the order is released but the desk and supervisor see a warning.' },
  { key: 'overdueGraceDays', label: 'Overdue grace', unit: 'days past due', hint: 'Stage 2 (Block): any bill overdue longer than this holds new credit orders for approval.' },
  { key: 'ewayThreshold', label: 'e-Way Bill threshold', unit: '₹ invoice value', hint: 'Dispatched invoices above this value get an e-Way Bill at dispatch. 0 = every dispatched bill (current policy).' },
  { key: 'nearExpiryDays', label: 'Near-expiry alert', unit: 'days', hint: 'Batches expiring within this window are flagged at billing and in the godown.' },
  { key: 'rateAlertPct', label: 'Big rate change from', unit: '% (1 to 100)', hint: 'A list price or purchase cost that moves by at least this much is marked big in Rate changes, and the supervisor is told.' },
  { key: 'changeFloat', label: 'Counter change float', unit: '₹ in the drawer', hint: 'Counted at opening and set aside at closing; kept out of the books. Takes effect from the next opening.' },
  { key: 'poApprovalLimit', label: 'Purchase order approval limit', unit: '₹ PO total', hint: 'A purchase order with a total above this needs the supervisor’s approval before it can be sent.' },
  // A3: price guards and the Tally ledgers of the invoice's discount and freight lines.
  { key: 'rateCutHoldPct', label: 'Rate cut held for approval above', unit: '% below the price', hint: 'A line rate more than this % below the price that applies (customer or list) holds the order for you. Any other rate needs billing’s reason only.' },
  { key: 'minMarginPct', label: 'Minimum margin', unit: '% of the rate', hint: 'A rate whose margin over cost is below this warns (no hold). Below cost always holds the order for you.' },
  { key: 'discountLimitAmount', label: 'Billing’s discount limit', unit: '₹ per invoice', hint: 'The largest invoice discount (after tax) billing may give without approval. 0 = no amount limit.' },
  { key: 'discountLimitPct', label: 'Billing’s discount limit', unit: '% of the invoice', hint: 'Also capped at this % of the invoice value (taxable + GST + freight). 0 = no % limit. With both set, the lower one applies.' },
  { key: 'discountLedger', label: 'Discount ledger (Tally)', unit: 'ledger name', hint: 'The after-tax discount line posts to this ledger (CTL: Trade Discount; FS: DISCOUNT ALLOWED).', text: true },
  { key: 'freightLedger', label: 'Freight ledger (Tally)', unit: 'ledger name', hint: 'The freight line posts to this ledger, untaxed (CTL: CARRIAGE OUTWARDS; FS has none, so PACKING AND FORWARDING).', text: true },
  // A4: billing's limits on credit notes and petty cash, and the ledgers cash vouchers post to.
  { key: 'creditNoteLimit', label: 'Billing’s credit note limit', unit: '₹ per note', hint: 'Billing issues a credit note alone up to this total. Above it, and for every cash refund, the note waits for you.' },
  { key: 'pettyCashLimit', label: 'Billing’s petty cash limit', unit: '₹ per voucher', hint: 'Billing pays a petty cash voucher alone up to this amount. Above it, the voucher waits for you.' },
  { key: 'officeCashLedger', label: 'Office cash ledger (Tally)', unit: 'ledger name', hint: 'Cash vouchers post against this ledger.', text: true },
  { key: 'mdCashLedger', label: 'Cash to MD ledger (Tally)', unit: 'ledger name', hint: 'Cash to the MD posts as a Payment to this ledger.', text: true },
] as const;

type Key = (typeof FIELDS)[number]['key'];

// Each tab shows for the permissions it needs (auth/deskAccess.ts). The supervisor edits; the MD views some.
const TABS = [
  { to: '/admin/settings', label: 'Credit & compliance', icon: SlidersHorizontal, need: DESK_ACCESS.rulesSettings },
  { to: '/admin/settings/company', label: 'Company master', icon: Building2, need: DESK_ACCESS.settingsView },
  { to: '/admin/settings/godowns', label: 'Godowns', icon: Warehouse, need: DESK_ACCESS.settingsView },
  { to: '/admin/settings/numbering', label: 'Document numbering', icon: Hash, need: DESK_ACCESS.numbering },
  { to: '/admin/settings/opening', label: 'Opening balances', icon: Upload, need: DESK_ACCESS.openingBalances },
  // A2: WM- links (CTL; the tab says when a company has no World Market) and collection owners.
  { to: '/admin/settings/world-market', label: 'World Market items', icon: Store, need: DESK_ACCESS.worldMarketView },
  { to: '/admin/settings/owners', label: 'Collection owners', icon: UsersRound, need: DESK_ACCESS.settingsView },
  // A3: price lists per level and customer prices (purchase edits them from its own desk).
  { to: '/admin/settings/prices', label: 'Price lists', icon: Tags, need: DESK_ACCESS.settingsView },
  // A4: per-company banks (Contra) and expense heads (petty cash).
  { to: '/admin/settings/cash', label: 'Banks & expense heads', icon: Landmark, need: DESK_ACCESS.settingsView },
  // A5: the Tally sync (the supervisor runs it, the MD views it).
  { to: '/admin/settings/tally', label: 'Tally sync', icon: RefreshCw, need: DESK_ACCESS.tallyView },
  // 0.1.0 (P6b): the connector of each Tally PC
  { to: '/admin/settings/external-apps', label: 'External apps', icon: PlugZap, need: DESK_ACCESS.externalApps },
] as const;

/** Page frame shared by the Rules & settings screens; the MD only sees the company master. */
export function SettingsShell({ subtitle, children, wide, title = 'Rules & settings' }: { subtitle: ReactNode; children: ReactNode; wide?: boolean; title?: string }) {
  const { can } = useActor();
  const tabs = TABS.filter((t) => can(t.need));
  // The header and the section tabs take the page's full width on every section, so the row is the same everywhere (29 Nov
  // 2026: inside the narrow sections' 3xl box it wrapped onto three rows, on the wide ones onto two); a form section's
  // content stays narrow below them
  return (
    <div>
      <PageHeader eyebrow="Supervisor" title={title} subtitle={subtitle} />
      <SectionNav label="Rules & settings" sections={tabs} />
      <div className={wide ? undefined : 'max-w-3xl'}>{children}</div>
    </div>
  );
}

/** Settings screens only the supervisor edits send anyone without `need` (the MD) to the company master, which they may view. */
export function AdminOnly({ need, children }: { need: readonly Permission[]; children: ReactNode }) {
  const { can } = useActor();
  return can(need) ? <>{children}</> : <Navigate to="/admin/settings/company" replace />;
}

export default function SettingsPage() {
  return (
    <AdminOnly need={DESK_ACCESS.rulesSettings}>
      <RulesForm />
    </AdminOnly>
  );
}

/** The price rules live in the order service; the rest in compliance. */
const PRICE_FIELD_KEYS: ReadonlySet<Key> = new Set(['rateCutHoldPct', 'minMarginPct', 'discountLimitAmount', 'discountLimitPct', 'discountLedger', 'freightLedger']);

function RulesForm() {
  const admin = useAdminActions();
  const { data: settings, isLoading, error, refetch } = useSettings();
  const actor = useActor();
  const [form, setForm] = useState<Record<Key, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, ''])) as Record<Key, string>);
  const [invalid, setInvalid] = useState<string | null>(null);
  useEffect(() => {
    if (settings) setForm(Object.fromEntries(FIELDS.map((f) => [f.key, String(settings[f.key] ?? '')])) as Record<Key, string>);
  }, [settings]);
  // Price rules that did not load (the read failed, or no pricing:view) are shown read-only and never saved: the form
  // would otherwise send the service's defaults over the real rules.
  const editable = (key: Key) => !PRICE_FIELD_KEYS.has(key) || settings?.priceRulesLoaded === true;
  const save = useAction(() => {
    const body: Record<string, string | number> = {};
    for (const f of FIELDS) {
      if (!editable(f.key)) continue;
      body[f.key] = 'text' in f ? form[f.key].trim() : Number(form[f.key]);
    }
    return admin.updateSettings(body, actor.id);
  });
  const submit = () => {
    // A cleared number would be sent as 0: every number is required, at zero or above
    const missing = FIELDS.find((f) => editable(f.key) && !('text' in f) && (form[f.key].trim() === '' || !(Number(form[f.key]) >= 0)));
    if (missing) {
      setInvalid(`Enter ${missing.label.toLowerCase()} (${missing.unit}), at zero or above.`);
      return;
    }
    const alert = Number(form.rateAlertPct);
    if (!Number.isInteger(alert) || alert < 1 || alert > 100) {
      setInvalid('Enter big rate change from as a whole %, 1 to 100.');
      return;
    }
    setInvalid(null);
    save.mutate(undefined, { onSuccess: () => toast.success('Rules saved: they apply to the next order, voucher or credit check.') });
  };

  if (isLoading) {
    return (
      <SettingsShell subtitle="Changes apply immediately to every desk and are written to the audit log.">
        <SkeletonForm fields={8} className="card p-5" />
      </SettingsShell>
    );
  }
  if (error || !settings) {
    return (
      <SettingsShell subtitle="Changes apply immediately to every desk and are written to the audit log.">
        <LoadFailed error={error} onRetry={refetch} what="the rules" />
      </SettingsShell>
    );
  }

  return (
    <SettingsShell subtitle="Changes apply immediately to every desk and are written to the audit log.">
      {!settings.priceRulesLoaded && (
        <div className="mb-4">
          <Notice>The price rules could not be read, so they are shown as the order service's defaults and are not saved from here. Reload the page to try again.</Notice>
        </div>
      )}
      <section className="card divide-y divide-slate-100">
        {FIELDS.map((f) => (
          <label key={f.key} className="grid gap-3 p-5 sm:grid-cols-[1fr_220px] sm:items-center">
            <span>
              <span className="block text-sm font-semibold text-slate-900">{f.label}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{f.hint}</span>
            </span>
            <span className="flex items-center gap-2">
              {/* Not in a <form>, so the browser never checks it with its own bubble: Save rules says what is missing
                  (`required` stays for screen readers) */}
              {'text' in f ? (
                <input type="text" disabled={!editable(f.key)} className="input font-semibold" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              ) : (
                <NumberInput min={0} required disabled={!editable(f.key)} className="text-right font-semibold" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              )}
              <span className="w-28 shrink-0 text-xs text-slate-500">{f.unit}</span>
            </span>
          </label>
        ))}
        {invalid && (
          <div className="p-5">
            <ErrorBox>{invalid}</ErrorBox>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 p-5">
          <span className="flex items-center gap-2 text-xs text-slate-500">
            <Settings2 className="h-4 w-4" /> Supplier state for place of supply: <b>{placeOfSupplyLabel(settings.companyStateCode)}</b>
          </span>
          <Button busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            <Save className="h-4 w-4" /> Save rules
          </Button>
        </div>
      </section>
    </SettingsShell>
  );
}
