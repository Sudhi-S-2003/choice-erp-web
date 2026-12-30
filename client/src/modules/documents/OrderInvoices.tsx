// The invoices of an order that has several, one for each godown its goods leave from (domain/orderInvoices.ts), as the screens show
// them: their numbers in a cell or beside a title, the heading over one invoice's papers, and the switch between them where one is
// opened. An order with one invoice shows its number as it always did. Built from the shared pieces (DocNo, TallyChip, Segmented).
import { Warehouse } from 'lucide-react';
import { DocNo } from '../../components/DocNo';
import { TallyChip } from '../../components/TallyChip';
import { Segmented, cx } from '../../components/ui';
import { invoiceChoiceLabel, invoiceGodown, type OrderInvoice } from '../../domain/orderInvoices';
import { countOf, formatINR } from '../../lib/format';

/** Each invoice's godown and number, in a list. `tallyChip` adds where each one stands with Tally. */
export function InvoiceNumbers({ invoices, short, tallyChip, className }: { invoices: readonly OrderInvoice[]; short?: boolean; tallyChip?: boolean; className?: string }) {
  return (
    <ul aria-label={countOf(invoices.length, 'invoice')} className={cx('space-y-1', className)}>
      {invoices.map((i) => (
        <li key={i.docId} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {i.godownName && <span className="font-normal">{invoiceGodown(i)}</span>}
          <DocNo no={i.invoiceNo} tally={{ kind: 'SALES', docId: i.docId }} short={short} />
          {tallyChip && <TallyChip kind="SALES" docId={i.docId} />}
        </li>
      ))}
    </ul>
  );
}

/** Over one invoice's papers when the order has several: its godown, its number, where it stands with Tally, and its own value. */
export function InvoiceHeading({ invoice, invoiceNo }: { invoice: OrderInvoice; invoiceNo: string | null }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 pb-2">
      <h3 className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900">
        <Warehouse className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <span>{invoiceGodown(invoice) ?? `Invoice ${invoice.partNo}`}</span>
        <DocNo no={invoiceNo} tally={{ kind: 'SALES', docId: invoice.docId }} />
        <TallyChip kind="SALES" docId={invoice.docId} />
      </h3>
      <span className="text-sm font-semibold tabular-nums text-slate-900">
        <span className="sr-only">Invoice value </span>
        {formatINR(invoice.value)}
      </span>
    </div>
  );
}

/** Which of an order's invoices is on screen, by godown and number. */
export function InvoiceSwitch({ invoices, value, onChange }: { invoices: readonly OrderInvoice[]; value: string; onChange: (docId: string) => void }) {
  return <Segmented ariaLabel="Invoice" value={value} options={invoices.map((i) => ({ value: i.docId, label: invoiceChoiceLabel(i) }))} onChange={onChange} />;
}
