// Claim tags on order detail (release 0.1.0 A10; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.3 and 7.7): an invoiced
// sale, or one of its lines, marked as money to claim from a supplier or brand. The tag shows to anyone who reads the order;
// tagging, changing and untagging need order:claim_tag (DESK_ACCESS.claimTag) and an invoiced sale. A line's form is prefilled
// from GET /orders/:id/lines/:lineId/claim-suggestion: the item's brand, and the supplier when its lots lead to one; with
// several the person chooses, each with the receiving notes its lots came from. The whole sale's prefill is one call,
// GET /orders/:id/claim-suggestion (the brand when every line shares it, the suppliers across all lines).
// The brand is one of the brands list, searched on the server. Refusals in words: ORDER_NOT_INVOICED, LINE_NOT_FOUND,
// SUPPLIER_NOT_FOUND, SUPPLIER_INACTIVE, TAXON_NOT_FOUND, TAXON_INACTIVE, TAXON_MERGED, CLAIM_NOT_FOUND.
//
// Keys: Tab to Tag for claim, Change or Remove tag and press Enter; in the dialog Tab through the fields, Ctrl+A or Enter in a
// field saves, Esc closes (asking first when something was typed); the untag confirmation takes Y or N.
import { BadgeIndianRupee, PencilLine, Tag, X } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import type { ApiClaimSuggestion } from '../../api/orders';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { TaxonPicker } from '../../components/MasterPicker';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Button, ButtonKey, confirm, Dialog, ErrorBox, NumberInput, SkeletonForm, cx } from '../../components/ui';
import { CLAIM_LIMITS, claimable, claimBody, claimFormOf, claimProblems, claimRefusal, claimWords, type ClaimField, type ClaimForm } from '../../domain/claims';
import type { ClaimTagView, OrderLineView, OrderView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useBillingActions } from '../../hooks/useBillingActions';
import { useClaimSuggestion, useOrderClaimSuggestion } from '../../hooks/useBillingReads';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { shortName } from '../../lib/format';
import { formatBusinessDate, formatInstant } from '../../lib/time';

/** What the tag is on: the whole sale (line null) or one line. */
interface ClaimTarget {
  order: OrderView;
  line: OrderLineView | null;
}

const targetName = ({ order, line }: ClaimTarget) => (line ? `${line.item.name} on ${order.invoiceNo ?? order.orderNo}` : `${order.invoiceNo ?? order.orderNo} (whole sale)`);

/** The tag in a line: what is expected and from whom, who tagged it and when, and the note. */
export function ClaimTagNote({ claim, className }: { claim: ClaimTagView; className?: string }) {
  return (
    <div className={cx('rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-900 ring-1 ring-inset ring-indigo-200', className)}>
      <span className="font-semibold">Claim:</span> {claimWords(claim)}
      <span className="text-indigo-700">
        {' '}
        · tagged {claim.byUser ? `by ${shortName(claim.byUser.fullName)}, ` : ''}
        {formatInstant(claim.at)}
      </span>
      {claim.note && <div className="mt-0.5 break-words">{claim.note}</div>}
    </div>
  );
}

