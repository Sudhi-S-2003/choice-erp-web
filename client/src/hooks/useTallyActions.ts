// The Tally console's actions, on tally-sync-service. The connector does the sending: "send next" only hands a job over and the night
// check only starts (the console shows the outcome as it arrives). Each marks stale what the Tally screens show (liveCache,
// scope `tally`), after a refusal too: a refusal such as DIFFERENCE_CHANGED means what is on screen is out of date. Bringing an
// entry into the app makes a document on another desk (a sale, a receipt, a credit note, a purchase bill or payment, office cash, a
// stock journal): it refreshes those documents too (BRING_IN_SCOPES), never a directory (a bring-in refuses a party or an item the
// app does not have, tally-sync bring-in.ts).
// 14 Dec 2026 (live pairing): a pause, a resume and a disable also write their outcome into this book's cached Tally reads at once
// (patchPaused, patchDisabled), so the screen changes the moment the service answers, even while the refetch is slow or fails.
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiTallyConsole } from '../api/tally';
import type { ApiTallyConnection, ApiTallyFreshness, ApiTallySetup, ConnectionBody, MappingEdit, PartyKind } from '../api/tallyAdmin';
import { useSession } from '../auth/session';
import { saveFile } from '../lib/csv';
import { invalidateLive, type LiveScope } from './liveCache';
import { LIVE } from './useApi';

const loadLive = () => import('../api/billingLive');
const loadAdmin = () => import('../api/tallyAdmin');
type Live = Awaited<ReturnType<typeof loadLive>>;
type Admin = Awaited<ReturnType<typeof loadAdmin>>;

/** What a Tally entry brought into the app can make (tally-sync bring-in.ts: an order, customer, inventory or procurement step). */
export const BRING_IN_SCOPES: readonly LiveScope[] = ['tally', 'orders', 'invoices', 'stock', 'receipts', 'creditNotes', 'officeCash', 'supplierBills', 'supplierPayments', 'purchases', 'stockDocs'];

type TenderMode = 'UPI' | 'BANK' | 'CARD' | 'CHEQUE';
const saveXml = (fileName: string, xml: string) => saveFile(fileName, new Blob([xml], { type: 'application/xml;charset=utf-8' }));

type ConnectionPage = { items: ApiTallyConnection[]; nextCursor: string | null };

/**
 * A pause or a resume, written into this book's cached reads that show it (the console's health, the active pairing's card, the
 * setup's pairing, the freshness line): the Overview's "Running"/"Paused" and its button, and the Connections card, change at once.
 * The scope's invalidation still reads them all again; this only keeps the old state off the screen meanwhile. Keys as useSourced
 * makes them, [LIVE, book, name, ...], matched by their first three parts.
 */
export function patchPaused(qc: QueryClient, book: string | null, paused: boolean) {
  if (!book) return;
  qc.setQueriesData<ApiTallyConsole>({ queryKey: [LIVE, book, 'tally-console'] }, (old) => (old ? { ...old, health: { ...old.health, paused } } : old));
  qc.setQueriesData<ConnectionPage>({ queryKey: [LIVE, book, 'tally-connections'] }, (old) => (old ? { ...old, items: old.items.map((c) => (c.status === 'ACTIVE' ? { ...c, paused } : c)) } : old));
  qc.setQueriesData<ApiTallySetup>({ queryKey: [LIVE, book, 'tally-setup'] }, (old) => (old?.connection ? { ...old, connection: { ...old.connection, paused } } : old));
  qc.setQueriesData<ApiTallyFreshness>({ queryKey: [LIVE, book, 'tally-freshness'] }, (old) => (old?.paired ? { ...old, paused } : old));
}

/**
 * A disable: the service's answer (the connection, now disabled) in place of its card, and the guided setup reset, so it is read
 * again from nothing and never shows the old pairing's app, enrolment or names while it loads (a fresh start, 14 Dec 2026).
 */
export function patchDisabled(qc: QueryClient, book: string | null, c: ApiTallyConnection) {
  if (!book) return;
  qc.setQueriesData<ConnectionPage>({ queryKey: [LIVE, book, 'tally-connections'] }, (old) => (old ? { ...old, items: old.items.map((x) => (x.id === c.id ? c : x)) } : old));
  void qc.resetQueries({ queryKey: [LIVE, book, 'tally-setup'] });
}

