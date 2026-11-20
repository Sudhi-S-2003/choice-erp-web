import { describe, expect, it } from 'vitest';
import { stepQuantity } from './quantity';

describe('stepQuantity', () => {
  it('steps one unit up and down', () => {
    expect(stepQuantity('4', 1)).toBe('5');
    expect(stepQuantity('4', -1)).toBe('3');
  });

  it('starts at one from an empty or unreadable field', () => {
    expect(stepQuantity('', 1)).toBe('1');
    expect(stepQuantity('  ', 1)).toBe('1');
    expect(stepQuantity('abc', 1)).toBe('1');
  });

  it('never goes below zero', () => {
    expect(stepQuantity('0.5', -1)).toBe('0');
    expect(stepQuantity('0', -1)).toBe('0');
    expect(stepQuantity('', -1)).toBe('0');
    expect(stepQuantity('-3', 1)).toBe('1');
  });

  it('keeps a part quantity and leaves no floating-point dust', () => {
    expect(stepQuantity('2.3', 1)).toBe('3.3');
    expect(stepQuantity('1.105', 1)).toBe('2.105');
    expect(stepQuantity('0.1', 0.2)).toBe('0.3');
  });
});
