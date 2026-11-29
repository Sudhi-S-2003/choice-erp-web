// A godown's bins and temperature zones (release 0.1.0, M2; inventory-godown-service modules/catalog).
import { z } from 'zod';

export const ZONES = ['DRY', 'CHILLED', 'FROZEN'] as const;
export type Zone = (typeof ZONES)[number];
export const ZONE_LABEL: Record<Zone, string> = { DRY: 'Dry', CHILLED: 'Chilled', FROZEN: 'Frozen' };
export const isZone = (v: string): v is Zone => (ZONES as readonly string[]).includes(v);

export interface BinRow {
  id: string;
  code: string;
  zone: Zone;
  label: string | null;
  /** Batches in it that hold stock: it cannot be deactivated meanwhile. */
  stockedBatches: number;
  active: boolean;
  deactivatedAt: string | null;
  deactivatedByName: string | null;
  deactivateReason: string | null;
}

/** The service keeps a code in upper case with single spaces. */
export const tidyBinCode = (v: string) => v.trim().replace(/\s+/g, ' ').toUpperCase();
export const binCodeSchema = z
  .string()
  .transform(tidyBinCode)
  .refine((v) => /^[A-Z0-9][A-Z0-9 ._/-]{0,29}$/.test(v), 'Code: 1 to 30 letters, digits, spaces, dots, dashes, underscores or slashes, starting with a letter or a digit');
