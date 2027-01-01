// The neutral `/near-expiry?stage=<STAGE>` link (release 0.1.0, A8): resolved per person by permission, never by role. The
// seeded roles are a test fixture only (src/test/seededRoles.generated.ts); the rule reads their permissions, as it would a
// custom role's.
import { describe, expect, it } from 'vitest';
import { SEEDED_ROLE_PERMISSIONS } from '../test/seededRoles.generated';
import { nearExpiryDesk, nearExpirySides, nearExpiryTarget, stageFromAddress } from './nearExpiryRoute';

const role = (code: keyof typeof SEEDED_ROLE_PERMISSIONS) => new Set<string>(SEEDED_ROLE_PERMISSIONS[code]);
const held = (...codes: string[]) => new Set<string>(codes);

describe('the near-expiry link', () => {
  it('reads only the three stages from the address', () => {
    expect(stageFromAddress('NEAR_EXPIRY')).toBe('NEAR_EXPIRY');
    expect(stageFromAddress('last_day')).toBe('LAST_DAY');
    expect(stageFromAddress('EXPIRED')).toBe('EXPIRED');
    expect(stageFromAddress('SOON')).toBeNull();
    expect(stageFromAddress(null)).toBeNull();
  });

  it('sends billing staff to billing\'s list with the stage', () => {
    expect(nearExpirySides(role('BILLING'))).toEqual({ billing: true, godown: false });
    expect(nearExpiryTarget(role('BILLING'), 'NEAR_EXPIRY')).toBe('/billing/near-expiry?stage=NEAR_EXPIRY');
    // A stage that is not billing's own audience still lands on billing's list: the desk follows the person
    expect(nearExpiryTarget(role('BILLING'), 'EXPIRED')).toBe('/billing/near-expiry?stage=EXPIRED');
  });

  it('sends godown staff to the godown\'s alerts filtered to the stage', () => {
    expect(nearExpirySides(role('INVENTORY'))).toEqual({ billing: false, godown: true });
    expect(nearExpiryTarget(role('INVENTORY'), 'LAST_DAY')).toBe('/inventory/alerts?stage=LAST_DAY');
    expect(nearExpiryTarget(role('INVENTORY'), 'NEAR_EXPIRY')).toBe('/inventory/alerts?stage=NEAR_EXPIRY');
  });

  it('a person holding both (the supervisor\'s `*`) goes by the stage: EXPIRED to the godown, else to billing', () => {
    const star = held('*');
    expect(nearExpirySides(star)).toEqual({ billing: true, godown: true });
    expect(nearExpiryDesk(star, 'EXPIRED')).toBe('godown');
    expect(nearExpiryDesk(star, 'LAST_DAY')).toBe('billing');
    expect(nearExpiryDesk(star, 'NEAR_EXPIRY')).toBe('billing');
    expect(nearExpiryDesk(star, null)).toBe('billing');
    expect(nearExpiryTarget(star, 'EXPIRED')).toBe('/inventory/alerts?stage=EXPIRED');
    // The same for a custom role that holds both desks' work, with no wildcard
    const both = held('order:create', 'customer:read', 'inventory:pick_view', 'inventory:pick_verify', 'inventory:stock_read');
    expect(nearExpiryTarget(both, 'EXPIRED')).toBe('/inventory/alerts?stage=EXPIRED');
    expect(nearExpiryTarget(both, 'NEAR_EXPIRY')).toBe('/billing/near-expiry?stage=NEAR_EXPIRY');
  });

  it('the MD, who reads stock but takes no orders, lands on the godown\'s alerts', () => {
    expect(nearExpiryTarget(role('MANAGEMENT'), 'NEAR_EXPIRY')).toBe('/inventory/alerts?stage=NEAR_EXPIRY');
  });

  it('someone with neither desk\'s list goes nowhere (the page says it is not for their desk)', () => {
    expect(nearExpiryTarget(role('DRIVER'), 'NEAR_EXPIRY')).toBeNull();
    expect(nearExpiryTarget(role('SECURITY'), 'EXPIRED')).toBeNull();
    expect(nearExpiryTarget(held(), null)).toBeNull();
    // order:create alone, without the sales desk's gate, is not a billing desk
    expect(nearExpiryTarget(held('inventory:pick_verify'), 'EXPIRED')).toBeNull();
  });

  it('keeps the godown the note is about', () => {
    expect(nearExpiryTarget(role('INVENTORY'), 'LAST_DAY', 'g-1')).toBe('/inventory/alerts?stage=LAST_DAY&godown=g-1');
    expect(nearExpiryTarget(role('BILLING'), 'LAST_DAY', 'g-1')).toBe('/billing/near-expiry?stage=LAST_DAY&godown=g-1');
  });

  it('without a known stage, the list opens with every stage', () => {
    expect(nearExpiryTarget(role('INVENTORY'), 'WHATEVER')).toBe('/inventory/alerts');
    expect(nearExpiryTarget(role('BILLING'), null)).toBe('/billing/near-expiry');
  });
});