export function useTallyActions() {
  const qc = useQueryClient();
  const book = useSession((s) => s.activeCompany);
  return useMemo(() => {
    const refresh = () => void invalidateLive(qc, 'tally');
    const live = async <T,>(run: (m: Live) => Promise<T>): Promise<T> => {
      try {
        return await run(await loadLive());
      } finally {
        refresh();
      }
    };
    const admin = async <T,>(run: (m: Admin) => Promise<T>): Promise<T> => {
      try {
        return await run(await loadAdmin());
      } finally {
        refresh();
      }
    };
    return {
      pause: (paused: boolean, note: string) =>
        live(async (m) => {
          const r = await m.pauseTally(paused, note);
          patchPaused(qc, book, r.paused);
          return r;
        }),
      sendNext: () => live((m) => m.sendNextToTally()),
      retry: (id: string) => live((m) => m.retryTallyJob(id)),
      fix: (id: string, name: string) => live((m) => m.fixTallyJob(id, name)),
      resolveJob: (id: string, note: string) => live((m) => m.resolveTallyJob(id, note)),
      resend: (id: string, seen: string | null) => live((m) => m.resendDifference(id, seen)),
      accept: (id: string, note: string, seen: string | null) => live((m) => m.acceptDifference(id, note, seen)),
      resolveDifference: (id: string, note: string, seen: string | null) => live((m) => m.resolveDifference(id, note, seen)),
      removed: (id: string, note: string, seen: string | null) => live((m) => m.removedInTally(id, note, seen)),
      bringIn: async (id: string, seen: string | null) => {
        try {
          const r = await (await loadLive()).bringInDifference(id, seen);
          return { brought: r.brought, docNo: r.docNo ?? null, reason: r.reason ?? null };
        } finally {
          void invalidateLive(qc, ...BRING_IN_SCOPES);
        }
      },
      /** The run started, one that waits may go on now, or it failed at once (no connector): its figures arrive later. */
      nightly: () => live((m) => m.startNightly()),
      // Moving it back: what it would queue first, then the move with its note (0.2.0 piece 12)
      previewSyncStart: (date: string) => live((m) => m.previewSyncStart(date)),
      setSyncStart: (date: string, note?: string) => live((m) => m.setSyncStart(date, note)),
      setTenderBank: (mode: TenderMode, bankId: string | null) => live((m) => m.setTenderBank(mode, bankId)),
      /** Saves one job's import file. */
      saveJobXml: async (jobId: string) => {
        const r = await (await loadLive()).getTallyJobXml(jobId);
        saveXml(r.filename, r.xml);
        return { fileName: r.filename };
      },
      /** Saves every voucher of the dates in one import file. */
      saveRangeXml: async (from: string, to: string) => {
        const r = await (await loadLive()).downloadTallyXml(from, to);
        saveFile(r.fileName, r.blob);
        return { fileName: r.fileName, count: r.count };
      },
      // Connections, reads, series and names (api/tallyAdmin.ts)
      // 0.2.0 step 4-4: the opening-bills read at cut-over, and a number gap looked at again
      askOpeningBills: () => admin((m) => m.askOpeningBills()),
      lookAgainAtGap: (id: string) => admin((m) => m.lookAgainAtGap(id)),
      createConnection: (body: ConnectionBody) => admin((m) => m.createTallyConnection(body)),
      resumeConnection: (id: string, note: string) => admin((m) => m.resumeTallyConnection(id, note)),
      releaseConnection: (id: string, note: string) => admin((m) => m.releaseTallyConnection(id, note)),
      disableConnection: (id: string, note: string) =>
        admin(async (m) => {
          const c = await m.disableTallyConnection(id, note);
          patchDisabled(qc, book, c);
          return c;
        }),
      setConnectionMode: (id: string, mode: 'SIMULATED' | 'REAL', syncStart: string) => admin((m) => m.setTallyConnectionMode(id, mode, syncStart)),
      /** The setup's checks: Tally's voucher types and master names read again (read only, 0.2.0 step 3-4). */
      checkSetup: () => admin((m) => m.checkTallySetup()),
      resumePull: (id: string, note: string) => admin((m) => m.resumeTallyPull(id, note)),
      /** A suspect kind of read back on, with its reason (0.2.0 step 5-4). */
      releaseReadTemplate: (kind: string, note: string) => admin((m) => m.releaseReadTemplate(kind, note)),
      raiseSeries: (body: { seriesKey: string; fy: string; next: number; note: string }) => admin((m) => m.raiseTallySeries(body)),
      editMapping: (body: MappingEdit) => admin((m) => m.editTallyMapping(body)),
      changeNameFix: (id: string, name: string) => admin((m) => m.changeNameFix(id, name)),
      removeNameFix: (id: string) => admin((m) => m.removeNameFix(id)),
      nameMissingLedger: (kind: PartyKind, id: string, name: string) => admin((m) => m.nameMissingLedger(kind, id, name)),
      makeMissingLedger: (kind: PartyKind, id: string) => admin((m) => m.makeMissingLedger(kind, id)),
    };
  }, [qc, book]);
}
