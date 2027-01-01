// The neutral near-expiry link (release 0.1.0, A8; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md section 7.7). Every stock note
// and the dashboard's "Push these" card link to `/near-expiry?stage=<STAGE>`: notification and analytics never encode the
// desk layout. The web resolves it per person, by permission and never by role:
//
// - the billing side: the sales desk's gate, billing's own work (POST /orders: order:create, the audience of the NEAR_EXPIRY
//   and LAST_DAY notes) and a read of GET /inventory/near-expiry: `/billing/near-expiry?stage=<STAGE>`;
// - the godown side: the godown desk's gate and a read of its alerts page (GET /inventory/alerts or GET /inventory/near-expiry;
//   inventory:pick_verify is the audience of the LAST_DAY and EXPIRED notes): `/inventory/alerts?stage=<STAGE>`;
// - both (the supervisor's `*`, or a custom role holding both): a fixed rule by the stage's own audience. EXPIRED goes to the
//   godown (an expired batch can only come off the shelf, the godown's work); NEAR_EXPIRY, LAST_DAY and no stage go to billing
//   (the batch can still be sold, so billing pushes it first);
// - neither: nowhere; the page says the list is not for this desk.
//
// The billing desk's gate is not passed by the godown's roles, nor the godown's by billing's (billing reads stock, but holds
// neither GET /inventory/queue's pick_view nor the dashboard's permission), so each seeded role lands on its own desk. The MD
// (reports:executive_dashboard and inventory:stock_read, no order:create) lands on the godown's alerts.
import { allows } from '../auth/can';
import { DESK_ACCESS } from '../auth/deskAccess';
import { ROUTES } from '../auth/routes.generated';
// The one stage list: inventory's ExpiryStage as billing's near-expiry module declares it (api/billingStock.ts, through domain/nearExpiry.ts)
import { EXPIRY_STAGES, type ExpiryStage } from '../domain/nearExpiry';

/** The stage of a `?stage=` value (any case), or null when it is missing or not one of the three (the list then shows every stage). */
export function stageFromAddress(value: string | null | undefined): ExpiryStage | null {
  const v = value?.trim().toUpperCase();
  return EXPIRY_STAGES.find((s) => s === v) ?? null;
}

/** Which desks' near-expiry lists this person may open. */
export function nearExpirySides(held: ReadonlySet<string>): { billing: boolean; godown: boolean } {
  const billing = allows(held, DESK_ACCESS.billingDesk) && allows(held, DESK_ACCESS.nearExpiryBilling) && allows(held, DESK_ACCESS.nearExpiryView);
  const godown = allows(held, DESK_ACCESS.inventoryDesk) && (allows(held, ROUTES['GET /inventory/alerts'].anyOf) || allows(held, DESK_ACCESS.nearExpiryView));
  return { billing, godown };
}

export type NearExpiryDesk = 'billing' | 'godown';

/** The desk for a person and a stage (the fixed rule for someone with both is in the header), or null for neither. */
export function nearExpiryDesk(held: ReadonlySet<string>, stage: ExpiryStage | null): NearExpiryDesk | null {
  const { billing, godown } = nearExpirySides(held);
  if (billing && godown) return stage === 'EXPIRED' ? 'godown' : 'billing';
  if (billing) return 'billing';
  if (godown) return 'godown';
  return null;
}

/** Where `/near-expiry?stage=<STAGE>&godown=<id>` sends this person: the desk's list with both, or null when neither desk is theirs. */
export function nearExpiryTarget(held: ReadonlySet<string>, stageParam: string | null | undefined, godown?: string | null): string | null {
  const stage = stageFromAddress(stageParam);
  const desk = nearExpiryDesk(held, stage);
  if (!desk) return null;
  const base = desk === 'billing' ? '/billing/near-expiry' : '/inventory/alerts';
  const filters = new URLSearchParams({ ...(stage ? { stage } : {}), ...(godown ? { godown } : {}) }).toString();
  return filters ? `${base}?${filters}` : base;
}
