// Import this book's suppliers from a CSV, after a preview, as the customers' CSV does it (modules/billing/CustomerMaster.tsx):
// a known code changes that supplier (a blank cell keeps the value), a new code adds one; all or nothing (release 0.1.0, M4).
import { Download } from 'lucide-react';
import { useState } from 'react';
import type { SupplierImportPreview } from '../../api/suppliers';
import { Badge, Button, Dialog, ErrorBox, FileButton, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useSupplierMasterActions } from '../../hooks/useSupplierMaster';
import { downloadCsv } from '../../lib/csv';
import { countOf } from '../../lib/format';
import { toast } from '../../store/toast';

const ACTION_LABEL = { NEW: 'New supplier', UPDATE: 'Changed', UNCHANGED: 'Unchanged' } as const;

export function ImportSuppliers({ onClose }: { onClose: () => void }) {
  const actions = useSupplierMasterActions();
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<SupplierImportPreview | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [reading, setReading] = useState(false);
  const post = useAppMutation(() => actions.importCsv(text!), { quietError: true });

  const sample = async () => {
    try {
      downloadCsv('suppliers-sample.csv', await actions.sampleCsv());
      toast.success('suppliers-sample.csv downloaded.');
    } catch (e) {
      toast.error(e as Error);
    }
  };
  const pick = async (file: File | undefined) => {
    post.reset();
    setPreview(null);
    setError(null);
    if (!file) {
      // The file was removed: nothing to preview or import
      setName('');
      setText(null);
      return;
    }
    setReading(true);
    const t = await file.text();
    setName(file.name);
    setText(t);
    try {
      setPreview(await actions.preview(t));
    } catch (e) {
      setError(e as Error);
    } finally {
      setReading(false);
    }
  };
  const ready = !!preview && preview.invalid === 0 && preview.creates + preview.updates > 0;
  const submit = () =>
    post.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(`${countOf(r.created, 'supplier')} added, ${countOf(r.updated, 'supplier')} changed.`);
        onClose();
      },
    });
  return (
    <Dialog
      open
      size="xl"
      title="Import suppliers (CSV)"
      subtitle="Download this book's suppliers, edit the file and upload it. A known code changes that supplier (a blank cell leaves the field as it is); a new code adds one."
      dirty={!!text}
      dismissible={!post.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={post.isPending} offline="ok">
            Cancel
          </Button>
          <Button onClick={submit} disabled={!ready} busy={post.isPending} busyLabel="Importing…" data-primary>
            Confirm import
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-start gap-2">
          <FileButton
            label={name ? 'Choose another file' : 'Choose a CSV file'}
            accept=".csv,text/csv"
            busy={reading}
            busyLabel="Reading…"
            fileName={name || null}
            autoFocus
            onFiles={([file]) => void pick(file)}
          />
          <Button variant="secondary" offline="ok" onClick={() => void sample()}>
            <Download className="h-4 w-4" /> Download sample CSV
          </Button>
        </div>
        <p className="text-xs text-slate-600">
          <b>Columns:</b> code, name, tally_name, gstin, address, city, phone, email, payment_terms_days, bank_name, bank_account_no, bank_ifsc, bank_branch, active (yes or no). A new supplier needs name, gstin, address, city, phone and
          email. The opening payable and the sister company mark are not in the file: they are changed on the supplier&apos;s page.
        </p>
        <ErrorBox error={error ?? post.error} />
        {preview && (
          <>
            <div className="flex flex-wrap gap-2" role="status">
              <Badge tone="emerald">{countOf(preview.valid, 'row')} read</Badge>
              <Badge tone={preview.invalid ? 'rose' : 'slate'}>{preview.invalid} refused</Badge>
              <Badge tone="indigo">{countOf(preview.creates, 'new supplier')}</Badge>
              <Badge tone="indigo">{countOf(preview.updates, 'change')}</Badge>
              <Badge tone="slate">{preview.unchanged} unchanged</Badge>
            </div>
            {preview.invalid > 0 && <p className="text-rose-700">The file is refused until every row is fixed. Refused rows come first.</p>}
            {/* No scroll box of its own: the dialog's body scrolls the rows, as it does the rest of the dialog */}
            <TableScroll label="Rows of the file" className="rounded-xl border border-slate-200">
              <Table density="compact" className="text-xs">
                <THead>
                  <TH>Line</TH>
                  <TH>Supplier</TH>
                  <TH>What happens</TH>
                </THead>
                <TBody>
                  {preview.items
                    .filter((r) => !r.ok || r.action !== 'UNCHANGED')
                    .map((r) => (
                      <TR key={r.line} hover={false} className={cx('align-top', !r.ok && 'bg-rose-50')}>
                        <TD nowrap className="tabular-nums">
                          {r.line}
                        </TD>
                        <TD className="break-words">
                          {r.name || '—'}
                          <span className="block font-mono text-slate-500 [overflow-wrap:anywhere]">{r.code}</span>
                        </TD>
                        <TD className="break-words">
                          {r.ok ? (
                            <>
                              <span className="font-medium">{r.action ? ACTION_LABEL[r.action] : ''}</span>
                              {r.changes && <span className="block text-slate-600">{r.changes}</span>}
                            </>
                          ) : (
                            <span className="text-rose-700">{r.error}</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            </TableScroll>
          </>
        )}
      </div>
    </Dialog>
  );
}
