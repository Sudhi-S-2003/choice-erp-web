// The price lists page's parts, as data: its tabs (../PriceLists.tsx, on the Purchase desk and under Rules & settings) and the
// screen search's sub-pages of Price lists (layouts/deskNav.tsx) read this one list. The first part is the page itself, the
// others ?tab=<part>.
export type PriceTab = 'LISTS' | 'CUSTOMER' | 'LEVELS' | 'UPDATES';

export interface PriceTabDef {
  value: PriceTab;
  label: string;
  /** Offered only to whoever may choose a customer and view customer prices (DESK_ACCESS.customerRead and customerPricesView). */
  customers?: boolean;
  /** Other words people type in the screen search. */
  keywords?: string;
}

export const PRICE_TABS: readonly PriceTabDef[] = [
  { value: 'LISTS', label: 'Level price lists' },
  { value: 'CUSTOMER', label: 'Customer prices', customers: true, keywords: 'special rates rules' },
  { value: 'LEVELS', label: 'Price levels', keywords: 'tiers' },
  { value: 'UPDATES', label: 'Updates at work', keywords: 'refresh jobs' },
];

export const PRICE_TAB_VALUES: readonly PriceTab[] = PRICE_TABS.map((t) => t.value);

/** A part's address on a page: the page itself for the first part, else ?tab=<part>. */
export const priceTabTo = (base: string, tab: PriceTab) => (tab === 'LISTS' ? base : `${base}?tab=${tab}`);
