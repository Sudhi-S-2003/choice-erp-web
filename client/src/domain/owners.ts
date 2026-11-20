// A2: collection owners. Each company's Tally files its debtors under sub-groups of Sundry Debtors, one per person
// who chases the dues (and one for the billing counter); customers directly under Sundry Debtors are Unassigned.
// The labels, the owner filter and the per-owner totals the customer and dashboard screens use.
import type { CollectionOwner } from '../types';

/** The Tally group a customer without an owner sits under. */
export const UNASSIGNED_GROUP = 'Sundry Debtors';
/** Filter value for customers without an owner. */
export const UNASSIGNED = 'UNASSIGNED';

export const ownerLabel = (o: Pick<CollectionOwner, 'name' | 'title'> | null | undefined) => (o ? (o.title ? `${o.name} · ${o.title}` : o.name) : 'Unassigned');

export interface OwnerTotals {
  ownerId: string | null;
  name: string;
  customers: number;
  outstanding: number;
  overdue: number;
  /** Not yet due / 0–7 / 8–15 / 16–30 / 30+ days past due. */
  buckets: number[];
}
