// Stock per godown as the item views carry it (claude.md §5, "The 4-Stage Stock Reservation Rules"):
// qty_available = qty_physical - qty_reserved_in_progress - qty_quarantined_damaged.

export interface GodownStock {
  godownId: string;
  physical: number;
  reserved: number;
  quarantined: number;
  available: number;
}
