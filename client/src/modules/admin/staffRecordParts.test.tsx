// The staff record's screen parts (0.2.0 part 8): the phone line's four cases as drawn (on the server, no DOM), a leaving's
// blockers and its to-move list in words, a refusal put on its field, and the managed lists' name rules. Invented people.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors';
import type { ContactVia } from '../../api/staff';
import { blockerText, toMoveLines } from './EmploymentDialogs';
import { PhoneLine } from './StaffRecordParts';
import { cleanEntryName, takenEntry } from './StaffListsPage';
import { fieldProblem, formProblem } from './words';

// Rendered on the server: React's note that layout effects do nothing there is expected
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const colleague = (over: Partial<ContactVia> = {}): ContactVia => ({
  id: 'usr-two',
  name: 'Colleague Two',
  designation: 'Store keeper',
  companies: [],
  phone: '9000000002',
  employment: 'WORKING',
  isActive: true,
  ...over,
});
const line = (phone: string | null, contactVia: ContactVia | null, choose = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PhoneLine account={{ phone, contactVia }} onChooseContact={choose ? () => undefined : undefined} />
    </MemoryRouter>,
  );

describe('PhoneLine', () => {
  it('calls their own phone, or labels a colleague’s as not theirs', () => {
    expect(line('9000000001', null)).toContain('href="tel:+919000000001"');
    const via = line(null, colleague());
    expect(via).toContain('Contact via');
    expect(via).toContain('href="/admin/staff/usr-two"');
    expect(via).toContain('href="tel:+919000000002"');
    expect(via).toContain('Not their own phone');
  });
  it('warns when the colleague left or has no phone, offering another contact to whoever may edit; else "No phone"', () => {
    const left = line(null, colleague({ employment: 'LEFT' }), true);
    expect(left).toContain('(left)');
    expect(left).toContain('Choose another contact');
    expect(left).not.toContain('tel:');
    expect(line(null, colleague({ phone: null }))).toContain('(no phone)');
    expect(line(null, colleague({ phone: null }))).not.toContain('Choose another contact');
    expect(line(null, null)).toContain('No phone');
  });
});

describe('a leaving in words', () => {
  it('says what refuses it', () => {
    expect(blockerText({ kind: 'TRIP_ON_ROAD', companyId: 'CTL', tripId: 't1', tripNumber: 'TRP-0001' })).toBe('Drives trip TRP-0001 (CTL), on the road now.');
    expect(blockerText({ kind: 'CASH_HELD', companyId: 'FS', tripId: null, tripNumber: null, context: 'Trip collection' })).toBe('Holds cash not handed over: Trip collection (FS).');
  });
  it('lists what to move: trips, picks and waiting handovers', () => {
    const lines = toMoveLines({
      trips: [{ tripId: 't1', companyId: 'CTL', tripNumber: 'TRP-0002', status: 'PLANNED', as: ['DRIVER', 'COLLECTOR'] }],
      picks: [{ orderId: 'o1', orderNo: 'ORD-0001', status: 'PICKING' }],
      handovers: [{ id: 'h1', companyId: 'CTL', kind: 'PICK', docNo: 'ORD-0003', direction: 'FROM', otherPerson: 'Colleague Two' }],
      cut: false,
    });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Trip TRP-0002 \(CTL\), .*as driver and collector$/);
    expect(lines[1]).toMatch(/^Pick on order ORD-0001/);
    expect(lines[2]).toBe('Pick ORD-0003 (CTL): waiting for Colleague Two to accept');
  });
});

describe('refusals on their field', () => {
  it('puts a phone refusal on the phone, and leaves the box for the rest', () => {
    const taken = new ApiError({ status: 409, code: 'PHONE_TAKEN', message: 'taken' });
    const other = new ApiError({ status: 409, code: 'LEAVING_BLOCKED', message: 'blocked' });
    expect(fieldProblem(taken, 'phone')).toBeTruthy();
    expect(fieldProblem(taken, 'email')).toBeUndefined();
    expect(formProblem(taken)).toBeNull();
    expect(formProblem(other)).toBe(other);
  });
});

describe('the managed lists', () => {
  it('tidies a name and reads which entry already holds it', () => {
    expect(cleanEntryName('  Senior   driver ')).toBe('Senior driver');
    const taken = new ApiError({ status: 409, code: 'DESIGNATION_TAKEN', message: '', details: { id: 'des-9', active: false } });
    expect(takenEntry(taken)).toEqual({ id: 'des-9', active: false });
    expect(takenEntry(new ApiError({ status: 409, code: 'DESIGNATION_IN_USE', message: '', details: { id: 'des-9', active: true } }))).toBeNull();
    expect(takenEntry(new Error('no'))).toBeNull();
  });
});
