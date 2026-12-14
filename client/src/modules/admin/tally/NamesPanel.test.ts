// 14 Dec 2026 (live test on staging): under Names → Name fixes a customer showed as its id (01a19467-... → CASH SALES), not as
// "Cash Sales - Walk-in Counter". The page asks the app's name of the customers and items on it by id (hooks/useNames.ts) and
// shows it above the id; a supplier, a bank or a ledger keeps what it showed.
import { describe, expect, it } from 'vitest';
import { fixSubjectName, idsOfKind } from './NamesPanel';

const fix = (subjectKind: string, subjectId: string) => ({ subjectKind, subjectId });
const customers = new Map([['01a19467-e800-7094-89ea-a08cc9b9f662', { name: 'Cash Sales - Walk-in Counter' }]]);
const items = new Map([['01a19467-0000-7094-89ea-a08cc9b9f001', { name: 'Basmati Rice 25 kg' }]]);

describe('name fixes name what they rename', () => {
  it('asks only for the ids of the kind, from this page', () => {
    const rows = [fix('CUSTOMER', 'c1'), fix('ITEM', 'i1'), fix('CUSTOMER', 'c2'), fix('BANK', 'UPI')];
    expect(idsOfKind(rows, 'CUSTOMER')).toEqual(['c1', 'c2']);
    expect(idsOfKind(rows, 'ITEM')).toEqual(['i1']);
    expect(idsOfKind([], 'CUSTOMER')).toEqual([]);
  });

  it('shows a customer’s and an item’s name once read; nothing for other kinds or before the read answers', () => {
    expect(fixSubjectName(fix('CUSTOMER', '01a19467-e800-7094-89ea-a08cc9b9f662'), customers, items)).toBe('Cash Sales - Walk-in Counter');
    expect(fixSubjectName(fix('ITEM', '01a19467-0000-7094-89ea-a08cc9b9f001'), customers, items)).toBe('Basmati Rice 25 kg');
    expect(fixSubjectName(fix('CUSTOMER', 'not-read-yet'), customers, items)).toBeNull();
    // The same id under another kind is not that customer
    expect(fixSubjectName(fix('SUPPLIER', '01a19467-e800-7094-89ea-a08cc9b9f662'), customers, items)).toBeNull();
    expect(fixSubjectName(fix('BANK', 'UPI'), customers, items)).toBeNull();
  });
});
