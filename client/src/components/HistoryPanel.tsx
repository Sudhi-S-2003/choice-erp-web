// A record's trail (0.2.0 part 5-20b): who did what to it and when, newest first, read part by part with "Load more" from its
// service's history route (api/history.ts). One panel for every trail: the customer page, the PO, the receiving note, the bill,
// the e-Invoice and e-Way Bill dialogs, the book's statutory trail (Settings), the trip and an order's dispatch trail, and a
// guide. It shows only to a person who holds the route's permission, and reads nothing until it is opened.
//
//   <HistoryPanel of={{ kind: 'customer', id }} />
//   <HistoryPanel of={{ kind: 'einvoice', id }} className="mt-4" />      inside a dialog
//
// - Times in the person's display zone (the company's, India time, unless they chose another): components/DateTimeText.tsx.
// - The wording is the service's, as given: a PO or bill amount the person may not see reads "[amount hidden]".
// - The compliance trails carry no actor's name: the people are named by id from the staff records the app reads anyway
//   (hooks/useNames.ts, only with the staff list's permission); without it a row shows the action and the time alone.
// - Keyed [LIVE, book, '<kind>-history', id]: the writes that change the record refresh it (hooks/liveCache.ts names each key).
import { History } from 'lucide-react';
import { memo, useMemo, useRef, useState } from 'react';
import { HISTORY_KINDS, readHistory, type ApiHistoryItem, type HistoryKind, type HistoryTarget } from '../api/history';
import { ROUTES } from '../auth/routes.generated';
import { useActor } from '../hooks/useActor';
import { sameMeasure, totalOfPages, useLiveInfinite, useRows } from '../hooks/useInfiniteKeyset';
import { useNamesById } from '../hooks/useNames';
import { systemActor } from '../domain/auditWords';
import type { OrderStatus } from '../types';
import { DateTimeText } from './DateTimeText';
import { Disclosure } from './Disclosure';
import { LoadMore } from './LoadMore';
import { LoadFailed } from './messages';
import { ORDER_STATUS } from './ui';
import { blockSpacer, VirtualList, type RowMeasure } from './VirtualList';

/** The third part of each trail's query key; hooks/liveCache.ts puts each in the scopes of the writes that change the record. */
export const HISTORY_KEY: Readonly<Record<HistoryKind, string>> = {
  customer: 'customer-history',
  purchaseOrder: 'purchase-order-history',
  receivingNote: 'receiving-history',
  bill: 'bill-history',
  einvoice: 'einvoice-history',
  ewayBill: 'eway-bill-history',
  statutoryBook: 'statutory-history',
  trip: 'trip-history',
  orderDispatch: 'order-dispatch-history',
  guide: 'guide-history',
};

const NOUN = ['entry', 'entries'] as const;
const keyOf = (r: ApiHistoryItem) => r.id;

/** Words the services write in capitals that read better kept as they are spelt in the business. */
const TOKEN_WORDS: Readonly<Record<string, string>> = {
  EINVOICE: 'e-Invoice',
  EWAY: 'e-Way',
  IRN: 'IRN',
  PO: 'PO',
  GRN: 'GRN',
  GST: 'GST',
  GSTR2B: 'GSTR-2B',
  TALLY: 'Tally',
  ERP: 'ERP',
};

/** An action code in words: "EINVOICE_CANCELLED" → "e-Invoice cancelled", "PO_APPROVED" → "PO approved". */
export function actionWords(code: string): string {
  const tokens = code.split('_').filter((t) => t !== '');
  if (tokens.length === 0) return code;
  const words = tokens.map((t) => TOKEN_WORDS[t.toUpperCase()] ?? t.toLowerCase());
  const first = words[0];
  words[0] = TOKEN_WORDS[tokens[0].toUpperCase()] ? first : first.charAt(0).toUpperCase() + first.slice(1);
  return words.join(' ');
}

/** The names of the fields compliance and support write in `details`. */
const DETAIL_WORDS: Readonly<Record<string, string>> = {
  docNo: 'Document',
  reasonCode: 'Reason code',
  fromStatus: 'Was',
  remainingDistanceKm: 'Distance left (km)',
  fromVersion: 'From version',
  sections: 'Sections',
  slug: 'Address',
  title: 'Title',
  reason: 'Reason',
  period: 'Period',
};

