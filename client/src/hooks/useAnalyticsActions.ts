// The MD screens' side effects on the live API: CSV downloads and the dashboard refresh (Stage 7). A CSV is the service's
// own file (every matching row, BOM and the book's header kept: api/client `download`).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { csvFileName, saveFile } from '../lib/csv';
import { businessToday } from '../lib/time';
import type { ActivityQuery } from '../domain/schemas';
import type { ClaimsFilters } from '../api/analyticsClaims';
import { LIVE, type ReportRequest } from './useApi';

const loadLive = () => import('../api/billingLive');

export interface AnalyticsActions {
  /** Saves the report as CSV; answers the file's name and, when known here, how many rows it holds. */
  downloadReport: (q: ReportRequest, title: string) => Promise<{ fileName: string; rows: number | null }>;
  downloadActivity: (q: ActivityQuery) => Promise<{ fileName: string; rows: number | null }>;
  /** The service drops its cached sales figures for the book, then the dashboard is read again. */
  refreshDashboard: () => Promise<void>;
  /** 0.1.0 (A10): Possible claims as the service streams it (every row of the filters, a totals line). */
  downloadClaims: (f: ClaimsFilters) => Promise<{ fileName: string; rows: number | null }>;
}

const liveActions = (refresh: () => void): AnalyticsActions => ({
  downloadReport: async (q, title) => {
    const live = await loadLive();
    const { blob, fileName } = await live.downloadReportCsv({ reportId: q.report, from: q.from, to: q.to, collectionOwnerId: q.owner || undefined, marginBy: q.report === 'MARGIN' ? q.marginBy : undefined });
    const name = fileName ?? csvFileName(title, q.from, q.to);
    saveFile(name, blob);
    return { fileName: name, rows: null };
  },
  downloadActivity: async (q) => {
    const live = await loadLive();
    const { blob, fileName } = await live.downloadActivityCsv({ q: q.q, userId: q.userId, area: q.area, action: q.action, from: q.from, to: q.to });
    const name = fileName ?? csvFileName('Activity log', q.from ?? businessToday(), q.to ?? businessToday());
    saveFile(name, blob);
    return { fileName: name, rows: null };
  },
  refreshDashboard: async () => {
    await (await loadLive()).refreshDashboard();
    refresh();
  },
  downloadClaims: async (f) => {
    const { blob, fileName } = await (await import('../api/analyticsClaims')).downloadClaimsCsv(f);
    const today = businessToday();
    const name = fileName ?? csvFileName('Possible claims', f.from ?? f.taggedFrom ?? today, f.to ?? f.taggedTo ?? today);
    saveFile(name, blob);
    return { fileName: name, rows: null };
  },
});

export function useAnalyticsActions(): AnalyticsActions {
  const qc = useQueryClient();
  return useMemo(() => liveActions(() => void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && q.queryKey[2] === 'dashboard' })), [qc]);
}
