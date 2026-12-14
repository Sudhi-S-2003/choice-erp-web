// Ship to on a bill (0.2.0 D2-52, D8): where the goods go when it is not the customer's ledger address, and "third party delivery".
import { GST_STATES } from '../lib/gstStates';

/** A Ship to as an order holds it (order-sales' shipTo). */
export interface ShipTo {
  name: string;
  address: string;
  city: string;
  pincode: string;
  stateCode: string;
  stateLabel?: string | null;
  gstin: string | null;
}

/** The Ship to as billing types it: every field text, kept in the draft order. */
export interface ShipToDraft {
  name: string;
  address: string;
  city: string;
  pincode: string;
  stateCode: string;
  gstin: string;
}

export const emptyShipTo = (): ShipToDraft => ({ name: '', address: '', city: '', pincode: '', stateCode: '', gstin: '' });

export const shipToDraftOf = (s: ShipTo | null | undefined): ShipToDraft | null =>
  s ? { name: s.name, address: s.address, city: s.city, pincode: s.pincode, stateCode: s.stateCode, gstin: s.gstin ?? '' } : null;

const PINCODE = /^[1-9][0-9]{5}$/;
const GSTIN = /^\d{2}[0-9A-Z]{13}$/;

/**
 * What stops the Ship to from being sent, in words, or null when it may go. The service checks the same (400 SHIP_TO_INVALID, and
 * the GSTIN's check digit); this says it before the order is sent.
 */
export function shipToProblem(s: ShipToDraft | null, thirdPartyDelivery: boolean): string | null {
  if (!s) return thirdPartyDelivery ? 'Third party delivery needs a Ship to: enter where the goods go, or clear the tick.' : null;
  if (!s.name.trim()) return 'Enter the Ship to name.';
  if (!s.address.trim()) return 'Enter the Ship to address.';
  if (!s.city.trim()) return 'Enter the Ship to city or town.';
  if (!PINCODE.test(s.pincode.trim())) return 'The Ship to pincode is 6 digits.';
  if (!GST_STATES[s.stateCode]) return 'Choose the Ship to state.';
  const gstin = s.gstin.trim().toUpperCase();
  if (gstin && !GSTIN.test(gstin)) return 'The Ship to GSTIN is 15 letters and digits.';
  if (gstin && gstin.slice(0, 2) !== s.stateCode) return `The Ship to GSTIN is of state ${gstin.slice(0, 2)}, not ${s.stateCode}: check the GSTIN or the state.`;
  return null;
}

/**
 * The place of supply as order-sales decides it (placeOfSupplyOf): the Ship to's state, unless "third party delivery" is ticked
 * (IGST Act section 10(1)(b)), when it stays the customer's ledger state; no Ship to, the customer's state.
 */
export function placeOfSupplyFor(customerStateCode: string | null | undefined, shipTo: Pick<ShipToDraft, 'stateCode'> | null, thirdPartyDelivery: boolean): string | null {
  if (shipTo && shipTo.stateCode && !thirdPartyDelivery) return shipTo.stateCode;
  return customerStateCode || null;
}

/** The Ship to as the API takes it: trimmed, the GSTIN in capitals or null. */
export function shipToBody(s: ShipToDraft | null): { name: string; address: string; city: string; pincode: string; stateCode: string; gstin: string | null } | null {
  if (!s) return null;
  return { name: s.name.trim(), address: s.address.trim(), city: s.city.trim(), pincode: s.pincode.trim(), stateCode: s.stateCode, gstin: s.gstin.trim().toUpperCase() || null };
}

/** One line for a screen: "Lake View Kitchen, 4 Lake Road, Kollam 691001 (32-Kerala)". */
export function shipToLine(s: Pick<ShipTo, 'name' | 'address' | 'city' | 'pincode' | 'stateCode'>): string {
  const state = GST_STATES[s.stateCode] ? `${s.stateCode}-${GST_STATES[s.stateCode]}` : s.stateCode;
  return `${s.name}, ${s.address}, ${s.city} ${s.pincode} (${state})`;
}
