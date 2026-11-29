// The Possible claims report (release 0.1.0, A10; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.4, 7.5 and 7.7): its
// filters kept in the address bar of the reports page,
// `/reports?report=CLAIMS&kind=LOSS|TAGGED&brandId=<id>&supplier=<id>&from=&to=&taggedFrom=&taggedTo=` (dates YYYY-MM-DD), so a
// view survives a refresh and Back. "Tagged between" lists tagged sales only, in the order they were tagged, and the service
// refuses kind LOSS with it: the two never stand together here (choosing one takes the other off). No range limit. Pure.
import { CLAIM_KINDS, type ClaimKind, type ClaimsFilters } from '../api/analyticsClaims';
import { isRealDate } from '../lib/time';

export { CLAIM_KINDS, type ClaimKind, type ClaimsFilters };

export const CLAIM_KIND_LABEL: Record<ClaimKind, string> = { LOSS: 'Loss lines', TAGGED: 'Tagged sales' };

export type ClaimsFilterKey = 'kind' | 'brandId' | 'supplier' | 'from' | 'to' | 'taggedFrom' | 'taggedTo';

const day = (params: URLSearchParams, key: string) => {
  const v = params.get(key)?.trim();
  return isRealDate(v) ? v : undefined;
};

/** The filters in the address; a range that runs backwards loses its end, and kind LOSS gives way to tagged between. */
export function claimsFiltersOf(params: URLSearchParams): ClaimsFilters {
  const rawKind = params.get('kind')?.trim().toUpperCase();
  const brandId = params.get('brandId')?.trim() || undefined;
  const supplierId = params.get('supplier')?.trim() || undefined;
  const from = day(params, 'from');
  const to = day(params, 'to');
  const taggedFrom = day(params, 'taggedFrom');
  const taggedTo = day(params, 'taggedTo');
  const tagged = !!(taggedFrom || taggedTo);
  const kind = CLAIM_KINDS.find((k) => k === rawKind);
  return {
    ...(kind && !(tagged && kind === 'LOSS') ? { kind } : {}),
    ...(brandId ? { brandId } : {}),
    ...(supplierId ? { supplierId } : {}),
    ...(from ? { from } : {}),
    ...(to && !(from && to < from) ? { to } : {}),
    ...(taggedFrom ? { taggedFrom } : {}),
    ...(taggedTo && !(taggedFrom && taggedTo < taggedFrom) ? { taggedTo } : {}),
  };
}

/** Tagged between is in force. */
export const taggedBetween = (f: ClaimsFilters) => !!(f.taggedFrom || f.taggedTo);

/** Any filter in force beyond the default (this month, both kinds). */
export const claimsFiltered = (f: ClaimsFilters) => !!(f.kind || f.brandId || f.supplierId || f.from || f.to || f.taggedFrom || f.taggedTo);

/**
 * The address for a change of one filter, the others kept. Choosing kind LOSS takes tagged between off; setting a tagged date
 * takes kind LOSS off (the service lists only tagged sales then).
 */
export function withClaimsFilter(params: URLSearchParams, key: ClaimsFilterKey, value: string | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  if (key === 'kind' && value === 'LOSS') {
    next.delete('taggedFrom');
    next.delete('taggedTo');
  }
  if ((key === 'taggedFrom' || key === 'taggedTo') && value && next.get('kind') === 'LOSS') next.delete('kind');
  return next;
}

/** The report's own keys, cleared together ("Clear filters"), the report choice kept. */
export function clearClaimsFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of ['kind', 'brandId', 'supplier', 'from', 'to', 'taggedFrom', 'taggedTo']) next.delete(k);
  return next;
}
