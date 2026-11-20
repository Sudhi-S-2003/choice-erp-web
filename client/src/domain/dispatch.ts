// Dispatch (blueprint Module E): billing loads verified delivery orders onto a vehicle and driver, then releases
// the load-checked trip, minting each stop's invoice (IRN for B2B buyers, an e-Way Bill per order). The documents
// a release answers with.

/** One stop's documents at release. D: `reused` = already invoiced (returned to the depot); only Part B changed. */
export interface GeneratedInvoice {
  orderId: string;
  invoiceNo: string;
  irn: string | null;
  ewbNo: string | null;
  reused?: true;
}
