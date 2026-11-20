// The supervisor screens' two field wrappers (CreateStaffDialog's, used by the staff and role screens, and Vehicles', used
// by the vehicle screens): a plain field sits inside its <label>; a list (Select, SearchSelect) or a date (DateField) is
// named by a <label htmlFor> beside it instead, so a click in its open list or calendar never reaches the field again.
// Either way the message under it is the problem when there is one, else the hint.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field as StaffField } from './CreateStaffDialog';
import { Field as VehicleField } from './Vehicles';

describe('Field (staff and roles)', () => {
  it('wraps a plain field in its label', () => {
    const html = renderToStaticMarkup(
      <StaffField label="Full name" hint="As on their ID">
        <input className="input" />
      </StaffField>,
    );
    expect(html).toBe('<label class="block"><span class="label">Full name</span><input class="input"/><span class="mt-1 block text-xs text-slate-500">As on their ID</span></label>');
  });

  it('names a list by a label beside it, not round it', () => {
    const html = renderToStaticMarkup(
      <StaffField label="Main role" hint="The role they act as when they sign in." htmlFor="main-role">
        <button type="button" id="main-role" />
      </StaffField>,
    );
    expect(html).toContain('<label for="main-role" class="label">Main role</label>');
    expect(html.startsWith('<div class="block">')).toBe(true);
    // The field is beside the label, never inside it: the label closes before the field starts
    expect(html).toContain('Main role</label><button type="button" id="main-role">');
    expect(html).toContain('The role they act as when they sign in.');
  });

  it('shows the problem in place of the hint', () => {
    const html = renderToStaticMarkup(
      <StaffField label="Main role" hint="A hint" problem="Choose a role." htmlFor="r">
        <span />
      </StaffField>,
    );
    expect(html).toContain('<span class="mt-1 block text-xs text-rose-700">Choose a role.</span>');
    expect(html).not.toContain('A hint');
  });
});

describe('Field (vehicles)', () => {
  it('names a date by a label beside it and keeps the wide layout', () => {
    const html = renderToStaticMarkup(
      <VehicleField label="Valid until" problem="The last day it is valid." wide htmlFor="until">
        <span id="until" />
      </VehicleField>,
    );
    expect(html.startsWith('<div class="block sm:col-span-2">')).toBe(true);
    expect(html).toContain('<label for="until" class="label">Valid until</label>');
    expect(html).toContain('The last day it is valid.');
  });

  it('wraps a plain field in its label, wide or not', () => {
    expect(renderToStaticMarkup(<VehicleField label="Model"><input /></VehicleField>)).toBe('<label class="block"><span class="label">Model</span><input/></label>');
    expect(renderToStaticMarkup(<VehicleField label="Note" wide><input /></VehicleField>)).toContain('<label class="block sm:col-span-2">');
  });
});
