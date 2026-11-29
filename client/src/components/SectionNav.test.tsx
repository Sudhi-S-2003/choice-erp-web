// The shared section links of an area (components/SectionNav.tsx): which one is the page, and the phone picker.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { activeSection, SectionNav } from './SectionNav';

const SETTINGS = [
  { to: '/admin/settings', label: 'Credit & compliance' },
  { to: '/admin/settings/company', label: 'Company master' },
  { to: '/admin/settings/tally', label: 'Tally sync' },
  { to: '/admin/settings/external-apps', label: 'External apps' },
];

describe('activeSection', () => {
  it('marks the longest match only, never its parent as well', () => {
    expect(activeSection('/admin/settings/tally', SETTINGS)).toBe('/admin/settings/tally');
    expect(activeSection('/admin/settings', SETTINGS)).toBe('/admin/settings');
    expect(activeSection('/admin/settings/', SETTINGS)).toBe('/admin/settings');
  });
  it('marks the section of a detail page, segment by segment', () => {
    const email = [{ to: '/admin/email/templates' }, { to: '/admin/email/layouts' }];
    expect(activeSection('/admin/email/templates/order.confirmed', email)).toBe('/admin/email/templates');
    expect(activeSection('/admin/email/templatesx', email)).toBeNull();
    expect(activeSection('/billing', email)).toBeNull();
  });
});

const render = (path: string, sections = SETTINGS) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <SectionNav label="Rules & settings" sections={sections} />
    </MemoryRouter>,
  );

describe('SectionNav', () => {
  it('marks one link as the page and offers a picker for a long list', () => {
    const html = render('/admin/settings/tally');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('<select');
    expect(html).toMatch(/<option value="\/admin\/settings\/tally" selected="">Tally sync<\/option>/);
    expect(html).toContain('max-sm:hidden');
  });
  it('keeps three or fewer sections as links on a phone too', () => {
    const html = render('/admin/settings', SETTINGS.slice(0, 3));
    expect(html).not.toContain('<select');
    expect(html).not.toContain('max-sm:hidden');
  });
  it('draws nothing for a single section', () => {
    expect(render('/admin/settings', SETTINGS.slice(0, 1))).toBe('');
  });
});

describe('activeSection with parts of one page in the query', () => {
  const parts = [{ to: '/admin/settings/tally' }, { to: '/admin/settings/tally?part=jobs' }, { to: '/admin/settings/tally?part=gaps' }];
  it('marks the part named in the query', () => {
    expect(activeSection('/admin/settings/tally', parts, '?part=jobs&q=x')).toBe('/admin/settings/tally?part=jobs');
  });
  it('marks the first part (no query) when none is named or the name is unknown', () => {
    expect(activeSection('/admin/settings/tally', parts, '')).toBe('/admin/settings/tally');
    expect(activeSection('/admin/settings/tally', parts, '?part=nope')).toBe('/admin/settings/tally');
  });
});

describe('activeSection when parts share query keys (customer prices)', () => {
  const parts = [{ to: '/admin/settings/prices?tab=CUSTOMER&customer=c1' }, { to: '/admin/settings/prices?tab=CUSTOMER&customer=c1&part=rules' }];
  it('marks the fuller match, and the shorter one only when nothing fuller matches', () => {
    expect(activeSection('/admin/settings/prices', parts, '?tab=CUSTOMER&customer=c1&part=rules')).toBe(parts[1].to);
    expect(activeSection('/admin/settings/prices', parts, '?tab=CUSTOMER&customer=c1')).toBe(parts[0].to);
  });
});
