// The seller block at the top of every sheet on screen (invoice, receipt, credit note, challan, purchase order).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Company } from '../../types';
import { CompanyHeader } from './shared';

const profile: Company = {
  id: 'CTL',
  code: 'CTL',
  name: 'Choice Trade Links',
  gstin: '32AACCC9988L1Z1',
  pan: 'AACCC9988L',
  stateCode: '32',
  address: 'Chackai Yard',
  city: 'Thiruvananthapuram',
  phone: '0471 2700000',
  email: 'accounts@choice.example',
  fssai: '11318007000123',
  bankName: 'HDFC Bank',
  bankBranch: 'Chackai',
  bankAccount: '50200012345678',
  bankIfsc: 'HDFC0000043',
};
const nameOnly: Company = { ...profile, gstin: '', pan: '', stateCode: '', address: '', city: '', phone: '', email: '', fssai: '', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' };

const header = (company: Company) => renderToStaticMarkup(<CompanyHeader company={company} title="CREDIT NOTE" number="CN-00012/26-27" date="18 Nov 2026" />);

describe('CompanyHeader', () => {
  it('prints the whole seller block, and no PDF note, once the profile is known', () => {
    const html = header(profile);
    expect(html).toContain('Chackai Yard, Thiruvananthapuram');
    expect(html).toContain('32AACCC9988L1Z1');
    expect(html).toContain('FSSAI 11318007000123');
    expect(html).toContain('0471 2700000 · accounts@choice.example');
    expect(html).not.toContain('see the PDF copy');
  });

  it('with the book’s name alone, says the PDF has the rest, so a paper copy never passes for the full document', () => {
    const html = header(nameOnly);
    expect(html).toContain('Choice Trade Links');
    expect(html).toContain('Address, GSTIN and FSSAI: see the PDF copy.');
  });
});
