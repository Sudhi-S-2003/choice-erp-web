// The menu and bottom-nav badges (0.2.0 step 2a-2, plan plans/0.2.0/LISTS-AND-QUERIES.md section 2 "Badges"). One count route
// per owning service, each answering { count, capped } (counted to COUNT_CAP, 1,000, at most), never a list read for a number.
// No combined "all badges" route: one slow or failed service would blank every badge. hooks/useBadgeCounts.ts reads these.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';

export interface BadgeCount {
  count: number;
  capped: boolean;
}

const BadgeCountSchema = z.object({ count: z.number().int().nonnegative(), capped: z.boolean() });

/** GET /inventory/alerts/count (inventory:stock_read): the low items and the batches near expiry, counted. */
export const getStockAlertCount = (signal?: AbortSignal): Promise<BadgeCount> => request(ENDPOINTS.inventory.alertsCount, { signal, schema: BadgeCountSchema });

/** GET /security/loading-trips/count (dispatch:gate_check): the trips loading now. */
export const getLoadingTripCount = (signal?: AbortSignal): Promise<BadgeCount> => request(ENDPOINTS.security.loadingTripsCount, { signal, schema: BadgeCountSchema });

/** GET /office-cash/petty/waiting-count (office_cash:view): the petty vouchers waiting for approval. */
export const getPettyWaitingCount = (signal?: AbortSignal): Promise<BadgeCount> => request(ENDPOINTS.officeCash.pettyWaitingCount, { signal, schema: BadgeCountSchema });

const FirstPageCountSchema = z
  .object({ pagination: z.object({ totalItems: z.number().int().nonnegative().nullable(), totalCapped: z.boolean().optional() }) })
  .transform((r): BadgeCount => ({ count: r.pagination.totalItems ?? 0, capped: r.pagination.totalCapped === true }));

/**
 * GET /receivables/credit-notes?flag=OPEN&limit=1 (customer:credit_note_view): goods credited that the godown found not received
 * and nobody acknowledged. The list's page 1 carries its capped count (on credit_notes_open_flags_idx); one row comes with it.
 */
export const getCreditNoteFlagCount = (signal?: AbortSignal): Promise<BadgeCount> =>
  request(ENDPOINTS.receivables.creditNotes, { query: { flag: 'OPEN', limit: 1 }, signal, schema: FirstPageCountSchema });
