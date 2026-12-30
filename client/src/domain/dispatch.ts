// Dispatch (blueprint Module E): billing loads verified delivery orders onto a vehicle and driver, then releases
// the load-checked trip, minting each stop's invoice (IRN for B2B buyers, an e-Way Bill per order). The documents
// a release answers with.

/** One invoice's documents at release (an order invoiced godown by godown has one each, on the same orderId). D: `reused` = already invoiced (returned to the depot); only Part B changed. */
export interface GeneratedInvoice {
  orderId: string;
  invoiceNo: string | null;
  irn: string | null;
  ewbNo: string | null;
  reused?: true;
  /** Invoiced by a release of this trip that did not finish (0.2.0 step 5-11b): its first release, counted apart. */
  earlierAttempt?: true;
}
