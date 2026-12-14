// Web 0.1.0 (26 Nov 2026): scan review's "Entered already? Link it". A scanned order or bill whose record was keyed in by
// hand is not converted a second time: the person finds that order (GET /orders?search=) or supplier bill (GET
// /payables/bills?search=), and the scan is approved as read (POST /documents/:id/verify) and linked to it (POST
// /documents/:id/link), document:ocr_approve. Nothing is created; the scan then shows as done, with the record's link.
// The record comes only from the search's answer (the service does not look the id up), and the dialog says what follows
// before anything is sent. A refusal is said in words: fields missing (VERIFICATION_INCOMPLETE), a bill number verified
// from another scan (DUPLICATE_INVOICE), totals that do not add up.
import { useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { useId, useState } from 'react';
import { isApiError } from '../../api/errors';
import { linkToExisting, type LinkTarget } from '../../api/scan';
import type { ScanDetailView } from '../../api/scanViews';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Button, Dialog, Notice } from '../../components/ui';
import { useAction } from '../../hooks/useApi';
import { invalidateLive, scanLinkScopes } from '../../hooks/liveCache';
import { useBillFinder, useOrderFinder } from '../../hooks/useScreens010';
import { toast } from '../../store/toast';

/** A refusal of the verify or the link in words; anything else keeps the service's sentence. */
export function linkRefusal(e: Error): string | null {
  if (!isApiError(e)) return null;
  const missing = (e.details as { missing?: unknown } | undefined)?.missing;
  if (e.code === 'VERIFICATION_INCOMPLETE') return `Not linked: the scan is missing ${Array.isArray(missing) && missing.length ? missing.join(', ') : 'some fields'}. Correct them on the review first.`;
  if (e.code === 'DUPLICATE_INVOICE') return 'Not linked: this bill number was already approved from another scan. Discard this one instead.';
  if (e.code === 'TOTALS_DO_NOT_ADD_UP') return 'Not linked: the bill’s totals do not add up. Correct the amounts on the review first.';
  if (e.code === 'INVALID_STATE_TRANSITION') return 'Not linked: the scan has moved on since it was opened. Read it again.';
  return null;
}

export function LinkExistingDialog({ scan, open, onClose }: { scan: ScanDetailView; open: boolean; onClose: () => void }) {
  const isOrder = scan.kind === 'CUSTOMER_ORDER';
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<{ id: string; label: string } | null>(null);
  const orders = useOrderFinder(text, open && isOrder);
  const bills = useBillFinder(text, open && !isOrder);
  const found = isOrder ? orders : bills;
  const qc = useQueryClient();
  const link = useAction((target: LinkTarget) => linkToExisting(scan.id, scan.verified === true, target), linkRefusal);
  const fieldId = useId();
  const what = isOrder ? 'order' : 'supplier bill';

  const submit = () => {
    if (!chosen) return;
    link.mutate(
      { referenceType: isOrder ? 'ORDER' : 'PURCHASE_BILL', referenceId: chosen.id },
      {
        onSuccess: () => {
          toast.success(`${scan.scanNo} is linked to ${chosen.label.split(' · ')[0]}. Nothing new was created.`);
          void invalidateLive(qc, ...scanLinkScopes(isOrder ? 'ORDER' : 'PURCHASE_BILL'));
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!link.isPending}
      dirty={!!chosen && !link.isPending}
      title={`Link ${scan.scanNo} to an ${what} entered already`}
      subtitle={`For a ${what} keyed in by hand: the scan is kept with it, and nothing is created twice.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={link.isPending}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!chosen} busy={link.isPending} busyLabel="Linking…" onClick={submit}>
            <Link2 className="h-4 w-4" /> Approve and link
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label htmlFor={fieldId} className="block text-sm font-medium text-slate-700">
          {isOrder ? 'Order: its number, invoice or customer' : 'Supplier bill: its reference, the supplier’s bill number or the supplier'}
        </label>
        <SearchSelect
          id={fieldId}
          className="w-full"
          value={chosen?.id ?? ''}
          selectedLabel={chosen?.label}
          onChange={(v) => {
            const o = found.data?.options.find((x) => x.value === v);
            setChosen(o ? { id: o.value, label: o.label } : null);
          }}
          options={found.data?.options ?? []}
          onSearch={setText}
          loading={found.isFetching}
          more={found.data ? moreMatches(found.data.options.length, found.data.total, found.data.capped) : undefined}
          placeholder={`Find the ${what}…`}
        />
        <Notice>
          Approving keeps what was read{scan.verified ? ' (already approved)' : ''} with the {what} you choose. The scan then shows as done; it cannot be converted or discarded afterwards.
        </Notice>
      </div>
    </Dialog>
  );
}
