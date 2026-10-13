# Choice ERP — Phase 1 MVP (frontend)

Billing, Inventory and Driver apps from `../claude.md`, running entirely in the browser on the
seed data from `../database-and-seed.md`. There is no backend yet: `src/services/` is an in-memory
stand-in for the Express + Prisma API, shaped after `../api-specification.md`, so it can be swapped
for real `fetch` calls without touching screens or hooks.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # business-rule tests (credit, IGST, split payments, collections, counter closing, dashboard, demo scenarios)
npm run build
```

Use the persona bar at the top to switch between Anjali (Billing), Manoj (Godown), Suresh/Rajesh
(Driver), Arun (Supervisor) and Mohan (MD). Data persists in `localStorage` (key
`choice-erp-mvp-db-v3`) and syncs across tabs, so you can keep billing on a desktop tab and the
godown/driver views on a phone-sized tab. **Reset demo** restores the seed and rebuilds the demo history.

### Demo history (not real data)

The app runs on `buildDemoSeed()` (`src/data/demoHistory.ts`): the seed below plus **30 days of
simulated sales, deliveries, receipts, collections, trips, discrepancies, write-offs and counter
closings**, so the MD dashboard and customer ledgers have something to show. It is generated from a
fixed random seed relative to the seed date, so it looks the same after every reset. It never
touches today, stock, odometers or the open bills, and it keeps the demo script's numbers intact
(FW-05696, FR-03008, RCT-00001, TRIP-2026-0045 and ORD-2026-0001 are still minted next). History
documents carry lower FW/FR numbers, TRIP-0001…0044, and an `H` marker where no lower number exists
(`ORD-2026-H001`, `RCT-H0001/26-27`). The tests use the history-free `buildSeed()` unless they say
otherwise.

## Layout

| Path | What |
| --- | --- |
| `src/data/seed.ts` | Seed dataset from `database-and-seed.md` §2, plus the MVP additions in its §3 |
| `src/data/demoHistory.ts` | 30 days of DEMO history layered on the seed (`buildDemoSeed`) |
| `src/services/` | Mock API: `orders` (billing, credit, counter, receipts), `credit` (dual-stage assessment), `inventory`, `dispatch` (dispatch + driver), `stock` (reservation rules), `overview`, `settings`, `collections` (ledger, ageing, payments against bills), `counter` (closing, driver handover), `dashboard` (Module K figures), `schemas` (Zod request contracts) |
| `src/modules/billing` | Overview, B.1 order entry, orders, B.2 discrepancies, B.3 dispatch + manifest, receipts, customers & dues, customer ledger, counter closing, invoice/receipt print |
| `src/modules/management` | MD dashboard and its inline SVG charts |
| `src/modules/inventory` | I.1 picking queue, I.2 pick verification, I.3 damage logger, stock ledger |
| `src/modules/driver` | D.1/D.2 run sheet, D.3 POD capture + collection, D.4 trip close |
| `src/modules/admin` | Credit approvals, rules & settings, stock ledger |

## Features beyond the base specs (from the blueprint)

- **Two-stage credit control (Module B)** — implemented in `services/credit.ts`.
  - **Warn:** the order is still released. Triggered when utilisation reaches the warn % (80 by default), or when there are bills overdue but still within the grace window.
  - **Block:** the order goes to Credit Hold for the supervisor. Triggered when the projected outstanding goes over the limit, or a bill is overdue past the grace days (30 by default).
  - Overdue figures come from bill-wise outstanding (Tally's "Bill-wise Details"), seeded so each customer's bills add up to their outstanding.
  - Billing can attach a reason for the supervisor. Each order stores its credit result (Approved, Warned, Blocked or Overridden) and the reasons behind it.
- **Priority and wanted-by date.**
  - Each order can be marked Urgent or Standard and given a date the customer wants the goods.
  - The picking queue (PRD I.1) puts counter pickups first, then urgent orders, then the earliest wanted-by date. The dispatch board puts urgent first, then wanted-by date.
- **IGST and place of supply (Module D).**
  - The customer's state code is compared with the supplier's state (`settings.companyStateCode`). A customer outside Kerala is billed IGST instead of CGST + SGST.
  - Seed customer CUST-008 (Tamil Nadu) is there to demo this.
- **Split payments and automatic receipts (Module D).**
  - A counter bill can be split across cash, UPI, card, bank transfer, cheque and on account, and the parts must add up to the bill total.
  - Notes tendered work out the change to return.
  - Every non-credit settlement issues a receipt numbered `RCT-00001/26-27`.
  - The on-account part creates a bill, due after the customer's credit days.
  - Drivers can collect cash on delivery as cash, UPI or both. The trip close shows cash to hand over separately from UPI.
- **Printed invoice.** It includes:
  - company GSTIN, FSSAI and contact details
  - place of supply
  - dispatch details (vehicle and trip)
  - batch and expiry for each line
  - HSN-wise tax summary and amount in words
  - payment breakdown, bank details and due date
  - jurisdiction and signatory
- **Also added:**
  - Desk Overview page.
  - Duplicate-order warning: same customer and items within 24 hours (Module B).
  - Near-expiry chips on stock.
  - e-Way Bill flag on delivery invoices over ₹50,000 (Module E; generating the e-Way Bill itself is Phase 2).
  - Supervisor **Rules & settings** page (Module M).

## Phase A: management dashboard, collections, counter closing

- **MD dashboard (Module K)**, `/management/dashboard`, home of the new **Management** persona (Mohan Krishnan, MD — a demo name). The Supervisor can open it too; billing cannot.
  - KPI row: sales today and month to date, gross margin, collections, receivables, overdue, cash with drivers.
  - 14-day sales trend stacked by customer type, and the split by type with margin (inline SVG, no chart library).
  - Receivables ageing (not yet due / 0–7 / 8–15 / 16–30 / 30+ days past due) and the top 5 customers by overdue risk (₹ overdue × days).
  - Order flow: orders per stage, average billed → verified → dispatched → delivered times from the audit log, and on-time delivery against the wanted-by date.
  - Godown health: stock, quarantined and near-expiry value at cost, and items at or below their reorder level.
  - Fleet (trips on the road, km today, cash still with drivers), staff (orders per clerk, picks and discrepancy rate per checker, deliveries per driver) and exceptions (credit overrides, discrepancies by reason, damage written off, cash variances).
  - A period switch (today / month to date / last 30 days) drives the lower sections. Every tile and row drills down to the list behind it (orders, receipts, customers, stock ledger, counter closing).
- **Gross margin is an estimate.** `StockItem.lastPurchaseRate` (blueprint `inventory_ledger.last_purchase_rate`) holds a DEMO cost at about 85–88% of the institutional rate, until Tally purchase rates sync. Margin is on taxable value (GST and freight excluded) and is labelled "estimate" wherever it shows.
- **Reorder levels**: `StockItem.reorderLevel`, per item across both godowns, compared with available stock. Chicken Breast (17 < 20) and the green peas (8 < 10) start low.
- **Customers & dues and the customer ledger (Module H)**, `/billing/customers` and `/billing/customers/:id`.
  - Open bills with ageing, and a running Dr/Cr ledger (opening bills, invoices, receipts) that always closes at the customer's outstanding.
  - Record a payment against old bills, oldest first or against the bills you tick, through the same split-payment dialog as the counter. It issues an `RCT-` receipt (with the bills it settled), lowers each bill's pending and the outstanding, and the credit standing recomputes at once.
  - Advances (paying more than is owed) are refused for now.
- **Counter closing and driver cash handover (Module H)**, `/billing/counter`.
  - Expected cash = opening float + counter cash receipts (sales and old-bill collections) + driver cash handed over − cash expenses. The float is carried forward from the last closing (`settings.counterOpeningFloat`, ₹2,000, when there is none).
  - The cashier counts ₹500 … ₹1; physical cash = Σ(count × denomination) and variance = physical − expected. A variance needs a note and is written to the audit log as `CASH_VARIANCE`. One closing per day.
  - Drivers hand over cash once their trip is closed. The counter receives it (a different amount needs a note), and the driver's run sheet shows the cash as pending until then.
- **Staff for the demo**: a second counter clerk (Divya R) and godown checker (Biju Thomas) are seeded so the staff tables compare people; the persona bar still acts as Anjali and Manoj.

## Where the specs disagreed, and what the MVP does

- **Credit control** uses the `CREDIT_HOLD` queue from `frontend-ui-spec.md` §4.9, not the PIN modal in the PRD.
  - Only credit orders are checked; cash-on-delivery orders never add to the ledger.
  - Stock stays reserved while the order is on hold.
  - Rejecting returns the order to billing as a draft.
  - A re-submit is held again only if its total goes above the amount already approved.
- **Stock**: submission is blocked when a line exceeds what its godown has available. A one-click *Split across godowns* button divides the line between godowns.
- **Quarantine**: damage only increments `qtyQuarantinedDamaged`; decrementing physical as well would double-count the loss.
- **Pick discrepancy shortfall**: the reason decides what happens to the missing quantity.
  - Damaged/Expired: moved to quarantine.
  - Shortage: the rack count is corrected down.
  - Wrong brand: the reservation is released and stock counts are untouched.
- **Invoice series**:
  - HoReCa and Supermarket customers get FW invoices; Retail and Walk-in get FR.
  - Invoices are minted at dispatch (for delivery orders) or at payment (for counter sales).
  - Numbering starts at FW-05696 and FR-03008, as the docs specify. The Tally extract shows FR-03008 already used; adjust `series` before going live.
- **Invoicing company**: every invoice and receipt is issued by **Choice Trade Links** for now, whichever godown the stock ships from (business decision, 11 Oct 2026). It comes from `settings.invoicingCompanyCode` (`'CTL'`), so switching later is a one-line seed change.
- **Demo placeholders**: company phone, e-mail, FSSAI and bank details in the seed are placeholders and must be replaced with the real company master.
- **Receipts against old bills** have no single order: `Receipt.orderId` is null and `allocations` lists the bills settled (`context: 'COLLECTION'`).
- **Ledger and cash on delivery**: an invoice still waiting for the driver to collect is shown beside the ledger, not in it, because it is not on account.
- **Not modelled yet**:
  - Item weight, so there's no load-capacity bar.
  - Advance receipts and unallocated credit.
  - Freight is added untaxed.
  - The damage-photo attachment.
