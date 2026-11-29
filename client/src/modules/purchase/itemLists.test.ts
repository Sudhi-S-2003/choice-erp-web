// Brands, groups & units: the four lists as tabs under the header (29 Nov 2026), each in the address as before (?list=).
import { describe, expect, it } from 'vitest';
import { activeSection } from '../../components/SectionNav';
import { itemListSections } from './ItemLists';

describe('the item lists tabs', () => {
  const PAGE = '/purchase/item-lists';
  const sections = itemListSections(PAGE);
  it('opens on brands and marks the list the address names, old links included', () => {
    expect(sections.map((s) => s.label)).toEqual(['Brands', 'Categories', 'Groups', 'Units']);
    expect(activeSection(PAGE, sections, '')).toBe(PAGE);
    expect(activeSection(PAGE, sections, '?list=brands')).toBe(PAGE);
    expect(activeSection(PAGE, sections, '?list=units&q=kg')).toBe(`${PAGE}?list=units`);
  });
});
