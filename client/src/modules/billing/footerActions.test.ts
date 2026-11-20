import { describe, expect, it } from 'vitest';
import { splitPhoneActions, type RankedAction } from './footerActions';

// The order dialog's actions with their ranks (OrderDetail.tsx)
const collect: RankedAction = { key: 'collect', rank: 1 };
const edit: RankedAction = { key: 'edit', rank: 2 };
const invoice: RankedAction = { key: 'invoice', rank: 3 };
const recheck: RankedAction = { key: 'recheck', rank: 4 };
const creditNote: RankedAction = { key: 'creditNote', rank: 5 };
const revoke: RankedAction = { key: 'revoke', rank: 6, danger: true };
const cancel: RankedAction = { key: 'cancel', rank: 7, danger: true };

const keys = (a: RankedAction[]) => a.map((x) => x.key);

describe('splitPhoneActions', () => {
  it('keeps one or two actions as buttons, with no More', () => {
    expect(splitPhoneActions([invoice])).toEqual({ buttons: new Set(['invoice']), more: [] });
    const two = splitPhoneActions([cancel, edit]);
    expect([...two.buttons].sort()).toEqual(['cancel', 'edit']);
    expect(two.more).toEqual([]);
  });

  it('keeps the two most important as buttons and puts the rest under More', () => {
    // A verified counter order: cancel, recheck, edit, collect (the footer's own order)
    const r = splitPhoneActions([cancel, recheck, edit, collect]);
    expect([...r.buttons].sort()).toEqual(['collect', 'edit']);
    expect(keys(r.more)).toEqual(['recheck', 'cancel']);
  });

  it('never keeps a cancel or a revoke as a phone button while there are more than two actions', () => {
    const r = splitPhoneActions([cancel, revoke, recheck]);
    expect([...r.buttons]).toEqual(['recheck']);
    expect(keys(r.more)).toEqual(['revoke', 'cancel']);
  });

  it('lists More most important first, the dangerous ones last', () => {
    const r = splitPhoneActions([cancel, revoke, recheck, edit, collect, creditNote, invoice]);
    expect([...r.buttons].sort()).toEqual(['collect', 'edit']);
    expect(keys(r.more)).toEqual(['invoice', 'recheck', 'creditNote', 'revoke', 'cancel']);
  });

  it('takes another number of buttons to keep', () => {
    const r = splitPhoneActions([invoice, recheck, creditNote], 1);
    expect([...r.buttons]).toEqual(['invoice']);
    expect(keys(r.more)).toEqual(['recheck', 'creditNote']);
  });

  it('has nothing to split with no actions', () => {
    expect(splitPhoneActions([])).toEqual({ buttons: new Set(), more: [] });
  });
});