/** A field name in words: a known one by name, else "vehicleNo" → "Vehicle no". */
export function detailKeyWords(key: string): string {
  const known = DETAIL_WORDS[key];
  if (known) return known;
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** An order's step in words: a move to a status as its badge says it, anything else as its action ("Order updated"). */
export const orderActionWords = (action: string) => ORDER_STATUS[action as OrderStatus]?.label ?? actionWords(action);

/** A field that only a machine can use ("jobId", "eventId"): never shown. */
const isMachineId = (key: string) => /(^id|Id|_id)$/.test(key);

/**
 * What a row says beside its action: the service's line, then the named fields ("Document: INV/1 · Reason code: 2"), then the
 * reason, all parted by a dot. A document number the line already gives is not said twice.
 */
export function historyDetail(r: Pick<ApiHistoryItem, 'detail' | 'details' | 'reason'>): string | null {
  const parts: string[] = [];
  if (r.detail) parts.push(r.detail);
  const d = r.details;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    const fields = d as Record<string, unknown>;
    if (typeof fields.detail === 'string' && fields.detail) parts.push(fields.detail);
    const pairs: string[] = [];
    for (const [k, v] of Object.entries(fields)) {
      if (k === 'detail' || isMachineId(k) || (k === 'docNo' && parts.some((p) => p.includes(String(v))))) continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') pairs.push(`${detailKeyWords(k)}: ${String(v)}`);
    }
    if (pairs.length) parts.push(pairs.join(' · '));
  }
  if (r.reason) parts.push(`Reason: ${r.reason}`);
  return parts.length ? parts.join(' · ') : null;
}

/** Who did it, in words: the name the row carries, else the one read by id, "the system" for a job; null to leave it out. */
export function actorWords(r: Pick<ApiHistoryItem, 'actorId' | 'actorName'>, named?: string | null): string | null {
  if (r.actorName) return r.actorName;
  if (named) return named;
  if (r.actorId === 'system') return 'the system';
  return systemActor(r.actorId);
}

export interface HistoryPanelProps {
  of: HistoryTarget;
  /** The panel's heading; "History" by default. */
  title?: string;
  /** Open at first (a dialog that is about the trail); closed by default, so nothing is read until wanted. */
  defaultOpen?: boolean;
  /** The section's classes: a card on a page by default; a dialog passes its own. */
  className?: string;
}

/** The panel, only for a person who holds the route's permission. */
export function HistoryPanel(p: HistoryPanelProps) {
  const { allows } = useActor();
  if (!allows(ROUTES[HISTORY_KINDS[p.of.kind].route].anyOf)) return null;
  return <HistoryBody {...p} />;
}

function HistoryBody({ of, title = 'History', defaultOpen = false, className = 'card p-5' }: HistoryPanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const list = useLiveInfinite<ApiHistoryItem>({
    route: HISTORY_KINDS[of.kind].route,
    key: [HISTORY_KEY[of.kind], of.id ?? ''],
    fetch: (cursor, signal) => readHistory(of, cursor, signal),
    enabled: open && (of.kind === 'statutoryBook' || !!of.id),
  });
  const rows = useRows(list.data, keyOf);
  // The people of the rows that carry no name (the compliance trails), read by id
  const unnamed = useMemo(() => {
    const ids: string[] = [];
    for (const r of rows) if (!r.actorName && r.actorId) ids.push(r.actorId);
    return ids;
  }, [rows]);
  const names = useNamesById('users', unnamed, open);
  const box = useRef<HTMLOListElement>(null);
  return (
    <section className={className}>
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        summary={
          <span className="inline-flex items-center gap-2 text-title-sm font-semibold text-slate-900">
            <History className="h-4 w-4" aria-hidden="true" /> {title}
          </span>
        }
      >
        <div className="mt-3">
          {list.error && !list.data ? (
            <LoadFailed error={list.error} onRetry={list.refetch} what="the history" />
          ) : !list.data ? (
            <p className="text-sm text-slate-500">Loading the history…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing recorded yet.</p>
          ) : (
            <>
              <ol ref={box} className="divide-y divide-slate-100" aria-label={title}>
                <VirtualList rows={rows} scrollRef={box} estimate={56} getKey={keyOf} spacer={blockSpacer}>
                  {(r, measure) => <HistoryRow key={r.id} row={r} named={r.actorId ? (names.get(r.actorId)?.fullName ?? null) : null} measure={measure} />}
                </VirtualList>
              </ol>
              <LoadMore hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} isFetchNextPageError={list.isFetchNextPageError} error={list.error} fetchNextPage={list.fetchNextPage} shown={rows.length} noun={NOUN} total={totalOfPages(list.data)} listRef={box} />
            </>
          )}
        </div>
      </Disclosure>
    </section>
  );
}

const HistoryRow = memo(
  function HistoryRow({ row: r, named, measure = {} }: { row: ApiHistoryItem; named: string | null; measure?: RowMeasure }) {
    const who = actorWords(r, named);
    const detail = historyDetail(r);
    return (
      <li {...measure} className="space-y-0.5 py-2 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-medium text-slate-900">{actionWords(r.action)}</span>
          <span className="text-xs text-slate-600">
            <DateTimeText value={r.at} />
            {who ? ` by ${who}` : ''}
          </span>
        </div>
        {detail && <p className="break-words text-slate-700">{detail}</p>}
      </li>
    );
  },
  (a, b) => a.row === b.row && a.named === b.named && sameMeasure(a.measure, b.measure),
);
