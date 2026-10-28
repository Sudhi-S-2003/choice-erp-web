// In-memory stand-in for PostgreSQL. Every write goes through `transact`, which works on a
// copy and only commits if the callback returns — the same all-or-nothing guarantee the
// Prisma `$transaction` will give once the Express backend replaces this module.
import { buildDemoSeed } from '../data/demoHistory';
import type { Database } from '../types';
import { ApiError } from './errors';
import { resetGateRole } from './roles';

// v3: Phase A tables (collections, handovers, closings, discrepancies) + 30-day demo history.
// v4: Phase B audit refs (customer / trip / receipt / batch / closing) and trip-level audit events.
// v5: e-Invoice / e-Way Bill on orders, G2G transfers with delivery challans, distances, e-Way threshold 0.
// v6: real CTL company master (masked GSTIN / PAN / account, plus PAN and bank branch fields) and
//     FR numbering from 03009 (Tally already used FR-03008).
// v7: C1 — loading / load-checked / recheck statuses, security load ticks, trips released by billing,
//     driver cheques, the security user, and Cash & Carry as every customer's default price level.
// v8: C2 — several roles per person (`User.roles`), acting role on audit entries, trip collectors and
//     cash custody, the ₹4,000 change float kept out of the books (counter openings, float counts),
//     responsibility handovers with claimed picks / load checks, and 3-letter product shorthands.
// v9: E — the Purchase role (Divya: Billing + Purchase), suppliers with opening payables, purchase orders
//     with approval, two-step receiving (arrival, godown inspection), supplier bills with the 3-way check,
//     supplier payments, stock-take schedules and blind counts, product groups and the PO approval limit.
// v10: D — trip overrides on the road (added / removed / moved stops, RETURNED_TO_DEPOT orders that keep
//      their invoice and e-Way Bill), parking yards with each vehicle's current yard, taken-from /
//      parked-at yards on every trip and transfer, and the supervisor's yard corrections.
// v11: F — customer e-mail addresses, e-mail settings / templates / notices and the outbox; scanned
//      documents (customer orders, supplier bills) and new-product requests; the SCN / NPR / NTC series;
//      and DEMO receiving note GRN-H0006 (Kerala Cold Chain, unbilled) for the sample supplier invoice.
const STORAGE_KEY = 'choice-erp-mvp-db-v11';

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

function load(): Database | null {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Database) : null;
  } catch {
    return null;
  }
}

function persist(db: Database) {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Quota exceeded (large POD photos) or storage blocked: state stays in memory for this tab.
  }
}

let db: Database = load() ?? buildDemoSeed();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

export const getDb = (): Readonly<Database> => db;

// D (offline mode): while this tab has no connection the "server" is out of reach. Writes are refused
// as a failed request would be (the phone apps queue them in their outbox instead), and changes other
// tabs save are not picked up until the connection is back, as a phone off the network would not see
// them. Coming back online reloads the saved state first, so a replay never writes over newer data.
let offline = false;
let staleWhileOffline = false;

export const OFFLINE_MESSAGE = 'You are offline: nothing was saved. Try again once the connection is back.';

export function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  if (!offline && staleWhileOffline) {
    staleWhileOffline = false;
    const saved = load();
    if (saved) {
      db = saved;
      notify();
    }
  }
}

export const isOffline = () => offline;

export function transact<T>(fn: (draft: Database) => T): T {
  if (offline) throw new ApiError(503, 'OFFLINE', OFFLINE_MESSAGE);
  const draft = structuredClone(db);
  resetGateRole();
  const result = fn(draft);
  db = draft;
  persist(db);
  notify();
  return result;
}

export function resetDb(seed: Database = buildDemoSeed()) {
  db = seed;
  persist(db);
  notify();
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Keep a billing desktop tab and a mobile inventory/driver tab in sync during demos.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    if (offline) {
      staleWhileOffline = true;
      return;
    }
    const next = load();
    if (next) {
      db = next;
      notify();
    }
  });
}

let counter = 0;
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const nowIso = () => new Date().toISOString();
