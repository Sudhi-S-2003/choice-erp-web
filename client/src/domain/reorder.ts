// E: reorder suggestions for the purchase desk: low-stock items with enough to reach twice the reorder level after
// what is available and on order, at the last purchase rate from the last supplier.

export interface ReorderSuggestion {
  itemId: string;
  sku: string;
  name: string;
  uom: string;
  precision: number;
  gstRate: number;
  available: number;
  reorderLevel: number;
  onOrder: number;
  /** Enough to reach twice the reorder level after what is available and on order; 0 when that is covered. */
  suggestedQty: number;
  rate: number;
  supplierId: string | null;
  supplierName: string | null;
}
