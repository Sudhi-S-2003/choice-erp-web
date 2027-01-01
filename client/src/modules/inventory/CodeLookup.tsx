// Web 0.1.0 (26 Nov 2026): look an item up by a scanned or typed code, on the stock page (the godown's Stock tab and the
// supervisor's stock ledger). GET /inventory/items/lookup?code= (inventory:stock_read or inventory:pick_view) matches the
// barcode exactly, the SKU in any case or the 3-letter short code, and answers the item with its stocked batches, earliest
// expiry first: godown, bin, expiry and what is free. A scanner types the code and presses Enter; the box empties for the
// next scan and the answer stays until another code or Close. One request per code looked up, never per key.
import { PackageSearch, ScanLine, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { lookupCode, type ApiItemLookup } from '../../api/godownLookups';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, SkeletonRows, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { batchLabel } from '../../domain/inventory';
import { useItemLookup } from '../../hooks/useScreens010';
import { formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { expiryDay } from '../../lib/time';

export function CodeLookup({ large, className }: { large?: boolean; className?: string }) {
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const { data, error, isFetching, refetch } = useItemLookup(code);
  const fieldId = useId();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const c = lookupCode(typed);
    if (!c) return;
    setCode(c);
    setTyped('');
  };

  return (
    <section className={cx('space-y-2', className)} aria-label="Look up a code">
      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor={fieldId} className="sr-only">
          Scan a barcode or type an SKU or short code
        </label>
        <div className="relative min-w-0 flex-1">
          <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden />
          <input
            id={fieldId}
            className={cx(large ? 'input-lg' : 'input', 'pl-10 font-mono placeholder:font-sans')}
            placeholder={large ? 'Scan or type a code' : 'Scan a barcode, or type an SKU or short code'}
            autoComplete="off"
            maxLength={100}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary" size={large ? 'lg' : 'md'} disabled={!typed.trim()} offline="ok">
          <PackageSearch className={cx('h-4 w-4', large && 'hidden sm:block')} /> Look up
        </Button>
      </form>
      {code && (
        <div className="card p-4" aria-live="polite" aria-busy={isFetching || undefined}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              Code <span className="font-mono font-semibold text-slate-700">{code}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => setCode('')}>
              <X className="h-3.5 w-3.5" /> Close<span className="sr-only"> the lookup</span>
            </Button>
          </div>
          {error && data === undefined ? (
            <LoadFailed error={error} onRetry={refetch} what={`the item for ${code}`} />
          ) : data === undefined ? (
            <SkeletonRows rows={3} />
          ) : data === null ? (
            <p className="text-sm text-slate-700">No item has this barcode, SKU or short code. Check the label, or search the list below by name.</p>
          ) : (
            <LookupResult item={data} />
          )}
        </div>
      )}
    </section>
  );
}

function LookupResult({ item }: { item: ApiItemLookup }) {
  const precision = item.uomPrecision ?? 0;
  const free = item.batches.reduce((s, b) => s + b.available, 0);
  return (
    <div className="space-y-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold text-slate-900">{item.name}</span>
          {item.dormant && <Badge tone="slate">Dormant</Badge>}
        </div>
        <div className="text-xs text-slate-600">
          {[item.sku, item.shortCode && `code ${item.shortCode}`, item.barcode && `barcode ${item.barcode}`, item.brand, item.mrp != null && `MRP ${formatINR(item.mrp)}`].filter(Boolean).join(' · ')}
        </div>
        <div className="mt-1 text-sm">
          <b>{formatQty(free, precision)}</b> {item.primaryUom ?? ''} free in {item.batches.length === 1 ? '1 batch' : `${item.batches.length} batches`}
        </div>
      </div>
      {item.batches.length > 0 && (
        <TableScroll label={`Batches of ${item.name}`} className="rounded-xl ring-1 ring-inset ring-slate-200">
          <Table density="compact" className="min-w-[560px] tabular-nums">
            <THead>
              <TH width="9rem">Batch</TH>
              <TH>Godown · bin</TH>
              <TH width="8rem">Expiry</TH>
              <TH numeric width="6rem">
                Free
              </TH>
              <TH numeric width="6rem">
                Held
              </TH>
            </THead>
            <TBody>
              {item.batches.map((b) => (
                <TR key={b.id} hover={false}>
                  <TD nowrap className="font-mono text-xs">
                    {batchLabel(b)}
                  </TD>
                  <TD className="break-words text-xs">{[b.godown ? shortGodown(b.godown.name) : null, b.bin?.code].filter(Boolean).join(' · ') || '—'}</TD>
                  <TD nowrap className={cx('text-xs', b.daysToExpiry != null && b.daysToExpiry <= 30 ? 'font-semibold text-amber-800' : 'text-slate-600')}>
                    {expiryDay(b.expiryDate)}
                  </TD>
                  <TD numeric className="font-semibold">
                    {formatQty(b.available, precision)}
                  </TD>
                  <TD numeric className="text-xs text-slate-600">
                    {formatQty(b.reserved + b.quarantined, precision)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
      )}
    </div>
  );
}
