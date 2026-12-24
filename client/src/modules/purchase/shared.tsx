// E: purchase building blocks: the status badges. The purchase order and the payment voucher print as procurement's own PDFs
// (0.2.0 D2-48: lib/documentRefs.ts, components/DocumentButton.tsx); no sheet is drawn here.
//
// The registers no longer scroll inside boxes of their own (20 Nov 2026): the page scrolls, a register's header floats
// (components/TableScroll.tsx), a filter or a search keeps the results in place (components/ResultsRegion.tsx) and a page
// turn brings the list's top into view (components/Pagination.tsx). `useBoxesToTop`, which put each box back at its first
// row, went with the boxes.
import { Badge, MappedBadge, type StatusLook, type Tone } from '../../components/ui';
import { statusWidth } from '../../components/statusWidth';
import { BILL_STATUS_LABEL, TALLY_BILL_CHECK_LABEL } from '../../domain/payables';
import { PO_STATUS_LABEL } from '../../domain/purchase';
import type { GrnStatus, PoStatus, PurchaseBillStatus } from '../../types';

const PO_TONE: Record<PoStatus, Tone> = {
  DRAFT: 'slate',
  AWAITING_APPROVAL: 'amber',
  APPROVED: 'violet',
  SENT: 'blue',
  PARTLY_RECEIVED: 'teal',
  RECEIVED: 'emerald',
  CLOSED: 'slate',
  CANCELLED: 'slate',
};

/** Each status's words and tone, for lookOf: a status the screen does not know yet shows as its own words in grey, never blank. */
function looksOf<K extends string>(labels: Record<K, string>, tones: Record<K, Tone>): Record<K, StatusLook> {
  return Object.fromEntries((Object.keys(labels) as K[]).map((k) => [k, { label: labels[k], tone: tones[k] }])) as Record<K, StatusLook>;
}

const PO_LOOK = looksOf(PO_STATUS_LABEL, PO_TONE);

export const PO_STATUS_WIDTH = statusWidth(PO_LOOK, 'dot');

export const PoStatusBadge = ({ status }: { status: PoStatus }) => <MappedBadge map={PO_LOOK} value={status} dot />;

const BILL_TONE: Record<PurchaseBillStatus, Tone> = { OPENING: 'slate', MATCHED: 'emerald', NOTED: 'amber', AWAITING_ACCEPTANCE: 'rose', ACCEPTED: 'violet', CANCELLED: 'slate' };
const BILL_LOOK = looksOf(BILL_STATUS_LABEL, BILL_TONE);
export const BILL_STATUS_WIDTH = statusWidth({ ...BILL_LOOK, TALLY: { label: TALLY_BILL_CHECK_LABEL } });

/** A noted bill brought in from Tally (origin TALLY) reads "No order to check": it has no order or receiving note in the app. */
export const BillStatusBadge = ({ status, origin }: { status: PurchaseBillStatus; origin?: string | null }) =>
  status === 'NOTED' && origin === 'TALLY' ? <Badge tone="slate">{TALLY_BILL_CHECK_LABEL}</Badge> : <MappedBadge map={BILL_LOOK} value={status} />;

export const GrnStatusBadge = ({ status }: { status: GrnStatus }) =>
  status === 'AWAITING_INSPECTION' ? (
    <Badge tone="amber" dot>
      Awaiting inspection
    </Badge>
  ) : (
    <Badge tone="emerald" dot>
      Inspected
    </Badge>
  );
