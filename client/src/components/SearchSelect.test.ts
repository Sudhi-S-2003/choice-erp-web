// The searchable dropdown's matching: every word typed must appear in the option's label or hint, in any order and case,
// so "op sup" finds "Operations Supervisor" and a code typed in the hint finds its row.
import { describe, expect, it } from 'vitest';
import { filterOptions, SEARCH_FROM, type SelectOption } from './SearchSelect';

const ROLES: SelectOption[] = [
  { value: '', label: 'Any role' },
  { value: 'BILLING', label: 'Billing Counter Operator', hint: 'BILLING' },
  { value: 'ADMIN', label: 'Operations Supervisor', hint: 'ADMIN' },
  { value: 'MANAGEMENT', label: 'Managing Director (MD)', hint: 'MANAGEMENT' },
  { value: 'INVENTORY', label: 'Godown & Warehouse Operator', hint: 'INVENTORY' },
];

const labels = (o: readonly SelectOption[]) => o.map((x) => x.label);

describe('searchable dropdown matching', () => {
  it('keeps every option for empty or blank text', () => {
    expect(filterOptions(ROLES, '')).toBe(ROLES);
    expect(filterOptions(ROLES, '   ')).toBe(ROLES);
  });

  it('matches every word, in any order and case', () => {
    expect(labels(filterOptions(ROLES, 'sup op'))).toEqual(['Operations Supervisor']);
    expect(labels(filterOptions(ROLES, 'OPERATOR'))).toEqual(['Billing Counter Operator', 'Godown & Warehouse Operator']);
  });

  it('searches the hint too (a role code)', () => {
    expect(labels(filterOptions(ROLES, 'management'))).toEqual(['Managing Director (MD)']);
  });

  it('finds nothing when a word matches nothing', () => {
    expect(filterOptions(ROLES, 'billing driver')).toEqual([]);
  });

  it('shows a search box only for lists longer than a screenful of choices', () => {
    expect(SEARCH_FROM).toBe(8);
  });
});
