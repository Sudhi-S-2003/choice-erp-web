// The outbox's filters in the address bar, so a view survives a refresh, Back and a link (choice-doc
// plans/LISTS-FILTERS-PERFORMANCE.md W3): `?tab=messages&q=<subject words>&status=FAILED&template=invoice.copy&customer=<id>
// &from=YYYY-MM-DD&to=YYYY-MM-DD`. A value the list does not know is dropped, never sent: the service refuses an unknown one
// with a 400. Every filter is the service's own (MessagesQueryDto), filtered in the database.
import type { MessageFilters } from '../../api/email';
import { EMAIL_STATUSES } from '../../domain/email';
import { isRealDate } from '../../lib/time';

/** A template key (engine section 4): `invoice.copy`, `custom.price_list_update`. */
export const TEMPLATE_KEY = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*)+$/;
/** An id as the services accept one in a filter. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type OutboxFilterKey = 'q' | 'status' | 'template' | 'customer' | 'from' | 'to';

/** The filters the address holds, as the outbox asks for them (the subject words as typed: the screen settles them first). */
export function outboxFiltersOf(params: URLSearchParams): MessageFilters {
  const status = params.get('status');
  const template = params.get('template');
  const customer = params.get('customer');
  const from = params.get('from');
  const to = params.get('to');
  return {
    search: params.get('q')?.slice(0, 100) || undefined,
    statuses: status && (EMAIL_STATUSES as readonly string[]).includes(status) ? [status] : undefined,
    template: template && template.length <= 64 && TEMPLATE_KEY.test(template) ? template : undefined,
    customerId: customer && SAFE_ID.test(customer) ? customer : undefined,
    from: isRealDate(from) ? from : undefined,
    // A last day before the first is dropped rather than refused
    to: isRealDate(to) && (!isRealDate(from) || to >= from) ? to : undefined,
  };
}

/** Whether any filter is on. */
export const outboxFiltered = (f: MessageFilters) => !!(f.search || f.statuses?.length || f.template || f.customerId || f.from || f.to);

/** The address with one filter set (or taken off), the tab and the other filters kept. */
export function withOutboxFilter(params: URLSearchParams, key: OutboxFilterKey, value: string | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

/** The address with every filter taken off, the tab kept. */
export function clearOutboxFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  const tab = params.get('tab');
  if (tab) next.set('tab', tab);
  return next;
}

/** The address that opens the outbox on one template's e-mails with these subject words (a notice's link to its e-mails). */
export const outboxLink = (base: string, template: string, words?: string) => {
  const q = new URLSearchParams({ tab: 'messages', template });
  if (words?.trim()) q.set('q', words.trim().slice(0, 100));
  return `${base}?${q.toString()}`;
};
