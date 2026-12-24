// The billing counter's day (Module H, C2): the cash the books expect at closing and the day's figures the closing
// screen reads. The change float is kept out of the books by design. The denomination helpers live in
// lib/denominations.ts.
import { round2 } from '../lib/calc';
import type { CashExpense, CashHandover, CounterClosing, CounterOpening, Customer, Receipt, User } from '../types';

/** Collected cash the books expect. The change float is excluded by design (C2). `paidOut` is E's cash paid to suppliers from the drawer. */
export function expectedCash(f: { cashSales: number; cashCollections: number; driverCash: number }, paidOut: number) {
  return round2(f.cashSales + f.cashCollections + f.driverCash - paidOut);
}

/** A cheque collected on a trip's deliveries, checked at the counter against its photo; never part of the cash. */
export interface CounterCheque {
  receiptId: string;
  receiptNo: string | null;
  orderId: string | null;
  number: string;
  bankName: string;
  chequeDate: string;
  amount: number;
  photoUrl: string;
}

/**
 * A trip as the counter and a collector's own screen read it (GET /counter/day, GET /counter/my-cash): who drove and
 * who collects, the cash and the cheques on it. Not a whole trip: no stops, vehicle record or journey.
 */
export interface CounterTrip {
  id: string;
  tripNumber: string;
  status: string;
  routeName: string | null;
  vehicle: { regNumber: string | null };
  driverId: string;
  driver: { id: string; fullName: string };
  /** Who receives the driver's cash; null = the billing counter. */
  collectorId: string | null;
  collector: { id: string; fullName: string } | null;
  cashCollected: number;
  cheques: CounterCheque[];
  chequeTotal: number;
  /** The collector's receipt of the driver's cash, where the answer has it (a handover row); else null. */
  handover: CashHandover | null;
  /** When the trip closed; null while on the road, or from an older service. */
  closedAt: string | null;
}

/** A driver's (or collector's) cash handover, with the trip and the people on it. */
export interface HandoverWithTrip extends CashHandover {
  trip: CounterTrip;
  driver: User;
  collector: User | null;
}

/** A counter receipt of the day, with its cash part, its customer and the invoice it paid (no tender lines or allocations). */
export interface CounterReceipt extends Omit<Receipt, 'components' | 'allocations'> {
  cash: number;
  customer: Customer;
  invoiceNo: string | null;
}

/** A petty-cash voucher paid from office cash on the day. */
export interface PettyToday {
  id: string;
  ref: string | null;
  narration: string;
  amount: number;
}

/** An earlier day that took cash and was never closed: its cash is in no closing and not in office cash. */
export interface UnclosedDay {
  date: string;
  /** What its closing would expect. */
  cash: number;
}

/** GET /api/counter/day — figures for the closing screen, handovers pending and past closings. */
export interface CounterDay {
  date: string;
  counterId: string;
  opening: CounterOpening | null;
  changeFloat: number;
  cashSales: number;
  cashCollections: number;
  driverCash: number;
  receipts: CounterReceipt[];
  handovers: HandoverWithTrip[];
  /** E: cash paid to suppliers from the drawer — expense lines the closing adds by itself. */
  supplierPayments: CashExpense[];
  supplierCash: number;
  /** Closed trips collected by the counter itself: billing receives the driver's cash (and cheques) now. */
  pendingHandovers: CounterTrip[];
  /** Closed trips whose named collector has not received the driver's cash yet (for information). */
  awaitingCollector: CounterTrip[];
  /** Trips still on the road with cash already collected. */
  onRoad: CounterTrip[];
  /** Cash a collector received from a driver and still holds: billing confirms receipt from them. */
  fromCollectors: HandoverWithTrip[];
  closing: CounterClosing | null;
  /** A4: what the office holds; the day's petty vouchers draw on it, so they are not in the expected figure. */
  officeCash: number;
  pettyToday: PettyToday[];
  history: CounterClosing[];
  /** Whichever day is shown, oldest first. */
  unclosedDays: UnclosedDay[];
}

/** One of the caller's own trips as the driver, with its handover state (GET /counter/my-cash `driverTrips`, the 19 Nov 2026 update). */
export interface DriverTripCash {
  tripId: string;
  tripNumber: string | null;
  status: string | null;
  closedAt: string | null;
  cashCollected: number;
  /** Of that cash, what the driver still holds: 0 once the counter or the trip's collector received it. */
  cashHeld: number;
  chequeCount: number;
  chequeTotal: number;
  handedOver: boolean;
  handover: { id: string; receivedAt: string; receivedBy: { id: string; fullName: string }; amount: number; toCollector: boolean; billingAt: string | null } | null;
}

/** GET /api/counter/my-cash — a collector's own screen: drivers' cash to receive, and cash they hold for billing. */
export interface MyCash {
  toReceive: CounterTrip[];
  onRoad: CounterTrip[];
  holding: HandoverWithTrip[];
  /** The cash of the caller's own receipts still held; null when the answer does not say. */
  unhandedAmount: number | null;
  /** The caller's own trips as the driver, newest first; null from a service from before 19 Nov 2026 (it does not say). */
  driverTrips: DriverTripCash[] | null;
}
