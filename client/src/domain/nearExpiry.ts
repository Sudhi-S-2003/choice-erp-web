// Billing's near-expiry list (release 0.1.0 A8; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.1, 7.5 and 7.7): the
// stages in words and the filters kept in the address bar, `/billing/near-expiry?stage=NEAR_EXPIRY,LAST_DAY&godown=<id>&item=<id>`,
// so a view survives a refresh and Back, and the neutral `/near-expiry?stage=<STAGE>` link of a stock note lands here with its
// stage. A value the list does not know is dropped, never sent. Pure: no data access.
import { EXPIRY_STAGES, type ExpiryStage } from '../api/billingStock';

export { EXPIRY_STAGES, type ExpiryStage };

/** The stages as the screen names them (inventory near-expiry.ts: 1 < days left <= window, 1 day left, 0 or fewer). */
export const STAGE_LABEL: Record<ExpiryStage, string> = { NEAR_EXPIRY: 'Near expiry', LAST_DAY: 'Last day', EXPIRED: 'Expired' };

/** What each stage means, for the filter's help and the empty list. */
export const STAGE_MEANING: Record<ExpiryStage, string> = {
  NEAR_EXPIRY: 'expiring within the near-expiry window',
  LAST_DAY: 'on their last day to sell (they expire tomorrow)',
  EXPIRED: 'expired, still with free stock',
};

export interface NearExpiryFilters {
  /** Absent: every stage (the route's own default). */
  stages?: ExpiryStage[];
  godownId?: string;
  itemId?: string;
}

export type NearExpiryFilterKey = 'stage' | 'godown' | 'item';

/** The filters in the address: `stage` (comma-separated), `godown`, `item`. Unknown stages are dropped; all three is no filter. */
export function nearExpiryFiltersOf(params: URLSearchParams): NearExpiryFilters {
  const asked = (params.get('stage') ?? '').split(',').map((s) => s.trim().toUpperCase());
  const stages = EXPIRY_STAGES.filter((s) => asked.includes(s));
  const godownId = params.get('godown')?.trim() || undefined;
  const itemId = params.get('item')?.trim() || undefined;
  return {
    ...(stages.length > 0 && stages.length < EXPIRY_STAGES.length ? { stages } : {}),
    ...(godownId ? { godownId } : {}),
    ...(itemId ? { itemId } : {}),
  };
}

/** Any filter on. */
export const nearExpiryFiltered = (f: NearExpiryFilters) => !!(f.stages?.length || f.godownId || f.itemId);

/** The address for a change of one filter: the others kept, an emptied one removed. */
export function withNearExpiryFilter(params: URLSearchParams, key: NearExpiryFilterKey, value: string | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

/**
 * The stage filter after a press on one stage: it is added or taken off; every stage, or none, is no filter (null). "All"
 * (stage null) takes the filter off.
 */
export function toggleStage(current: readonly ExpiryStage[] | undefined, stage: ExpiryStage | null): string | null {
  if (stage === null) return null;
  const now = new Set(current ?? []);
  if (now.has(stage)) now.delete(stage);
  else now.add(stage);
  const kept = EXPIRY_STAGES.filter((s) => now.has(s));
  return kept.length === 0 || kept.length === EXPIRY_STAGES.length ? null : kept.join(',');
}