/** Tag, change or untag, for someone allowed to on an invoiced sale; nothing for anyone else. */
export function ClaimActions({ order, line }: ClaimTarget) {
  const may = useActor().can(DESK_ACCESS.claimTag);
  const billing = useBillingActions();
  const [editing, setEditing] = useState(false);
  const claim = line ? line.claim : order.claim;
  const untag = useAppMutation(() => billing.untagClaim(order.id, line?.id ?? null), {
    success: () => `Claim tag removed from ${targetName({ order, line })}.`,
    quietError: true,
  });
  if (!may || !claimable(order)) return null;
  const onUntag = async () => {
    const ok = await confirm({
      title: `Remove the claim tag on ${targetName({ order, line })}?`,
      message: 'It leaves the Possible claims report at once. You can tag it again later.',
      confirmLabel: 'Remove tag',
      tone: 'danger',
    });
    if (ok) untag.mutate();
  };
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        {claim ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <PencilLine className="h-3.5 w-3.5" /> Change claim
            </Button>
            <Button size="sm" variant="ghost" className="text-rose-700 hover:bg-rose-50" onClick={() => void onUntag()} busy={untag.isPending} busyLabel="Removing…">
              <X className="h-3.5 w-3.5" /> Remove tag
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            <Tag className="h-3.5 w-3.5" /> {line ? 'Tag line for claim' : 'Tag the whole sale for claim'}
          </Button>
        )}
      </div>
      {untag.error && <ErrorBox error={untag.error}>{claimRefusal(untag.error) ?? untag.error.message}</ErrorBox>}
      {editing && <ClaimDialog order={order} line={line} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** The whole sale's tag on order detail: the tag when there is one, and the actions for someone allowed. */
export function OrderClaimPanel({ order }: { order: OrderView }) {
  const may = useActor().can(DESK_ACCESS.claimTag);
  if (!order.claim && !(may && claimable(order))) return null;
  return (
    <section className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5" aria-label="Claim on the whole sale">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
        <BadgeIndianRupee className="h-3.5 w-3.5" aria-hidden="true" /> Claim on the whole sale
      </div>
      {order.claim ? <ClaimTagNote claim={order.claim} className="mb-2" /> : <p className="mb-2 text-xs text-slate-600">Not tagged. Tag the sale, or a line below, when money is due back from a supplier or brand.</p>}
      <ClaimActions order={order} line={null} />
    </section>
  );
}

/**
 * The tag dialog: waits for the prefill, then opens the form on it. A line's from GET /orders/:id/lines/:lineId/claim-suggestion;
 * the whole sale's from GET /orders/:id/claim-suggestion (the brand when every line shares it, the suppliers across all lines).
 */
function ClaimDialog({ order, line, onClose }: ClaimTarget & { onClose: () => void }) {
  const one = useClaimSuggestion(order.id, line?.id, !!line);
  const all = useOrderClaimSuggestion(order.id, !line);
  const read = line ? one : all;
  const suggestion: Pick<ApiClaimSuggestion, 'brandId' | 'brand' | 'supplier' | 'suppliers' | 'lots' | 'lotsWithoutReceipt'> | null = read.data ?? null;
  const loading = read.isLoading;
  // A failed prefill still lets the tag be entered by hand: the form opens without it, saying so
  const prefillError = read.error;
  const title = line ? `Claim on ${line.item.name}` : `Claim on the whole sale`;
  return loading ? (
    <Dialog open size="lg" title={title} subtitle={order.invoiceNo ?? order.orderNo} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600" role="status">
        Reading the suppliers this stock came from…
      </p>
      <SkeletonForm fields={4} />
    </Dialog>
  ) : (
    <ClaimForm order={order} line={line} title={title} suggestion={suggestion} prefillError={prefillError} onClose={onClose} />
  );
}

function ClaimForm({
  order,
  line,
  title,
  suggestion,
  prefillError,
  onClose,
}: ClaimTarget & {
  title: string;
  suggestion: Pick<ApiClaimSuggestion, 'brandId' | 'brand' | 'supplier' | 'suppliers' | 'lots' | 'lotsWithoutReceipt'> | null;
  prefillError: Error | null;
  onClose: () => void;
}) {
  const ids = useId();
  const billing = useBillingActions();
  const tag = line ? line.claim : order.claim;
  const [start] = useState(() => claimFormOf(tag, suggestion));
  const [f, setF] = useState<ClaimForm>(start);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<ClaimForm>) => setF((x) => ({ ...x, ...patch }));
  const problems = claimProblems(f);
  const show = (k: ClaimField) => (tried ? problems[k] : undefined);
  const valid = Object.keys(problems).length === 0;
  const suppliers = useMemo(() => suggestion?.suppliers ?? [], [suggestion]);
  // The tag's own supplier stays offered even when the prefill no longer leads to it
  const options = useMemo<SelectOption[]>(() => {
    const out: SelectOption[] = [{ value: '', label: 'No supplier named' }];
    for (const s of suppliers) out.push({ value: s.supplierId, label: s.supplierName, hint: s.receipts.length ? `Last received ${formatBusinessDate(s.receipts[0].receivedOn)} · ${s.receipts.map((r) => r.grnNo).join(', ')}` : undefined });
    if (tag?.supplierId && !suppliers.some((s) => s.supplierId === tag.supplierId)) out.push({ value: tag.supplierId, label: tag.supplierName ?? tag.supplierId, hint: 'Named on the tag now' });
    return out;
  }, [suppliers, tag]);
  const chosen = suppliers.find((s) => s.supplierId === f.supplierId) ?? null;

  const save = useAppMutation(() => billing.tagClaim(order.id, line?.id ?? null, claimBody(f)), {
    success: (r) => (r.claim ? `${targetName({ order, line })}: ${claimWords(r.claim)}.` : null),
    quietError: true,
    onSuccess: onClose,
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (!valid || save.isPending) return;
    save.mutate();
  };
  useKeys('Claim tag', [{ id: 'save', run: () => submit() }]);
  const dirty = (Object.keys(start) as ClaimField[]).some((k) => start[k] !== f[k]);
  const refusal = save.error ? (claimRefusal(save.error) ?? save.error.message) : null;

  return (
    <Dialog
      open
      size="lg"
      title={title}
      subtitle={`${order.invoiceNo ?? order.orderNo} · ${order.customer.name}`}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={save.isPending} busyLabel="Saving…" data-primary>
            {tag ? 'Save claim' : 'Tag for claim'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {prefillError && (
          <p className="text-xs text-amber-800 sm:col-span-2" role="status">
            Could not read where this stock came from ({prefillError.message}), so nothing is filled in: enter the claim by hand.
          </p>
        )}
        <div>
          <label htmlFor={`${ids}-amount`} className="label">
            Amount expected (₹)
          </label>
          <NumberInput
            id={`${ids}-amount`}
            inputMode="decimal"
            className="text-right"
            autoFocus
            value={f.expectedAmount}
            onChange={(e) => set({ expectedAmount: e.target.value })}
            aria-invalid={!!show('expectedAmount') || undefined}
            aria-describedby={`${ids}-amount-note`}
          />
          <span id={`${ids}-amount-note`} className={cx('mt-1 block text-xs', show('expectedAmount') ? 'text-rose-700' : 'text-slate-500')}>
            {show('expectedAmount') ?? 'What the supplier or brand should pay back.'}
          </span>
        </div>
        <div>
          <label htmlFor={`${ids}-brand`} className="label">
            Brand
          </label>
          <TaxonPicker
            kind="BRAND"
            id={`${ids}-brand`}
            value={f.brandId}
            onChange={(brandId) => set({ brandId })}
            none="No brand named"
            name={f.brandId && f.brandId === tag?.brandId ? tag.brand : f.brandId === suggestion?.brandId ? suggestion.brand : undefined}
          />
          <span className="mt-1 block text-xs text-slate-500">{suggestion?.brandId && f.brandId === suggestion.brandId ? (line ? "The item master's brand." : "Every line's item has this brand.") : 'Optional.'}</span>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${ids}-supplier`} className="label">
            Supplier
          </label>
          <SearchSelect id={`${ids}-supplier`} value={f.supplierId} onChange={(v) => set({ supplierId: v })} options={options} searchPlaceholder="Supplier name or receiving note" />
          <span className="mt-1 block text-xs text-slate-500">
            {suppliers.length > 1
              ? `This stock came from ${suppliers.length} suppliers: choose the one to claim from.`
              : suppliers.length === 1
                ? 'The supplier this stock came from.'
                : `No receiving note found for the lots this ${line ? 'line' : 'sale'} was sold from (opening stock or a Tally bring-in): name no supplier, or the brand alone.`}
            {suggestion && suggestion.lotsWithoutReceipt > 0 && suggestion.lots > 0 ? ` ${suggestion.lotsWithoutReceipt} of ${suggestion.lots} lots lead to no receiving note.` : ''}
          </span>
          {chosen && chosen.receipts.length > 0 && (
            <ul className="mt-2 space-y-0.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 ring-1 ring-inset ring-slate-200" aria-label={`Receiving notes from ${chosen.supplierName}`}>
              {chosen.receipts.map((r) => (
                <li key={r.grnId} className="flex flex-wrap justify-between gap-x-3">
                  <span className="font-mono">{r.grnNo}</span>
                  <span>received {formatBusinessDate(r.receivedOn)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${ids}-note`} className="label">
            Note
          </label>
          <input id={`${ids}-note`} className="input" maxLength={CLAIM_LIMITS.note} value={f.note} onChange={(e) => set({ note: e.target.value })} aria-invalid={!!show('note') || undefined} placeholder="What the claim is for (optional)" />
          {show('note') && <span className="mt-1 block text-xs text-rose-700">{show('note')}</span>}
        </div>
        {refusal && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error}>{refusal}</ErrorBox>
          </div>
        )}
      </form>
    </Dialog>
  );
}
