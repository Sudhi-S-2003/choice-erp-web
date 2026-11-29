// The one form field (27 Nov 2026, in place of five copies): a plain field sits inside its <label>; a list (Select,
// SearchSelect) or a date (DateField) is named by a <label htmlFor> beside it instead, so a click in its open list or
// calendar never reaches the field again; a checkbox with its own words gets the label as a caption. The note under it is
// the problem when there is one, else the hint (both with `keepHint`), and a native control is pointed at it.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field } from './Field';

describe('Field', () => {
  it('wraps a plain field in its label and points it at the hint', () => {
    const html = renderToStaticMarkup(
      <Field label="Full name" hint="As on their ID">
        <input className="input" />
      </Field>,
    );
    expect(html).toMatch(/^<label class="block"><span class="label">Full name<\/span><input class="input" aria-describedby="([^"]+)-hint"\/><span id="\1-hint" class="mt-1 block text-xs text-slate-500">As on their ID<\/span><\/label>$/);
    expect(html).not.toContain('aria-invalid');
  });

  it('leaves a field with no note as it is', () => {
    expect(
      renderToStaticMarkup(
        <Field label="Model">
          <input />
        </Field>,
      ),
    ).toBe('<label class="block"><span class="label">Model</span><input/></label>');
  });

  it('names a list by a label beside it, not round it', () => {
    const html = renderToStaticMarkup(
      <Field label="Main role" hint="The role they act as when they sign in." htmlFor="main-role">
        <button type="button" id="main-role" />
      </Field>,
    );
    expect(html.startsWith('<div class="block"><label for="main-role" class="label">Main role</label>')).toBe(true);
    // The field is beside the label, never inside it: the label closes before the field starts; a component is left as it is
    expect(html).toContain('Main role</label><button type="button" id="main-role"></button>');
    expect(html).toContain('<span id="main-role-hint" class="mt-1 block text-xs text-slate-500">The role they act as when they sign in.</span>');
  });

  it('shows the problem in place of the hint, and marks a native field invalid', () => {
    const html = renderToStaticMarkup(
      <Field label="Phone" hint="A hint" problem="Enter 10 digits." htmlFor="phone">
        <input id="phone" aria-describedby="phone-format" />
      </Field>,
    );
    expect(html).toContain('<input id="phone" aria-describedby="phone-format phone-problem" aria-invalid="true"/>');
    expect(html).toContain('<span id="phone-problem" class="mt-1 block text-xs text-rose-700">Enter 10 digits.</span>');
    expect(html).not.toContain('A hint');
  });

  it('keeps the wide layout and extra classes', () => {
    const wide = renderToStaticMarkup(
      <Field label="Note" wide>
        <input />
      </Field>,
    );
    expect(wide).toContain('<label class="block sm:col-span-2">');
    const beside = renderToStaticMarkup(
      <Field label="Valid until" wide htmlFor="until">
        <span id="until" />
      </Field>,
    );
    expect(beside.startsWith('<div class="block sm:col-span-2">')).toBe(true);
    const extra = renderToStaticMarkup(
      <Field label="Name" htmlFor="n" className="min-w-0 lg:col-span-3">
        <input id="n" />
      </Field>,
    );
    expect(extra.startsWith('<div class="block min-w-0 lg:col-span-3">')).toBe(true);
  });

  it('with keepHint shows the hint, then each problem on its own line', () => {
    const html = renderToStaticMarkup(
      <Field label="Example" hint="As the caller sends it" problem={['Required.', 'Too long.']} keepHint htmlFor="ex">
        <textarea id="ex" />
      </Field>,
    );
    expect(html).toContain('<textarea id="ex" aria-describedby="ex-problem ex-problem-1 ex-hint" aria-invalid="true"></textarea>');
    expect(html.indexOf('As the caller sends it')).toBeLessThan(html.indexOf('Required.'));
    expect(html.indexOf('Required.')).toBeLessThan(html.indexOf('Too long.'));
  });

  it('gives a control with its own label a caption, not a second label', () => {
    const html = renderToStaticMarkup(
      <Field label="Required" ownLabel>
        <label>
          <input type="checkbox" /> Always sent
        </label>
      </Field>,
    );
    expect(html).toBe('<div class="block"><span class="label">Required</span><label><input type="checkbox"/> Always sent</label></div>');
  });
});
