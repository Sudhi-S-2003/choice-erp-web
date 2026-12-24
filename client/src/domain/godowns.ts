// A1: Company master → Godowns. Each company's book has its own godowns (CTL: Main + World Market; FS: Main).
// The Tally posting labels and the godown form's schema.
import { z } from 'zod';
import type { Godown } from '../types';
import { ZONES } from './bins';

export const TALLY_POSTING_LABEL: Record<NonNullable<Godown['tallyPosting']>, string> = {
  MAIN_LOCATION: 'Main Location (the plain stock item)',
  WM_ITEMS: 'WM- stock items (World Market workaround)',
};

export const godownSchema = z.object({
  name: z.string().trim().min(2, 'Name the godown').max(40, 'At most 40 characters'),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(GDN-)?[A-Z0-9]{2,8}$/, 'Code is 2–8 letters or digits, with GDN- before them or not, e.g. WM or GDN-WM'),
  address: z.string().trim().min(4, 'Enter the address printed on e-Way Bills and challans'),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode is 6 digits'),
  city: z.string().trim().max(50, 'At most 50 characters').refine((c) => c === '' || c.length >= 3, 'At least 3 characters, or leave it empty'),
  tallyPosting: z.enum(['MAIN_LOCATION', 'WM_ITEMS']),
  zones: z.array(z.enum(ZONES)).min(1, 'Tick at least one zone'),
});
