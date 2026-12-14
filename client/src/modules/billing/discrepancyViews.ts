// The discrepancy screen's two views, as data: its switch (./DiscrepancyQueue.tsx) and the screen search's sub-page of
// Discrepancies (layouts/deskNav.tsx) read this one list. The log is ?view=log, for whoever may read the pick discrepancy log.
export type DiscrepancyView = 'queue' | 'log';

export const DISCREPANCY_VIEWS: readonly { value: DiscrepancyView; label: string; keywords?: string }[] = [
  { value: 'queue', label: 'To settle' },
  { value: 'log', label: 'Discrepancy log', keywords: 'flagged lines picks history' },
];

export const DISCREPANCY_BASE = '/billing/discrepancies';

/** A view's address: the screen itself for the queue, ?view=log for the log. */
export const discrepancyViewTo = (view: DiscrepancyView) => (view === 'log' ? `${DISCREPANCY_BASE}?view=log` : DISCREPANCY_BASE);
