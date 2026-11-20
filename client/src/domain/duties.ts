// C2 point 16: responsibility handover. Each stage has one light "responsible person" field:
//   ORDER_BILLING  order.billingOwnerId (null = the clerk who raised it)   billing stages
//   PICK           order.pickerId (claimed by a godown person)             pick / recheck
//   LOAD_CHECK     trip.securityId (claimed by security)                   loading
//   TRIP           trip.driverId                                           before trip start
// The stage labels and the billing stages the staff screens read; the API checks who may take each stage.
import type { DutyKind, OrderStatus } from '../types';

export const DUTY_LABEL: Record<DutyKind, string> = { ORDER_BILLING: 'Billing', PICK: 'Pick / recheck', LOAD_CHECK: 'Load check', TRIP: 'Trip (driver)' };

/** Statuses where an order is with billing. */
export const BILLING_STAGES: OrderStatus[] = ['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'DISCREPANCY_FLAGGED', 'VERIFIED'];
