// D2-50: every final, Tally-bound or delete action is reached only through its helper. This reads each screen's source and
// fails when one of the listed calls has no `confirmFinal(` / `confirmDelete(` (or, for a final step that needs a reason, an
// `askNote(` / `askReason(` with a `review`) in the lines just before it. A new final or delete action joins this list in
// the same change (choice-doc web-client/UI-AND-COMPONENTS.md, "Confirmations"). As auth/noRoleChecks.test.ts, by reading
// the files, so a direct call cannot slip in.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Helper = 'final' | 'delete' | 'reason';
interface Action {
  /** What it is, in words. */
  does: string;
  file: string;
  /** The call that sends it, exactly as written; every occurrence in the file is checked. */
  call: string;
  helper: Helper;
}

const A = (does: string, file: string, call: string, helper: Helper): Action => ({ does, file, call, helper });

const GUARDED_ACTIONS: readonly Action[] = [
  // Sales
  A('order submit (button, F4, Ctrl+Enter)', 'modules/billing/OrderEntry.tsx', 'submit.mutateAsync(true', 'final'),
  A('save changes to a submitted order', 'modules/billing/OrderEntry.tsx', 'saveEdit.mutateAsync(', 'final'),
  A('counter sale', 'modules/billing/OrderEntry.tsx', 'counterSale.mutateAsync(', 'final'),
  A('counter-complete', 'modules/billing/OrderDetail.tsx', 'counter.mutateAsync(', 'final'),
  A('old-bill collection', 'modules/billing/CustomerLedger.tsx', 'collect.mutateAsync(', 'final'),
  A('credit-note set-off (ledger)', 'modules/billing/CustomerLedger.tsx', 'setOff.mutateAsync(', 'final'),
  A('credit-note set-off', 'modules/billing/CreditNotes.tsx', 'setOff.mutateAsync(', 'final'),
  A('raise a credit note', 'modules/billing/CreditNotes.tsx', 'raise.mutateAsync(', 'final'),
  // Office cash and counter
  A('cash to MD, contra, petty cash', 'modules/billing/OfficeCash.tsx', 'save.mutateAsync(', 'final'),
  A('office cash reverse', 'modules/billing/OfficeCash.tsx', 'mutate({ id: v.id, reason }', 'reason'),
  // 0.2.0 piece 13a: the reverses of a receipt and a supplier payment (a reason, then the review; Tally-bound)
  A('receipt reverse', 'modules/billing/ReceiptReversal.tsx', 'send: () => send(reason)', 'final'),
  A('receipt reverse (the panel)', 'modules/billing/ReceiptReversal.tsx', 'reverse.mutateAsync({ id: r.id, reason }', 'final'),
  A('supplier payment reverse', 'modules/purchase/PaymentReversal.tsx', 'send: () => send(reason)', 'final'),
  A('supplier payment reverse (the register)', 'modules/purchase/PaymentReversal.tsx', 'mutateAsync({ id: p.id, reason }', 'final'),
  A('counter open', 'modules/billing/CounterClosing.tsx', 'open.mutateAsync(', 'final'),
  A('counter close', 'modules/billing/CounterClosing.tsx', 'close.mutateAsync(', 'final'),
  A('receive a counter handover', 'modules/billing/CounterClosing.tsx', 'receive.mutateAsync(', 'final'),
  // Trips and drivers
  A('trip release (invoices, IRN, e-Way Bill)', 'modules/billing/DispatchBoard.tsx', 'release.mutateAsync(', 'final'),
  A('add a stop on the road', 'modules/billing/TripOverrides.tsx', 'add.mutateAsync(', 'final'),
  A('driver starts the trip', 'modules/driver/RunSheet.tsx', 'start.mutate(', 'final'),
  A('driver delivers and collects', 'modules/driver/StopDelivery.tsx', 'deliver.mutate(', 'final'),
  A('driver closes the trip', 'modules/driver/TripEnd.tsx', 'close.mutate(', 'final'),
  A('security sign-off', 'modules/security/LoadCheck.tsx', 'signOff.mutate(', 'final'),
  // Purchase
  A('supplier bill entry', 'modules/purchase/Bills.tsx', 'enter.mutateAsync(', 'final'),
  A('supplier payment', 'modules/purchase/Payments.tsx', 'pay.mutateAsync(', 'final'),
  A('PO submit', 'modules/purchase/PoPage.tsx', 'submit.mutateAsync(', 'final'),
  A('PO send', 'modules/purchase/PoPage.tsx', 'send.mutateAsync(', 'final'),
  A('goods arrival (GRN)', 'modules/purchase/PoPage.tsx', 'record.mutateAsync(', 'final'),
  A('receive incoming', 'modules/purchase/Incoming.tsx', 'receive.mutateAsync(', 'final'),
  A('scan confirmed as a supplier bill (button, F4)', 'modules/scan/ScanReview.tsx', 'toBill.mutateAsync(', 'final'),
  // Stock
  A('GRN inspection', 'modules/inventory/InspectGrn.tsx', 'inspect.mutate(', 'final'),
  A('return inspection', 'modules/inventory/Returns.tsx', 'inspect.mutate(', 'final'),
  A('transfer dispatch', 'modules/inventory/TransferForm.tsx', 'dispatch.mutate(', 'final'),
  A('transfer receive', 'modules/inventory/TransferCard.tsx', 'receive.mutate(', 'final'),
  A('stock document', 'modules/inventory/StockDocs.tsx', 'raise.mutate(', 'final'),
  A('damage', 'modules/inventory/DamageLogger.tsx', 'log.mutate(', 'final'),
  A('count submit', 'modules/inventory/Counts.tsx', 'submit.mutate(', 'final'),
  A('stock take approve', 'modules/admin/StockTake.tsx', 'approve.mutate(', 'reason'),
  A('count schedule pause', 'modules/admin/StockTake.tsx', 'toggle.mutate(', 'delete'),
  // Prices and credit
  A('list price set', 'modules/admin/PriceLists.tsx', 'save.mutateAsync(', 'final'),
  A('cancel a scheduled price', 'modules/admin/PriceLists.tsx', 'cancelScheduled.mutateAsync(', 'final'),
  A('price CSV import', 'modules/admin/PriceLists.tsx', 'post.mutateAsync(', 'final'),
  A('customer price CSV import', 'modules/admin/prices/CustomerPriceImport.tsx', 'post.mutateAsync(', 'final'),
  A('customer prices save', 'modules/admin/prices/CustomerPrices.tsx', 'save.mutate({ reason })', 'reason'),
  A('price hold approve', 'modules/admin/PriceApprovals.tsx', 'approve.mutateAsync(', 'final'),
  A('price hold reject', 'modules/admin/PriceApprovals.tsx', 'reject.mutateAsync(', 'final'),
  A('credit hold reject', 'modules/admin/CreditOverrides.tsx', 'reject.mutateAsync(', 'final'),
  A('credit hold approve', 'modules/admin/ApproveCreditDialog.tsx', 'approve.mutateAsync(', 'final'),
  // Tally and documents
  A('Tally: send the next', 'modules/admin/TallySync.tsx', 'next.mutateAsync(', 'final'),
  // One Pause/Resume button for the Overview and the active pairing's card since 14 Dec 2026
  A('Tally: resume the queue, with its reason (0.2.0 step 3-5)', 'modules/admin/tally/PauseButton.tsx', 'pause.mutate({ paused: false, note }', 'reason'),
  A('Tally: job retry', 'modules/admin/tally/parts.tsx', 'retry.mutateAsync(', 'final'),
  A('Tally: resolve a job with a note', 'modules/admin/tally/parts.tsx', 'run.mutate({ id, docNo, note }', 'reason'),
  A('Tally: resend or bring in a difference', 'modules/admin/tally/DifferencesPanel.tsx', 'settle.mutateAsync(', 'final'),
  A('Tally: sync start moved back, with its reason (0.2.0 piece 12)', 'modules/admin/tally/NamesPanel.tsx', 'syncStart.mutate({ date: start, note }', 'reason'),
  A('Tally: tender bank', 'modules/admin/tally/NamesPanel.tsx', 'tender.mutateAsync(', 'final'),
  A('e-Invoice and e-Way Bill retry (dialogs)', 'modules/documents/StatutoryDialogs.tsx', 'retry.mutateAsync(', 'final'),
  A('e-Invoice retry', 'modules/documents/StatutoryDocs.tsx', 'retryInvoice.mutateAsync(', 'final'),
  A('e-Way Bill retry', 'modules/documents/StatutoryDocs.tsx', 'retryEway.mutateAsync(', 'final'),
  A('document numbering save', 'modules/admin/DocumentNumbering.tsx', 'save.mutateAsync(', 'final'),
  A('opening balances post', 'modules/admin/OpeningBalances.tsx', 'post.mutateAsync(', 'final'),
  // Deletes and deactivations
  A('godown deactivate', 'modules/admin/Godowns.tsx', 'toggle.mutate(', 'delete'),
  A('bank or expense head retire', 'modules/admin/CashLists.tsx', 'onSave({ id: r.id, name: r.name, active: !r.active })', 'delete'),
  // 0.2.0 part 3: staff groups (a group is deactivated, never deleted; a member is taken off)
  A('staff group deactivate', 'modules/admin/StaffGroupsPage.tsx', 'actions.deactivate(g.id, g.version)', 'delete'),
  A('staff group member remove', 'modules/admin/StaffGroupsPage.tsx', 'actions.removeMembers(', 'delete'),
  // 0.2.0 step 5-11: customer groups (deactivated, never deleted; the ticked customers taken off)
  A('customer group deactivate', 'modules/billing/CustomerGroups.tsx', 'actions.deactivate(g.id, g.version)', 'delete'),
  A('customer group members remove', 'modules/billing/CustomerGroups.tsx', 'actions.removeMembers(', 'delete'),
  A('guide section remove', 'modules/admin/guides/SectionOutline.tsx', 'actions.removeSection(', 'delete'),
  A('draft post delete (never published)', 'modules/admin/guides/GuideEditor.tsx', 'removeDraft.mutate(', 'delete'),
  A('e-mail layout delete', 'modules/email/LayoutEditor.tsx', 'remove.mutate(', 'delete'),
  A('e-mail template delete', 'modules/email/TemplateEditor.tsx', 'remove.mutate(', 'delete'),
  A('Tally name fix remove', 'modules/admin/tally/NamesPanel.tsx', 'remove.mutate(', 'delete'),
];

