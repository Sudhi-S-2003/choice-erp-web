// The registration's written form must match the service's (logistics normaliseRegNumber, test/exercise.ts): the form
// shows "Saved as ..." from this, and a mismatch would promise one number and store another.
import { describe, expect, it } from 'vitest';
import { regNumberOf } from './vehicles';

describe('regNumberOf', () => {
  it('writes a registration the way the service stores it', () => {
    expect(regNumberOf('kl 01 ab 1234')).toBe('KL-01-AB-1234');
    expect(regNumberOf('KL-1-A-23')).toBe('KL-01-A-0023');
    expect(regNumberOf('kl07 1234')).toBe('KL-07-1234');
    expect(regNumberOf('22 bh 1234 ab')).toBe('22-BH-1234-AB');
  });

  it('leaves the seeded registrations as they are', () => {
    for (const seeded of ['KL-01-BR-7567', 'KL-01-CD-2231', 'KL-22-AF-9087', 'KL-01-AZ-4410']) expect(regNumberOf(seeded)).toBe(seeded);
  });

  it('refuses what is not a registration', () => {
    for (const bad of ['', 'TRUCK', 'K1-01-AB-1234', 'KL-01-ABCD-1234', 'KL-001-AB-1234', 'KL-01-AB-12345']) expect(regNumberOf(bad)).toBeNull();
  });
});
