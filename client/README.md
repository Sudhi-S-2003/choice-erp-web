# Choice ERP — Phase 1 MVP (frontend)

Billing, Inventory and Driver apps from `../claude.md`, running entirely in the browser on the
seed data from `../database-and-seed.md`. There is no backend yet: `src/services/` is an in-memory
stand-in for the Express + Prisma API, shaped after `../api-specification.md`, so it can be swapped
for real `fetch` calls without touching screens or hooks.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # business-rule tests (credit, IGST, split payments, demo scenarios)
npm run build
```

Use the persona bar at the top to switch between Anjali (Billing), Manoj (Godown), Suresh/Rajesh
(Driver) and Arun (Supervisor). Data persists in `localStorage` and syncs across tabs, so you can
keep billing on a desktop tab and the godown/driver views on a phone-sized tab. **Reset demo**
restores the seed.

## Layout

| Path | What |
| --- | --- |
| `src/data/seed.ts` | Seed dataset from `database-and-seed.md` §2, plus the MVP additions in its §3 |
| `src/services/` | Mock API: `orders` (billing, credit, counter, receipts), `credit` (dual-stage assessment), `inventory`, `dispatch` (dispatch + driver), `stock` (reservation rules), `overview`, `settings`, `schemas` (Zod request contracts) |
| `src/modules/billing` | Overview, B.1 order entry, orders, B.2 discrepancies, B.3 dispatch + manifest, receipts, invoice/receipt print |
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
- **Not modelled yet**:
  - Item weight, so there's no load-capacity bar.
  - Collections against old bills (blueprint Module H).
  - Freight is added untaxed.
  - The damage-photo attachment.
