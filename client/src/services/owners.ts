// A2: collection owners. Each company's Tally files its debtors under sub-groups of Sundry Debtors, one per person
// who chases the dues (and one for the billing counter); customers directly under Sundry Debtors are Unassigned.
// The owner list is that company's sub-groups (display names tidied, the Tally group kept as the sync target).
// An owner may be linked to a person in Staff & roles, who then gets "My customers". The supervisor assigns
// owners — one customer, or many at once with a reason — and every change is audited. Changing an owner is a
// Tally group change for A5: the customer keeps the group Tally has (`tallyGroup`) and records where it must move
// (`tallyGroupPending`); nothing is synced now.
import { z } from 'zod';
import { round2 } from '../lib/calc';
import type { CollectionOwner, Customer, Database } from '../types';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requireAdmin } from './company';
import { getDb, transact } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit, findCustomer } from './orders';
import { parse } from './schemas';
import { receivables, type ReceivableRow } from './collections';

/** The Tally group a customer without an owner sits under. */
export const UNASSIGNED_GROUP = 'Sundry Debtors';
/** Filter value for customers without an owner. */
export const UNASSIGNED = 'UNASSIGNED';

export const ownerLabel = (o: Pick<CollectionOwner, 'name' | 'title'> | null | undefined) => (o ? (o.title ? `${o.name} · ${o.title}` : o.name) : 'Unassigned');

export const ownerOf = (db: Readonly<Database>, c: Pick<Customer, 'ownerId'>): CollectionOwner | null => (c.ownerId ? (db.owners ?? []).find((o) => o.id === c.ownerId) ?? null : null);

/** Owners a person is linked to (their "My customers"). */
export const ownersOfUser = (db: Readonly<Database>, userId: string) => (db.owners ?? []).filter((o) => o.staffUserId === userId);

/** True when a receivable row belongs to the owner filter (an owner id, UNASSIGNED, or '' = all). */
export const matchesOwner = (c: Pick<Customer, 'ownerId' | 'sisterCompany'>, filter: string) =>
  !filter || (filter === UNASSIGNED ? !c.ownerId && !c.sisterCompany : c.ownerId === filter);

export interface OwnerTotals {
  ownerId: string | null;
  name: string;
  customers: number;
  outstanding: number;
  overdue: number;
  /** Not yet due / 0–7 / 8–15 / 16–30 / 30+ days past due. */
  buckets: number[];
}

/** Receivables and overdue per owner (Unassigned last), from the receivables rows. */
export function totalsByOwner(db: Readonly<Database>, rows: ReceivableRow[]): OwnerTotals[] {
  const out = new Map<string | null, OwnerTotals>();
  const slot = (id: string | null) => {
    let t = out.get(id);
    if (!t) {
      const o = id ? (db.owners ?? []).find((x) => x.id === id) : null;
      t = { ownerId: id, name: ownerLabel(o), customers: 0, outstanding: 0, overdue: 0, buckets: [0, 0, 0, 0, 0] };
      out.set(id, t);
    }
    return t;
  };
  for (const o of db.owners ?? []) slot(o.id);
  for (const r of rows) {
    if (r.customer.sisterCompany) continue;
    const t = slot(r.customer.ownerId ?? null);
    if (r.customer.currentOutstanding !== 0 || r.openBills) t.customers++;
    t.outstanding = round2(t.outstanding + r.customer.currentOutstanding);
    t.overdue = round2(t.overdue + r.overdueAmount);
    r.buckets.forEach((b, i) => (t.buckets[i] = round2(t.buckets[i] + b.amount)));
  }
  const all = [...out.values()];
  return [...all.filter((t) => t.ownerId), ...all.filter((t) => !t.ownerId)];
}

