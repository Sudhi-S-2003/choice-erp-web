// A customer's prices from a CSV (release 0.1.0, P6e): every row checked and shown with what it was and what it becomes, refused rows
// first, a page at a time; then all of them saved, or none.
import { useId, useState } from 'react';
import type { ApiPriceFilePreview, ApiPriceFileRow } from '../../../api/customerPrices';
import { Badge, Button, Dialog, ErrorBox, FileButton, Pagination, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useCustomerPriceActions } from '../../../hooks/useCustomerPrices';
import { countOf } from '../../../lib/format';
import { formatBusinessDate } from '../../../lib/time';
import { confirmFinal, type FinalRequest } from '../../../store/confirm';
import { toast } from '../../../store/toast';

const KIND: Record<string, string> = { FIXED: 'typed', PERCENT: 'percentage', RULE: 'by a rule' };
/** What a row is before, or after: "₹12.50, typed, from 1 Dec 2026 to 31 Dec 2026". */
const words = (value: string | null | undefined, k: ApiPriceFileRow['before']) =>
  [value ?? (k ? null : 'none'), k && (KIND[k.kind] ?? k.kind), k && `from ${formatBusinessDate(k.effectiveFrom)}`, k?.effectiveTo && `to ${formatBusinessDate(k.effectiveTo)}`].filter(Boolean).join(', ');

export function CustomerPriceImport({ customerId, name, onClose }: { customerId: string; name: string; onClose: () => void }) {
  const actions = useCustomerPriceActions();
  const [file, setFile] = useState('');
  const [csv, setCsv] = useState<string | null>(null);
  const [removeBlank, setRemoveBlank] = useState(false);
  const [preview, setPreview] = useState<ApiPriceFilePreview | null>(null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [reason, setReason] = useState('');
  const id = useId();
  const check = useAppMutation(
    (v: { csv: string; removeBlank: boolean; page: number; size: number }) => actions.preview(customerId, v.csv, v.removeBlank, v.page, v.size),
    { quietError: true, onSuccess: setPreview, onError: () => setPreview(null) },
  );
  const read = (next: Partial<{ csv: string; removeBlank: boolean; page: number; size: number }>) => {
    const v = { csv: next.csv ?? csv, removeBlank: next.removeBlank ?? removeBlank, page: next.page ?? 1, size: next.size ?? size };
    setPage(v.page);
    if (v.csv) check.mutate({ ...v, csv: v.csv });
  };
  const post = useAppMutation(() => actions.importCsv(customerId, csv!, removeBlank, reason), {
    quietError: true,
    onSuccess: (r) => {
      toast.success(`${countOf(r.set, 'price')} set${r.removed ? `, ${r.removed} taken off` : ''} for ${name}.`);
      onClose();
    },
  });
  const changes = preview ? preview.set + preview.removed : 0;
  return (
    <Dialog
      open
      size="xl"
      title={`Import ${name}’s prices (CSV)`}
      subtitle="Export the prices, edit the file and upload it. Columns: sku, kind (FIXED or PERCENT), price, percent, base_level, effective_from, effective_to."
      onClose={onClose}
      dirty={!!csv}
      dismissible={!post.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={post.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!preview || preview.invalid > 0 || changes === 0 || reason.trim().length < 3} busy={post.isPending} busyLabel="Importing…" onClick={() => void confirmFinal({ ...customerPriceImportReview(name, file, preview!, reason), send: () => post.mutateAsync() })}>
            Confirm import
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <FileButton
            label={file ? `Replace ${file}` : 'Choose a CSV file'}
            accept=".csv,text/csv"
            busy={check.isPending && !preview}
            busyLabel="Checking the file…"
            showChosen={false}
            onFiles={([f]) =>
              void f?.text().then((t) => {
                setFile(f.name);
                setCsv(t);
                read({ csv: t });
              })
            }
          />
          <label className="flex items-center gap-2 [@media(pointer:coarse)]:min-h-[48px]">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={removeBlank}
              onChange={(e) => {
                setRemoveBlank(e.target.checked);
                read({ removeBlank: e.target.checked });
              }}
            />
            A blank price takes the customer’s own price off
          </label>
        </div>
        <p className="text-xs text-slate-600">To type a price where the customer has a percentage, write FIXED in kind. A blank price leaves the row as it is unless the box above is ticked.</p>
        <ErrorBox error={check.error ?? post.error} />
        {preview && (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge tone="emerald">{countOf(preview.valid, 'row')} read</Badge>
              <Badge tone={preview.invalid ? 'rose' : 'slate'}>{preview.invalid} refused</Badge>
              <Badge tone="indigo">{countOf(preview.set, 'price')} set</Badge>
              <Badge tone="slate">{preview.removed} taken off</Badge>
              <Badge tone="slate">{preview.unchanged} unchanged</Badge>
            </div>
            {preview.invalid > 0 && <p className="text-rose-700">The file is refused until every row is fixed.</p>}
            <TableScroll label="Rows of the file" className="rounded-xl border border-slate-200">
              <Table density="compact">
                <THead>
                  <TH>Line</TH>
                  <TH>Product</TH>
                  <TH>Was</TH>
                  <TH>Becomes / problem</TH>
                </THead>
                <TBody className="text-xs">
                  {preview.items.map((r) => (
                    <TR key={r.line} hover={false} className={r.ok ? undefined : 'bg-rose-50'}>
                      <TD className="tabular-nums">{r.line}</TD>
                      <TD>
                        {r.item || r.sku}
                        {r.item && r.sku && <span className="block text-slate-600">{r.sku}</span>}
                      </TD>
                      <TD>{words(r.from, r.before)}</TD>
                      <TD>{r.ok ? (r.action === 'REMOVE' ? 'Taken off' : r.action === 'UNCHANGED' ? 'Unchanged' : words(r.to, r.after)) : <span className="text-rose-700">{r.error}</span>}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination
              page={page}
              pageSize={size}
              total={preview.pagination.totalItems ?? 0}
              onPageChange={(p) => read({ page: p })}
              onPageSizeChange={(n) => {
                setSize(n);
                read({ size: n });
              }}
              noun="rows"
              loading={check.isPending}
              keyboard={false}
            />
            <div>
              <label className="label" htmlFor={`${id}-r`}>
                Reason for the import (logged)
              </label>
              <input id={`${id}-r`} className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The review before a customer's price file is saved (D2-50): the customer, the file, the prices set and taken off. */
export function customerPriceImportReview(customer: string, file: string, p: Pick<ApiPriceFilePreview, 'valid' | 'set' | 'removed' | 'unchanged'>, reason: string): FinalRequest {
  return {
    title: `Import ${customer}’s prices?`,
    document: `Customer prices from ${file}`,
    party: customer,
    figures: [
      { label: 'Rows read', value: p.valid.toLocaleString('en-IN') },
      { label: 'Prices set', value: p.set.toLocaleString('en-IN') },
      { label: 'Taken off', value: p.removed.toLocaleString('en-IN') },
      { label: 'Unchanged', value: p.unchanged.toLocaleString('en-IN') },
      { label: 'Reason', value: reason.trim() },
    ],
    // Customer prices are the ERP's own; Tally keeps none
    tally: false,
    confirmLabel: 'Confirm import',
  };
}
