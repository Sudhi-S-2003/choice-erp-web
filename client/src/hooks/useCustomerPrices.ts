// A customer's prices: reads and writes (api/customerPrices.ts, a chunk of its own). A write marks stale that customer's screens, order
// entry's check and the counts on the price lists (liveCache, scope `customerPrices`), after a refusal too: PRICES_CHANGED and
// FUTURE_PRICE mean what is on screen is out of date. While a price is being worked out again the lists are asked again by themselves.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiCustomerPriceChange, ApiCustomerProductPage, ApiPriceRefresh, ApiPriceRule, PriceRowBody, RuleBody } from '../api/customerPrices';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';

const load = () => import('../api/customerPrices');
type Api = Awaited<ReturnType<typeof load>>;
interface Rows<T> {
  rows: T[];
  nextCursor: string | null;
}
const rowsOf = <T>(p: { items: T[]; nextCursor: string | null }): Rows<T> => ({ rows: p.items, nextCursor: p.nextCursor });

/** The customer's own prices, read now (a customer just chosen). */
export const readOwnPrices = async (customerId: string) => (await load()).getOwnPrices(customerId);

/** The customer's own prices in force, by item: what order entry fills a rate with. */
export const useOwnPrices = (customerId: string | null | undefined, enabled = true) =>
  useSourced<ReadonlyMap<string, number>, { itemId: string; price: number }[]>({
    route: 'GET /customers/:id/prices',
    key: ['customer-prices', customerId],
    live: async (_b, signal) => (await load()).getOwnPrices(customerId!, signal),
    adapt: (rows) => new Map(rows.map((r) => [r.itemId, r.price])),
    enabled: enabled && !!customerId,
  });

export const useCustomerProducts = (customerId: string | null, q: { search: string; ownOnly: boolean; cursor?: string; limit: number }) =>
  useSourced<ApiCustomerProductPage, ApiCustomerProductPage>({
    route: 'GET /customers/:id/products',
    key: ['customer-products', customerId, q],
    live: async (_b, signal) => (await load()).listCustomerProducts(customerId!, q, signal),
    adapt: (p) => p,
    enabled: !!customerId,
    keepPrevious: true,
    poll: { ms: 10_000, while: (p) => p.items.some((i) => i.priceState === 'UPDATING') },
  });

export const useCustomerPriceHistory = (customerId: string | null, q: { itemId?: string; cursor?: string; limit: number; from?: string; to?: string }, enabled = true) =>
  useSourced<Rows<ApiCustomerPriceChange>, { items: ApiCustomerPriceChange[]; nextCursor: string | null }>({
    route: 'GET /customers/:id/price-history',
    key: ['customer-price-history', customerId, q],
    live: async (_b, signal) => (await load()).listPriceChanges(customerId!, q, signal),
    adapt: rowsOf,
    enabled: enabled && !!customerId,
    keepPrevious: true,
  });

export const usePriceRules = (customerId: string | null, q: { includeInactive?: boolean; cursor?: string; limit: number }) =>
  useSourced<Rows<ApiPriceRule>, { items: ApiPriceRule[]; nextCursor: string | null }>({
    route: 'GET /customers/:id/price-rules',
    key: ['customer-price-rules', customerId, q],
    live: async (_b, signal) => (await load()).listPriceRules(customerId!, q, signal),
    adapt: rowsOf,
    enabled: !!customerId,
    keepPrevious: true,
  });

/** The updates at work or stopped: the book's, or those that cover one customer's prices. Asked again while one is at work. */
export const usePriceRefreshes = (customerId: string | null, q: { state?: 'UPDATING' | 'STOPPED'; cursor?: string; limit: number }, enabled = true) =>
  useSourced<Rows<ApiPriceRefresh>, { items: ApiPriceRefresh[]; nextCursor: string | null }>({
    route: customerId ? 'GET /customers/:id/price-refreshes' : 'GET /customer-price-jobs/refreshes',
    key: ['price-refreshes', customerId ?? '', q],
    live: async (_b, signal) => (await load()).listPriceRefreshes(customerId, q, signal),
    adapt: rowsOf,
    enabled,
    keepPrevious: true,
    poll: { ms: 5000, while: (p) => p.items.some((r) => r.state === 'UPDATING') },
  });

export function useCustomerPriceActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write = async <T,>(run: (m: Api) => Promise<T>): Promise<T> => {
      try {
        return await run(await load());
      } finally {
        void invalidateLive(qc, 'customerPrices');
      }
    };
    return {
      save: (id: string, rows: PriceRowBody[], reason: string) => write((m) => m.saveCustomerPrices(id, rows, reason)),
      exportCsv: async (id: string) => (await load()).exportCustomerPrices(id),
      preview: async (id: string, csv: string, removeBlank: boolean, page: number, limit: number) => (await load()).previewCustomerPrices(id, csv, removeBlank, page, limit),
      importCsv: (id: string, csv: string, removeBlank: boolean, reason: string) => write((m) => m.importCustomerPrices(id, csv, removeBlank, reason)),
      createRule: (id: string, body: RuleBody & { scope: 'ALL' | 'CATEGORY' | 'BRAND'; scopeId?: string }) => write((m) => m.createPriceRule(id, body)),
      updateRule: (id: string, ruleId: string, body: RuleBody) => write((m) => m.updatePriceRule(id, ruleId, body)),
      deactivateRule: (id: string, ruleId: string, reason: string) => write((m) => m.deactivatePriceRule(id, ruleId, reason)),
      reactivateRule: (id: string, ruleId: string, reason: string) => write((m) => m.reactivatePriceRule(id, ruleId, reason)),
      resumeRefresh: (id: string) => write((m) => m.resumePriceRefresh(id)),
    };
  }, [qc]);
}
