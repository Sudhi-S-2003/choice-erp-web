// The lists the item master is kept by (release 0.1.0, M6 and M7): brands, categories, product groups and units, one at a time, the
// same for both books. The open list is in the address (/purchase/item-lists?list=categories), so a refresh or Back keeps it.
// Changes need product:master_manage. Keys: Tab to the lists and the buttons, Alt+C adds, Ctrl+F searches, [ ] turn the page.
// 29 Nov 2026: the four lists are tabs under the header (SectionNav, a link each; a picker on a phone), not a switch among the
// header's buttons. A link to a list carries only `list`, so each list opens unfiltered, as before.
import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { SectionNav } from '../../components/SectionNav';
import { PageHeader } from '../../components/ui';
import { Taxa } from './Taxa';
import { Units } from './Units';

const LISTS = [
  { value: 'brands', label: 'Brands' },
  { value: 'categories', label: 'Categories' },
  { value: 'groups', label: 'Groups' },
  { value: 'units', label: 'Units' },
] as const;
type List = (typeof LISTS)[number]['value'];
const KIND = { brands: 'BRAND', categories: 'CATEGORY', groups: 'GROUP' } as const;

/** The lists as section links: brands (the first) is the page itself, the others `?list=<list>`. */
export const itemListSections = (pathname: string) => LISTS.map((l, n) => ({ to: n === 0 ? pathname : `${pathname}?list=${l.value}`, label: l.label }));

export default function ItemLists() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const list: List = LISTS.find((l) => l.value === params.get('list'))?.value ?? 'brands';
  const sections = useMemo(() => itemListSections(pathname), [pathname]);
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Purchase"
        title="Brands, groups & units"
        subtitle="What items are listed under and measured in, the same for both books. Nothing is deleted: one no longer used is deactivated, and one written twice is merged."
      />
      <SectionNav label="Item lists" sections={sections} className="" />
      {list === 'units' ? <Units /> : <Taxa key={list} kind={KIND[list]} />}
    </div>
  );
}
