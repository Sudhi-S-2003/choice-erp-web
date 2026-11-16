# Choice ERP — Phase 1 MVP (frontend)

Billing, Inventory and Driver apps from `../claude.md`, running entirely in the browser on the
seed data from `../database-and-seed.md`. There is no backend yet: `src/services/` is an in-memory
stand-in for the Express + Prisma API, shaped after `../api-specification.md`, so it can be swapped
for real `fetch` calls without touching screens or hooks.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # business-rule tests (credit, IGST, split payments, collections, counter closing, dashboard, reports, CSV, alerts, audit trail, C1 load check / recheck / edits / cheques, C2 roles / collectors / float / handovers / crew board / codes, E purchase / receiving / supplier bills / payments / stock-take, D trip overrides / yards / outbox, F scan matching / scanned orders and bills / new products / customer e-mail, A1 two companies / numbering / godowns / sister goods / opening balances / real-data guards, A2 World Market links / collection owners / channels and series / brands, categories and dormant items, A3 price lists / customer prices / rate reasons / price hold / margin guard / discount / freight / rounding, A4 credit notes / return inspection / stock documents / office cash / petty cash, A5 Tally queue / ordering / retries / never posting twice / every voucher balanced / differences / bring-in / nightly check / no-network guard, demo scenarios)
npm run build    # also writes dist/sw.js (D) and checks dist holds no real data (A1)
npm run preview  # the production build, where the service worker and "Install" work
```

Use the persona bar at the top to switch between Anjali (Billing), Divya (Purchase, E), Manoj (Godown), Vinod (Security),
Suresh/Rajesh (Driver), Arun (Supervisor) and Mohan (MD). A desk with several people gets a person
dropdown, and someone with several roles (Biju Thomas: Godown + Security; Divya R: Billing + Purchase) an **Acting as** switch.
**A1:** sign-in shows two company tiles (CHOICE TRADE LINKS, FOOD SOLUTIONS); the header's company switcher moves between them.
Each company's data persists in its own IndexedDB database (`choice-erp-book-<CTL|FS>-<demo|real>`) and syncs across
tabs, so you can keep billing on a desktop tab and the godown/security/driver views on a phone-sized tab.
**Reset demo** restores the open company's seed (CTL also rebuilds the demo history).

### Live mode: the real API (Billing first)

By default the whole app runs in the browser. To work against the backend instead:

```bash
cp .env.example .env.local   # VITE_API_MODE=live, VITE_API_BASE=/api, VITE_API_TARGET=<the API>
npm run dev                  # restart after changing .env.local
```

- **Sign-in is real.** The sign-in screen calls `POST /auth/login` (temporary passwords are changed in place). The
  header shows the signed-in person and the roles they hold, and a role switch calls `POST /auth/acting-role`.
  Tokens renew on their own through `POST /auth/refresh`, and a dead session lands back on sign-in.
- **What is on the server:** customers, items, godowns, orders (list, detail, audit, create, counter sale, counter
  complete, adjust, recheck, revoke, cancel, credit and price approvals), the price check and price review,
  receipts, the order overview, customer prices and the ledger. These are the methods in
  `src/services/live/liveApi.ts`. **Everything else still runs on the browser's demo book** until it is moved
  the same way.
- **How it works:** `src/services/api.ts` swaps the live methods in. `src/services/live/http.ts` adds the token and
  `X-Company-Id`, unwraps `{ success, data }`, follows list pages, and turns error answers into `ApiError`.
  `src/services/live/adapters.ts` rebuilds the nested views the screens read from the API's flat records, and
  translates price levels (`CASH_AND_CARRY` ↔ `Cash & Carry`).
- **CORS:** the API does not accept browser calls from `localhost`, so in development the browser calls `/api` and
  the Vite dev server forwards it (`vite.config.ts`). A deployed build needs the same: either the API allows the
  site's origin (then set `VITE_API_BASE` to the API's URL), or the host rewrites `/api/*` to the API.
- **Moving another desk:** add its methods to `liveApi.ts`, with the same signature as in `api.ts`, and an adapter
  where the API's answer differs from the in-browser view. Check the request body against the API docs: the API
  refuses fields it does not know (`property x should not exist`).

### Demo history (not real data)

The app runs on `buildDemoSeed()` (`src/data/demoHistory.ts`): the seed below plus **30 days of
simulated sales, deliveries, receipts, collections, trips, discrepancies, write-offs and counter
closings**, so the MD dashboard and customer ledgers have something to show. It is generated from a
fixed random seed relative to the seed date, so it looks the same after every reset. It never
touches today, stock, odometers or the open bills, and it keeps the demo script's numbers intact
(CW-05696, CR-03009, CLU-00001, RCT-00001, TRIP-2026-0045 and ORD-2026-0001 are still minted next). History
documents carry lower CW/CR numbers, TRIP-0001…0044, and an `H` marker where no lower number exists
(`ORD-2026-H001`, `RCT-H0001/26-27`, and since A2 Lulu's `CLU-H0001/26-27`). The tests use the history-free `buildSeed()` unless they say
otherwise.

## Layout

| Path | What |
| --- | --- |
| `src/data/seed.ts` | Seed dataset from `database-and-seed.md` §2, plus the MVP additions in its §3 |
| `src/data/demoHistory.ts` | 30 days of DEMO history layered on the seed (`buildDemoSeed`) |
| `src/services/` | Mock API: `orders` (billing, credit, counter, receipts; C1 edits, recheck, revoke), `credit` (dual-stage assessment), `inventory`, `dispatch` (assign, release + driver), `security` (C1 load check), `stock` (reservation rules), `overview`, `settings`, `collections` (ledger, ageing, payments against bills), `counter` (closing, driver handover), `dashboard` (Module K figures), `reports` (Module K registers + CSV), `alerts` (godown low stock / expiry), `activity` (Module L audit trail), `schemas` (Zod request contracts) |
| `src/lib/csv.ts` | CSV writer (RFC 4180 quoting, UTF-8 BOM, plain-decimal ₹) and the Blob download |
| `src/modules/billing` | Overview, B.1 order entry, orders, B.2 discrepancies, B.3 dispatch + manifest, receipts, customers & dues, customer ledger, counter closing, invoice/receipt print |
| `src/modules/management` | MD dashboard and its inline SVG charts, reports, activity log |
| `src/modules/inventory` | I.1 picking queue, I.2 pick verification, I.3 damage logger, stock ledger, stock alerts |
| `src/modules/security` | C1 load check: trucks loading, per-line ticks and flags, sign-off |
| `src/modules/driver` | D.1/D.2 run sheet, D.3 POD capture + collection, D.4 trip close |
| `src/modules/admin` | Credit approvals, rules & settings, stock ledger, staff & roles (C2) |
| `src/modules/staff` | C2: crew board, the "my desk" panel (handovers to answer, a collector's cash), hand-over and claim controls |
| `src/services/roles.ts`, `staff.ts`, `duties.ts`, `crew.ts`, `shortcodes.ts` | C2: held vs acting roles and `requireRole`, Staff & roles, claims and handovers, the crew board read model, product shorthands |
| `src/services/purchase.ts`, `payables.ts`, `stocktake.ts` | E: suppliers, POs and approval, arrival + inspection (GRN); supplier bills with the 3-way check, payments, supplier ledger and payables ageing; stock-take schedules, blind counts and approved adjustments |
| `src/data/purchaseHistory.ts` | E: DEMO purchase history layered after the sales history |
| `src/modules/purchase` | E: purchase orders (editor, approval, PDF, arrival), receiving notes, supplier bills, payments (voucher PDF), suppliers and the supplier ledger |
| `src/modules/inventory/Inspections.tsx`, `InspectGrn.tsx`, `Counts.tsx` | E: the godown phone's Receive (inspection) and Counts (blind count) tabs |
| `src/modules/admin/PurchaseApprovals.tsx`, `StockTake.tsx` | E: the supervisor's PO approvals and bill differences; count schedules and variance approvals |
| `src/services/reorder.ts`, `movements.ts` | E round 2: reorder suggestions for low stock; the item movement history |
| `src/store/noteDialog.ts`, `src/components/NoteDialog.tsx` | E round 2: the in-app note dialog (`askNote`) |
| `src/services/overrides.ts`, `src/modules/billing/TripOverrides.tsx` | D: the supervisor's add / move / return-to-depot on trips on the road |
| `src/services/yards.ts`, `src/modules/admin/FleetBoard.tsx`, `src/components/YardPicker.tsx` | D: yards, taken-from / parked-at checks, mismatches, the fleet board and location history |
| `src/lib/outbox.ts`, `src/store/outbox.ts`, `src/store/network.ts`, `src/components/Offline.tsx` | D: the phone apps' outbox, connection state and "Simulate offline", the offline banner, the outbox sheet and sync chips |
| `pwa/service-worker.js`, `pwa/plugin.ts`, `public/manifest.webmanifest`, `public/icons/`, `src/store/appUpdate.ts` | D: the installable app — service worker template, the build plugin that writes `sw.js`, manifest and icons, the "New version available" prompt |
| `src/services/db.ts`, `idb.ts`, `numbering.ts` | A1: one book per company and mode in IndexedDB (write-behind, cross-tab sync, v11 migration, shared users), company tags, numbering per company and financial year |
| `src/services/godowns.ts`, `intercompany.ts`, `opening.ts` | A1: godowns per company (add, edit, deactivate, move an empty one), sister-company invoices (Incoming → GRN → bill), opening balances import |
| `src/components/SignIn.tsx`, `src/store/book.ts` | A1: company tiles, the open book, the header's company switcher and REAL DATA badge (in `RoleSwitcherBar.tsx`) |
| `src/modules/admin/Godowns.tsx`, `OpeningBalances.tsx`, `src/modules/purchase/Incoming.tsx` | A1: Rules & settings → Godowns and Opening balances; Purchase → Incoming (sister) |
| `scripts/build-real-data.py`, `src/data/realBook.ts`, `realDataFiles.ts` (+ `.stub.ts`), `scripts/check-dist.mjs` | A1: the local real-data builder, the book built from it, the lazy loader (stubbed in production builds) and the `dist` guard |
| `src/services/reader.ts`, `matching.ts`, `scan.ts`, `src/data/scanSamples.ts`, `public/samples/` | F: the `DocumentReader` interface and its simulated reader, the matching engine, scanned documents (analysis, conversions, new-product requests), the three sample documents and their fixtures |
| `src/modules/scan` | F: the scan desk (billing and purchase share it), the review screen, new-product approvals |
| `src/services/email.ts`, `mailSender.ts`, `src/modules/email` | F: customer e-mail — events, templates, the outbox and its dispatcher, the `MailSender` (delivery not configured); the outbox, settings / templates / notices screens, the customer e-mail field |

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
  - Drivers can collect cash on delivery as cash, UPI, a cheque (C1) or a mix. The trip close shows cash to hand over separately from UPI and cheques.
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
  - e-Invoice (IRN + QR) and e-Way Bill on dispatch (Module E). The documents are DEMO until the GSP API lands in Phase 2; see *Phase B add-on* below.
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
  - Expected cash = opening float + counter cash receipts (sales and old-bill collections) + driver cash handed over − cash expenses (*since C2 the float is outside the books; since A4 only E's supplier cash comes off, because expenses are petty cash vouchers from office cash*). The float is carried forward from the last closing (`settings.counterOpeningFloat`, ₹2,000, when there is none).
  - The cashier counts ₹500 … ₹1; physical cash = Σ(count × denomination) and variance = physical − expected. A variance needs a note and is written to the audit log as `CASH_VARIANCE`. One closing per day.
  - Drivers hand over cash once their trip is closed. The counter receives it (a different amount needs a note), and the driver's run sheet shows the cash as pending until then.
- **Staff for the demo**: a second counter clerk (Divya R) and godown checker (Biju Thomas) are seeded so the staff tables compare people; the persona bar still acts as Anjali and Manoj.

## Phase B: activity log, reports with CSV, godown alerts

- **Activity log (Module L)**, `/admin/activity`, for the Supervisor and the MD. It is also linked from the MD dashboard header and its *Exceptions* card.
  - It is the audit trail every service already writes, newest first. Filters: user, area, date range (Today / 7 days / Month to date / All, or custom), and free-text search over order, invoice, receipt, trip and batch numbers, customer and detail. The filters live in the URL, so a link opens the same view.
  - Each entry shows the user and role, the area, the action and its detail, and the order status before → after. Chips open what it touched: the order, the customer ledger, the trip manifest, the receipt, the stock ledger for a batch, the counter closing or the rules page.
  - **Read-only.** Nothing in the UI or the services edits or deletes an entry; services only append. A test checks that earlier entries never change.
  - **Areas**: Orders, Credit control, Godown picking, Damage & quarantine, Counter sales, Dispatch, Driver & delivery, Collections, Cash & counter, Rules & settings.
  - Entries now carry `refs` (customer, trip, receipt, batch, counter closing) so the log can link them.
  - Two trip-level entries are new: **Manifest created** and **Trip started** (with the start odometer). Every Phase A action was already audited.
  - **Download CSV** exports the filtered log.
- **Reports (Module K)**, `/reports`. The Supervisor and the MD get all six; billing gets the first three, from *Sales desk → Reports*. Each report has a date range (Today / Month to date / Last 30 days / custom), summary tiles, a table with a totals row, and **Download CSV**.
  - **Sales register**: invoice-wise date, invoice no., customer, GSTIN, place of supply, taxable value, CGST / SGST / IGST, round-off, total and payment mode. The CSV adds order no., customer type, B2B / B2C, sale type and freight.
  - **HSN-wise tax summary**: per HSN × GST rate × unit, with quantity, taxable value and tax. HSN value + freight + round-off = the sales register total.
  - **Collections register**: every receipt, split into cash / UPI / card / bank / cheque, with mode-wise and counter / delivery / old-bill totals.
  - **Receivables ageing** (live): per customer, not yet due, 0–7, 8–15, 16–30 and 30+ days past due, outstanding, overdue and the oldest days.
  - **Stock position** (live): godown × batch physical / reserved / quarantined / available, expiry status, and value at the estimated cost.
  - **Damage & quarantine register**: damage-logger entries plus damaged / expired pick shortfalls, at cost.
  - **Totals reconcile with the MD dashboard** for the same dates: sales, invoices, collections, ageing, receivables, overdue, stock, quarantined, near-expiry, damage written off and pick discrepancies. The tests check this for today, month to date and the last 30 days.
  - **CSV** (`src/lib/csv.ts`, no library): RFC 4180 quoting for commas, quotes and line breaks; CRLF; a UTF-8 BOM so Excel shows ₹ and names correctly; amounts as plain decimals (`12916.00`); quantities unpadded (`2.375`). Text starting with `= + - @` gets a leading apostrophe so Excel cannot run it as a formula. It downloads through a Blob link.
  - Reports are pure functions in `services/reports.ts`, taking `{ report, from, to }` validated with Zod. Their columns are plain data, shared by the table and the CSV.
- **Godown stock alerts**, `/inventory/alerts`. A phone tab with a badge count on the bottom nav.
  - **Expiring**: batches within `settings.nearExpiryDays`, or already expired, that are still on the shelf. Each shows days left, quantity on the shelf, reserved and value at cost.
  - **At or below reorder level**: available stock across both godowns against `reorderLevel`, with the shortfall and a per-godown split.
  - A godown switch filters both lists.
  - Tapping a batch opens the damage logger pre-filled with that godown, item, batch and **Expired**. For an expired batch, the free quantity is filled in too.
  - The rules are the dashboard's own: `lowStockItems`, `isNearExpiry` and `expiryState` in `services/dashboard.ts`. The alerts, the stock report and the dashboard always agree.
- **Storage key** moves to `choice-erp-mvp-db-v4`, because audit entries gained links. Older saved demo data is ignored.

## Phase B add-on: compliance documents and godown transfers (14 Oct)

Business rules from the client:
- an e-Way Bill on **every** dispatched bill (no ₹50,000 cap)
- e-Invoices for B2B buyers
- delivery challans **only** for godown-to-godown transfers
- one-click downloads, one merged PDF per kind of document

How the MVP implements them:
- **e-Invoice (Module E).** Every invoice to a GSTIN buyer gets an IRN, Ack number, Ack date and QR on invoice save. That covers dispatch and counter alike.
  - The IRN is the IRP's own formula: SHA-256 of supplier GSTIN + FY (`2026-27`) + `INV` + invoice number. It uses `src/lib/sha256.ts`, a synchronous implementation, because services run inside `transact`.
  - Ack numbers come from a DEMO series. The QR payload carries the fields of the IRP's signed QR in an **unsigned** `DEMO.<base64>.UNSIGNED` token.
  - The invoice shows an IRN strip with the QR, and every document says DEMO.
- **e-Way Bill (Module E/F).** `settings.ewayThreshold` defaults to `0`, meaning every dispatched bill. The supervisor can still raise it.
  - The bill is minted in `createManifest`: Part A from the invoice, Part B from the chosen vehicle (`KL01BR7567` format). Distance comes from the new `Customer.distanceKm`, and dispatch-from is the godown shipping most of the value.
  - Validity is 1 day per 200 km, ending at midnight.
  - Counter sales get no e-Way Bill: the buyer carries the goods.
- **Downloads.**
  - The manifest's **Trip documents** bar gives one merged PDF each for tax invoices (1–3 copies: original / duplicate for transporter / triplicate for supplier), e-Invoices, e-Way Bills, the manifest, and an **All documents** driver bundle.
  - The invoice modal adds per-order **Invoice PDF / e-Invoice / e-Way Bill** buttons.
  - `src/lib/pdf.tsx` renders the sheets in a detached React root, rasterises each A4 page with html2canvas and merges them with jsPDF.
  - Both libraries and `qrcode` are lazy-loaded chunks, so the first page load does not grow.
  - It patches the live document while capturing: html2canvas 1.4.1 mis-measures font baselines under Tailwind's preflight.
- **Godown-to-godown transfers**, `/inventory/transfers` (Godown phone app, badge = in transit):
  - Pick batches from one godown and send them to the other on a vehicle. This issues **`DC-00001/26-27`** plus an e-Way Bill (doc type `CHL`, reason *own use*).
  - Stock leaves `qtyPhysical` at the source on dispatch. When the receiving godown confirms, it lands as the same batch number and expiry.
  - A vehicle out on a trip cannot be used, and free stock (physical − reserved − quarantined) is enforced.
  - Downloads: **Delivery challan** (valued at cost, no tax) and **e-Way Bill**.
  - The challan assumes both godowns share one GSTIN. That holds while CTL issues every document; revisit it if Food Solutions bills separately.
- **Activity log** adds four actions: *e-Invoice IRN generated*, *e-Way Bill generated*, *Transfer dispatched (challan)* and *Transfer received*. The 30-day demo history backfills IRNs and e-Way Bills, so old trips download too.
- **Storage key** moves to `choice-erp-mvp-db-v5`.

## Go-live: company master and document numbering (16 Oct)

Two more tabs under **Rules & settings** (`/admin/settings/…`):
- **Company master** (supervisor edits, MD views): every print field for each company, including the new **PAN** and **bank branch**. The invoice footer always shows PAN, bank, branch, account and IFSC.
  - Zod rules in `companyInputSchema`: GSTIN 15 characters, starting with the state code, with the GST check digit verified; PAN = GSTIN characters 3–12; IFSC `AAAA0XXXXXX`; FSSAI 14 digits.
  - **Masking rule:** GSTIN, PAN and account number are stored masked with `*` in the repo and the public demo. A masked value is accepted only when it is unchanged. Full values typed here stay in this browser's local storage only.
  - The activity log records `COMPANY_UPDATED` with the changed field **names** only, never values.
- **Document numbering** (supervisor only): next number for FW, FR, RCT and DC with a live preview. A new value must be above the highest number already used this financial year (invoices, opening bills, receipts, challans), so FR cannot go back to 03008. Changes log `NUMBERING_CHANGED`, e.g. `FR next 3009 → 3150`.
- Seed: `series.FR` starts at **3009**, so the demo counter sale is **FR-03009** and the Jade Wok delivery **FR-03010**. FW and RCT numbers are unchanged.
- **Storage key** moves to `choice-erp-mvp-db-v6`.

## C1: security load check, recheck, edits until release, driver cheques (22 Oct)

Batch C1 of the 18-point post-MVP change list.

- **Dispatch in three steps** (`services/dispatch.ts`, `services/security.ts`):
  1. **Assign** (billing, Dispatch board): verified delivery orders go onto a vehicle and driver with the stop order and freight. Orders and trip are **LOADING**. No invoice, IRN or e-Way Bill yet; the stock stays reserved. Vehicle and driver are busy from here.
  2. **Security load check** (new **Security** persona, Vinod S, phone app at `/security/trips`): every order's lines with item, batch, quantity and unit. Security ticks each line as loaded, or flags it **short** (with the count on the truck) or **missing** with a reason, which sends that order to **RECHECK**. **Sign off load check** is enabled only when every order is on the truck with every line ticked; orders and trip become **LOAD_CHECKED**. Only a `SECURITY` user can tick or sign off (separation of duties).
  3. **Release** (billing, one click on the loading bay): only for a load-checked trip. This is the old manifest logic: invoices minted in stop order (FW/FR), IRN for B2B buyers, an e-Way Bill per order with the vehicle as Part B, credit charged to account. Orders become ASSIGNED_TO_VEHICLE (shown as **Released**), the trip **STAGED** (shown as **Released**), and the Trip documents downloads appear. The driver can start only after release.
- **Recheck** (`requestRecheck`): godown (picking queue → *Picked, not yet released*, or the pick screen), billing (order detail) and security, on VERIFIED, LOADING or LOAD_CHECKED orders. The order shows in the picking queue with a **Recheck** badge and the reason; the godown re-verifies every line with the normal pick screen. Clean → back to staging or onto its truck (security re-checks it); a confirmed shortage → the normal discrepancy flow to billing.
- **Edits until release** (`adjustOrder`, reused from discrepancy resolution; *Edit order* in the order detail opens order entry in edit mode): change quantity or rate, remove lines, add items, in any status before release (a counter pickup until it is paid). Untouched lines keep their batch, reservation, verification and load tick; a rate-only change re-prices without a re-pick; changed and new lines are re-reserved (FEFO, available-stock guard, split across godowns) and go back to the godown (*Re-pick 1 of 2*). An order on a truck stays on it; security re-checks it. A higher total re-runs the credit check (an approved override still covers up to the approved amount). The audit entry lists each change, old → new. The discrepancy re-submit uses the same rule, so in Scenario 1 only the changed Chackai line is re-picked.
- **Revoke from truck** (loading bay or order detail): before release, back to dispatch staging as VERIFIED (freight and ticks cleared). The truck's remaining load must be signed off again; a trip with no orders left is **CANCELLED** and frees the vehicle.
- **Locked after release.** Edit, recheck and revoke buttons are hidden once the order is invoiced, and the services refuse with a clear error (e.g. *"ORD-2026-0001 was released on TRIP-2026-0045 as FW-05696/26-27; it can no longer be edited."*). Trip start therefore finds nothing editable.
- **Cash & Carry for every customer.** `defaultPriceLevel` is `Cash & Carry` for all eight customers; order entry starts from it and billing can pick another level per order. Every demo figure changed (Scenario 1 ₹11,067 → ₹9,765, Scenario 5 ₹1,481 and ₹1,890, sales today ₹13,504, collected ₹82,258 at day end…); see the demo script.
- **Driver cheques.** Delivery collection adds **Cheque**: 6-digit number, bank, date and a **mandatory photo** (same camera/file input and compression as the POD, `processChequePhoto` in `lib/pod.ts`, with a *Sample cheque* fallback). The cheque shows on the delivery receipt and invoice, the order detail (with the photo), the collections register (*Cheque no. · bank · date* column) and the activity log. Driver cash stays **cash only**: trip close, the run sheet and the counter list the trip's cheques separately, and the handover card shows them (with photos) for the receiver to check. A cheque-only trip hands over with ₹0 cash.
- **Activity log.** New area **Security & loading**: assigned for loading, trip assigned, recheck requested, load line flagged, security re-check needed, load checked, load check signed off, revoked from truck, trip cancelled. Dispatch has *Invoiced & released* and *Trip released* (which replaces *Manifest created*). Order entries now carry the status they leave (`AuditEvent.status`), so before → after replays exactly however an edit or recheck routes the order; older entries and the demo history fall back to the action.
- **Dashboard and history.** Order-flow tiles add Recheck, Loading and Load Checked; Fleet adds *Loading*. *Verified → dispatched* now ends at billing's release (the invoice). The 30-day demo history records each trip's assignment, load check (Vinod S) and release, prices each order at its customer's default (Cash & Carry), and still leaves every opener figure unchanged.
- **Storage key** moves to `choice-erp-mvp-db-v7`; the draft-order store to `choice-erp-draft-order-v3` (its default price level is Cash & Carry).

## C2: several roles, collectors, the change float, handovers, crew board, product codes (22 Oct)

Batch C2 of the 18-point post-MVP change list.

- **Several roles per person** (`services/roles.ts`, `store/session.ts`). `User.roles` replaces `User.role` (`roles[0]` is the primary role). The persona bar picks the **person** and, for someone with several roles, the role they **act as**; menus and the home screen follow the acting role. `RoleGate` and the service gates (`requireRole`: supervisor masters, the security load check, counter actions, codes, handovers; `fleet()` drivers; dashboard staff tables) check the roles the person **holds**; opening a screen of another held role switches the acting role to it. Supervisor and MD keep access to every screen.
  - The app sends the acting role with every call (`setActingRole`, like a request header). **Audit entries record it** (`AuditEvent.role`): the role a gate accepted, else the acting role if held, else the primary role. The activity log shows *as Godown*, *as Security*, …
  - **Staff & roles** (`/admin/staff`, supervisor): tick roles per person. At least one role; the MD's Management role can be neither granted nor removed; a supervisor cannot drop their own supervisor role. Logged as `ROLES_CHANGED`. Seed: Biju Thomas holds Godown + Security.
- **Trip collector and cash custody (point 10)** (`services/counter.ts`). Billing picks who collects each trip's driver cash on the Dispatch board: the **billing counter** (default, one step as before) or a staff member (not billing, who is the counter; not the trip's driver; not the MD). After the trip closes the collector sees *Cash to receive from drivers* on their own screen and confirms the amount (note if different). The cash is then in their custody (*Cash you hold for billing*) until billing confirms receipt on the counter closing screen (same note rule); only then is it driver cash in the closing. `CashHandover` keeps both steps (`amount`/`receivedBy`/`at`, then `billingAmount`/`billingReceivedBy`/`billingAt`). The MD dashboard shows cash held per person (drivers and collectors). Audited as `CASH_HANDOVER` and `COLLECTOR_CASH_RECEIVED`.
- **Change float kept out of the books (point 14).** `settings.changeFloat` (₹4,000, on *Rules & settings*; a change applies from the next opening) replaces the carried-forward float. The counter **opens** with a float count by denomination that must total the float (`COUNTER_OPENED`); at **closing** the clerk sets the float aside by denomination (must total the day's float) and counts the rest as collected cash. Expected = counter cash sales + old-bill collection cash + driver cash received by billing − expenses; the variance is on collected cash only, so a missing note is a collected-cash shortage; everything counted goes to the MD. The demo history follows the same model. Scenario 9's expected cash is now **₹31,048** (was ₹33,048); the handed-to-MD figure is unchanged at ₹30,948.
- **Crew board (point 15)** (`services/crew.ts`, `modules/staff/CrewBoard.tsx`): a read-only **Crew** tab in the godown, security and driver apps (which gain a bottom nav) and *Crew board* in billing's sidebar. Today's orders and trips by stage, with customer, area, phone, vehicle, driver and trip number. Each order card opens its **items** (code, name, quantity and godown; the ordered quantity beside a short pick) and each trip card a **load list** summed per product, so anyone free can help pick or load. It is built field by field and carries no prices, totals, credit or balances; a test scans it for money fields. It fits 375 px.
- **Responsibility handover (point 16)** (`services/duties.ts`). One light responsible-person field per stage: `billingOwnerId` (billing stages; defaults to the clerk who raised the order), `pickerId` (a pick or recheck, **claimed** by a godown person), `securityId` (a load check, claimed or taken by the first tick) and the trip's `driverId` (before the start only, to a driver with no other open trip). The responsible person sends a request to a named colleague with a reason; the receiver accepts or declines on their screen (the *my desk* panel); until then the sender stays responsible. The supervisor can **force** a pending request on Staff & roles. The MD can neither send nor receive, and the receiver must hold the stage's role. A claimed pick or load check can only be worked by its holder. Everything is audited in the new *Staff & handovers* area.
- **3-letter product codes (point 17)** (`services/shortcodes.ts`, *Sales desk → Product codes*). `StockItem.shortCode`: exactly 3 letters A–Z, upper case, unique; billing or the supervisor sets or clears it, and **Suggest** derives an unused code from the name. Every demo product has one (`MFF`, `FFS`, …). The order-entry search and `lookups.searchItems` match the code, name or SKU with an **exact code match first**; the code chip shows beside product names in billing.
- **Storage key** moves to `choice-erp-mvp-db-v8`; the session store to `choice-erp-session-v2`.
- **Theme from the client's seed colour #B5E0EF** (`tailwind.config.js`): Material 3 tonal palettes generated with `@material/material-color-utilities` (not an app dependency). `brand` and `sky`/`blue` = primary P (teal-blue), `slate` = neutral variant NV, `violet` = tertiary T (lavender), `teal` = T for the driver app (lavender header); each shade keeps the tone of the Tailwind shade it replaces, so contrast is unchanged. Status colours (emerald, amber, rose) stay standard; page background is neutral N tone 96.
- **Typefaces and type scale** (Material 3 roles, bundled via `@fontsource-variable/*` so they work offline): **Inter** for body text, tables and amounts (`font-sans`); **Plus Jakarta Sans** for headings (`h1`–`h3` automatically), page and phone-header titles, KPI values and big ₹ figures (`font-display`); **JetBrains Mono** for document, trip and vehicle numbers and product codes (`font-mono`). M3 type-scale tokens in `tailwind.config.js` (`text-headline-sm`, `text-title-md`, `text-label-sm`, …) are used by the shared pieces (page header, section titles, modal titles, KPI tiles, stats, badges, form labels, table headers, nav); 11 px (`label-sm`) is the smallest text anywhere.
- **Type tints** (`order` / `trip` / `alert` / `cash`, classes `tint-*` in `index.css`): orders = primary, trips & deliveries = tertiary, problems (recheck, short pick, discrepancy, alerts, damage) = error red, cash & collections = secondary at tone 90; table headers and activity-log rows follow the same mapping.

## E: purchase and stock-take (23 Oct)

Batch E of the post-MVP change list: point 18 (purchase) and point 11 (stock-take reminders).

- **Purchase role.** `UserRole` gains `PURCHASE`. **Divya R** holds Billing + Purchase (the persona bar has a 🧾 **Purchase** desk and Divya gets *Acting as Billing | Purchase*). Purchase work is gated by `requirePurchase` (`PURCHASE` or `ADMIN`): the supervisor can do it too. Acting as Purchase, the desktop shell shows only the **Purchase** group (`/purchase/…`): Purchase orders, Receiving, Supplier bills, Supplier payments, Suppliers, Reports. The supervisor and the MD see the same group (the MD read-only).
- **Suppliers** (`services/purchase.ts`, `/purchase/suppliers`). Name, GSTIN (the existing check-digit rule in `supplierSchema`; its first two digits are the state, and an inter-state supplier's bills carry input IGST), address, phone, e-mail, payment terms in days and an opening payable carried from Tally (stored as an `OPENING/<code>` open bill, changeable only while nothing is paid against it). Five DEMO suppliers are seeded (frozen chicken, oils, fries, sauces — Coimbatore, Tamil Nadu — and dairy) with synthetic GSTINs that only carry a valid check digit. The masked CTL values are untouched.
- **Purchase orders** (`/purchase/orders`). Supplier, receiving godown, expected date, lines (item, quantity, rate defaulting to `lastPurchaseRate`, GST), totals through `lib/calc.ts` exactly as sales. Number `PO-00001/26-27`. A PO whose total is **above** `settings.poApprovalLimit` (₹50,000; *Rules & settings*) must be approved by the supervisor (**Purchase approvals**, approve or reject with a note) before it can be **marked sent**; at or under the limit it is sent straight away. Statuses: Draft → (Awaiting approval → Approved) → Sent → Partly received → Received, or Short-closed (with a reason) / Cancelled (before anything arrived). Editing an awaiting or approved PO takes it back to draft and clears the approval. No e-mail: **PO PDF** (`PoSheet`, the existing `lib/pdf.tsx` pipeline and sheet style) is what goes to the supplier.
- **Receiving in two steps.** (1) **Arrival** (`recordArrival`; purchase, the godown or the supervisor): the supplier's delivery note / invoice number and date and the quantities delivered against a sent PO, numbered `GRN-00001/26-27` and **assigned to a godown person**; quantities above what the PO still has open are flagged (*excess flagged*). Nothing enters stock yet. (2) **Inspection** (`inspectGrn`, godown phone app → **Receive** tab with a badge, 375 px, 48 px targets like PickVerify): only the assignee (purchase can reassign) checks **every line**: quantity received, batch and expiry from the label (required; chips offer the batches already on the shelf), condition, and accepted vs not accepted with a reason (damaged, wrong item / brand, short expiry). Excess over the PO is never accepted and is recorded as `EXCESS` automatically. **Only the accepted quantity enters stock**, as a new batch or the existing batch with the same number (and the same expiry) at the PO's godown; the item's `lastPurchaseRate` becomes the PO rate. Expired goods cannot be accepted. Pending = ordered − accepted, so a PO stays **Partly received** until later notes complete it (goods not accepted stay pending until replaced or the PO is short-closed). Godown alerts and stock views read the batches live; low-stock alerts and the dashboard's low-stock card show the quantity **on order** (pending on sent POs).
- **Not accepted goods** never enter stock; they are recorded on the receiving note for the supplier. **Purchase returns and debit notes are a later phase.**
- **Supplier bills** (`services/payables.ts`, `/purchase/bills`). Entered against one or more inspected, unbilled receiving notes of one supplier: bill number and date, lines (pre-filled with the accepted quantities at PO rates and GST), taxable value, input CGST / SGST / IGST, total; internal reference `PB-00001/26-27`; due date = bill date + the supplier's terms. The **3-way check** compares PO rate × accepted quantity with each billed line and flags **quantity**, **rate** and **GST** differences (and the printed total, if entered) with their value effect, split so they add up to billed − expected. A flagged bill is payable once purchase adds a note (*Difference noted*) or the supervisor accepts it (*Difference accepted*); until then it is *Awaiting supervisor* and payments skip it. An unpaid bill can be cancelled (its notes can then be billed again).
- **Supplier payments** (`/purchase/payments`, or **Pay** on a supplier). Cash, bank (UTR required) or cheque (6-digit number), full or part, oldest-first or to the bills ticked — `allocatePayment` from customer collections, generalised. Advances are refused. Numbered `PAY-00001/26-27` with a **payment voucher PDF**. **Cash comes out of the billing counter drawer:** `counterDay` lists the day's cash supplier payments and `closeCounter` adds each as a cash-expense line labelled with its voucher (`CashExpense.paymentId`), so expected collected cash goes down by the same amount; a cash payment is refused once today's counter is closed. The ₹4,000 float model is untouched.
- **Supplier ledger and payables ageing** (`/purchase/suppliers/:id`): opening balance and bills on the Cr side, payments on the Dr side, a running balance that closes at the open bills' total; ageing by days past due (not due / 0–7 / 8–15 / 16–30 / 30+), the customer buckets reused.
- **Reports** (`services/reports.ts`, CSV via `lib/csv.ts`): **PO ledger** (per PO sent in the range and line: ordered, received, not accepted, accepted, pending, short-closed, values at PO rates), **Purchase register** (bills by bill date with input tax), **Payables ageing** (snapshot), **Supplier payments register** (cash from the counter / bank / cheque), and **Stock variance register**. Purchase gets the first four at `/purchase/reports`; the supervisor and the MD get all eleven reports.
- **MD dashboard**: a new **Purchase & payables** card — payables and overdue (the payables ageing below them), POs awaiting approval, receiving notes awaiting inspection, bill differences and stock counts waiting. Every existing tile and figure is unchanged.
- **Stock-take reminders (point 11)** (`services/stocktake.ts`). The supervisor schedules counts (**Supervisor → Stock-take**): scope items, a product group (`StockItem.group`, new) or a whole godown; every week / 2 weeks / 4 weeks; start date; the godown person who counts. The godown app's **Counts** tab badges counts due. The count is **blind**: `countSheet` is built field by field (item, batch, expiry, counted quantity) and never carries the system quantity — a test checks it. On submit the system snapshots `qtyPhysical`, computes each batch's variance and rolls the schedule's next due date forward; a count with no variance closes by itself, otherwise **every adjustment waits for the supervisor** (approve or reject with a note). An approved adjustment changes `qtyPhysical` only (`counted − system` applied to today's figure), never below reserved + quarantined; reserved and quarantined stock are never touched. Numbered `SC-00001/26-27` (not editable).
- **Audit & numbering.** New activity-log areas **Purchase** and **Stock-take** with readable labels (*Purchase order saved*, *PO approved*, *Goods arrived (receiving note)*, *Stock received* with its batch, *Goods inspected*, *Supplier bill entered*, *Bill difference accepted*, *Supplier paid*, *Stock count submitted*, *Stock adjusted (count)*, …). Entries carry supplier / PO / GRN / bill / payment / count refs, and the log shows supplier and document chips. **Document numbering** adds PO, GRN, PB and PAY with the same guard (never back to a used number).
- **Demo history** (`data/purchaseHistory.ts`, after the sales history): five POs (one approved above the limit, one partly received, one short-closed after 4 leaking bottles were not accepted), five receiving notes, five bills (one with a noted quantity difference) and three bank / cheque payments. Receipts went into existing seed batches with the same expiry and at current rates, so stock, cost estimates and every existing figure are identical; no cash left the counter, so past closings stand. History numbers carry an H marker (`PO-H0001/26-27` …), so the demo script mints PO-00001 etc.
- **Godown phone nav** now has eight tabs (Pick queue, Receive, Counts, Alerts, Transfers, Damage, Stock, Crew); above six the bar scrolls sideways at 375 px, each tab keeping a 64 px target.
- **Storage key** moves to `choice-erp-mvp-db-v9`.

**E round 2 (24 Oct): polish and integration**

- **Note dialog** (`store/noteDialog.ts`, `components/NoteDialog.tsx`): `askNote()` opens one in-app dialog for every approve / reject / accept / cancel / short-close / recheck / revoke note, across purchase, stock-take, billing, the godown and security. No `window.prompt` remains. A required note can't be confirmed blank; Escape closes only the dialog.
- **Badges for the person:** the godown phone's Receive and Counts badges, and the Counts header, count only what is assigned to the person (*for you*); someone else's card keeps a solid background with its text faded.
- **Reorder from low stock** (`services/reorder.ts`): each low-stock item with the supplier on its latest PO that went out, the last purchase rate and a suggested quantity, 2 × reorder level − available − on order, rounded up to the unit, 0 when open POs cover it. **Purchase orders** shows *Low stock to reorder* grouped by supplier with **Raise PO** per supplier; the MD dashboard's low-stock card and the supervisor's Stock ledger offer **Raise PO** per item to whoever holds Purchase or Supervisor. `/purchase/orders/new?items=…&supplier=…` pre-fills the editor.
- **Expected deliveries:** the godown's Receive tab lists sent / partly received POs due today or overdue, with what is still pending per line.
- **Item movement history** (`services/movements.ts`): every change to an item's physical stock from the records that made it (receipts, sales invoices, pick shortages, transfers out and in, approved count adjustments), with damage in its own *quarantined* column. Opening = physical now − the movements, so it always closes at the shelf. A **Movement history** button on every Stock ledger card (desktop and godown phone), per godown or both.
- **Demo history:** PO-H0004 (Coimbatore sauces, Pattom) is now delivered 32 days ago, before the sales history starts, so Pattom never sells stock it hadn't received; its bill date (8 days ago), the payables and every dashboard figure are unchanged.

## D: trip overrides, yards and vehicle location, offline mode (26 Oct)

Batch D of the post-MVP change list. Automatic route grouping is not part of it.

- **Supervisor overrides on trips on the road** (`services/overrides.ts`; Dispatch → *On the road*). Only the supervisor (ADMIN), only on a trip that has started, and every override needs a reason (the dialogs refuse a blank one). Billing sees the list read-only. Logged in the activity log's Dispatch area as *Trip override: …*.
  - **Add a stop:** a verified delivery order (or one returned to the depot) goes onto the truck. The supervisor's confirmation stands in for the gate's load check: the lines are marked loaded and the log says *loaded outside the gate check*. Then it is released exactly as billing's release would: FW/FR invoice, IRN for B2B, an e-Way Bill with **this trip's vehicle** as Part B, credit charged to account; optional freight. It gets the next stop number, shows on the driver's run sheet and is Out for Delivery.
  - **Return to depot:** an undelivered stop leaves the trip as **`RETURNED_TO_DEPOT`** (new status, *Returned to depot*). It keeps its invoice, IRN and e-Way Bill and its stock stays billed (the goods are back, already invoiced), so sales and every report stay as invoiced. It cannot be edited or rechecked. It waits at the dispatch bay (with a badge) for another trip; assigning it keeps its invoiced totals and freight; the new trip's normal security load check covers it; and **release mints nothing for it: only the e-Way Bill's Part B** (vehicle number and *Part B updated* time) changes, logged as *e-Way Bill Part B updated* and *Out again (already invoiced)*. Taking it off a truck that is still loading sends it back to the depot (not to staging).
  - **Move:** an undelivered stop goes to another trip that is loading, load-checked, released or on the road, as its next stop. To a trip on the road or released, Part B moves to that vehicle now (a released trip records it as loaded outside the gate check); to a trip still loading or load-checked, the order joins that trip's load check (a signed-off load must be signed off again) and Part B follows at its release.
  - Both run sheets update, and the driver's run sheet lists stops taken off by the supervisor (*Changed by the supervisor*). Cash on delivery follows the order: the driver who delivers it collects, so the cash is on that trip and goes to that trip's collector.
  - Dashboards: order flow counts *Returned to depot*; Exceptions adds **Trip overrides** (added / returned / moved). The crew board shows returned orders under *Verified · staging* marked as returned (no new stage, so the board's columns are unchanged). The activity log replays the new status.
- **Yards and vehicle location** (`services/yards.ts`). Seeded **Yard 1–4** (placeholder names); `Vehicle.currentYardId` seeded (Bolero Yard 1, Tata Ace Yard 2, Dost Yard 3).
  - **Every journey records two yards chosen by the person doing it:** *taken from* when the driver starts a trip (beside the start odometer) or the godown dispatches a transfer, and *parked at* when the driver closes the trip or the godown receives the transfer (both required). Parked at becomes the vehicle's current yard. A taken-from yard other than the recorded one is accepted and **flagged** as a location mismatch (`KL-01-BR-7567 recorded at Yard 2, taken from Yard 3 (TRIP-…)`) in the activity log and the MD dashboard's Exceptions.
  - **Only the supervisor** adds, renames and removes yards (remove only when no vehicle is recorded there; removed yards are kept inactive so history keeps the names) and corrects a vehicle's yard by hand with a reason (`YardCorrection`).
  - **Fleet board** (`/admin/fleet`, supervisor and MD; *Fleet board* in the Management group; a **Fleet & yards** card on the MD dashboard): each yard with its vehicles and state (free, loading, load checked, released), what is on the road (trips, and transfers in transit), and per vehicle the **location history** (date, trip / challan, person, taken from → parked at, corrections, mismatches highlighted).
  - The Dispatch and transfer vehicle lists show each vehicle's yard. A vehicle on a G2G transfer in transit is now busy for trips too (and for another transfer), so a vehicle is on one journey at a time.
  - **Demo history:** each historical trip is taken from where the vehicle was last parked and parks where the next one starts, ending at the seeded yard: no mismatch. It is a deterministic pass that draws nothing from the history's random generator, so no existing figure changes.
- **Offline mode (demo level).**
  - **Installable PWA:** `public/manifest.webmanifest`, icons (any + maskable), and a hand-written service worker (`pwa/service-worker.js`). `vite build` runs `pwa/plugin.ts`, which writes `dist/sw.js` with the exact list of build files to precache (HTML, JS, CSS, fonts, icons, the lazy PDF chunks) and a version hash. **Why not `vite-plugin-pwa`:** one small worker with no Workbox runtime or extra dependency tree to pin against Vite 5, and the update prompt is the app's own. Pages are network-first with the cached app shell as the fallback (so every route opens offline); hashed `/assets/*` are cache-first. The dev server never registers the worker.
  - **Updates:** a new build installs alongside and waits; the app shows **New version available · Reload** (`store/appUpdate.ts`), which activates it and reloads. It checks for a new build every 30 minutes and when the app comes back to the foreground.
  - **Installing it.** Browsers offer *Install* only on HTTPS or `localhost`, and only for the production build (the dev server on :3000 never registers the worker).
    - **PC:** `npm run build && npm run preview`, open `http://localhost:4173` in Chrome or Edge → the install icon at the right of the address bar (or **⋮ → Cast, save and share → Install page as app**). It opens in its own window with a Start-menu shortcut.
    - **Phone:** use the Vercel URL (HTTPS); a phone cannot install from the PC's LAN address over plain HTTP. **Android Chrome:** **⋮ → Add to Home screen / Install app**. **iPhone Safari:** **Share → Add to Home Screen**.
    - **Uninstall:** in the app's **⋮** menu (PC), or long-press the icon (phone). The installed app has its own demo data (`localStorage` per origin), separate from the dev server's.
  - **Vercel:** `vercel.json` serves `sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` (and `Service-Worker-Allowed: /`), the manifest as `application/manifest+json`, `index.html` with `no-cache` and `/assets/*` as immutable; the SPA rewrite to `/index.html` excludes `sw.js`, the manifest, icons and assets.
  - **Connection state** (`store/network.ts`) follows `navigator.onLine` and the online / offline events. **Simulate offline** (in the phone apps' connection sheet, per tab) behaves exactly like a lost connection: it makes `navigator.onLine` read false and fires the offline event.
  - While a tab is offline the mock API refuses writes as a failed request would (`OFFLINE`, nothing half-saved), and it does not pick up other tabs' changes until it is back online; it then reloads the saved data before replaying anything.
  - **Phone apps queue their writes** (`lib/outbox.ts`, `store/outbox.ts`) in a persisted outbox and replay them in order when back online: driver start (with the taken-from yard), delivery (POD photo, payments, cheque photo), close (with the parked-at yard); godown pick verify, recheck, receiving inspection, stock count, damage log, transfer dispatch and receipt; security ticks, flags, recheck and sign-off. Each queued item shows **Will sync**; the header pill shows the count; the sheet lists the items. Screens treat a queued start as started and a queued delivery as done so work carries on (no other optimistic data). A replay the service refuses shows **Couldn't sync** with the error and **Retry / Discard**, and blocks only that tab's later items; a successful item is removed before the next runs, so nothing replays twice; nothing is dropped silently. Starting a stock count needs a connection (counting an open one does not).
  - **Desktop screens** (billing, purchase, supervisor, MD) pause saving while offline: a banner says so, and buttons that save (primary / success / danger / warning, and the secondary ones that save) are disabled with *Offline: saving is paused until the connection is back*; reading, printing and downloads still work.
  - **Single device.** The outbox lives in this browser; each tab counts as one device (a phone tab beside a desktop tab), so a tab replays only its own items (a closed tab's items are taken over by another online tab after 45 s). **Real multi-device sync needs the Phase 2 backend.**
- **Also:** the MD dashboard's grids no longer widen past a 375 px screen (the *Top 5 overdue risk* table made the receivables row 566 px wide).
- **Storage key** moves to `choice-erp-mvp-db-v10`; the outbox uses `choice-erp-outbox-v1`.

## F: scan & identify, customer e-mail (27 Oct)

Batch F of the post-MVP change list: point 13 (scan & identify) and point 12 (e-mail to customers). Confirmed 26 Oct with two decisions: the **reading** of a document is simulated ("fake it") and everything after it is real; e-mail is built production-ready with **delivery off**.

**Scan & identify.** One engine and one screen serve both desks:
* **Sales desk → Scan order** (`/billing/scan`, billing and the supervisor) turns a customer's handwritten order, chat screenshot or typed list into a **draft sales order**.
* **Purchase → Scan bill** (`/purchase/scan`, purchase and the supervisor) turns a supplier's tax invoice into a **supplier bill**.

How it works:
- **Reading (simulated)** sits behind `DocumentReader.read(input) → Extraction` (`services/reader.ts`).
  - Inputs: upload a photo (JPEG / PNG / WebP, downscaled to a 1400 px JPEG and kept as a data URL), take one on a phone, upload a PDF (up to 1.5 MB), or pick one of the **three built-in samples** in `public/samples/`: a handwritten notepad order from Hotel Sea Pearl, a WhatsApp order from SEABREEZE CAFE, and Kerala Cold Chain Poultry's tax invoice `KCC/26-27/0457`.
  - A sample returns its fixture (`data/scanSamples.ts`), which is exactly what is written on it. Any other file gets a plausible, deterministic reading made from the masters.
  - Every scan screen says **Reading is simulated in this build**. A real OCR / vision provider replaces `documentReader`; nothing downstream changes.
- **Registering a scan saves nothing else.** The document, what was read, who scanned it and its status are kept as `SCN-00001/26-27`. Statuses: **Read** (everything matched with confidence, waiting for a person to confirm), **Needs review**, **Converted**, **Discarded**. The order or bill exists only once a person confirms the review.
- **Matching engine** (`services/matching.ts`, pure functions, unit-tested). Each line gets a **confidence** (0–1) and the **reason**, both shown on screen.
  - First a written **3-letter code** (upper case, or a short line such as *mff 20 kg*) or a **SKU**.
  - Otherwise the **name**, word by word: prefixes, shorthand such as *chkn*, small spelling slips; the product group counts as a weaker hint.
  - Unclear handwriting lowers the confidence (the reader's legibility). Two close candidates, or a code whose line clearly names another product, count as ambiguous.
  - At or above **80%** a line is taken as read. Below it a person chooses: the best guess is pre-selected and needs **Confirm**; the picker is keyboard-first, with the engine's candidates first, then code / name / SKU search.
  - **Units** are converted into the item's own unit: kg ↔ g, litres, packs ↔ Nos, dozens, and pack sizes read from the item name (*2 kg* of a 200 g sauce = 10 Nos; *6 nos* of a 1 kg mayo = 6 Kg). A box / case size, an unknown unit or a part pack is left for a person.
  - The customer is matched by **GSTIN, phone (last 10 digits) or name** (area as a weaker hint); the supplier by GSTIN, phone or name.
- **Rates.** A customer order is priced at the customer's price level (**Cash & Carry** by default; changing the level re-prices), with any rate the customer wrote shown beside it (*Written ₹135.00; Cash & Carry price is ₹141.00*). A supplier bill keeps the billed rate and shows the PO rate (*the 3-way check will flag it*).
- **Customer order → draft.** Confirming (**F4**) saves a **DRAFT** through order entry's own rules (`saveDraftInTx`: customer, item-master GST, units, wanted-by, place of supply), each line from the godown with the most free stock, and opens it in **order entry**. Billing reviews it and submits as usual: the **stock guard and the two-stage credit check** apply there. Nothing is reserved before that.
- **Supplier bill → bill.**
  - The engine finds the supplier's inspected, unbilled **receiving notes**: by the invoice / delivery-note number on the GRN first, else by items. It maps each line to its PO line.
  - Confirming runs the **existing bill service** (`enterBillInTx`): the duplicate bill-number refusal, the **3-way check** (quantity, rate, GST and, if *Check against the printed total* is ticked, the printed total) and supervisor acceptance apply exactly as for a typed bill.
  - A line not on the receiving note must be left off; its value then shows in the total difference. A bill number already entered is flagged on the review screen.
- **Every line is accounted for:** converted, or **left off with a reason** (kept with the scan). The scan records how each line ended up: *as read*, *chosen or changed on review*, or *left off*.
- **Unmatched lines → New product** (`NPR-0001`):
  - Name, unit, GST rate, HSN and an optional 3-letter code are pre-filled and editable. GST / HSN come from the document when printed; otherwise they are suggested from the name and labelled *check before asking*.
  - Validation: GST slab 0 / 5 / 12 / 18 / 28; HSN 4, 6 or 8 digits; the code 3 letters and unused (items and pending requests); the name not already on the item master or already asked for.
  - The request waits on **Purchase → New products** (badge) for **purchase or the supervisor, never the person who asked**. The approver sets the purchase rate and the Cash & Carry price (every level starts at it; MRP optional) and approves, which creates the product as the next `CTL` SKU, or rejects with a reason. An approved product resolves the scanned line by itself.
- **Choices on the review screen are not saved** until you confirm: leaving the page starts the review again from what was read. New-product requests are saved.
- **Activity log:** a new area, **Scanned documents**: *Document scanned*, *Scanned document confirmed* (how many lines were as read / chosen / left off), *Scanned document discarded*, *New product asked for / approved / rejected*, with links to the scan or the request. The order's own trail records *Draft saved from scanned document SCN-…*, and the bill's *Supplier bill entered* names the scan.

**Customer e-mail (production-ready, delivery off).**
- **Customers** have an **e-mail** address (optional, validated, stored lower case). Billing or the supervisor sets it on the customer ledger or the *Customers without e-mail* list (`CUSTOMER_EMAIL_CHANGED`). The seed gives five customers `.demo` addresses and leaves The Jade Wok, the counter's cash account and Saatvik without one on purpose.
- **Events** are queued **inside the same save** as the business action:
  - **Invoice copy:** at release, a stop added on the road, a counter sale or pickup; the invoice PDF's name attached.
  - **Payment receipt:** counter, delivery and collection receipts.
  - **Credit-limit warning:** outstanding at or above the warning % (80 by default); once until the customer pays again. **Credit hold:** a credit order held for the supervisor.
  - **Delivery confirmation:** with the POD photo attached.
  - **Notices** from the supervisor: to all customers, customer types, or chosen customers, previewed first.
  - **Scheduled:** **overdue reminders** at 7 / 15 / 30 days past due, once per bill per stage (a bill first seen at 47 days gets the 30-day reminder only), and **last month's statement** for every credit customer. They run when the app starts and every 15 minutes (a server cron in Phase 2); the supervisor also has *Check reminders now*.
  - Dedupe keys (`INVOICE:<order>`, `OVERDUE:<bill>:<stage>`, `STATEMENT:<customer>:<month>`…) make sure an event never queues twice.
- **Templates and settings** (supervisor only, **Supervisor → Customer e-mail**, `/admin/email`):
  - One template per event: editable subject and body with **merge fields** (`{customer}`, `{amount}`, `{invoiceNo}`, `{dueDate}`, `{company}`…; each event offers its own, inserted at the cursor), a **live preview with real data** (the latest invoice, receipt, the most overdue bill…), and **reset to default**. Unknown fields, fields another event uses and broken braces are **refused on save**.
  - Settings: sender name, no-reply address, reply-to, footer, one **switch per event**, the credit warning % and the reminder days.
  - A switched-off live event is recorded as *Skipped: switched off*. Switched-off scheduled e-mails are not evaluated, so switching one on picks up what is due.
- **Outbox** (`/billing/email`; billing and the supervisor, the MD read-only):
  - Filter by event, customer and status. Each e-mail opens in full: from, reply-to, to, subject, the body with its footer, attachments (and the POD photo), who raised it, and every status change.
  - Statuses: **Queued** → **Not sent: delivery not configured** (shown honestly), **Skipped** with the reason (no address, or switched off), and, once a provider is connected, **Sent** or **Failed**.
  - The supervisor can **Queue again**: not-sent or failed mail, or a skipped one once the customer has an address.
- **Sender** (`services/mailSender.ts`): `MailSender.send(mail) → { ok, providerMessageId } | { ok: false, retryable, code, message }`.
  - Today's sender returns *Delivery not configured*, which is permanent.
  - The dispatcher claims each message (**Sending**) before sending, so two runs never send it twice; retries temporary failures with **backoff** (1 min, 5 min, 15 min, 1 h, 6 h; **5 attempts**, then Failed); and passes the outbox id as the idempotency key.
  - **Connecting Resend or SES in Phase 2 is a one-file change** to `mailSender.ts`.
- **Audit:** the outbox is the record of every automatic e-mail (who raised it, when, each status change). People's actions (settings, templates, notices, addresses, re-queues) and each scheduled run are in the activity log's new **Customer e-mail** area.

**Also:**
- **Demo history** adds **GRN-H0006** (PO-H0006: Kerala Cold Chain → Pettah, 12 nuggets and 4 breast packs, 2 days ago, inspected, not billed) for the sample tax invoice. Its goods were already in the seed's stock, so every existing figure is unchanged.
- **Demo history: PO-H0004's sauces are 600, not 1,200.** Pattom holds 90 and the 30-day sales history sells 716–1,110 of them depending on the weekday, so a 1,200 delivery made the stock before it negative on four days of the week (the item movement history showed a negative opening). PO-H0004 is now ₹58,326 (still above the approval limit) and the demo seed's payables ₹2,56,063 (₹2,79,676 after Scenario 16); overdue is unchanged at ₹70,464.
- **Ageing counts from the local business day.** Customer and supplier ageing (and so the credit grace check and the overdue reminders) measured days from the UTC date, so between 00:00 and 05:30 IST every bill looked a day younger; they now use the local (IST) date, as the seed's bill dates do.
- **Storage key** moves to `choice-erp-mvp-db-v11`.

## A1: two companies, real data (local), opening balances (3 Nov)

Batch A1 of *Option A: make the ERP match the real business*, confirmed 3 Nov with four decisions: two companies now; fully real data but local only; batches A1 → A5 one at a time; godown → company is a setting (World Market belongs to CTL).

**Two companies.**
- **Sign-in:** two tiles, **CHOICE TRADE LINKS (CTL)** and **FOOD SOLUTIONS (FS)**, each with **Demo data** (and **Real data (local)** where the dataset exists). The header's **company switcher** changes company (or mode) and has *Sign out*. Each tab keeps its own company; the screens remount, and a draft order is cleared, when the company changes.
- **Separate books:** each company has its own database: company master, godowns, numbering, customers, items, suppliers and every document. **Users and personas are shared** (one staff list for both; Staff & roles changes apply to both).
- **Company tags:** every document row and audit entry is stamped with its company (`companyCode`) when saved; e-mail outbox messages too; phone outbox items carry `company` and `mode`.
- **Demo seed:** CTL is the earlier demo (Scenarios 1–18): CTL **Main (Chackai)** plus the new **World Market** godown, which holds the stock that sat at Pettah; invoices now **CW / CR**. FS is a smaller DEMO book on **Main (Pettah)** with its own customers, suppliers and stock and no 30-day history. Details in `database-and-seed.md` §3.13.

**Storage.** IndexedDB, one database per company and mode, loaded before the first render (`openBook`). `transact()` stays synchronous over the in-memory book; the save happens right after (write-behind), and nothing is saved before a book is open. Other tabs on the same book reload it (BroadcastChannel); a tab that is offline waits until it is back. An existing v11 localStorage demo is migrated into the CTL demo book once (Pettah → World Market, FW / FR counters → CW / CR) and the old key removed. **Reset demo** is per company (real mode: **Rebuild** from the dataset).

**Numbering per company and financial year (G5).** CTL `CW-` / `CR-` / `CLU-`, FS `FW-` / `FR-` / `FLU-`: prefix + 5 digits + `/yy-yy`. The year is the document date's **Indian** financial year; a new year restarts the yearly counters at 1. Credit-note series `CTL/CN-n/yy-yy` and `FS/CN-n/yy-yy` (not zero-filled) are defined and shown read-only until A4. Demo starts CW-05696 / CR-03009 (CTL) and FW-01201 / FR-00801 (FS); real mode continues from Tally (CW-10171, CR-00889, CLU-00577, FW-06110, FR-03230, FLU-00020). The go-live **Document numbering** screen is per company. The Lulu channel comes in A2/A3: until then the customer type picks institutional or retail (**A2:** the channel now picks the series, CLU / FLU included — see below).

**Godowns per company.** Rules & settings → **Godowns** (supervisor; the MD views): add, edit, deactivate (only when empty and not the last one), and **Move to <sister>** for an empty godown (it is added to the sister's book when that book opens). Each godown records how it posts to Tally (*Main Location*, or World Market's *WM- items*). Transfers and challans stay inside one company; FS (one godown) has no Transfers tab.

**Sister-company goods.** Each company has the other as a customer and a supplier ledger (`SIS-FS`, `SIS-CTL`). A sale to the sister is an ordinary invoice (IRN + e-Way Bill). The buyer's **Purchase → Incoming (sister)** (badge) shows it pre-filled from that invoice. **Receive** matches each line to the buyer's own product (same SKU or Tally name, else purchase picks one), raises a PO from the sister (already invoiced, so no approval) and a receiving note for the godown's inspection. **Enter bill from this invoice** then runs the normal supplier-bill service and its 3-way check against the invoice. There is no automatic stock or ledger link between the two books, which matches how Tally books it today.

**Real data (local only).**
- **Build it** (Python 3.9+, standard library; ~1 minute):
  ```bash
  python -I scripts/build-real-data.py "C:/OXIUM/choice mvp/essential docs" src/data/real
  ```
  (`npm run build:real-data` does the same from the main checkout, where `essential docs/` sits next to `client/`.) It writes `src/data/real/ctl.json` and `fs.json`: company master, godowns, series and last numbers, units with Tally's decimals (FS `Nos` 2, CTL 3), stock items, customers (Sundry Debtors), suppliers (Sundry Creditors) and the sister ledger.
- **Use it:** `npm run dev`; each sign-in tile now offers **Real data (local)**, and a red **REAL DATA · LOCAL ONLY** badge stays in the header. The real book is built on first open and kept in its own IndexedDB database; **Rebuild** in the header rebuilds it from the dataset.
- **Interim rules until A2/A3** (labelled on screen; **A2** replaced the WM- rule — twins are merged — and added channels, owners, brands, categories and dormant items): WM- items are their own products, flagged *World Market (WM-)*; price = the most recent sampled rate, else blank (billing types it); customer type and price level come from the sampled invoices; opening stock is **estimated** (about 10 days of sampled sales; *Estimated opening stock*); balances are zero until imported; credit limits only where Tally has one; reorder levels are not set.
- **Safety:** `client/src/data/real/` and `essential docs/` are in `.gitignore`. Production builds never bundle the dataset: `vite.config.ts` swaps `realDataFiles.ts` for an empty stub, and `npm run build` ends with `scripts/check-dist.mjs`, which fails if `dist` holds the dataset marker or (when the dataset is on the PC) any real GSTIN, PAN, bank account or party name. Tests fail if git tracks anything under the real-data folder, or if any committed file contains the real company or party GSTINs, PAN or account number. Vercel builds have no dataset at all.
- **Demo names:** two demo customers carried over from the original spec turned out to be real Tally ledger names; A1 renamed them (**SEABREEZE CAFE - UD**, CUST-001, and **THE JADE WOK**, CUST-003, with the WhatsApp sample image to match). The build check still notes one generic match, *FRENCH FRIES* (a supplier ledger named like the product *MCCAIN FRENCH FRIES*); it warns and does not fail.

**Opening balances import** (Rules & settings → **Opening balances**, supervisor, per company). **Download sample CSV** (example rows using the book's own names, each one valid), replace its rows with yours and upload: opening stock per item and godown (qty, rate, optional batch and expiry), customer bill-wise outstandings, supplier bill-wise payables, cash and bank balances. Every row is checked (unknown items, godowns or parties are listed and the file is refused until fixed), previewed with totals, then posted as **OPENING** entries and audited. Opening stock replaces the estimate. Re-importing a kind replaces its earlier entries after you type `REPLACE`, until **Mark go-live** locks them. This is what the real app needs at go-live.

**Also:** low-stock alerts ignore items with no reorder level (real data); the stock ledger lists the first 150 matches and the filter narrows the rest; item lookups use a per-save index (thousands of items); sister ledgers get no statements or notices.

## A2: World Market items, collection owners, channels, a fuller item master (3 Nov)

Batch A2 of *Option A*, confirmed 3 Nov with the four decisions as recommended. Out of scope (later batches): price lists, margin guard, discounts and the rounding fix (A3); credit notes and stock adjustments (A4); the sync console (A5).

**1. WM- items merge into their main product (CTL).**
- CTL's Tally keeps World Market stock in twin stock items named `WM-<item>`. The app now shows **one product with stock in both godowns**: Main posts to the plain item (`tallyName`), World Market to the WM- item (`wmTallyName`). Splitting an order across godowns, transfers between Main and World Market and the stock views work as in the demo.
- **Real data:** the builder links a WM- item to the main item of the same name (**exact**, 129) or of the same name after normalising spaces around `-` and `/` (**normalised**, 6, auto-linked and flagged *check*). A twin whose **unit or GST rate differs is not linked** (4 pairs, all unit differences): it stays a World Market-only product with a note. **World Market-only** products (72 = 68 without a twin + those 4) are stocked only at World Market, shown without the prefix (a name already taken gets `(WM)`), and keep their Tally name.
- **Rules & settings → World Market items** (supervisor; the MD views): every link — exact, normalised (flagged), linked by hand, WM-only, and products holding World Market stock with **no WM- item yet** (A5 creates `WM-<name>`). Actions: **Confirm** a flagged link; **Unlink** (the WM- item becomes a WM-only product and takes the World Market stock — only before that stock has been used); **Link to a product** for a WM-only item (search; refused when the units or GST rates differ, when the target already has a WM- item, or once the WM-only product has been used). Every change is audited (`WM_LINK_CONFIRMED / _REMOVED / _ADDED`).
- **Guards:** a World Market-only product cannot be transferred to, or opening-imported at, a Main Location godown (Tally has no plain item for it). The opening stock import also accepts the WM- name (World Market rows only).
- **Estimates:** the estimated opening stock is split per godown (the plain item's sales at Main, the WM- item's at World Market); the opening balances import still replaces it. A sale to the sister company carries the Tally name of the godown it shipped from (WM-X from World Market); the sister matches it to its plain product.
- **Demo:** MCCAIN FRENCH FRIES 9 MM-KG and FORTUNE FRYOLA SUN 1 LTR are exact twins, FRUITOMAN'S 8X8 SAUCE-200 GM is a normalised link waiting for a check (`WM-FRUITOMAN'S 8X8 SAUCE - 200 GM`), and **GREEN PEAS FROZEN/PAGRO/1KG** (invented, `WM-PEAS`, code `GPF`) is World Market-only with 24 kg at World Market: its Tally name differs from the main PAGRO GREEN PEAS, so the supervisor links it by hand (Scenario 20). The other demo items with World Market stock are listed under *No WM- item yet*. With the 30-day demo history every linked twin's World Market stock has been sold, so **Unlink** is refused in the demo (it works on a fresh real book, and in the tests).

**2. Collection owner on each customer.**
- Each company has an **owner list** built from its Tally Sundry Debtors sub-groups (real data: CTL 5, FS 7, one of them with no customers yet), display names tidied, the Tally group name kept as the sync target. Customers directly under Sundry Debtors are **Unassigned** (about 80% in real data).
- **Rules & settings → Collection owners** (supervisor; the MD views): link an owner to a person in Staff & roles (one person per owner). The linked person gets **My customers** in Customers & dues.
- **Customers & dues:** an owner filter (*All owners*, *My customers*, each owner, *Unassigned*), an **Owner** column, **Totals by collection owner** (customers with dues, outstanding, overdue, 30+ days; **CSV**), and for the supervisor a **bulk assign** bar (tick or filter customers → owner, with a reason). The customer ledger shows the owner and the supervisor can change it there. Every change is audited per customer (`CUSTOMER_OWNER_CHANGED`).
- **Reports:** the receivables ageing and the collections register take an owner filter and end with **totals by owner** (on screen and in the CSV). The **MD dashboard** has *Receivables by collection owner* (outstanding, overdue, 30+ days; each row opens Customers & dues for that owner).
- **Sync note:** an owner change is a Tally group change for A5. The customer keeps the group Tally has (`tallyGroup`) and records where it must move (`tallyGroupPending`, shown on the ledger as *at the next Tally sync (A5)*). Nothing is synced now.
- **Demo:** invented owners — CTL *Billing counter*, *Divya* (linked to the demo persona Divya R), *Lekha*, *Vishnu*; FS *Billing counter*, *Asha*, *Vishnu*. Unassigned: CTL THE JADE WOK and Cape Comorin Caterers; FS Pettah Bake House and Ammu Stores.

**3. The channel decides the invoice series.**
- Customers get a **channel** — Institutional, Retail or Lulu — kept apart from the customer type. It picks the series (CTL **CW / CR / CLU**, FS **FW / FR / FLU**) and the order's default price level (Institutional → the customer's level; Retail → Cash & Carry; Lulu → the customer's level, as there is no Lulu price list until A3 — a default only). This replaces the rule where the customer type picked institutional or retail. **CLU / FLU are now issued.**
- **Real data** infers the channel from the voucher types the party was billed on in the 17 sampled days (majority; the Lulu series → Lulu), else a Tally group or name hint (a Lulu name → Lulu; *CASH SALE*, *STORE(S)*, *MART* or the billing-counter group → Retail), else Institutional; the source (*from the sampled invoices / from the Tally group or name / default*) shows on the customer.
- **Order entry:** a *Channel · invoice series* picker. Choosing another channel than the customer's for **one order** needs a **reason** (audited as `ORDER_CHANNEL_SET`), resets the price level to that channel's default, and the invoice series follows it. The order detail shows the channel and the reason. **Customer ledger:** billing or the supervisor changes a customer's default channel, with a reason (`CUSTOMER_CHANNEL_CHANGED`). The sister company always bills on the institutional series. Credit-note behaviour stays read-only until A4.

**4. A fuller item master.**
- **Brand** (Tally stock group; *Primary* and *WOLRD MARKET* are not brands) and **category** (Tally `<CATEGORY>`; *Not Applicable* is none) filter billing's product search, the godown's stock view and the supervisor's stock ledger.
- **Dormant items** (real data: in no sampled voucher of any type and no estimated stock — about 2,400 of 3,067 CTL products and 2,975 of 3,375 FS) are hidden from billing search unless **Show dormant** is ticked, and labelled *Dormant* on the stock views. The supervisor marks an item dormant or active from the stock ledger (audited).
- **Demo:** every demo item has a brand and (FORTUNE excepted, to show *Not Applicable*) a category.

**Numbers that moved.**
- **Scenario 17 (§15c):** the Lulu cash-on-delivery order is now invoiced **CLU-00001/26-27** instead of CW-05697 (Lulu is on the Lulu channel). Every other number in the demo script is unchanged: CW-05696, CR-03009, CR-03010, CW-05697 (Cape Comorin, Scenario 5), RCT-00001/2, TRIP-0045/46.
- **Demo history:** Lulu's history invoices are on the Lulu series with an `H` marker (`CLU-H0001/26-27`…), since the demo starts CLU at 00001; the other history invoices keep CW / CR numbers below the demo starts (their exact numbers shift because Lulu no longer takes CW numbers). Lulu's opening bills (CW-05560, CW-05301, CW-05098) are carried from before the channel rule and keep their numbers.
- **Stock:** the World Market-only green peas add 24 kg (₹2,016 at cost) at World Market: stock position ₹1,98,083.20 → **₹2,00,099.20**, World Market ₹71,554 → **₹73,570**; a full World Market count covers 9 batches instead of 8. Product codes add **GPF**.

**Storage and the dataset.** Books are schema **13**: a book saved under A1 (12) is rebuilt on first open (demo: the seed; real: the dataset). The real dataset format is **version 2**: a version-1 dataset is refused with *built before A2: rebuild it* — run `npm run build:real-data` (or the `python -I scripts/build-real-data.py …` line above) once after pulling A2. Real data stays local exactly as in A1 (git-ignored, stubbed out of production builds, `check-dist` at the end of `npm run build`).

**Tests:** `a2.test.ts` (25); 287 in all. Six existing tests were adjusted where the A2 rules change the figures: the shorthand list and the World Market count include the green peas; the stock position values include them; the demo history's invoice references are compared up to the year (CLU-H numbers are longer than eight characters) and its sold movements may be CLU-; the CSV row count includes the owner section; A1's synthetic real dataset is now the v2 format (the twin is one product).

## A3: price lists, rate reasons, margin guard, discount, freight, rounding (3 Nov)

Batch A3 of *Option A*, confirmed 3 Nov. Out of scope (later batches): credit notes, stock adjustments, write-offs, cash to the MD, Contra and petty cash (A4); the sync console (A5).

**What Tally shows.** Tally keeps **no price lists**: every invoice carries a price-level label (UDF `_UDF_788535242`: *Cash & Carry* on about 99%, *INSTITUTIONAL* about 1%, *S* for Lulu) and a rate typed by hand; 213 of the 256 most-sold CTL items were billed at 2–15 different rates. Margins are thin (about 5% CTL, 6.4% FS). Discounts are one invoice-level ledger amount **after tax**; freight is a ledger line; `ROUNDED OFF` rounds to the nearest rupee.

**1. Price lists per company.**
- One list per level: **Institutional, Cash & Carry, Retail and Lulu** (new; Tally's *S*). The Lulu channel now defaults to the Lulu list (A2 used the customer's level).
- **Rules & settings → Price lists** (the supervisor; the MD views) and **Purchase → Price lists** (purchase edits): search, brand / category filters, *No … price* filter with counts; each row shows the price in force per list, its origin (*sampled dd mmm* in real data) and any **scheduled change** (*→ 186.00 from 5 Nov*). **Edit**: list, new price, **effective from** (today or later; never back-dated), reason → audited (`PRICE_CHANGED`) and kept in the item's **history** (every list and customer-price change, who, when, why; a scheduled change can be cancelled, `PRICE_SCHEDULE_CANCELLED`). A list price can be changed but not removed.
- **CSV:** *Export CSV* writes `sku, tally_name, item, brand, category, unit, institutional, cash_and_carry, retail, lulu, effective_from` (blank = no price). *Import CSV* has a **Download sample CSV** (`price-lists-sample.csv`): three rows from this book's items showing one price from today, every list from tomorrow, and an item named without a SKU, with example prices (never from cost). It reads the same file: blank cells leave a price alone, `effective_from` is optional (today or later); **every row is checked** (unknown item, a listed-twice item, a bad price, more than 2 decimals, a past date) and previewed; one refused row blocks the file; **Confirm import** (with a reason) applies it as one audit entry (`PRICE_LIST_IMPORTED`) and a history row per change.
- **Real mode:** each list starts from the **latest sampled rate for its label** (Institutional ← *INSTITUTIONAL*, Cash & Carry ← *Cash & Carry*, Lulu ← *S*), falling back to the latest sampled rate at any level (Retail always, as Tally has no Retail label). Items never sampled stay **blank**: billing types a rate (with a reason) until purchase or the supervisor fills the list. CTL: 590 of 3,067 products priced on each list; FS: 376 of 3,375.

**2. Customer prices.** A customer's price for an item **overrides the level price** on that customer's orders. **Price lists → Customer prices**: pick a customer; each price shows the list price beside it and its source. The supervisor adds, changes (the form below the table) or removes one, with a reason (`CUSTOMER_PRICE_SET` / `_REMOVED`). In real mode each starts from the customer's **most frequent sampled rate** for the item, shown with its **count and last date** (*Most frequent sampled rate: 6×, last 01 Oct*): CTL 2,263 prices on 153 customers, FS 1,336 on 167. Order entry shows which price applies under the rate: **Customer ₹122.00** (with *n× to <date>* for a sampled one), **Cash & Carry ₹197.00**, or **No list price**.

**3. Rate changes on a line.**
- A rate different from the price that applies (customer, else the order's level; none = always) needs a **reason** — *Rate agreed with the customer, Matching a competitor, Bulk quantity, Short expiry / clearance, Damaged packaging, List price out of date, Scheme or promotion, No list price yet, Other (note required)* — plus an optional note. Submit is disabled until each is given; the service refuses it too (`PRICE_REASON`). Each such line is audited once per order (`RATE_OVERRIDE`: rate, the price that applied, the % and the reason — never a cost).
- A cut **more than 5% below** (setting *Rate cut held for approval above*) puts the order in **Price approval** (`PRICE_HOLD`), like the credit hold: stock stays reserved; the supervisor **approves** with a note (then the credit check runs: credit hold or the godown, or back to its truck / staging after an edit) or **rejects** back to Draft (stock released). A rate **above** the price needs a reason only.
- An approval covers the **same or higher rates** and the **same or a lower discount**: an edit that goes lower is held again. An **instant counter sale** that needs approval is refused (*submit it as a counter pickup*); the button is disabled with that hint.

**4. Margin guard.**
- **Cost** is the last purchase rate in the book: the latest supplier bill line (not opening or cancelled) or accepted receiving-note line (its PO rate), else the item's purchase rate (Tally's in real mode, the seed's estimate in demo).
- **Below cost** → the order is held for the supervisor (as above). **Below the minimum margin** (setting, 3%; margin = (rate − cost) / rate) → a warning only.
- **Visibility:** cost and margin % only for the **supervisor, the MD and purchase** — and someone who also holds billing (Divya R) sees them only while acting as Purchase. Billing sees *below cost (needs supervisor approval)* or *below minimum margin*. Order views carry no purchase rate on their items; hold reasons, audit entries, PDFs and billing's reports never name a cost. The supervisor's **Price approvals** page shows each line's price, rate, cost, margin and billing's reason; the MD sees it read-only.
- **Margin views:** the MD dashboard gains **Margin by item / brand / customer** for the period (lowest first, *n below cost* badges, discounts given), and Reports a **Margin** report (by item, brand or customer, CSV) for the supervisor, the MD and purchase — the service refuses anyone else. Both reuse the dashboard's gross-margin rule (taxable value against cost; GST, freight and the discount left out), now on the cost above.

**5. Discount, as Tally does it.** One **invoice discount amount after tax**: GST stays on the full taxable value; the discount is a separate negative line before the round-off, posted to the company's discount ledger (**CTL Trade Discount, FS DISCOUNT ALLOWED**; a setting). It needs a reason (*Prompt payment, Agreed with the customer, Short or damaged supply, Rounding for the customer, Scheme or promotion, Other*). Billing may give up to **₹500 and 2% of the invoice** (taxable + GST + freight; settings, 0 = not used; with both set the lower applies); above it the order is held for the supervisor. It shows on order entry, the order detail, the **invoice PDF** (*Less discount (after tax)*), the **sales register** (new *Discount (after tax)* column; each row taxable + GST + freight − discount + round-off = total), the HSN note, the **e-Invoice** (`ValDtls.Discount`; the items' assessable value is untouched) and the **e-Way Bill** (its *other value* = freight − discount + round-off, so the parts add up to the invoice total). The order detail has an **e-Invoice JSON** download (INV-01). `DISCOUNT_SET` is audited.

**6. Freight.** Today's `extraCharges` is the invoice's **freight line**, entered at dispatch (and by the supervisor's *add stop*), posted to the company's freight ledger (**CTL CARRIAGE OUTWARDS**; FS has no such ledger, so **PACKING AND FORWARDING**, the research mapping — a setting). It stays **untaxed** (the Tally anatomy shows no carriage line on a sampled CTL sale, so nothing contradicts it; tally-mapping Q4 is still open). It is *Other charges* on the e-Invoice. D's rule holds: a returned order keeps its invoiced totals, freight and discount included.

**7. Rounding.** `round2` now rounds the decimal value (`Math.round(Number((n * 100).toPrecision(12))) / 100`), so an exact half paisa goes up as in Tally (175.80 @ 5% → CGST **4.40**, not 4.39; 26 of 1,056 sampled CTL invoices). `round3` follows the same rule.

**Settings** (Rules & settings → Credit & compliance, supervisor; now refused for anyone else): *Rate cut held for approval above* 5%, *Minimum margin* 3%, *Billing's discount limit* ₹500 and 2%, *Discount ledger*, *Freight ledger*.

**Demo seed.** Every demo item has a Lulu price (FORTUNE FRYOLA SUN ₹180 = Cash & Carry, so Scenario 20's CLU-00001 is still ₹189). Customer prices (on pairs no scripted scenario bills): ABC Food Services × CUISINARY mayo ₹122, Cape Comorin Caterers × MILKY MIST cream ₹250, Lulu Hypermarket × 2M compound chips ₹248; FS Hotel Kovalam Sands × cream ₹252. New item **Chicken Sausages 500g** (`SAUS-500`, code `CSG`, CHOICE FARMS, Pack, HSN 1601, GST 12%, cost ₹190; Institutional ₹195 = 2.6% margin, Cash & Carry ₹197, Retail ₹210, Lulu ₹194; batch `SSG-201`, 30 packs at Main, expiry 2027-02-28; invented) for the margin warning and the below-cost hold.

**Numbers that moved.**
- **Stock position:** the sausages add 30 × ₹190 = ₹5,700 at Main (Chackai): Chackai ₹1,26,529.20 → **₹1,32,229.20**, total ₹2,00,099.20 → **₹2,05,799.20**. World Market stays ₹73,570.00 (the demo script §12 and the checklist Part 9 still said ₹71,554.00 from before A2's green peas; both corrected).
- **Product codes / search:** + `CSG`; brand CHOICE FARMS lists 3 items; a search for *chi* also offers the sausages.
- **Lulu:** the Lulu channel's default price level is now *Lulu* (same ₹180 for FORTUNE, so CLU-00001 stays ₹189).
- **Rounding:** no figure in the demo script, the checklist or the tests moved (every scripted scenario is replayed by the tests at the new rounding).
- **Reports / activity log:** the sales register has a *Discount (after tax)* column (₹0.00 in Scenarios 1–20) and the activity log a *Prices & discounts* area (0 entries in the Phase B run).

**Storage and the dataset.** Books are schema **14**: a book saved under A2 (13) is rebuilt on first open. The real dataset format is **version 3** (per-label sampled rates on items, sampled rates per customer and item, the Lulu price level from *S*); a version-2 dataset is refused with *built before A3: rebuild it* — run `npm run build:real-data` once after pulling A3. Real data stays local exactly as before (git-ignored, stubbed out of production builds, `check-dist` at the end of `npm run build`).

**Tests:** `a3.test.ts` (19); 307 in all. Adjusted where A3 really changes them: the schema number (13 → 14) in a1 / a2; the Lulu default level and the Lulu list price in a2 and a1's synthetic real book; the sausages in the product-code list, the *chi* search, the CHOICE FARMS brand filter and the stock position (phaseB); two C1 edits that cut a rate now give a reason (and the edit helper carries each line's reason); phaseB's activity areas and sales totals include the new *Prices & discounts* area and *discount* column; a1's synthetic dataset is version 3.

## A4: credit notes, stock adjustments, write-offs, office cash, petty cash (5 Nov)

Batch A4 of *Option A*, with the user's four decisions: credit notes above a limit go to the supervisor; returned goods move only after godown inspection; the supervisor approves manual stock documents and each one shows on the MD dashboard; closing cash goes to office cash. Out of scope: debit notes and supplier returns, journals, payroll, bad debts, bank-paid expenses, the sync console (A5).

**1. Credit notes** (Sales desk → **Credit notes**; *Credit note* buttons on a delivered invoice and on the customer ledger).
- **Kinds:** *Goods returned* (choose invoice lines: quantity up to invoiced less earlier returns; rate and GST from the invoice), *Price correction* (value only per invoice line, GST at the invoice rate, no stock), *On account* (a customer, no invoice; an item on every line as Tally does, goods optional). A reason is always required (presets; *Other* needs a note). An invoice can take a note once it reached the customer: delivered or a counter sale.
- **Approval:** billing issues a note alone up to **₹5,000** (setting *Billing's credit note limit*, incl. GST). Above it the note waits in **Cash & stock approvals**; the supervisor approves or rejects with a note. Cash refunds always wait. **A note gets its number only when issued**, so a rejected note leaves no gap in the series (Tally's has none).
- **Number and GST:** `CTL/CN-n/yy-yy`, `FS/CN-n/yy-yy`, not zero-filled; real mode continues at **CN-281** and **CN-49**. **Document numbering** now edits this series like the others. GST customers get a simulated IRN (document type CRN). **No e-Way Bill** is generated by default: vehicle numbers are on only about 11% of Tally's credit notes, so returns normally have no real one. A printable **credit note PDF** downloads from the note.
- **Money:** the credit reduces the invoice's open bill (`Agst Ref`); anything left sits on the customer's account (`New Ref`) and **Set against bills** moves it onto open bills later. `currentOutstanding` = open bills − credit on account, so credit checks and the ledger use it at once; the customer ledger, statements and the receivables ageing (*Credit on account* column) show it. Overdue follows the bills, so credit on account lowers it only once set off.
- **Cash refund:** only for a cash sale, up to the cash received on the invoice, with the supervisor's approval, paid from office cash (the note and its refund both show on the ledger, so the balance does not move).
- **Discount:** a goods return gives back only its share of an after-tax invoice discount, so a full return nets to the invoice total.
- **Sister company:** a sale to the sister gets an ordinary credit note in the seller's book, with no automatic link to the buyer's book (the form says so). The buyer books its own side.

**2. Returned goods: after godown inspection** (godown phone → **Returns**, badge, 375 px, 48 px targets, works offline like other godown work). The customer's credit does not wait for it, only for approval if the limit applies. Per line the godown records **good** (back to stock in the chosen batch, or a new batch), **damaged** (quarantine) and **not received** (flagged to billing and the supervisor, who note what they did). They must add up to the note. **Stock moves only at this sign-off.** Stock returning to World Market posts to the WM- name; a World Market-only product cannot go to Main. Tally posts returned goods to Main Location, Primary Batch with no good / damaged split: that split lives in the app.

**3. Stock documents** (godown phone → **Write-offs**; supervisor → **Cash & stock approvals**; Tally: Stock Journal).
- **Stock adjustment `ADJ-`:** automatic and posted at once for a picking shortage and for an approved stock count (they have their own checks). The godown can raise one by hand (take off or add), refused if it would cut into reserved or quarantined stock.
- **Write-off `WO-`:** clears quarantined stock: physical and quarantined both fall. **Valued at cost** (the last purchase rate), fixed at posting. A loss-ledger journal is left for later.
- **Release `REL-`:** stock quarantined by mistake goes back on sale: quarantined falls, physical stays.
- Manual documents, write-offs and releases **wait for the supervisor**; a quantity already on a waiting document cannot be asked for twice. Every one shows on the **MD dashboard**, and the MD stays view-only.
- **Cost:** only the supervisor, the MD and purchase read values. The godown's list and billing's reports carry none, and no stock-document audit entry names a cost.

**4. Office cash** (Sales desk → **Office cash**; one book per company).
- **Counter closing no longer hands everything to the MD.** The counted collected cash moves into the office cash book, with a dated ledger and running balance (`cashHandedToMd` became `cashToOffice`). The float stays outside the books.
- Everything else draws on the book and **refuses to take it below zero**: **Cash to the MD** (`CMD-`, any time, any amount; a Payment to CASH TAKEN BY MD from CASH IN HAND - OFFICE; both ledgers are settings), **Contra** (`CTR-`: cash deposited to a bank, cash withdrawn from a bank, bank to bank, which moves no office cash), petty cash and credit note refunds. Billing and the supervisor record cash to the MD and Contra. Bank balances are not kept.
- **Banks** per company: Rules & settings → **Banks & expense heads**. Demo names are invented; real names come from the local dataset only (they can hold account numbers, so `check-dist` looks for them too).
- **Opening balance:** the opening balances import's CASH rows are the book's opening lines (a re-import replaces them, unless more was already paid out). Real mode starts at ₹0 until then.

**5. Petty cash vouchers** (`PCV-`, on the Office cash screen): expense head, paid-to name, amount, note. Billing pays up to **₹2,000 per voucher** (a setting); above that the supervisor approves or rejects. Vouchers draw on office cash and **replace the free-text expense lines of the counter closing**. Expected collected cash = counter cash + collections + driver cash − E's supplier cash from the drawer. Cash only. **Expense heads** per company: real mode takes every ledger under Tally's expense groups (CTL 112, FS 69), most used in the sampled cash payments first; the demo has generic ones.

**6. Reports and activity.**
- **New reports with CSV:** *Credit notes register*, *Office cash book* (brought forward, running balance), *Petty cash by head* (billing, supervisor, MD), *Stock adjustments & write-offs* (supervisor, MD; refused for anyone else).
- **Netted:** the sales register (a credit note is a negative row; tiles *Gross invoiced*, *Returns*, *Net sales*), the HSN summary, the margin report and the dashboard's margin views (goods take value and cost out, goods not received keep their cost, a value-only note takes value only).
- **Damage register:** adds damaged returns, write-offs and releases, with a *Written off at cost* column.
- **MD dashboard:** *Net sales* tiles, **Sales, returns & net**, **Cash position** (office, drawer, drivers, collectors; closings, MD, bank, petty, refunds for the period), **Stock adjustments & write-offs** (every manual document). The trend and type split are net.
- **Activity log:** new areas *Credit notes & returns*, *Stock adjustments & write-offs*, *Office cash*.
- **Stock ledger:** movements add returns, manual adjustments, write-offs and releases.

**Demo seed.** Office cash opens at **₹10,000.00** in both demo books (invented). The CTL history pays its old petty expenses as `PCV-H` vouchers, moves each closing into the book, and the MD takes cash on about 6 days in 10 (`CMD-H`), the last leaving exactly ₹10,000.00 so the script has a stable start; its picking shortages get `ADJ-H` documents. No credit notes in the history, so scenario sales figures are untouched. Banks: CTL *Anantha Demo Bank, Malabar Demo Bank, Kerala Demo Co-op Bank*; FS *Pettah Demo Bank, Kovalam Demo Co-op Bank*. Ten generic expense heads.

**Numbers that moved.**
- **Scenario 9 (§10):** the ₹120 tea is voucher **PCV-00001** from office cash, not a closing line, so the drawer keeps it: expected **₹31,048 → ₹31,168**, counted **₹30,948 → ₹31,068** (add ₹100 × 1, ₹20 × 1), variance still −₹100. The closing card reads *Moved to office cash*. Office cash ₹10,000 → ₹9,880 → **₹40,948**.
- **Phase B activity log (§11):** **55 → 56** entries today (Office cash 1).
- **Labels:** sales register *Invoice no* → *Document no*, *Invoice total* → *Total*, new *Document*; *Sales incl. GST* → *Net sales incl. GST*; MD tiles *Net sales today / month to date*; *Damage written off* → *Damage logged* (the logger only quarantines; A4's write-offs are the real ones); damage register *Value at cost* → *Quarantined at cost*.
- **Demo history:** daily closings are higher by that day's old expense lines (expected and counted move together; each variance is unchanged). No other figure in the demo script, the checklist or the tests moved: invoices, receipts, trips, stock and receivables are as before.

**Storage and the dataset.** Books are schema **15**: a book saved under A3 (14) is rebuilt on first open. The real dataset format is **version 4** (banks and expense heads); a version-3 dataset is refused with *built before A4: rebuild it* — run `npm run build:real-data` once after pulling A4. Real data stays local exactly as before (git-ignored, stubbed out of production builds, `check-dist` at the end of `npm run build`).

**Tests:** `a4.test.ts` (47, including the Scenario 22 replay); 354 in all. Adjusted where A4 really changes them: the schema number (14 → 15) and dataset version (3 → 4) in a1 / a2 / a3, the synthetic datasets add banks and heads; the numbering order and CN no longer read-only (a1); `cashHandedToMd` → `cashToOffice` and the closing's audit line (c1, c2, phaseA); the tea and the expected figures (phaseA, phaseB); phaseB's activity count and areas.

## A5: the Tally sync, simulated (6 Nov). Option A is complete.

Batch A5, the last of *Option A: make the ERP match the real business*, with the user's decisions: the supervisor runs the console and the MD views it; an entry or edit made directly in Tally is shown, and settled either way; the console is on the public demo with demo data. Out of scope: the real connector, real Tally writes or reads, a real backend, debit notes and journals, alerts by WhatsApp or e-mail.

**Simulation only.** The console says *Simulated: nothing is sent to Tally*. `src/services/tally/` makes no network call and touches no port; a test fails if it ever does. Its stand-in for Tally (`simulator.ts`) reads the same XML a real Tally would be sent and keeps its own copy. The XML follows the client's real vouchers (golden checks compare them when `essential docs` is on the PC), but whether Tally accepts it stays unproven until the write test on a test copy.

**1. Queue per company.**
- Each book holds its own queue (`db.tally.jobs`). Saving a document adds its job **in the same `transact()`** (`syncOutbox`): no save can forget one, and it never throws, so a Tally problem never stops the business.
- A job: kind, action (CREATE, ALTER, CANCEL), document link, `dependsOn`, lane (masters first), the XML frozen at save time, state, attempts, error, the simulated Tally ids written back, timings, and the document's history of attempts.
- States: *Queued, Held, Sending, In Tally (SYNCED), Verified, Failed, Needs a person (DLQ), Differs (DRIFT), Replaced (SUPERSEDED)*, and *Resolved with a note* (added: a job a person closed).
- Rules: one job in flight per company; masters first; a job waits for its dependencies (a receipt for its invoice); each sales and credit-note series posts in number order, because Tally's automatic numbering could renumber an import; an older queued alteration is replaced by a newer one, but a CREATE never is; "Tally down" faults retry with backoff (2, 4, 8, 16 seconds) up to 5, then Failed, while the rest of the queue simply waits, so a long outage uses no retries; a rejected job goes straight to a person.
- **Sync start date** per book (Tally sync → Names in Tally). A new book starts it when it is built, so demo history and imported opening balances are never queued and show no chip. Moving it earlier queues the documents since then.

**2. Every document type** (`vouchers.ts`).

| Document | Tally | Notes |
| :--- | :--- | :--- |
| Sales invoice | `Sales (I) Institutions` / `Sales (R) Retail` / `Sales - Lulu`; FS `Sales ( I ) Instituitions` / `Sales (R) Retailers` / `Sales - Lulu` | The series follows the invoice number (A2 channels). A3's discount (after tax, a negative line before the round-off) and freight lines. Stock at World Market posts to the `WM-` item |
| Receipt | `Receipt` | Agst Ref per bill; Tally numbers it, and the app's number goes in the narration |
| Supplier bill | `Purchase` | Only once accepted; New Ref = the supplier's bill number; cancelling queues a CANCEL. Opening bills never go |
| Supplier payment | `Payment` | Agst Ref by the supplier's bill number |
| Credit note | `Credit Note` | Agst Ref to the invoice, New Ref (named after the note) for what sits on account. Setting credit against bills later queues an alteration |
| Returned goods | the note's alteration | The credit does not wait for the godown, but stock moves only at sign-off: the note goes when issued with its billed quantity and an actual quantity of zero, and the sign-off alters it with what came back (good + damaged), to the WM- item if it went back to World Market. Tally has no quarantine, so the split stays in the app; goods not received never enter stock |
| Cash refund on a note | `Payment` | Dr the customer Agst Ref the note, Cr office cash; waits for the note |
| Transfer | `Stock Journal` | Dated when received; plain item out, `WM-` item in (or the reverse), the challan in the narration |
| Stock adjustment, write-off | `Stock Journal` | Picking shortages and approved counts are stock documents since A4, so they go this way too. Valued at cost |
| Petty cash | `Payment` | Dr the expense head, Cr office cash |
| Cash to MD | `Payment` | Dr `CASH TAKEN BY MD`, Cr `CASH IN HAND - OFFICE`: A4's voucher, no longer tied to a closing |
| Contra | `Contra` | All three: Cash both ways (`TRANSACTIONTYPE` Cash), bank to bank (Inter Bank Transfer) |

**No voucher, because stock did not leave the books or Tally cannot see it:** damage logged and a release from quarantine (quarantined stock is still physical stock in both); a transfer between godowns that post to the same Tally item (FS has one godown); goods received (Tally sees the supplier bill); a counter closing (the receipts already reached the cash ledger); opening balances; a bill waiting for acceptance.

**Masters** go first: a new supplier (`createdAt` after the sync start) or an edited one; a new product from an approved request; an owner change (`tallyGroupPending`, cleared once it reaches Tally); a missing `WM-<name>` item, created when a voucher first needs it (same unit, HSN and GST rate as the main item, in stock group `WOLRD MARKET`). The app has no new-customer screen yet; a customer with `createdAt` after the sync start would queue the same way.

**Names** are per company (`tally.mapping`): real mode takes them from the dataset, whose builder checks them against the master export. Real bank ledger names stay only in the git-ignored dataset. **Pre-flight:** the app's arithmetic is recomputed to the paisa, and a job goes to a person if a ledger, item or unit has no Tally name. In real mode each of UPI, bank, card and cheque starts on the one bank ledger the sampled receipts show for it (dataset version 6); the supervisor can change it under Tally sync → Names in Tally. Where the samples show no single bank, a job that needs one waits for that choice. **Supplier bills post line by line:** each line goes to the stock item of the godown its receiving note went to, so a bill covering both godowns uses the main item and the `WM-` item as the client's own bills do. A line received at both splits by the accepted quantities, with the rows adding up to the paisa.

**Proving it:** see [tally-write-test.md](../tally-write-test.md): the steps for importing the downloaded XML into a test copy of Tally by hand.

**3. Simulated Tally.** Runs through the queue by itself, one step every 2.5 seconds in the visible tab, with **Pause** and **Send next**. Buttons create each problem: Tally closed, company not open, backup window, lock the date, unknown ledger, duplicate number, a lost reply, and a voucher entered, edited or deleted directly in Tally. **Never posting twice:** when a reply is lost the job remembers the outcome is unknown, and before any re-send it looks the voucher up by the ERP reference.

**4. Console** (Rules & settings → **Tally sync**, also in the supervisor's and MD's menu with a count). The supervisor runs it, the MD views it read-only, and the service refuses anyone else; everyone else sees only the chip.
- **Health:** connector, Tally reachable, company open, paused or backup, last send, last read, and a line for the other company from its stored book (it moves only while that book is open).
- **Queue:** counts by state and lane, oldest job's age, average delay.
- **Needs a person:** the reason in plain words, **Retry**, **Fix mapping and retry** (for a rename it refuses a name Tally does not hold; the fix frees the other jobs with the same problem) and **Resolve with a note**. All audited.
- **Search** by document number, party or ERP reference. **Job view:** the voucher as plain debit and credit lines, the exact XML, **Download XML** (one job, or a date range), and the document's whole history.
- **Cost:** Stock Journal values are at cost, so job views and XML are for the supervisor and the MD only; chips carry a word, never a value; no audit entry names a cost.

**5. Entries and edits made directly in Tally.** Every difference is shown and nothing overwrites either side by itself.
- **Edited voucher:** side by side. **Re-send the app's version** (an alteration: no second voucher), or **Accept Tally's, with a note**: recorded against the document, and the issued document does not change. It says what would still be needed: *raise a credit note for ₹10.00 against CW-05696/26-27*.
- **Entered only in Tally:** **Bring into the app** creates the normal document, linked to that voucher and marked as already there (`tallyOrigin`), so its job is born SYNCED and it is never queued back. **Resolve with a note** leaves it out. **It was removed in Tally** is for a duplicate number. All nine voucher types with an app document come in: sale, receipt, supplier payment, supplier bill, credit note, petty cash, cash to the MD, Contra, Stock Journal. Validation stands: an unknown party or item, stock that is not available, a bill not open, office cash that cannot cover it, or a number already used is refused with the reason on the card. It never creates masters or negative stock. A Payment that is none of those (salary, say) has no app document, so that one stays with **Resolve with a note**.
- A brought-in sale keeps Tally's number and the next app invoice follows it. A brought-in supplier bill has no receiving note, so its goods go into the item's latest batch (or a `TALLY-<id>` batch, expiry assumed a year out) and the bill is *Noted*. Money Tally put in the cash ledger is an office cash line (*Entered in Tally*).
- A voucher **deleted** in Tally is found at night: re-send it (the look-up keeps it to one) or accept that with a note.

**6. Nightly check.** **Run nightly check** compares voucher count and total per type and date, each customer and supplier balance, and each item's quantity (World Market as `WM-` items). Each difference gets its likely cause; each run is saved; matching jobs become Verified. Balances and quantities are compared as *what the app's documents moved since the sync start* against *what Tally accepted*, so stock taken off at assignment before the invoice, or goods on the road, is never reported as a difference. A job closed with **Resolve with a note** still counts as what the app holds, so the gap shows, and the run names it under *In the app, never sent to Tally*. A run is *Clean* when every difference left has a person's note.

**7. Status chip.** *Queued*, *In Tally*, *Failed: see supervisor* (and *Differs from Tally: see supervisor*, *Settled by supervisor*), on orders, receipts, credit notes, supplier bills and payments, petty cash, cash to the MD, Contra, stock documents and transfers. The MD dashboard shows *n not yet in Tally*; the supervisor also has the count on the menu. The queue itself adds no audit lines, so activity counts are as before; a person's steps are audited (new area *Tally sync*).

**Numbers that moved.** None in the demo script: invoices, receipts, stock and cash are as before. Labels: the activity log has a new *Tally sync* area (0 entries in the Phase B run).

**Storage and the dataset.** Books are schema **16**: a book saved under A4 (15) is rebuilt on first open. The real dataset format is **version 5** (checked voucher-type and system-ledger names); a version-4 dataset is refused with *built before A5: rebuild it*: run `npm run build:real-data` once after pulling A5. Real data stays local exactly as before.

**Tests:** `a5.test.ts` (77, including the Scenario 23 replay and the golden checks, which skip when `essential docs` is absent); 432 in all. Adjusted where A5 really changes them: the schema number (15 → 16) in a1 / a2, the dataset version (4 → 5) in a1 / a3, phaseB's activity areas add *Tally sync*.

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
- **Invoice series** (A1: per company, CTL CW / CR / CLU, FS FW / FR / FLU):
  - A2: the customer's **channel** picks the series — Institutional (CW / FW), Retail (CR / FR), Lulu (CLU / FLU); billing may bill one order on another channel with a reason. (Before A2, HoReCa and Supermarket customers got institutional invoices and Retail and Walk-in retail ones.)
  - Invoices are minted at dispatch (for delivery orders) or at payment (for counter sales).
  - Demo numbering starts at CW-05696 / CR-03009 (CTL) and FW-01201 / FR-00801 (FS); real mode continues from Tally's last numbers. The supervisor raises the series under *Rules & settings → Document numbering* until cut-over.
- **Invoicing company** (A1): each company issues its own invoices and receipts from its own book (`settings.invoicingCompanyCode` is the book's company). This replaces the 11 Oct decision that Choice Trade Links issued everything.
- **Company master**: Choice Trade Links carries its real details, with GSTIN, PAN and account number masked (`*`). Food Solutions is still demo placeholders. In real mode (local only) each book holds the company's own master from Tally.
- **Receipts against old bills** have no single order: `Receipt.orderId` is null and `allocations` lists the bills settled (`context: 'COLLECTION'`).
- **Ledger and cash on delivery**: an invoice still waiting for the driver to collect is shown beside the ledger, not in it, because it is not on account.
- **Not modelled yet**:
  - Purchase returns and debit notes for goods not accepted (E records them on the receiving note only).
  - A count of a batch that is not on the system (stock found with no batch), and hiding the godown's own Stock tab during a count.
  - Item weight, so there's no load-capacity bar.
  - Advance receipts (A4: a credit note's credit can sit on account and be set against bills; a receipt cannot).
  - A credit note on an invoice that has not reached the customer, including one returned to the depot on a trip (A4 refuses it; deliver it first).
  - Bank balances, bank-paid expenses, journals, payroll, bad debts (A4: cash only).
  - Freight is added untaxed (A3: posted to the freight ledger, CTL CARRIAGE OUTWARDS; whether it should be taxed is still tally-mapping Q4).
  - The damage-photo attachment.
