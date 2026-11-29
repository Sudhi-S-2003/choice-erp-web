// The Tally console's actions, on tally-sync-service. The agent does the sending: "send next" only hands a job over and the night
// check only starts (the console shows the outcome as it arrives). Each marks stale what the Tally screens show (liveCache,
// scope `tally`), after a refusal too: a refusal such as DIFFERENCE_CHANGED means what is on screen is out of date. Bringing an
// entry into the app makes documents on other desks, so it alone refreshes everything.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ConnectionBody, MappingEdit } from '../api/tallyAdmin';
import { saveFile } from '../lib/csv';
import { invalidateLive } from './liveCache';
import { LIVE } from './useApi';

const loadLive = () => import('../api/billingLive');
const loadAdmin = () => import('../api/tallyAdmin');
type Live = Awaited<ReturnType<typeof loadLive>>;
type Admin = Awaited<ReturnType<typeof loadAdmin>>;

type TenderMode = 'UPI' | 'BANK' | 'CARD' | 'CHEQUE';
const saveXml = (fileName: string, xml: string) => saveFile(fileName, new Blob([xml], { type: 'application/xml;charset=utf-8' }));

export function useTallyActions() {
  const qc = useQueryClient();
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
      pause: (paused: boolean) => live((m) => m.pauseTally(paused)),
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
          void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE });
        }
      },
      /** The run started, one that waits may go on now, or it failed at once (no agent): its figures arrive later. */
      nightly: () => live((m) => m.startNightly()),
      setSyncStart: (date: string) => live((m) => m.setSyncStart(date)),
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
      createConnection: (body: ConnectionBody) => admin((m) => m.createTallyConnection(body)),
      resumeConnection: (id: string, note: string) => admin((m) => m.resumeTallyConnection(id, note)),
      releaseConnection: (id: string, note: string) => admin((m) => m.releaseTallyConnection(id, note)),
      disableConnection: (id: string, note: string) => admin((m) => m.disableTallyConnection(id, note)),
      setConnectionMode: (id: string, mode: 'SIMULATED' | 'REAL', syncStart: string) => admin((m) => m.setTallyConnectionMode(id, mode, syncStart)),
      resumePull: (id: string) => admin((m) => m.resumeTallyPull(id)),
      raiseSeries: (body: { seriesKey: string; fy: string; next: number; note: string }) => admin((m) => m.raiseTallySeries(body)),
      editMapping: (body: MappingEdit) => admin((m) => m.editTallyMapping(body)),
      changeNameFix: (id: string, name: string) => admin((m) => m.changeNameFix(id, name)),
      removeNameFix: (id: string) => admin((m) => m.removeNameFix(id)),
    };
  }, [qc]);
}
