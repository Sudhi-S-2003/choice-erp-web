// D (offline mode): the offline banner on every screen, the "New version available" prompt, and for the
// phone apps the header's connection / outbox pill, the outbox sheet ("Simulate offline", queued items
// with "Will sync" / "Couldn't sync", Retry / Discard) and the per-record sync chip.
import { CloudOff, CloudUpload, RefreshCw, RotateCcw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { formatDateTime } from '../lib/format';
import type { OutboxItem } from '../lib/outbox';
import { useAppUpdate } from '../store/appUpdate';
import { useBook } from '../store/book';
import { isPhoneApp, useNetwork } from '../store/network';
import { discardOutbox, retryOutbox, syncOutbox, useOutbox, useOutboxFor, type OutboxOp } from '../store/outbox';
import { Badge, Button, Modal, cx } from './ui';

/** Under the persona bar on every screen while offline (and on a phone with changes that couldn't sync). */
export function OfflineBanner() {
  const online = useNetwork((s) => s.online);
  const simulated = useNetwork((s) => s.simulated);
  const items = useOutbox((s) => s.items);
  const { pathname } = useLocation();
  const phone = isPhoneApp(pathname);
  const failed = items.filter((i) => i.status === 'FAILED').length;
  if (online && !(phone && failed)) return null;
  return (
    <div role="status" className={cx('no-print border-b px-4 py-2 text-sm', online ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-amber-200 bg-amber-50 text-amber-950')}>
      <div className="mx-auto flex max-w-[1360px] items-start gap-2">
        {online ? <CloudOff className="mt-0.5 h-4 w-4 shrink-0" /> : <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />}
        <p className="min-w-0">
          {online ? (
            <>
              <b>{failed} change(s) couldn't sync.</b> Open the outbox at the top of the screen to retry or discard {failed === 1 ? 'it' : 'them'}.
            </>
          ) : phone ? (
            <>
              <b>Offline{simulated ? ' (simulated)' : ''}.</b> This phone keeps working: changes wait in the outbox{items.length ? ` (${items.length})` : ''} as “Will sync” and go through in order when you're back online.
            </>
          ) : (
            <>
              <b>Offline{simulated ? ' (simulated)' : ''}.</b> Saving is paused on this screen: buttons that save are disabled until the connection is back, and nothing has been saved half-way. You can still read, print and download.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** "New version available — reload", so an installed app never sticks on an old build. */
export function UpdatePrompt() {
  const { ready, apply } = useAppUpdate();
  const [later, setLater] = useState(false);
  if (!ready || later) return null;
  return (
    <div className="no-print fixed inset-x-3 bottom-20 z-[90] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-white p-3 shadow-lift ring-1 ring-slate-900/10 sm:bottom-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
        <RefreshCw className="h-4 w-4" />
      </span>
      <p className="min-w-0 flex-1 text-sm">
        <b className="block text-slate-900">New version available</b>
        <span className="text-xs text-slate-500">Reload to use it. Changes waiting in the outbox are kept.</span>
      </p>
      <Button size="sm" variant="ghost" offline="ok" onClick={() => setLater(true)}>
        Later
      </Button>
      <Button size="sm" offline="ok" onClick={apply}>
        Reload
      </Button>
    </div>
  );
}

/** Phone app header: connection state and the outbox count; opens the outbox sheet. */
export function NetworkPill() {
  const online = useNetwork((s) => s.online);
  const items = useOutbox((s) => s.items);
  const [open, setOpen] = useState(false);
  const failed = items.some((i) => i.status === 'FAILED');
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          'inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[11px] font-semibold ring-1 backdrop-blur',
          failed ? 'bg-rose-100 text-rose-900 ring-rose-200' : online ? 'bg-white/15 text-white ring-white/25' : 'bg-amber-200 text-amber-950 ring-amber-300',
        )}
        aria-label={`Connection and outbox: ${online ? 'online' : 'offline'}, ${items.length} change(s) to sync`}
      >
        {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
        {online ? 'Online' : 'Offline'}
        {items.length > 0 && <span className={cx('rounded-full px-1.5 text-[11px] font-bold text-white', failed ? 'bg-rose-600' : 'bg-slate-900/70')}>{items.length}</span>}
      </button>
      <OutboxSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const STATUS_TEXT = (item: OutboxItem, blockedBy: OutboxItem | null) =>
  item.status === 'FAILED' ? "Couldn't sync" : blockedBy ? 'Will sync · waiting for the item above' : 'Will sync';

export function OutboxSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { online, simulated, setSimulated } = useNetwork();
  const items = useOutbox((s) => s.items);
  const elsewhere = useOutbox((s) => s.elsewhere);
  const company = useBook((s) => s.company);
  const firstFailed = items.find((i) => i.status === 'FAILED') ?? null;
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Connection & outbox" subtitle="Changes made without a connection wait here and sync in order.">
      <div className="space-y-4">
        <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-200">
          <span className="text-sm">
            <b className="block text-slate-900">Simulate offline</b>
            <span className="text-xs text-slate-500">For the demo: this tab behaves exactly as if the connection dropped.</span>
          </span>
          <input type="checkbox" role="switch" aria-label="Simulate offline" className="h-6 w-6 rounded border-slate-300 text-amber-500" checked={simulated} onChange={(e) => setSimulated(e.target.checked)} />
        </label>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-1.5 font-semibold text-slate-800">
            {online ? <Wifi className="h-4 w-4 text-emerald-600" /> : <WifiOff className="h-4 w-4 text-amber-600" />}
            {online ? 'Online' : 'Offline'} · {items.length} waiting
          </span>
          <Button size="sm" variant="secondary" offline="ok" disabled={!online || items.length === 0 || !!firstFailed} onClick={() => void syncOutbox()}>
            <CloudUpload className="h-3.5 w-3.5" /> Sync now
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-sm text-slate-500">Nothing waiting. Everything on this phone is synced.</p>
        ) : (
          <ol className="space-y-2">
            {items.map((item, idx) => {
              const blockedBy = firstFailed && items.indexOf(firstFailed) < idx ? firstFailed : null;
              return (
                <li key={item.id} className={cx('rounded-xl p-3 ring-1 ring-inset', item.status === 'FAILED' ? 'bg-rose-50 ring-rose-200' : 'bg-white ring-slate-200')}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-sm font-semibold text-slate-900">
                      {idx + 1}. {item.label}
                    </span>
                    <Badge tone={item.status === 'FAILED' ? 'rose' : 'amber'}>{STATUS_TEXT(item, blockedBy)}</Badge>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Saved on this phone {formatDateTime(item.createdAt)} · {item.company ?? company}
                  </div>
                  {item.status === 'FAILED' && (
                    <>
                      <p className="mt-1.5 text-xs font-medium text-rose-800">{item.error}</p>
                      <div className="mt-2 flex gap-2">
                        <Button size="lg" variant="secondary" offline="ok" className="flex-1" disabled={!online} onClick={() => void retryOutbox(item.id)}>
                          <RotateCcw className="h-4 w-4" /> Retry
                        </Button>
                        <Button size="lg" variant="danger" offline="ok" className="flex-1" onClick={() => void discardOutbox(item.id)}>
                          <Trash2 className="h-4 w-4" /> Discard
                        </Button>
                      </div>
                      {!online && <p className="mt-1 text-[11px] text-slate-500">Retry needs a connection.</p>}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {elsewhere > 0 && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
            {elsewhere} more change(s) belong to the other company's book: they sync when you switch to it (header → company).
          </p>
        )}
        <p className="text-[11px] text-slate-500">Single device: the outbox lives in this browser. Real multi-device sync needs the Phase 2 backend.</p>
      </div>
    </Modal>
  );
}

/** "Will sync" / "Couldn't sync" for a record with a change waiting in the outbox. */
export function SyncChip({ refKey, op, className }: { refKey: string | null | undefined; op?: OutboxOp; className?: string }) {
  const item = useOutboxFor(refKey, op);
  if (!item) return null;
  return item.status === 'FAILED' ? (
    <Badge tone="rose" className={className}>
      <CloudOff className="h-3 w-3" /> Couldn't sync
    </Badge>
  ) : (
    <Badge tone="amber" className={className}>
      <CloudUpload className="h-3 w-3" /> Will sync
    </Badge>
  );
}
