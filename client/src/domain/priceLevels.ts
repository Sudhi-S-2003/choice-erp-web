// Price levels as data (release 0.1.0, P6e): a level is its code (CASH_AND_CARRY) everywhere in the web, shown by its name. The name
// comes from the book's levels (hooks/usePriceLevels.ts); a code they do not hold is put in words.
import type { Channel, Customer, PriceLevel } from '../types';

/** What a percentage uses for "the customer's own level". */
export const CUSTOMER_LEVEL = 'CUSTOMER_LEVEL';

/** What a customer without a level of its own is priced at, per channel (the services' CHANNEL_LEVELS). */
export const CHANNEL_LEVEL: Record<Channel, PriceLevel> = { INSTITUTIONAL: 'INSTITUTIONAL', RETAIL: 'CASH_AND_CARRY', LULU: 'LULU' };

const KNOWN: Readonly<Record<string, string>> = { INSTITUTIONAL: 'Institutional', CASH_AND_CARRY: 'Cash & Carry', RETAIL: 'Retail', LULU: 'Lulu (S)', MRP: 'MRP', CUSTOMER_LEVEL: 'the customer’s level' };

/** A level's name without the book's list at hand: the base levels' own, else the code in words ("HOTEL_CHAIN" → "Hotel chain"). */
export const levelWords = (code: string): string => KNOWN[code] ?? code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ');

/** The level New order starts at: the customer's own, else Cash & Carry (owner, 26 Dec 2026), and Lulu's own for an order on the Lulu channel. */
export const orderLevelOf = (c: Pick<Customer, 'priceLevelCode'>, channel: Channel): PriceLevel => c.priceLevelCode ?? (channel === 'LULU' ? CHANNEL_LEVEL.LULU : 'CASH_AND_CARRY');

interface Level {
  id: string;
  code: string;
  fallback: { id: string } | null;
}
/** A level and its fallbacks, in the order they are priced from. */
export function levelChain(levels: readonly Level[], code: string): string[] {
  const byId = new Map(levels.map((l) => [l.id, l]));
  const chain: string[] = [];
  for (let l = levels.find((x) => x.code === code); l && !chain.includes(l.code); l = l.fallback ? byId.get(l.fallback.id) : undefined) chain.push(l.code);
  return chain.length ? chain : [code];
}
