// The GST rate pickers' choices on the purchase screens (PO lines, bill lines, the item form): every rate the services
// take, in their order, each as "18%".
import { describe, expect, it } from 'vitest';
import { GST_RATES } from '../../domain/schemas';
import { GST_RATE_CHOICES } from './purchaseRules';

describe('GST_RATE_CHOICES', () => {
  it('offers every GST rate, in order, as the picker shows it', () => {
    expect(GST_RATE_CHOICES).toEqual([
      { value: '0', label: '0%' },
      { value: '3', label: '3%' },
      { value: '5', label: '5%' },
      { value: '12', label: '12%' },
      { value: '18', label: '18%' },
      { value: '28', label: '28%' },
      { value: '40', label: '40%' },
    ]);
  });

  it('gives back each rate from its value', () => {
    expect(GST_RATE_CHOICES.map((c) => Number(c.value))).toEqual([...GST_RATES]);
  });
});
