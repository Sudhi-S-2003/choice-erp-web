// The billing screens' sub-pages as SectionNav tabs in the address (29 Nov 2026): the register's four sections and the office
// cash lists. Each address, the old ones included, marks the section the screen shows.
import { describe, expect, it } from 'vitest';
import { activeSection } from '../../components/SectionNav';
import { officeCashPart, officeCashSections } from './OfficeCash';
import { statutorySections } from './StatutoryRegister';

const STAT = '/billing/statutory';

describe('the statutory register tabs', () => {
  const all = statutorySections(STAT, ['einvoices', 'eway', 'queue'], true, true);
  const marked = (search: string) => all.find((s) => s.to === activeSection(STAT, all, search))?.label;

  it('has one tab per register and per retry queue, the first being the page itself', () => {
    expect(all.map((s) => s.label)).toEqual(['e-Invoices', 'e-Way Bills', 'e-Invoices to register', 'e-Way Bills to generate']);
    expect(all[0].to).toBe(STAT);
    expect(all[3].to).toBe(`${STAT}?tab=queue&queue=eway`);
  });

  it('marks the section of each address, old links and other filters included', () => {
    expect(marked('')).toBe('e-Invoices');
    expect(marked('?tab=einvoices&channel=RETAIL')).toBe('e-Invoices');
    expect(marked('?tab=eway&status=ACTIVE')).toBe('e-Way Bills');
    expect(marked('?tab=queue&queue=einvoice')).toBe('e-Invoices to register');
    expect(marked('?tab=queue&queue=eway&q=KA01')).toBe('e-Way Bills to generate');
  });

  it('offers only what the person may read', () => {
    expect(statutorySections(STAT, ['eway', 'queue'], false, true).map((s) => [s.to, s.label])).toEqual([
      [STAT, 'e-Way Bills'],
      [`${STAT}?tab=queue&queue=eway`, 'e-Way Bills to generate'],
    ]);
    expect(statutorySections(STAT, ['queue'], true, false)).toEqual([expect.objectContaining({ to: STAT, label: 'e-Invoices to register' })]);
  });
});

describe('the office cash lists', () => {
  const PAGE = '/billing/office-cash';
  const sections = officeCashSections(PAGE);
  it('opens on the cash book and keeps the list in ?part=', () => {
    expect(sections.map((s) => s.to)).toEqual([PAGE, `${PAGE}?part=petty`, `${PAGE}?part=md`, `${PAGE}?part=contra`]);
    expect(officeCashPart(null)).toBe('BOOK');
    expect(officeCashPart('petty')).toBe('PETTY');
    expect(officeCashPart('contra')).toBe('CONTRA');
    expect(officeCashPart('whatever')).toBe('BOOK');
    expect(activeSection(PAGE, sections, '?part=md&from=2026-11-01')).toBe(`${PAGE}?part=md`);
    expect(activeSection(PAGE, sections, '?from=2026-11-01')).toBe(PAGE);
  });
});
