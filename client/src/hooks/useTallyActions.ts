// The Tally console's actions, on tally-sync-service (Stage 7). Each answers in the narrow shape the screen reads. The
// agent does the sending: "send next" only hands a job over and the nightly check only starts (the console shows the
// outcome as it arrives).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { saveFile } from '../lib/csv';
import { LIVE } from './useApi';

const loadLive = () => import('../api/billingLive');

type TenderMode = 'UPI' | 'BANK' | 'CARD' | 'CHEQUE';
const saveXml = (fileName: string, xml: string) => saveFile(fileName, new Blob([xml], { type: 'application/xml;charset=utf-8' }));

export interface TallyActions {
  pause: (paused: boolean, actorId: string) => Promise<unknown>;
  sendNext: (actorId: string) => Promise<{ text: string }>;
  retry: (id: string, actorId: string) => Promise<unknown>;
  fix: (id: string, name: string, actorId: string) => Promise<{ freed: string[] }>;
  resolveJob: (id: string, note: string, actorId: string) => Promise<unknown>;
  resend: (id: string, actorId: string) => Promise<unknown>;
  accept: (id: string, note: string, actorId: string) => Promise<unknown>;
  bringIn: (id: string, actorId: string) => Promise<{ brought: boolean; docNo: string | null; reason: string | null }>;
  resolveDifference: (id: string, note: string, actorId: string) => Promise<unknown>;
  removed: (id: string, note: string, actorId: string) => Promise<unknown>;
  /** The run started (or failed at once: no agent); its figures arrive on the console, so `clean` and `verified` are null here. */
  nightly: (actorId: string) => Promise<{ state: 'DONE' | 'WAITING_FOR_TALLY' | 'FAILED'; clean: boolean | null; verified: number | null }>;
  setSyncStart: (date: string, actorId: string) => Promise<unknown>;
  setTenderBank: (mode: TenderMode, bankId: string | null, actorId: string) => Promise<unknown>;
  /** Saves one job's import file. */
  saveJobXml: (jobId: string, actorId: string) => Promise<{ fileName: string }>;
  /** Saves every voucher of the dates in one import file. */
  saveRangeXml: (from: string, to: string, actorId: string) => Promise<{ fileName: string; count: number | null }>;
}

function liveActions(refresh: () => void): TallyActions {
  const after = async <T>(p: Promise<T>) => {
    const r = await p;
    refresh();
    return r;
  };
  return {
    pause: async (paused) => after((await loadLive()).pauseTally(paused)),
    sendNext: async () => after((await loadLive()).sendNextToTally()),
    retry: async (id) => after((await loadLive()).retryTallyJob(id)),
    fix: async (id, name) => after((await loadLive()).fixTallyJob(id, name)),
    resolveJob: async (id, note) => after((await loadLive()).resolveTallyJob(id, note)),
    resend: async (id) => after((await loadLive()).resendDifference(id)),
    accept: async (id, note) => after((await loadLive()).acceptDifference(id, note)),
    bringIn: async (id) => {
      const r = await after((await loadLive()).bringInDifference(id));
      return { brought: r.brought, docNo: r.docNo ?? null, reason: r.reason ?? null };
    },
    resolveDifference: async (id, note) => after((await loadLive()).resolveDifference(id, note)),
    removed: async (id, note) => after((await loadLive()).removedInTally(id, note)),
    nightly: async () => {
      const r = await after((await loadLive()).startNightly());
      return { state: r.state === 'FAILED' ? 'FAILED' : r.state === 'DONE' ? 'DONE' : 'WAITING_FOR_TALLY', clean: null, verified: null };
    },
    setSyncStart: async (date) => after((await loadLive()).setSyncStart(date)),
    setTenderBank: async (mode, bankId) => after((await loadLive()).setTenderBank(mode, bankId)),
    saveJobXml: async (jobId) => {
      const r = await (await loadLive()).getTallyJobXml(jobId);
      saveXml(r.filename, r.xml);
      return { fileName: r.filename };
    },
    saveRangeXml: async (from, to) => {
      const r = await (await loadLive()).downloadTallyXml(from, to);
      saveFile(r.fileName, r.blob);
      return { fileName: r.fileName, count: r.count };
    },
  };
}

export function useTallyActions(): TallyActions {
  const qc = useQueryClient();
  return useMemo(() => liveActions(() => void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE })), [qc]);
}
