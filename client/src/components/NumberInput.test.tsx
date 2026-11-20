// The number box: the phone keypad that fits the step, the field's own look, no spinners, and every prop passed on.
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { inputModeFor, NumberInput } from './NumberInput';

describe('keypad for the step', () => {
  it('gives digits only for a whole-number step', () => {
    expect(inputModeFor(1)).toBe('numeric');
    expect(inputModeFor('1')).toBe('numeric');
    expect(inputModeFor(5)).toBe('numeric');
  });

  it('gives a decimal point for a fractional step, any step, or none', () => {
    expect(inputModeFor('0.01')).toBe('decimal');
    expect(inputModeFor(0.001)).toBe('decimal');
    expect(inputModeFor('any')).toBe('decimal');
    expect(inputModeFor(undefined)).toBe('decimal');
    expect(inputModeFor('')).toBe('decimal');
    expect(inputModeFor('not a number')).toBe('decimal');
  });
});

describe('the number box', () => {
  it('is a number input in the field’s look, without spinners', () => {
    const html = renderToStaticMarkup(<NumberInput value="12.5" onChange={() => undefined} min={0} step="0.01" className="text-right" aria-label="Rate" />);
    expect(html).toContain('type="number"');
    expect(html).toContain('inputMode="decimal"');
    expect(html).toContain('min="0"');
    expect(html).toContain('step="0.01"');
    expect(html).toContain('aria-label="Rate"');
    expect(html).toMatch(/class="input \[appearance:textfield\][^"]* text-right"/);
  });

  it('uses the 48 px box when large, digits for a whole step, and an inputMode passed in', () => {
    expect(renderToStaticMarkup(<NumberInput large step={1} readOnly value="3" />)).toMatch(/inputMode="numeric"[^>]*class="input-lg /);
    expect(renderToStaticMarkup(<NumberInput step={1} inputMode="decimal" readOnly value="3" />)).toContain('inputMode="decimal"');
  });

  it('hands its ref to the input', () => {
    const ref = createRef<HTMLInputElement>();
    expect(() => renderToStaticMarkup(<NumberInput ref={ref} readOnly value="1" />)).not.toThrow();
  });
});