/** How far back the helper may be: the click handler that opens it and sends from its `send`. */
const WINDOW = 40;

const HELPER: Record<Helper, RegExp> = {
  final: /\bconfirmFinal\(/,
  delete: /\bconfirmDelete\(/,
  reason: /\bask(Note|Reason)\(/,
};

/** The file without comments, line by line (a comment may name a call). */
function code(file: string): string[] {
  return readFileSync(path.join(SRC, file), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'));
}

/** Each place `call` appears in `lines` without its helper in the lines before it. */
function unguardedIn(lines: readonly string[], file: string, call: string, helper: Helper): string[] {
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (!line.includes(call)) return;
    const before = lines.slice(Math.max(0, i - WINDOW), i + 1).join('\n');
    const ok = HELPER[helper].test(before) && (helper !== 'reason' || /\breview\b/.test(before));
    if (!ok) out.push(`${file}:${i + 1}  ${line.trim()}`);
  });
  return out;
}

const unguarded = ({ file, call, helper }: Action) => unguardedIn(code(file), file, call, helper);

describe('D2-50: final and delete actions go through their helper', () => {
  it.each(GUARDED_ACTIONS.map((a) => [a.does, a] as const))('%s', (_, action) => {
    const lines = code(action.file);
    expect(lines.some((l) => l.includes(action.call)), `${action.call} is no longer in ${action.file}: update this list`).toBe(true);
    expect(unguarded(action)).toEqual([]);
  });

  it('no screen posts a final action straight from a warning confirm(): those moved to confirmFinal', () => {
    for (const file of new Set(GUARDED_ACTIONS.filter((a) => a.helper === 'final').map((a) => a.file))) {
      const text = code(file).join('\n');
      expect(text, file).toMatch(/\bconfirmFinal\b/);
    }
  });

  it('the rule itself flags a direct call, and passes one sent from the helper', () => {
    const direct = ['const onClick = () => {', '  release.mutateAsync(trip.id);', '};'];
    const guarded = ['const onClick = () => {', '  void confirmFinal({', '    document: trip.no,', '    send: () => release.mutateAsync(trip.id),', '  });', '};'];
    const reasonWithoutReview = ['const why = await askNote({ title });', 'run.mutate({ id, why });'];
    expect(unguardedIn(direct, 'x.tsx', 'release.mutateAsync(', 'final')).toEqual(['x.tsx:2  release.mutateAsync(trip.id);']);
    expect(unguardedIn(guarded, 'x.tsx', 'release.mutateAsync(', 'final')).toEqual([]);
    expect(unguardedIn(guarded, 'x.tsx', 'release.mutateAsync(', 'delete')).toHaveLength(1);
    expect(unguardedIn(reasonWithoutReview, 'x.tsx', 'run.mutate(', 'reason')).toHaveLength(1);
  });
});