/** GET /api/owners — the company's owners with their linked person and what their customers owe. */
export function listOwners() {
  const db = getDb();
  const totals = totalsByOwner(db, receivables(db as Database));
  return {
    owners: (db.owners ?? []).map((o) => ({
      ...o,
      staff: o.staffUserId ? db.users.find((u) => u.id === o.staffUserId) ?? null : null,
      customerCount: db.customers.filter((c) => c.ownerId === o.id).length,
      totals: totals.find((t) => t.ownerId === o.id)!,
    })),
    unassigned: { customerCount: db.customers.filter((c) => !c.ownerId && !c.sisterCompany).length, totals: totals.find((t) => !t.ownerId) ?? null },
  };
}

const staffSchema = z.object({ staffUserId: z.string().min(1).nullable() });

/** PUT /api/owners/:id/staff — links an owner to a person in Staff & roles (or unlinks). */
export function setOwnerStaff(ownerId: string, input: unknown, actorId: string) {
  const { staffUserId } = parse(staffSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.ownerStaffLink, 'collection owners');
    const owner = (db.owners ?? []).find((o) => o.id === ownerId);
    if (!owner) throw notFound(`Owner ${ownerId}`);
    if (owner.staffUserId === staffUserId) return owner;
    const user = staffUserId ? db.users.find((u) => u.id === staffUserId) : null;
    if (staffUserId && !user) throw notFound(`Staff member ${staffUserId}`);
    const other = staffUserId ? db.owners.find((o) => o.id !== ownerId && o.staffUserId === staffUserId) : null;
    if (other) throw conflict('STAFF_LINKED', `${user!.fullName} is already linked to ${other.name}.`);
    const before = owner.staffUserId ? db.users.find((u) => u.id === owner.staffUserId)?.fullName ?? owner.staffUserId : null;
    owner.staffUserId = staffUserId;
    audit(db, actorId, null, 'OWNER_STAFF_LINKED', user ? `Collection owner ${owner.name} linked to ${user.fullName}${before ? ` (was ${before})` : ''}` : `Collection owner ${owner.name} unlinked from ${before}`);
    return owner;
  });
}

const assignSchema = z.object({
  customerIds: z.array(z.string()).min(1, 'Select at least one customer'),
  /** null = Unassigned. */
  ownerId: z.string().nullable(),
  reason: z.string().trim().min(3, 'Give a reason for the change'),
});

/**
 * PUT /api/customers/owner — the supervisor assigns an owner to one customer or many (bulk). Each changed customer
 * gets an audit entry; its Tally group change waits for A5 (`tallyGroupPending`).
 */
export function assignOwner(input: unknown, actorId: string) {
  const body = parse(assignSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.ownerAssign, 'collection owners');
    const owner = body.ownerId ? (db.owners ?? []).find((o) => o.id === body.ownerId) : null;
    if (body.ownerId && !owner) throw notFound(`Owner ${body.ownerId}`);
    const targetGroup = owner?.tallyGroup ?? UNASSIGNED_GROUP;
    const bulk = body.customerIds.length > 1;
    let changed = 0;
    for (const id of new Set(body.customerIds)) {
      const c = findCustomer(db, id);
      if (c.sisterCompany) throw badRequest('SISTER_OWNER', `${c.name} is the sister company's ledger (not a Sundry Debtor): it has no collection owner.`);
      if ((c.ownerId ?? null) === (owner?.id ?? null)) continue;
      const before = ownerOf(db, c);
      c.ownerId = owner?.id ?? null;
      const tallyNow = c.tallyGroup ?? UNASSIGNED_GROUP;
      c.tallyGroupPending = tallyNow === targetGroup ? null : targetGroup;
      changed++;
      audit(
        db,
        actorId,
        null,
        'CUSTOMER_OWNER_CHANGED',
        `${c.name}: collection owner ${ownerLabel(before)} → ${ownerLabel(owner)}${bulk ? ` (bulk, ${body.customerIds.length} customers)` : ''}; Tally group ${c.tallyGroupPending ? `${tallyNow} → ${c.tallyGroupPending} at the next sync (A5)` : `stays ${tallyNow}`}: ${body.reason}`,
        { customerId: c.id },
      );
    }
    return { changed, unchanged: body.customerIds.length - changed, owner: owner ?? null };
  });
}
