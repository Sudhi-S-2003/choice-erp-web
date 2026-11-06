# Choice ERP MVP: Testing & Demo Walkthrough Script
## Complete End-to-End Acceptance Verification & Demonstration Guide

> **MVP scope:** frontend-only. The Billing, Inventory, Driver and Management apps run in the browser on the seed data from `DATABASE_AND_SEED.md` (§2 plus the MVP additions in §3); there is no backend or database yet. Every figure below comes from that seed. Run the scenarios **in order, starting from a fresh seed**, so that order, trip, invoice and receipt numbers match.
>
> The app also carries **30 days of demo history** (§3.4 of `DATABASE_AND_SEED.md`) so the MD dashboard and ledgers are not empty. It is simulated, never dated today, and leaves every number quoted in Scenarios 1–6 unchanged.
>
> **C1 (22 Oct):** every customer now defaults to the **Cash & Carry** price level, so the totals below are at Cash & Carry rates. Dispatch is three steps: billing **assigns** the orders to a vehicle, **security** (Vinod S) checks the load on a phone, and billing **releases** the trip, which is when the invoices, IRNs and e-Way Bills are created. Scenario 14 covers the rest of C1: recheck, editing an order with an added item, revoking an order from the truck, and a driver cheque.
>
> **C2 (22 Oct):** the counter keeps a **₹4,000 change float outside the books**: it is counted at opening, set aside at closing, and never part of expected cash, so Scenario 9's figures changed (expected **₹31,048**, not ₹33,048). Scenario 15 covers the rest of C2: a person with two roles, a trip collector holding cash for billing, responsibility handovers, the crew board and 3-letter product codes.
>
> **A5 (6 Nov):** the Tally sync, simulated: nothing is sent to Tally. Every document now shows a status chip, and no figure in any earlier scenario changed. Scenario 23 (§15i) covers it.
>
> **A4 (5 Nov):** the counter closes into an **office cash book**, and expenses are petty cash vouchers from it: Scenario 9's figures changed (expected ₹31,168, counted ₹31,068, still ₹100 short). Credit notes, returned goods, stock documents and Contra are Scenario 22 (§15h).
>
> **A1 (3 Nov): two companies.** Sign-in now offers **CHOICE TRADE LINKS (CTL)** and **FOOD SOLUTIONS (FS)**, each its own book with its own customers, items, suppliers, godowns, numbering and documents; people and roles are shared. **Scenarios 1–18 run in the CTL demo book**, which keeps every figure they quote with two changes: CTL's invoice series are **CW / CR** (so `FW-05696` is now `CW-05696`, `FR-03009` is `CR-03009`), and the second godown is **World Market** (it holds the stock that sat at Pettah; Chackai is CTL **Main**). FS is a smaller demo book on **Main (Pettah)**. Two demo customers were renamed because their old names are real Tally ledgers: CUST-001 is now **SEABREEZE CAFE - UD** and CUST-003 **THE JADE WOK** (same codes, figures and phones). Scenario 19 covers A1: both companies, a sister-company sale, the World Market transfer, opening balances, outbox tagging, Reset per company and (locally) real data.
>
> **A3 (3 Nov): price lists, rate reasons, the price hold, margin, discount, freight, Tally's rounding.** Every rate is checked against the price that applies (a customer price, else the order's level): another rate needs a reason, and a cut beyond 5%, a line below cost or a discount above billing's limit waits in **Price approval**. The scripted rates are list prices, so **Scenarios 1–20 keep every figure** (the new rounding moves none of them). The demo adds a near-cost item, **Chicken Sausages 500g** (30 packs at Chackai), so the stock position is **₹2,05,799.20** (Chackai ₹1,32,229.20, World Market ₹73,570.00). Scenario 21 (§15g) shows A3.
>
> **E (23 Oct):** purchase and stock-take. **Divya R** now holds **Billing + Purchase**; the persona bar has a 🧾 **Purchase** desk. Scenario 16 runs a purchase order through approval, two-step receiving (arrival, then the godown's inspection), a supplier bill with a 3-way check and a cheque payment, then a blind stock count. No earlier figure changes.

---

## 1. Setup & Environment Verification

### 1.1 Start the App
```bash
cd client
npm install
npm run dev      # http://localhost:3000
```

### 1.2 Access the Application
* Open `http://localhost:3000`. **A1:** the sign-in screen shows two company tiles. Click **CHOICE TRADE LINKS → Demo data** for Scenarios 1–18. (Where this PC has the local real dataset, each tile also offers **Real data (local)**; the public site never does.)
* The header's **company switcher** (left of the persona bar) moves between `CTL · Choice Trade Links` and `FS · Food Solutions`, and has **Sign out (company tiles)**.
* Check that the dark **persona bar** at the top shows all seven desks:
  * `[ 👩‍💼 Anjali M · Billing ]`
  * `[ 🧾 Divya R · Purchase ]` (E: suppliers, POs, receiving, supplier bills, payments)
  * `[ 📦 Manoj K · Godown ]`
  * `[ 🔐 Vinod S · Security ]` (the gate's load check, C1)
  * `[ 🚚 Suresh Kumar · Driver ]`
  * `[ 🛡️ Arun Varma · Supervisor ]`
  * `[ 📊 Mohan Krishnan · MD ]`
* A desk with more than one person gets a **person** dropdown next to the buttons (Driver: Suresh / Rajesh; Billing: Anjali / Divya; Godown: Manoj / Biju; Security: Vinod / Biju). A person with several roles also gets an **Acting as** switch (C2: Biju Thomas holds Godown and Security; E: Divya R holds Billing and Purchase).
* Click **`Reset demo · CTL`** (top right) and confirm. This restores the CTL seed only; FS is reset from its own book.

### 1.3 Demo Tips
* Clicking a persona opens that role's home screen. Red badges show work waiting: discrepancies for Billing, picks and stock alerts for the Godown, trucks to check for Security, credit holds for the Supervisor.
* Billing and Supervisor use a desktop sidebar. Godown, Security and Driver are phone apps, so show them at phone width (dev tools → device toolbar, 375 px).
* Data syncs across browser tabs: keep Billing on a desktop tab and the Godown/Security/Driver views on a phone-width tab.
* D: the phone apps' header has a connection pill (**Online / Offline** and the outbox count); its sheet has the **Simulate offline** switch for the demo (per tab). See Scenario 17.
* F: **Scan order** (billing) and **Scan bill** (purchase) read a document and match it; reading is simulated, and three sample documents are built in. Every customer e-mail lands in the **E-mail outbox** as *Not sent: delivery not configured*. See Scenario 18.
* **Optional opener:** Billing → **Overview** shows live receivables of `₹24,84,458.00` and overdue of `₹7,16,249.00` across 4 customers, all computed from the bill-wise seed. The MD dashboard (Scenario 7) shows the same two figures on a fresh seed.
* Billing, Supervisor and MD use desktop screens; the MD can open every screen, so dashboard tiles click straight through to orders, receipts, customers and the stock ledger.

---

## 2. Scenario 1: Flagship Delivery Flow (Credit Block + Discrepancy Loop + Driver POD)

**Goal:** Show the two-stage credit control, the stock guard, a paperless shortage loop, the security load check before invoicing, and tamper-proof proof of delivery.

### Step 1: Order Intake at the Billing Desk
1. Click **`[ 👩‍💼 Anjali M ]`**. The app opens **New order** (`/billing/new`).
2. Press **`F2`**, type `ABC Food`. The suggestion shows `₹4,92,000.00 Dr` with an amber **Warning** badge. Press **`Enter`**.
3. **Observe the Credit position card** (Warning):
   * Outstanding `₹4,92,000.00 Dr`
   * Overdue `₹1,40,000.00`, oldest 8 days past due
   * Available now `₹8,000.00`
   * 30 days · limit `₹5,00,000.00`
   * Reason: *"₹1,40,000.00 overdue, oldest 8 days past due"*
   * **Show bill-wise outstanding (3)** lists the three bills with their due dates; one is 8 days overdue.
4. Under the customer you'll see `POS 32-Kerala · CGST + SGST`. The price level reads **Cash & Carry** (every customer's default since C1). Leave Payment terms on **Credit** and Fulfilment on **Route delivery**. Set **Priority → Urgent**.
5. Type `chicken breast` and press **Enter** to select **CTL1001** (rate `₹620.00`). The stock chips read `Chackai 12 · World Market 5 = 17 Pk`.
6. Type quantity `20`. The row turns amber: *"Requested 20 exceeds Chackai stock by 8."* **Submit to inventory** is disabled.
7. Click **`[ Split across godowns ]`**. The line becomes 12 from Chackai + 5 from World Market, and a toast warns *"3 Pack short across both godowns"*.
8. **Observe the totals:** Taxable `₹10,540.00`, CGST `₹263.50`, SGST `₹263.50`, Grand total **`₹11,067.00`**.
9. **The credit card switches to Blocked:**
   * *"Exceeds credit limit by ₹3,067.00"*
   * This order `− ₹11,067.00`
   * Available after `−₹3,067.00`
   * Utilisation `100%`
10. The footer shows **"Credit blocked — this order will go on Credit Hold"** with a box for a reason. Type *"Weekend banquet order; customer promised payment on Friday"*.
11. Press **`F4`**.
12. **Verify:**
    * The dialog *"Order placed on credit hold"* shows **`ORD-2026-0001`** and lists both reasons.
    * Stock is already reserved: the Godown **Stock** tab shows `B-2610-CHK` with Reserved `12`.

### Step 2: Supervisor Approves the Override
1. Click **`[ 🛡️ Arun Varma ]`**. The app opens **Credit approvals** with badge `1`.
2. **Observe the card:**
   * `ORD-2026-0001` with an **Urgent** badge and order value `₹11,067.00`.
   * The same credit position with both reasons.
   * The bill-wise ageing toggle.
   * Anjali's reason quoted under *"Anjali M asks"*.
3. Type the decision note *"Approved by MD - key institutional account"*. Both buttons stay disabled until a note is entered.
4. Click **`[ Approve credit override ]`**.
5. **Verify:** the order is now *Pending Inventory*, with credit status *Override approved*.

### Step 3: Godown Pick Verification & Flagging Damage
1. Click **`[ 📦 Manoj K ]`** at phone width.
2. **Observe the picking queue:**
   * The header shows `1` to pick.
   * The card has a red edge, the **Urgent** badge, *Route delivery*, `2 lines · 17 Pack`, and the wanted-by date.
3. Tap the card.
4. On the **Chackai** line (`Pick: 12 Pack`, batch `B-2610-CHK`, `Exp 08/2027`), tap **`[ Flag issue ]`** and fill in:
   * Quantity found in good condition: `10`
   * Issue type: **Physical Damage / Packaging Leak**
   * Notes: *"2 packs packaging torn in freezer"*
5. On the **World Market** line, tap **`[ Confirm 5 ]`**.
6. Tap **`[ Report Discrepancy to Billing ]`**.
7. **Verify:**
   * The toast says *"Alert sent back to billing agent Anjali M."*
   * In the **Stock** tab, `B-2610-CHK` shows Physical `12`, Reserved `10`, Quarantined `2`, Available `0`.

### Step 4: Billing Resolves the Discrepancy
1. Click **`[ 👩‍💼 Anjali M ]`** and open **Discrepancies** (badge `1`).
2. Click **`[ Accept inventory qty (change to 10) ]`**. The revised total is **`₹9,765.00`**.
3. Click **`[ Re-submit to Inventory ]`**.
4. **Verify:** there's no second credit hold, because ₹9,765 is within the ₹11,067 the supervisor approved.

### Step 5: Godown Confirms the Pick
1. Click **`[ 📦 Manoj K ]`**. The card reads **Re-pick 1 of 2**: only the changed Chackai line comes back; the World Market line keeps its verification.
2. Open the order and tap **`[ Confirm 10 ]`**, then **`[ Complete Pick & Stage for Dispatch ]`**.

### Step 6: Assign to a Vehicle (no documents yet)
1. Click **`[ 👩‍💼 Anjali M ]`** and open **Dispatch**.
2. Tick the order. It shows Urgent, Credit, and `wanted <date>`.
3. Vehicle **`KL-01-BR-7567`**, driver **`Suresh Kumar`**. The route name fills in automatically.
4. The violet **Generated with this trip — at release** box lists what release will create: 1 tax invoice, 1 e-Invoice (ABC Food Services is GST-registered) and 1 e-Way Bill with Part B **`KL01BR7567`**.
5. Click **`[ Assign to vehicle for loading ]`**.
6. **Verify:** **`TRIP-2026-0045`** appears under **On the loading bay** as **Loading**, with *Security: 0/2 line(s) ticked*. The order is **Loading** and has **no invoice number yet**. The release button reads *Release after the security load check* and is disabled.

### Step 7: Security Load Check
1. Click **`[ 🔐 Vinod S ]`** at phone width. **Load check** shows `1` to check: `KL-01-BR-7567`, Loading, `0/2`.
2. Open it. Stop 1 is `ORD-2026-0001` ABC Food Services, with `10 Pack` Chicken Breast (batch `B-2610-CHK`, Chackai) and `5 Pack` (batch `B-2610-WM`, World Market).
3. Tick both lines (or **Tick all**). The header reads `2/2 loaded`.
4. Tap **`[ Sign off load check ]`**. The toast says *"TRIP-2026-0045 load checked. Billing can release it now."*

### Step 8: One-Click Release & Invoicing
1. Click **`[ 👩‍💼 Anjali M ]`** → **Dispatch**. On the loading bay, TRIP-2026-0045 shows **Checked by Vinod S**.
2. Click **`[ ⚡ Release trip: invoices, e-Invoices & e-Way Bills ]`**.
3. **Verify:**
   * Invoice **`CW-05696/26-27`** is created, and the manifest opens with the **Trip documents** download bar (Scenario 13).
   * **Orders → ORD-2026-0001 → Invoice & receipts** shows the A4 **TAX INVOICE**:
     * company GSTIN and FSSAI
     * `Place of supply: 32-Kerala`
     * dispatch details (vehicle and trip)
     * batch and expiry on each line
     * HSN summary
     * *"Rupees Nine Thousand Seven Hundred Sixty Five Only"*
     * *"On account · 30 days, due <date>"* with bank details
     * the **IRN / Ack No / QR** strip under the header (marked DEMO) and the **e-Way Bill** number in the dispatch details
   * ABC Food Services' outstanding is now `₹5,01,765.00`, and `CW-05696/26-27` has joined its bill-wise list.
   * The order is locked: its detail shows *Released with invoice CW-05696/26-27* and no **Edit order**, **Request recheck** or **Revoke** buttons.

### Step 9: Driver Run & Proof of Delivery
1. Click **`[ 🚚 Suresh Kumar ]`** at phone width.
2. **Observe the run sheet:** teal header with `KL-01-BR-7567 · TRIP-2026-0045`, `1` stop, `15 Pack`, `₹0.00` to collect.
3. Starting odometer: `48000` is rejected (*"Must be at least 48,250 km"*). Enter `48250` and tap **`[ Begin delivery run ]`**.
4. Tap **Stop 1** (it shows `CREDIT / PREPAID`). **`[ Submit proof & mark delivered ]`** stays disabled until every step is done.
5. Tap **Mark all delivered**.
6. Tap **`Take photo`**, or **`No camera? Use sample receipt`** on a desktop.
7. Received by: `Chef Rajesh (Head Kitchen)`. Then tap **`[ Submit proof & mark delivered ]`**.
8. Tap **`[ All stops done — close trip ]`**.
   * Cash to hand over is `₹0.00` and UPI is `₹0.00`, since this was a credit sale.
   * Enter end odometer `48278`; it shows **28 km**.
   * Tap **`[ Close trip & submit run-sheet ]`**.

### Step 10: Chain of Custody
**Orders → ORD-2026-0001** shows:
* Billing `Anjali M`
* Verified by `Manoj K`
* Credit decision `Arun Varma`
* Delivered by `Suresh Kumar`
* Billing's reason and the supervisor's note
* The POD photo with GPS location
* A full audit timeline, including *Assigned for loading*, *Load checked* by Vinod S and *Invoiced & released*

---

## 3. Scenario 2: Counter Sale with Split Payment & Auto-Receipt

1. Click **`[ 👩‍💼 Anjali M ]`** and open **New order**. Press **`F2`**, type `cash sales`, press **Enter**.
   * Price level `Cash & Carry`, payment `Cash`, fulfilment `Counter pickup`, wanted-by today.
2. Line 1: `fruitoman` → **Enter**, qty `2`, **Enter**, **Enter**. This adds a new line.
3. Line 2: `2m white` → **Enter**, qty `1`.
4. **Totals:** Taxable `₹314.74`, CGST `₹26.60`, SGST `₹26.60`, Rounded off `+₹0.06`, Grand total **`₹368.00`**.
5. Click **`[ Instant counter sale ]`**. The **Collect payment** dialog opens with one Cash line of `368`.
6. Change Cash to `168`. Click **`+ UPI`**; it pre-fills the remaining `200`. Enter UPI ref `UPI/42890123`.
7. Notes tendered: `200`. **Change to return** shows `₹32.00` and the header reads **Balanced ✓**.
8. Click **`[ Finalize & print invoice ]`**.
9. **Verify:**
   * The **RETAIL INVOICE `CR-03009/26-27`** lists Cash `₹168.00` and UPI `₹200.00` under receipt **`RCT-00001/26-27`**.
   * The **Receipt RCT-00001/26-27** button shows the printable receipt.
   * **Receipts** lists it with Cash and UPI chips.
   * Stock is deducted: `FM-110` `150 → 148`, `2M-771` `35 → 34`.

> **Guard:** **Finalize** stays disabled until the payment lines add up to the bill total. Bank transfers and cheques require a reference.

---

## 4. Scenario 3: Ad-Hoc Damage Quarantine

1. Click **`[ 📦 Manoj K ]`** at phone width and open **Damage log**.
2. Godown **Main (Chackai)**. Product `pagro` → **Enter**.
3. Batch **`EXP-BATCH-09`** shows an amber `Exp … · 10d` badge and Available `8.000 Kg`.
4. Quantity `2`, defect **Carton Crushed**, remarks *"Carton crushed during pallet restack."*
5. Tap **`[ Log Damaged Stock & Quarantine ]`**.
6. **Verify:**
   * The toast says *"2.000 Kg quarantined from EXP-BATCH-09. Available: 8.000 → 6.000 Kg"*.
   * The Stock tab shows Physical `8.000`, Quarantined `2.000`.
   * At billing, searching `pagro` shows `Chackai 6.000` plus the near-expiry chip.

---

## 5. Scenario 4: Blocked Account → Rejection → Cash-on-Delivery Recovery

1. Billing → **New order** → **Saatvik Foods (Blocked Overdue Demo)**. The card is red with **Blocked** and two reasons:
   * *"Exceeds credit limit by ₹15,400.00"*
   * *"Bill CW-04987/26-27 overdue 47 days (grace 30)"*
2. Add `MCC-9MM`, qty `10` at `₹141.00`. Grand total **`₹1,481.00`** (round-off `+₹0.50`). Press **`F4`**. The order goes on **Credit Hold**.
3. Supervisor: note *"Collect advance - account overdue"* → **`[ Reject / request advance ]`**. The order returns to billing as a **Draft** and its stock is released.
4. Billing → **Orders** → filter **Draft** → open the order → **`[ Open in order entry ]`**.
5. Change Payment terms to **Cash (COD)** and press **`F4`**.
6. **Verify:** the order goes straight to **Pending Inventory**, because cash-on-delivery orders never add to the ledger.

---

## 6. Scenario 5: Inter-State IGST + Split Cash-on-Delivery Collection

1. Billing → **New order** → `cape comorin` → **Cape Comorin Caterers (Inter-State IGST Demo)**.
   * The violet badge reads `Inter-state · IGST · 33-Tamil Nadu`, and credit shows **Good**.
2. Add `MCC-9MM`, qty `10` at `₹141.00` (Cash & Carry). Totals show **IGST `₹70.50`** with no CGST/SGST, rounded off `+₹0.50`, Grand total **`₹1,481.00`**. Press **`F4`**. It goes straight to Pending Inventory.
3. Raise a second order: **THE JADE WOK**, Payment terms **Cash (COD)**, `FORT-SUN` qty `10` at `₹180.00` = **`₹1,890.00`**. Press **`F4`**.
4. Godown: confirm and complete both picks.
5. Dispatch, in three steps:
   * **Assign:** tick both orders (Jade Wok stop `1`, Cape Comorin stop `2`), vehicle **KL-01-BW-8821**, driver **Rajesh Nair** → **Assign to vehicle for loading**. **TRIP-2026-0046** is Loading; no invoices yet.
   * **Security (Vinod S):** open `KL-01-BW-8821`, tick both lines → **Sign off load check**.
   * **Release (Anjali):** **Release trip: invoices, e-Invoices & e-Way Bills**.
   * **Verify:** invoices `CR-03010/26-27` (retail) and `CW-05697/26-27` (institutional). The Cape Comorin invoice prints `Place of supply: 33-Tamil Nadu`, `Inter-state supply (IGST)` and an IGST column in the HSN summary.
6. Driver (switch to **Rajesh Nair**):
   * Start at `62890`. (Before release the run sheet says *Loading · security is checking the load* and has no start button.)
   * At stop 1 (`COLLECT CASH: ₹1,890.00`), enter **Cash `1000`** and **UPI `890`** with ref `UPI/88213`. It shows *Matches amount due*.
   * Add the photo and receiver, then submit. The toast says *"Receipt RCT-00002/26-27 issued."*
   * Deliver stop 2; it's credit, so nothing to collect.
   * **Close trip** shows **Cash to hand over `₹1,000.00`** and **UPI (already in bank) `₹890.00`**.

---

## 7. Scenario 6: Supervisor Rules (Blueprint Module M)

1. Supervisor → **Rules & settings**. Change **Overdue grace** from `30` to `10` and **Save rules**.
2. Billing → raise a credit order for **SEABREEZE CAFE - UD** (any small line).
3. **Verify:** the order is now **blocked**, because *"Bill CW-05391/26-27 overdue 12 days (grace 10)"*. Before the change it was only a warning.
4. Set the grace back to `30`.
5. **Rules & settings → Company master** (Choice Trade Links):
   * **Verify:** GSTIN `32AAAPX****F1Z3`, PAN `AAAPX****F` and A/c `************0007` carry a **Masked** tag; phone `0471-2474799, 8590947470`, `ctltvm@gmail.com`, FSSAI `11318001001900`, South Indian Bank, Kumarapuram, IFSC `SIBL0000773`.
   * Change the GSTIN's last character to `4` and press **Save company**. **Verify:** refused, *"A masked GSTIN (with \*) can only be kept as it is"*. Press **Discard changes**.
   * Open the `CR-03009` invoice from Scenario 2: the footer shows PAN `AAAPX****F` · South Indian Bank, Kumarapuram · A/c `************0007` · IFSC `SIBL0000773`.
6. **Rules & settings → Document numbering:**
   * **Verify:** FR shows last used `CR-03010/26-27` and next `CR-03011/26-27` (Scenarios 2 and 5 used 03009 and 03010).
   * Type `3008` for CR. **Verify:** refused, *"Must be above 3010"*, and **Save numbering** stays disabled. Type the current value back without saving.

---

## 8. Scenario 7: Management Dashboard Tour (Blueprint Module K)

**Goal:** Show the MD one live screen for sales, margin, cash, receivables, the order pipeline, godowns, fleet, staff and exceptions — every tile clicking through to the list behind it.

Run it after Scenarios 1–6, while Rajesh is still on the road (before he closes his trip in Scenario 9). Month-to-date figures include the 30 days of **demo history**, so they change with the demo date; today's figures below come only from Scenarios 1–6.

1. Click **`[ 📊 Mohan Krishnan ]`**. The app opens **MD dashboard** (`/management/dashboard`). Leave the period switch on **Today** for the lower sections.
2. **KPI row:**
   * Sales today **`₹13,504.00`** from `4` invoices (CW-05696, CR-03009, CR-03010, CW-05697).
   * Gross margin month to date, marked **ESTIMATE** (cost = each item's demo last-purchase rate).
   * Collected today **`₹2,258.00`** from `2` receipts (`₹368` counter + `₹1,890` on delivery).
   * Receivables **`₹24,95,704.00`** (the opener figure plus ABC's `₹9,765` and Cape Comorin's `₹1,481`); Overdue **`₹7,16,249.00`** across `4` customers.
   * Cash with drivers **`₹1,000.00`** — Rajesh's cash from THE JADE WOK, not yet handed over.
3. **Sales — last 14 days:** stacked columns by customer type (HoReCa, Supermarket, Retail, Walk-in). Hover a day for the split; click it to open that day's invoices in **Orders**. Sundays are empty.
4. **Receivables ageing:** Not yet due `₹17,79,455.00` · 0–7 days `₹4,00,849.00` · 8–15 days `₹2,35,400.00` · 16–30 days `₹0.00` · 30+ days **`₹80,000.00`**. Click **30+ days** → **Customers & dues** filtered to Saatvik Foods.
5. **Top 5 overdue risk** (₹ overdue × days): **Saatvik Foods** first, Blocked. Click it to open its ledger.
6. **Order flow:** Credit Hold `1` (SEABREEZE from Scenario 6), Pending Inventory `1` (Saatvik's COD order from Scenario 4); Recheck, Loading and Load Checked are `0`. The three stage-time cards average billed → verified → dispatched (billing's release) → delivered from the audit log. On-time delivery **100%** (3 of 3 delivered on or before the wanted-by date).
7. **Godown health:** Main (Chackai) shows quarantined **`₹1,192.00`** at cost (2 chicken packs from Scenario 1 + 2 kg peas from Scenario 3). **Low stock** lists **Chicken Breast `0 / 20`** and **PAGRO GREEN PEAS `6.000 / 10.000`**; **Reorder list** opens the stock ledger filtered to them.
8. **Fleet today:** `1` trip on the road, `0` loading, `0` released, **`28`** km (Suresh's TRIP-2026-0045), cash with drivers `₹1,000.00` (Rajesh · TRIP-2026-0046, on road).
9. **Staff** (orders per clerk, picks and discrepancy rate per checker, drops and on-time per driver). Click a name for their orders.
10. **Exceptions:**
    * Credit overrides granted `1`, worth **`₹11,067.00`**; `1` waiting on hold now.
    * Pick discrepancies: Physical Damage / Packaging Leak `1` · `₹1.0k` at cost (2 packs × ₹512).
    * Damage logged: Carton Crushed `1` (`₹168`). **List** opens the damage log.
    * Counter cash variance: none yet today.
11. Switch the period to **Month to date** or **Last 30 days**: staff, stage times, on-time and exceptions now include the demo history.

> The Supervisor (Arun) sees the same dashboard under **Management → MD dashboard**. Billing does not.

---

## 9. Scenario 8: Collection Against Old Bills Unblocks Saatvik (Blueprint Module H)

**Goal:** A payment against the 47-day bill brings Saatvik Foods back inside the rules, and its next credit order is released without a supervisor.

1. Click **`[ 👩‍💼 Anjali M ]`** → **Customers & dues** (`/billing/customers`). Saatvik Foods shows **Blocked**, `₹35,400.00` in 8–15 days and **`₹80,000.00`** in 30+ days.
2. Open **Saatvik Foods**. **Open bills:** `CW-04987/26-27` **47d overdue** `₹80,000.00` and `CW-05420/26-27` 9d overdue `₹35,400.00`. The ledger below runs to `₹1,15,400.00 Dr`.
3. Under **Record a payment**, choose **Selected bills** and tick **CW-04987/26-27**. The amount defaults to `80000` and the bill shows `₹80,000.00` under *This payment*.
4. Click **`[ Collect ₹80,000.00 ]`**. In **Collect against old bills**:
   * Change Cash to `30000`.
   * Click **`+ Cheque`**; it pre-fills `50000`. Cheque no. `004512` (required).
   * The header reads **Balanced ✓**. Click **`[ Record payment & print receipt ]`**.
5. **Verify:**
   * Receipt **`RCT-00003/26-27`** lists *Bill settled* `CW-04987/26-27 ₹80,000.00`, Cash `₹30,000.00`, Cheque `004512 ₹50,000.00`, *Rupees Eighty Thousand Only*.
   * The toast says *"Credit standing Blocked → Warning."*
   * Outstanding **`₹35,400.00`**, available credit **`₹64,600.00`**; the only reason left is *"₹35,400.00 overdue, oldest 9 days past due"* (inside the 30-day grace).
   * **Receipts** lists it with an *old bill* tag.
6. **New order** → Saatvik Foods, Payment terms **Credit**, `MCC-9MM` qty `10` → **`₹1,481.00`**. The credit card shows **Warning**, not Blocked. Press **`F4`**: the order goes straight to **Pending Inventory** (credit warned) — no hold.
7. **MD dashboard:** receivables drop by `₹80,000` to **`₹24,15,704.00`**, overdue to **`₹6,36,249.00`**, the 30+ bucket to `₹0.00`; collected today is **`₹82,258.00`**.

> Paying oldest-first works the same: **Oldest bills first** with `100000` settles CW-04987 in full and `₹20,000` of CW-05420. A payment above what is owed is refused (advances are not supported yet).

---

## 10. Scenario 9: Driver Cash Handover & Counter Closing with a Variance (Blueprint Module H)

**Goal:** Driver cash reaches the drawer, the cashier counts by denomination, and a shortage is logged for management.

1. Click **`[ 🚚 Rajesh Nair ]`** at phone width → **All stops done — close trip**. End odometer `62912` (**22 km**) → **`[ Close trip & submit run-sheet ]`**. The toast reminds him to hand `₹1,000.00` to the billing counter.
2. **Verify** the run sheet now shows a yellow card **"Hand over cash at the billing counter · ₹1,000.00"** for TRIP-2026-0046 (the trip's collector is the billing counter, the default). On the MD dashboard, cash with drivers still reads `₹1,000.00` (back, not handed over) and km today is `50`.
3. Click **`[ 👩‍💼 Anjali M ]`** → **Counter closing** (`/billing/counter`).
   * **Change float ₹4,000.00 (C2):** count the opening float. Click **Fill the usual make-up** (₹100 × `20`, ₹50 × `20`, ₹20 × `25`, ₹10 × `50`; the total turns green at `₹4,000.00`) → **`[ Open counter ]`**. A count that is not exactly ₹4,000 cannot open the counter. The float is kept out of the books: it is in no expected figure, report or dashboard tile.
   * Under **Driver cash handover**, Rajesh · TRIP-2026-0046 shows `₹1,000`.
   * Change the amount to `900`: a note becomes mandatory (*"Why short ₹100.00?"*). Put it back to `1000`.
   * Click **`[ Receive cash ]`**. Rajesh's run sheet now shows *"₹1,000.00 handed over"*; the dashboard's cash with drivers drops to `₹0.00`.
4. **Expected collected cash** (the float is not in it):
   * Counter sales — cash **`₹168.00`** (Scenario 2)
   * \+ Old-bill collections — cash **`₹30,000.00`** (Scenario 8)
   * \+ Driver cash received by billing **`₹1,000.00`**
   * = Expected collected cash **`₹31,168.00`**
   * A4: expenses are not on this figure. Open **Office cash → Petty cash voucher**: *Tea and snacks*, paid to `Tea stall`, `120` → **PCV-00001/26-27**, paid from office cash (`₹10,000.00` → `₹9,880.00`). The closing still reads `₹31,168.00` and names the voucher under it.
5. **Closing count:**
   * **1. Change float set aside:** ₹100 × `20`, ₹50 × `20`, ₹20 × `25`, ₹10 × `50` = **`₹4,000.00`** (green). Any other total keeps **Close** disabled (*"Set aside exactly ₹4,000.00 as the float."*).
   * **2. Collected cash (everything else):** ₹500 × `61`, ₹200 × `2`, ₹100 × `1`, ₹20 × `3`, ₹5 × `1`, ₹2 × `1`, ₹1 × `1` → **`₹31,068.00`**, **Shortage `₹100.00`**. A missing note always shows here, as a collected-cash shortage, because the float is set aside whole first.
6. **`[ Close counter for today ]`** stays disabled until a closing note is entered: *"₹100 short — checked against the day book"*. All the collected cash, **`₹31,068.00`**, moves to office cash; the ₹4,000 float stays in the drawer for tomorrow.
7. Click **`[ Close counter for today ]`**.
8. **Verify:**
   * The toast reads *"Counter closed; ₹31,068.00 moved to office cash. Shortage of ₹100.00 logged for management."*
   * The closing card shows Expected (collected) `₹31,168.00`, Counted (collected) `₹31,068.00`, Variance `-₹100.00`, Moved to office cash `₹31,068.00`, the notes counted, the float set aside, and the note.
   * **Recent closings** has today on top with **Short ₹100.00**; earlier days come from the demo history.
   * A second closing for today is refused, and further driver cash goes into tomorrow's drawer.
   * **MD dashboard → Exceptions → Counter cash variance:** `1` of `1` closings, short `₹100.00`; the activity log has a `CASH_VARIANCE` entry.

---

## 11. Scenario 10: Activity Log, the Immutable Audit Trail (Blueprint Module L)

**Goal:** Show that every action from Scenarios 1–9 was logged automatically (who, when, what it touched and the order status before → after) and that nobody can change the log.

Run it right after Scenario 9.

1. Click **`[ 🛡️ Arun Varma ]`** → **Management → Activity log** (`/admin/activity`). The MD sees it too: use **Activity log** in the dashboard header, or the **Activity log** link on the *Exceptions* card.
2. Read the grey banner: *Read-only … cannot be edited or deleted by anyone.* No row has an edit or delete control.
3. Click **Today**. You should see **56 entries**. The area chips read:
   * Orders `9` · Credit control `2` · Godown picking `4` · Damage & quarantine `1` · Counter sales `1`
   * Security & loading `10` · Dispatch `11` · Driver & delivery `10` · Collections `1` · Cash & counter `4` · Office cash `1` · Staff & handovers `0` · Rules & settings `2`

   Security & loading holds, for Scenarios 1 and 5, the three **Assigned for loading** and three **Load checked** order entries plus each trip's **Trip assigned for loading** and **Load check signed off**. Dispatch holds the three **Invoiced & released**, three **e-Invoice IRN generated** and three **e-Way Bill generated** entries and the two **Trip released** entries (Scenario 13).
4. Type **`CW-05696`** in the search box. ABC Food Services' order trail reads, oldest at the bottom:

   | Action | Status change | User |
   | :--- | :--- | :--- |
   | Submitted to godown | New → **Credit Hold** | Anjali M |
   | Credit override approved | Credit Hold → Pending Inventory | Arun Varma |
   | Discrepancy flagged | Pending Inventory → Discrepancy | Manoj K |
   | Lines adjusted | (no change) | Anjali M |
   | Submitted to godown | Discrepancy → Pending Inventory | Anjali M |
   | Pick verified | Pending Inventory → Verified | Manoj K |
   | Assigned for loading | Verified → Loading | Anjali M |
   | Load checked | Loading → Load Checked | Vinod S |
   | Invoiced & released | Load Checked → Released | Anjali M |
   | e-Invoice IRN generated | (no change) | Anjali M |
   | e-Way Bill generated | (no change) | Anjali M |
   | Trip released | (trip-level) | Anjali M |
   | Out for delivery | Released → Out for Delivery | Suresh Kumar |
   | Delivered with POD | Out for Delivery → Delivered | Suresh Kumar |
5. Clear the search and click **Cash & counter**. Four entries:
   * **Driver cash received**, Rajesh, with a `TRIP-2026-0046` chip.
   * **Counter opened (float counted)**, with an *Opening* chip.
   * **Counter closed**.
   * **Cash variance**, *Shortage of ₹100.00 …*.

   Click the trip chip: the trip manifest opens.
6. Click **Collections**. The entry is Saatvik's ₹80,000 payment, with chips **RCT-00003/26-27** (opens the receipt) and **Saatvik Foods** (opens the ledger).
7. Choose **Rajesh Nair · Driver** in the user filter. His day reads, newest first:
   * Trip closed
   * Delivered ×2
   * Trip started (*… at 62890 km with 2 stop(s)*)
   * Out for delivery ×2
8. **Rules & settings** shows Scenario 6's two changes, *overdueGraceDays: 30 → 10* and *10 → 30*, both by Arun.
9. **Download CSV** saves the filtered entries (`activity-log_….csv`). It has the date and time, user, role, area, action, detail, status before and after, and the document numbers.
10. Switch to **Anjali M** and open `/admin/activity`: *"This screen belongs to the supervisor."* Billing cannot see the log.

---

## 12. Scenario 11: Reports with CSV Export (Blueprint Module K)

**Goal:** Produce the accountant's registers for today and prove they reconcile with the MD dashboard.

1. As **Arun** (or **Mohan**), open **Management → Reports** (`/reports`), or click **Reports** on the dashboard header. Pick **Today**.
2. **Sales register.** 4 invoices (3 B2B, 1 B2C):

   | Invoice | Customer | Total | Payment mode | Place of supply |
   | :--- | :--- | ---: | :--- | :--- |
   | CW-05696/26-27 | ABC Food Services | `9,765.00` | Credit (on account) | 32-Kerala |
   | CR-03009/26-27 | CASH SALES (Counter) | `368.00` | Split | 32-Kerala |
   | CR-03010/26-27 | THE JADE WOK | `1,890.00` | Split | 32-Kerala |
   | CW-05697/26-27 | Cape Comorin Caterers | `1,481.00` | Credit (on account) | 33-Tamil Nadu |

   Totals:
   * Taxable `12,824.74`
   * CGST `304.10`, SGST `304.10`, IGST `70.50`
   * Round-off `0.56`
   * **Total `₹13,504.00`**, the same as the dashboard's *Sales today*

   Click an invoice number to open the order, or a customer to open the ledger.
3. **HSN-wise tax summary.** Five lines:
   * 0207 Chicken, 15 Pack, `9,300.00`
   * 1512 Fortune, 10 Nos, `1,800.00`
   * 1806 2M White (18%), 1 Kg, `257.14`
   * 2004 McCain (IGST), 10 Kg, `1,410.00`
   * 2103 Fruitoman's (12%), 2 Nos, `57.60`

   Total tax is `₹678.70`. The note shows *HSN value ₹13,503.44 + freight ₹0.00 + round-off ₹0.56 = sales register ₹13,504.00*.
4. **Collections register.** **`₹82,258.00`** in total: Cash `₹31,168.00`, UPI `₹1,090.00`, Cheque `₹50,000.00`. That is the dashboard's *Collected today*. The receipts are:
   * RCT-00001 (counter sale, CR-03009)
   * RCT-00002 (on delivery, CR-03010)
   * RCT-00003 (against old bills, CW-04987), whose **Cheque no. · bank · date** column reads `004512`
5. **Receivables ageing** (live, as of now): receivables **`₹24,15,704.00`** and overdue **`₹6,36,249.00`**, the dashboard's figures.
   * Buckets: not yet due `₹17,79,455.00`, 0–7 days `₹4,00,849.00`, 8–15 days `₹2,35,400.00`, 16–30 days `₹0.00`, 30+ days `₹0.00`.
   * Saatvik now shows only `₹35,400.00` in 8–15 days, oldest 9 days.
6. **Stock position** (live): one row per godown × batch, with physical, reserved, quarantined, available, expiry status and value at estimated cost.
   * Chackai `₹1,32,229.20`, World Market `₹73,570.00` (A2 added the World Market-only green peas, ₹2,016; A3 the sausages at Chackai, ₹5,700): **`₹2,05,799.20`** in all.
   * Quarantined `₹1,192.00`.
   * Near expiry `₹504.00`: the 6 kg of peas left in EXP-BATCH-09.
7. **Damage & quarantine register.** Two rows, `₹1,192.00` in all:
   * Chicken, *Damaged at pick*, 2 Pack, `₹1,024.00`.
   * Peas, *Carton crushed* (damage logger), 2 Kg, `₹168.00`.
8. Click **Download CSV** on any report. Open the file in Excel:
   * ₹ signs and names show correctly (the file is UTF-8 with a BOM).
   * Amounts are plain numbers such as `13504.00`, so you can sum them.
   * Text with commas or quotes stays in one cell.
   * The last row is **TOTAL**.

   The CSV also carries the extra columns listed under the table, such as order no., B2B/B2C and freight.
9. Switch the range to **Month to date**. The sales and collections totals now equal the dashboard's *Sales month to date* and *Collected month to date*, demo history included.
10. As **Anjali**, open **Sales desk → Reports**. Billing sees only the sales register, HSN summary and collections register.

---

## 13. Scenario 12: Low-Stock & Near-Expiry Alerts in the Godown App

**Goal:** The godown sees what to reorder and what to pull from the rack, and quarantines an expiring batch in two taps.

1. Click **`[ 📦 Manoj K ]`** at phone width. The bottom nav shows **Alerts** with a red **`3`**.
2. Open **Alerts** (`/inventory/alerts`):
   * **Expiring within 30 days · 1.** `EXP-BATCH-09`, Chackai, **10 days left**, 6.000 Kg on the shelf, `₹504.00` at cost.
   * **At or below reorder level · 2.**
     * Chicken Breast `0 / 20 Pack`, *Short 20 Pack*, with Chackai 0 and World Market 0.
     * Green peas `6.000 / 10.000 Kg`, *Short 4.000 Kg*, with Chackai 6.000 and World Market 0.000.
   * The godown switch (**Both / Chackai / World Market**) filters the lists.
3. Tap the peas batch. The **Damage & expiry log** opens with godown, product, batch `EXP-BATCH-09` and **Expired** already filled in, plus a note *"From stock alerts …"*.
4. Enter `6` and tap **Log Damaged Stock & Quarantine**. The toast reads *Available: 6.000 → 0.000 Kg*.
5. **Verify:**
   * **Alerts** drops to `2`, and the expiring list is empty.
   * The peas now show *Short 10.000 Kg*.
   * In the activity log, the newest entry is **Stock quarantined** by Manoj, with an `EXP-BATCH-09` chip.
   * In the damage register, today's total is `₹1,696.00`.
   * On the MD dashboard, Chackai's quarantined value is `₹1,696.00` and its near-expiry value is `₹0.00`.
6. *(Optional)* As Arun, set **Near-expiry days** to `180` in **Rules & settings**. Batches expiring within six months join the godown's list at once: on 13 Oct 2026, that is the mayo batches CS-441 and CS-442 (31 Mar 2027). Put it back to `30`.

## 14. Scenario 13: e-Invoice, e-Way Bill & Delivery Challan Downloads (Blueprint Modules E & F)

**Goal:** Every document a dispatch needs comes out in one click per kind, and godown-to-godown moves travel on a delivery challan.

**Business rules (14 Oct):**
* **Every dispatched bill gets an e-Way Bill.** There is no ₹50,000 cap: *Rules & settings → e-Way Bill threshold* is `0`. Part B is the vehicle chosen on the Dispatch board. Since C1 the documents are created when billing **releases** the load-checked trip, not when it is assigned.
* **e-Invoices (IRN + QR) go to GST-registered (B2B) buyers only.** Walk-in and unregistered buyers get a plain tax invoice. Counter sales to B2B buyers get an IRN too, but no e-Way Bill.
* **Delivery challans are only for godown-to-godown transfers**, never for customer dispatch.
* **DEMO numbers.** The IRN is the real SHA-256 of GSTIN + financial year + `INV` + invoice number. The Ack number, e-Way Bill number and QR are generated locally, and every document says so, until the GSP / EWB API is connected in Phase 2.

**Trip documents (Billing):**
1. As Anjali, open **Dispatch → Trips** and click **Documents** on `TRIP-2026-0045` (or use the manifest that opens right after releasing a trip). A trip still loading shows a **Loading list** instead, with a note that its documents come at release.
2. The **Trip documents** bar has one button per kind, each with a count. Each button downloads **one merged PDF covering every stop**:
   * **Tax invoices**, with an *Invoice copies* switch: 1 = original, 2 adds *Duplicate for transporter*, 3 adds *Triplicate for supplier*.
   * **e-Invoices**: the IRP-style print, with IRN, Ack, QR, party, goods and value details.
   * **e-Way Bills**: the EWB-01 layout with Part A (document, value, HSN, places) and Part B (vehicle).
   * **Manifest**.
   * **All documents**: the driver's bundle, the manifest followed by each stop's invoice, e-Invoice and e-Way Bill.
3. Files are named after the trip, for example `TRIP-2026-0045_e-way-bills.pdf`.
4. Old trips from the demo history have e-Invoices and e-Way Bills too, so any trip in the list can be downloaded.
5. For a single order, **Orders → order → Invoice & receipts** has **Invoice PDF**, **e-Invoice** and **e-Way Bill** buttons next to **Print**.

**Godown-to-godown transfer (Godown, phone width):**
1. As Manoj, open **Transfers** in the bottom nav.
2. Set **From** to Chackai and **To** to World Market. Product `FORTUNE FRYOLA SUN 1 LTR`, batch `FT-901`, quantity `10`, then **Add**. The line shows `₹1,510.00` at cost (₹151 per unit).
3. Vehicle `KL-01-CD-4512`. Distance defaults to `4` km.
4. Tap **Dispatch · challan + e-Way Bill**:
   * **`DC-00001/26-27`** is on the road, with an e-Way Bill whose Part B is `KL01CD4512`.
   * Chackai's physical stock drops by 10 at once.
   * **Transfers** shows a badge `1` while the goods are in transit.
5. Tap **Delivery challan** to download the challan, which carries:
   * the from and to godowns, vehicle and e-Way Bill number
   * the batch and expiry of each line, valued at cost
   * the line *"no sale … no tax"*
   * signature boxes for dispatcher, driver and receiver
6. Tap **Confirm received at World Market**. World Market now has a batch `FT-901` of 10 Nos, with the same expiry (31 Jul 2027), alongside its own `FT-902`.
7. The activity log shows **Transfer dispatched (challan)** and **Transfer received**, alongside **e-Invoice IRN generated** and **e-Way Bill generated** for every dispatch.

> **Note (A1):** World Market is a CTL godown, so this challan stays inside one company and one GSTIN. Food Solutions has a single godown and no Transfers tab; goods for FS go as an ordinary sale to the sister company (Scenario 19).

---

## 15. Scenario 14: Recheck, Edit with an Added Item, Revoke & a Driver Cheque (C1)

**Goal:** Show what can still change between the godown and the road, and what can't once a trip is released. Security flags a short line and the godown rechecks it; billing adds an item to an order already on the truck; billing takes another order off the truck; the driver is paid by cheque.

> Run this on its own: click **Reset demo** first. Its numbers start fresh (ORD-2026-0001, TRIP-2026-0045, CW-05696, RCT-00001), so they repeat numbers from Scenarios 1–2 on a different run.

1. **Two orders (Anjali, New order, Cash & Carry prices):**
   * **Hotel Sea Pearl**, Payment terms **Cash (COD)**, `FORT-SUN` qty `6` = **`₹1,134.00`** → `F4`. ✅ `ORD-2026-0001`.
   * **Lulu Hypermarket (Kottiyam)**, **Credit**, `MCC-9MM` qty `20` = **`₹2,961.00`** → `F4`. ✅ `ORD-2026-0002`, *Credit warned* (a bill 7 days past due, inside the grace).
2. **Manoj:** confirm both picks.
3. **Anjali → Dispatch:** tick both (Sea Pearl stop `1`, Lulu stop `2`), vehicle **KL-01-CD-4512**, driver **Suresh Kumar** → **Assign to vehicle for loading**. ✅ **TRIP-2026-0045** is Loading, `0/2` lines ticked, no invoices.
4. **Vinod S (phone width):** open `KL-01-CD-4512`.
   * Tick Sea Pearl's `6 Nos` FORTUNE line.
   * On Lulu's `20.000 Kg` McCain line tap **Flag** → **Short**, on the truck `18`, reason *"Only 18 kg on the truck"* → **Send to recheck**.
   * ✅ Lulu's card turns red: *With the godown for a recheck: Security: MCCAIN FRENCH FRIES 9 MM-KG (MC-881) short — 18 of 20 Kg on the truck…*. **Sign off load check** is disabled: *1 order(s) are with the godown*.
5. **Manoj:** the queue shows `ORD-2026-0002` with a **Recheck** badge, the trip number and Vinod's reason. Open it: *Recheck every line · asked by Vinod S*. Tap **Confirm 20.000** → **Complete Pick & Return to TRIP-2026-0045**. ✅ The toast says it is back on the truck for the security check.
6. **Anjali → Orders → ORD-2026-0001 → Edit order.** The entry screen reads *Edit ORD-2026-0001 · Loading* with a note that changed lines go back to the godown and security re-checks the order.
   * **+ Add line item** → `MILKY MIST UHT CREAM` qty `4` (`₹259.20`). ✅ Taxable `₹2,116.80`, CGST `₹52.92`, SGST `₹52.92`, round-off `+₹0.36`, **Grand total `₹2,223.00`**.
   * Press `F4` (**Save changes**). ✅ The order is **Pending Inventory** and still on TRIP-2026-0045.
7. **Manoj:** the card reads **Re-pick 1 of 2**. Open it: *Billing changed this order: pick 1 line(s)*, the oil listed as *already verified, unchanged*. Confirm `4` → **Complete Pick & Return to TRIP-2026-0045**.
8. **Anjali → Dispatch → On the loading bay:** Lulu has asked for tomorrow. Click **Revoke** on `ORD-2026-0002`, reason *"Lulu asked to deliver tomorrow"*. ✅ Lulu is back under *Verified at the dispatch bay*; the trip has one order left, still Loading.
9. **Vinod S:** Sea Pearl's ticks were cleared by the edit. **Tick all** (`2/2 loaded`) → **Sign off load check**. ✅ *Load Checked*, signed off by Vinod S.
10. **Anjali → Release trip.** ✅ **CW-05696/26-27** with an IRN (Sea Pearl is GST-registered) and an e-Way Bill, Part B **KL01CD4512**; download **e-Way Bills** from the Trip documents bar. Open the order: *Released with invoice CW-05696/26-27* and no Edit, Recheck or Revoke buttons (the services refuse them too).
11. **Suresh (phone width):** start at `31410`. Stop 1 shows *COLLECT CASH: ₹2,223.00*.
    * Mark all delivered. Clear Cash and enter **Cheque `2223`**: cheque no. `004517`, cheque date today, bank `Federal Bank`, then **Photo of cheque** (or *No camera? Sample cheque*). ✅ The photo is mandatory: submit stays disabled until it is there.
    * Add the POD photo and receiver *Head chef* → submit. ✅ *Receipt RCT-00001/26-27 issued.*
    * **Close trip** at `31432` (22 km). ✅ *Cash to hand over ₹0.00*, *Cheques to hand over · 1 · ₹2,223.00 · 004517 · Federal Bank · Hotel Sea Pearl*. The run sheet card reads **Hand over cheques at the billing counter**.
12. **Anjali → Counter closing:** the handover card shows *Collected ₹0.00 cash + 1 cheque(s) ₹2,223.00* and the cheque with its photo, number, bank, date, invoice and receipt. Click **Receive cash & cheques** with ₹0. ✅ Expected collected cash stays **₹0.00**: cheques never count as drawer cash, and the change float is not in the figure (C2).
13. **Arun:**
    * **Reports → Collections register, Today:** RCT-00001, Cheque `2,223.00`, *Cheque no. · bank · date* `004517 · Federal Bank · <today>`.
    * **Activity log → Security & loading, Today:** *Assigned for loading* ×2, *Trip assigned for loading*, *Load line flagged* (Loading → Recheck, Vinod S), *Revoked from truck* (Loading → Verified), *Load checked*, *Load check signed off*. The *Delivered with POD* entry names the cheque.

---

## 15a. Scenario 15: Several Roles, a Collector Holding Cash, Handovers, the Crew Board and Product Codes (C2)

**Goal:** Show C2: one person acting in two roles, driver cash collected by a colleague and carried to billing, responsibility passed between colleagues (accepted, and forced by the supervisor), the read-only crew board, and 3-letter product codes.

> Run this on its own: click **Reset demo** first. Its numbers start fresh (ORD-2026-0001, TRIP-2026-0045, CR-03009, RCT-00001), so they repeat numbers from other runs.

1. **Several roles (persona bar):** click **📦 Godown**, then pick **Biju Thomas** in the person dropdown. ✅ An **Acting as Godown | Security** switch appears. Click **Security**: ✅ Biju's Security screen (*Security · Biju Thomas*, Load check + Crew tabs). Click **Godown** to switch back. Opening a security link while acting as Godown also switches him to Security.
2. **Product code (Anjali, New order):** THE JADE WOK, **Cash (COD)**. In the product cell type **`ffs`**: ✅ **FORTUNE FRYOLA SUN 1 LTR** with its `FFS` chip comes up first. Qty `10` → **`₹1,890.00`** → `F4`. ✅ `ORD-2026-0001`. (Sales desk → **Product codes** lists every code with **Suggest**, **Save** and **Clear**; codes are 3 letters A–Z and unique.)
3. **Handover accepted:** **Manoj** opens ORD-2026-0001 → **Claim pick** (✅ *You have this*) → **Hand over** → colleague **Biju Thomas** (the only other Godown holder; Vinod and the MD are not offered), reason *"Going off shift at 2 pm"* → **Send request**. ✅ *Handover to Biju Thomas pending*; Manoj stays responsible until Biju answers.
   * **Biju (Godown):** ✅ *Handed over to you · 1* at the top of the queue. **Accept**. ✅ The queue card shows **You**. Confirm the pick (`10`) → **Complete Pick & Stage for Dispatch**. Manoj could no longer complete it.
4. **Collector (Anjali → Dispatch):** tick ORD-2026-0001, vehicle **KL-01-BW-8821**, driver **Rajesh Nair**, **Driver's cash goes to → Vinod S** → **Assign to vehicle for loading**. ✅ **TRIP-2026-0045**.
5. **Vinod:** tick the line → **Sign off load check**. **Anjali → Release.** ✅ **CR-03009/26-27**.
6. **Rajesh:** start at `62890`; deliver with **Cash `1000` + UPI `890`** (ref `UPI/88213`) → ✅ **RCT-00001/26-27**; close at `62912`. ✅ The run sheet reads **Hand over cash to Vinod S (collector) · ₹1,000.00**. The MD dashboard shows cash with drivers **`₹1,000.00`**.
7. **Vinod (his Load check screen):** ✅ *Cash to receive from drivers · Rajesh Nair · TRIP-2026-0045 · ₹1,000.00*. Try `950`: a note becomes mandatory. Put back `1000` → **Receive cash**. ✅ A yellow card: **Cash you hold for billing · ₹1,000.00**. ✅ MD dashboard: cash with drivers **`₹0.00`**, *+ ₹1,000.00 with collectors*; the Fleet card lists *Vinod S · collector · TRIP-2026-0045*.
8. **Handover forced:** Anjali saves a draft for ABC Food Services (FRUIT-88 ×12) → ✅ `ORD-2026-0002`. **Orders → ORD-2026-0002 → Hand over** → **Divya R**, *"Leaving early today"*. **Arun → Supervisor → Staff & roles**: the table shows Biju with Godown and Security ticked (MD role locked). Under **Responsibility handovers**, click **Force handover**. ✅ *Forced by supervisor*; the order's chain of custody reads *responsible now Divya R*.
9. **Anjali → Counter closing:** **Fill the usual make-up → Open counter** (₹4,000 float). Under Driver cash handover, ✅ *Vinod S · TRIP-2026-0045 · Collector · Received ₹1,000.00 from Rajesh Nair* → **Receive from Vinod** (a different amount needs a note). ✅ Expected collected cash **`₹1,000.00`**. Float set aside: the usual make-up (`₹4,000.00`); collected cash ₹500 × `2` → **Balanced** → **Close counter**. ✅ Handed to MD **`₹1,000.00`**; the dashboard's cash with collectors is `₹0.00`.
10. **Crew board (Rajesh, 375 px) → Crew tab:** ✅ Delivered: **TRIP-2026-0045 · KL-01-BW-8821 · Rajesh Nair · 1/1 delivered** and **CR-03009/26-27 · THE JADE WOK · Trivandrum Central · 9744556677**. Tap **Items · 1** on the order: ✅ `FFS` FORTUNE FRYOLA SUN 1 LTR · Main (Chackai) · **10 Nos**. Tap **Load list · 1 product(s)** on the trip: ✅ `FFS` … **10 Nos**. No prices, totals, credit or balances anywhere; no sideways scrolling. The Godown, Security and Billing apps have the same board.
11. **Arun → Activity log → Staff & handovers, Today:** *Handover requested* (Manoj K, as Godown), *Handover accepted* (Biju Thomas, as Godown), *Handover requested* (Anjali M), *Handover forced by supervisor* (Arun Varma, as Supervisor). Every entry shows the role the person acted as; **Cash & counter** shows *Driver cash received* (Vinod S, as Security), *Collector cash received by billing*, *Counter opened* and *Counter closed*.

## 15b. Scenario 16: Purchase Order to Supplier Payment, and a Blind Stock Count (E)

**Goal:** Show batch E: a PO above the ₹50,000 limit approved by the supervisor and sent, goods arriving in two deliveries and inspected line by line on the godown phone (one damaged line not accepted), stock rising only by what was accepted, a supplier bill whose rate differs from the PO, a part payment by cheque, the supplier ledger and payables ageing. Then a stock-take: schedule → blind count → variance → supervisor approval.

> Run this on its own: click **Reset demo** first. It mints PO-00001, GRN-00001/2, PB-00001, PAY-00001 and SC-00001 (all /26-27). Supplier names and GSTINs are DEMO; the demo history already holds a few weeks of purchasing (PO-H…, GRN-H…, PB-H…, PAY-H…). Notes asked for by **Approve / Reject / Accept** come up in the app's note dialog (Enter confirms, Esc cancels; a required note can't be left blank).

**Before:** **Divya → Purchase** (the 🧾 **Purchase** desk, or Divya's **Acting as Billing | Purchase** switch). **Suppliers** shows five DEMO suppliers; Coimbatore Sauces & Spreads is in Tamil Nadu (**IGST** badge). The MD dashboard's new **Purchase & payables** card reads payables **`₹2,56,063.00`**, overdue **`₹70,464.00`**.

1. **Raise the PO (Divya → Purchase orders → New purchase order):** supplier **SUP-001 Kerala Cold Chain Poultry (DEMO)**, receive into **Main (Chackai)**. Lines: **Chicken Breast Boneless 2kg × `60`** (rate fills in at the last purchase rate **₹512.00**, 5%) and **Chicken Nuggets 1kg × `80`** (**₹252.00**). ✅ Taxable **`₹50,880.00`**, CGST **`₹1,272.00`**, SGST **`₹1,272.00`**, total **`₹53,424.00`**, and the banner *Above the ₹50,000.00 approval limit*. **Save draft** → ✅ **PO-00001/26-27**. *Mark as sent* is not offered; **Send for approval**.
2. **Arun → Supervisor → Purchase approvals** (badge **1**): the PO with its lines and the limit. **Approve** (note *Festive stock*). ✅ Divya's PO page: *Approved by Arun Varma*. **Mark as sent** → ✅ status **Sent**. **PO PDF** downloads the printable purchase order (supplier, deliver-to godown, lines, GST, totals, *Approved by Arun Varma*).
   * *(Optional)* A PO of ₹50,000 or less shows **Mark as sent** straight away. Rules & settings → **Purchase order approval limit** changes the ₹50,000.
3. **First delivery (Divya → PO page → Record goods arrived):** delivery note **`DN-4471`**, inspection by **Manoj K**, arrived **Breast `40`**, **Nuggets `80`** → **Record arrival**. ✅ **GRN-00001/26-27**, *Awaiting inspection*; the PO table shows 40 / 80 under *Arrived, to inspect*. **Stock has not moved** (Chicken Breast still on Manoj's low-stock alert, available 17).
4. **Manoj (375 px) → Receive** (badge **1**): ✅ *GRN-00001 · Yours to inspect*. Open it. For each line enter what arrived, the batch and expiry from the label, the condition and the accepted quantity:
   * **Breast:** received `40`, batch **`KCC-B-2611`**, expiry **31-10-2027**, Good, accepted `40` ✅ *40 Pack into stock*.
   * **Nuggets:** received `80`, batch **`KCC-N-2611`**, expiry **31-10-2027**, accepted **`74`**. ✅ *Not accepted: 6 Pack — why?* → **Damaged**, note *Packs torn* ✅ *74 Pack into stock*.
   * **Complete inspection.** ✅ **Alerts**: Chicken Breast is no longer at or below its reorder level (available **57**). Stock ledger: new batches **KCC-B-2611** (40) and **KCC-N-2611** (74) at Chackai. The 6 damaged packs never enter stock.
   * ✅ PO-00001 is **Partly received**: Breast received 40 / accepted 40 / **pending 20**; Nuggets received 80 / not accepted **6** / accepted 74 / **pending 6**.
5. **Second delivery:** Divya → **Record goods arrived** (the open 20 and 6 fill in) → note **`DN-4502`** → ✅ **GRN-00002/26-27**. Manoj opens it, taps the **KCC-B-2611** and **KCC-N-2611** chips (same batch already on the shelf) → **Complete inspection**. ✅ PO-00001 **Received**, pending 0. Physical stock: breast **77**, nuggets **120**.
   * *(Optional)* An arrival above what is still open is flagged (*excess flagged*) and the excess can never be accepted at inspection.
6. **Supplier bill with a rate difference (Divya → Supplier bills → Enter supplier bill):** supplier SUP-001, bill no. **`KCC/26-27/0918`**, tick **GRN-00001** and **GRN-00002**. Lines fill in from the accepted quantities at PO rates (60 × ₹512, 80 × ₹252). Change the breast rate to **`515`**. ✅ Live 3-way check: *1 difference(s), ₹189.00 vs PO × accepted — Rate · Chicken Breast Boneless 2kg: expected ₹512.00, billed ₹515.00 (+₹189.00)*; taxable **`₹51,060.00`**, CGST / SGST **`₹1,276.50`** each, bill total **`₹53,613.00`** (PO × accepted ₹53,424.00). Leave the note empty → **Enter bill** → ✅ **PB-00001/26-27 · Awaiting supervisor**, due in 15 days.
7. **Arun → Purchase approvals:** ✅ *Supplier bills with differences · 1*. **Accept difference** (note *Price rise agreed on phone*). ✅ *Difference accepted*. (Before that, the bill could not be paid. A note from purchase when entering the bill makes it payable without the supervisor: *Difference noted*.)
8. **Part payment by cheque (Divya → Suppliers → Kerala Cold Chain Poultry → Pay):** **Bills I tick** → tick **PB-00001**, amount **`30000`**, **Cheque** **`004512`**, South Indian Bank → **Pay ₹30,000.00**. ✅ **PAY-00001/26-27** with **Voucher PDF**.
9. **Ledger and ageing (same page):** ✅ Payable **`₹78,841.00`** (opening ₹28,600 + PB-H0005 ₹26,628 + PB-00001 ₹23,613 still to pay), overdue **`₹28,600.00`** (the opening balance, 7 days past due). The ledger runs OPENING/SUP-001 ₹48,600 Cr → PB-H0005 ₹26,628 Cr → PAY-H0003 ₹20,000 Dr → **PB-00001 ₹53,613 Cr** → **PAY-00001 ₹30,000 Dr**, closing **`₹78,841.00`** = open bills. ✅ **Reports → Payables ageing**: payables **`₹2,79,676.00`**, overdue **`₹70,464.00`** — the same as the MD dashboard's Purchase & payables card.
10. **Stock-take (Arun → Supervisor → Stock-take):** new count schedule **Oils weekly**, Main (Chackai), **Product group → Oils**, every week, first count today, counted by **Manoj K** → **Schedule**. ✅ *Due* today, 1 batch.
11. **Manoj → Counts** (badge **1**) → **Start blind count**. ✅ **SC-00001/26-27**: FORTUNE FRYOLA SUN 1 LTR, batch FT-901, Exp 07/2027 — **no system quantity anywhere**. Enter **`117`** → **Submit count**. ✅ The badge clears; the schedule's next due date moves a week on. Nothing in stock has changed yet.
12. **Arun → Stock-take:** ✅ *Variances to approve · 1*: SC-00001, FT-901 system **120**, counted **117**, variance **−3 Nos**, **−₹453.00** at cost. **Approve adjustment** (note *Leaking bottles thrown out*). ✅ FT-901 physical **117**; reserved and quarantined unchanged. (Reject leaves stock as it was.)
13. **Arun → Activity log:** ✅ **Purchase** area: *Purchase order saved*, *PO sent for approval*, *PO approved*, *PO sent to supplier*, *Goods arrived (receiving note)*, *Stock received* (×4, each linking its batch), *Goods inspected*, *Supplier bill entered*, *Bill difference accepted*, *Supplier paid* — Divya *as Purchase*, Manoj *as Godown*, Arun *as Supervisor*, each with supplier and document chips. **Stock-take** area: *Stock count scheduled / started / submitted*, *Stock adjusted (count)*, *Stock adjustment approved*.
14. *(Optional)* **Cash to a supplier from the counter:** Anjali opens the counter; Divya pays Southern Edible Oils **`₹300` Cash from counter**. ✅ Counter closing lists *Supplier payment PAY-00002/26-27 · Southern Edible Oils Agency (DEMO)* under *Paid to suppliers from the drawer* and expected collected cash drops by ₹300. After the counter closes, cash payments are refused.

**Also in E (round 2): reorder, expected deliveries and stock history**

15. **Reorder from low stock** (on a fresh **Reset demo**, before step 1): **Divya → Purchase orders**. ✅ *Low stock to reorder · 2*, grouped by the supplier each item was last bought from:
    * **Kerala Cold Chain Poultry (DEMO):** Chicken Breast Boneless 2kg, available **17** / reorder at **20**, **30** on order (PO-H0005), *covered by open POs*, so no button.
    * **Not bought before:** PAGRO GREEN PEAS-1KG, **8.000** / **10.000** Kg, suggested **12.000 Kg at ₹84.00** (twice the reorder level − available − on order) → **Raise PO · 1 item(s)** opens a new PO with that line filled in and the supplier still to choose. Leave without saving.
    * ✅ **Arun:** the MD dashboard's *Low stock* card and **Stock ledger → Low stock** show **Raise PO** beside each item. **Mohan** sees the same lists without the button.
16. **Expected deliveries (Manoj → Receive):** ✅ under the inspection queue, *Expected deliveries · 1*: **PO-H0005** Kerala Cold Chain Poultry, *n day(s) late*, *Partly received*, Chicken Breast Boneless 2kg **30 Pack** still to come. PO-00001 (expected in 3 days) is not listed until its day.
17. **Badges for the person:** ✅ with a receiving note assigned to Manoj, **Biju** sees it greyed (*Assigned to Manoj K*), *0 for you*, and no badge on his Receive tab; the same on **Counts**.
18. **Movement history (Arun → Stock ledger):** after step 12, **FORTUNE FRYOLA SUN 1 LTR → Movement history**. ✅ Opening, then every change with its document and person: *Received (purchase) GRN-H0002/26-27 +296* (Biju), *Sold (invoice)* lines with their CW / CR numbers, damage *quarantined* lines (physical unchanged), and last *Stock count adjustment SC-00001/26-27 −3*; **Physical stock now** equals the batches' physical total. Chicken Breast shows *GRN-00001 +40* and *GRN-00002 +20*. The godown phone's **Stock** tab has the same button.

> **Not in this phase:** goods not accepted are recorded for the supplier but there are no purchase returns or debit notes yet; that is a later phase.

---

## 15c. Scenario 17: Trip Overrides on the Road, Yards & Vehicle Location, and Offline Mode (D)

**Goal:** Show batch D. The supervisor adds a stop to a truck that is already on the road, moves an undelivered stop to another truck and takes one back to the depot; the returned order later goes out on a third truck with the same invoice and only its e-Way Bill's Part B updated. Every journey records where the vehicle was taken from and parked at, a wrong yard is flagged for the MD, and the fleet board shows where every vehicle is. Finally the driver's phone works offline: the delivery and the trip close wait in the outbox and sync when it is back online, and one sync fails because the supervisor changed the stop meanwhile.

> Run this on its own: click **Reset demo** first. It mints ORD-2026-0001…0004, TRIP-2026-0045…0047, CR-03009, CW-05696…05697, CLU-00001 and RCT-00001 (A2: Lulu bills on the Lulu series, so the added stop takes CW-05697, formerly CW-05698). Use two windows: a **desktop** window (Anjali, Vinod, Arun, Mohan) and a **phone** window at 375 px (Suresh, Rajesh). "Simulate offline" is per window, so the desktop window stays online.

**Before:** seeded yards **Yard 1** (KL-01-CD-4512 Bolero), **Yard 2** (KL-01-BR-7567 Tata Ace), **Yard 3** (KL-01-BW-8821 Dost) and **Yard 4** (empty). The 30-day history's trips all start where the vehicle was last parked and end at these yards, so there is no mismatch yet.

### Step 1: Orders and two trips (desktop)
1. **Anjali → New order**, four cash-on-delivery orders of **FORTUNE FRYOLA SUN 1 LTR** from Chackai at Cash & Carry (₹180 + 5%): **THE JADE WOK × 2** (ORD-2026-0001, ₹378), **Hotel Sea Pearl × 3** (ORD-2026-0002, ₹567), **Lulu Hypermarket (Kottiyam) × 1** (ORD-2026-0003, ₹189), **SEABREEZE CAFE - UD × 2** (ORD-2026-0004, ₹378). **Manoj** picks all four.
2. **Anjali → Dispatch:** ✅ the vehicle list shows each vehicle's yard: *KL-01-BR-7567 — Tata Ace Gold (Mini-truck) · Yard 2*. Assign **0001 + 0002** to KL-01-BR-7567 with **Suresh** → **TRIP-2026-0045**; **0003** to KL-01-BW-8821 with **Rajesh** → **TRIP-2026-0046**. Leave 0004 at the bay.
3. **Vinod** ticks and signs off both trucks; **Anjali** releases 0045 then 0046. ✅ CR-03009 (The Jade Wok), CW-05696 (Hotel Sea Pearl), **CLU-00001** (Lulu, on the Lulu channel since A2).

### Step 2: Start with a different yard (phone)
1. **Suresh → Run sheet:** ✅ *Start of day* has **Taken from (yard)** buttons; *Yard 2 · on record*. Tap **Yard 3**: ✅ *KL-01-BR-7567 is recorded at Yard 2. That's fine if it was moved: the office sees a location mismatch.* Odometer `48250` → **Begin delivery run**. ✅ *Started at 48,250 km · from Yard 3*. Without a yard the button stays disabled.
2. **Rajesh** starts TRIP-0046 from **Yard 3** at `62890` (no mismatch).

### Step 3: Supervisor overrides (desktop, Arun)
1. **Arun → Dispatch → On the road:** ✅ both trips with their stops. (**Anjali** sees the same list read-only: *Only the supervisor can change a trip once it has started.*)
2. **Add stop** on TRIP-0045 → ✅ ORD-2026-0004 SEABREEZE CAFE is offered → reason `Customer called; loaded at the Chackai gate` → **Confirm loaded & add stop**. ✅ *ORD-2026-0004 is stop 3 on TRIP-2026-0045: invoice CW-05697/26-27, e-Invoice, e-Way Bill …*. The order detail shows the e-Way Bill with Part B **KL01BR7567**. Suresh's run sheet shows stop 3. Without a reason the button stays disabled.
3. **Move** on Hotel Sea Pearl (CW-05696) → **TRIP-2026-0046** → reason `Rajesh passes Kovalam first`. ✅ It is stop 2 on TRIP-0046 and its e-Way Bill Part B is now **KL01BW8821** (same EWB number); *Rajesh Nair collects ₹567.00 on delivery*.
4. **Return to depot** on The Jade Wok (CR-03009) → reason `Shop shut today`. ✅ *ORD-2026-0001 is returned to the depot, still invoiced as CR-03009/26-27.* It is back at the top of the dispatch bay with a **Returned to depot · CR-03009/26-27** badge and no freight field; **Orders → Returned to depot** lists it; the order can no longer be edited or rechecked.
5. ✅ TRIP-0045's card: *Taken off: ORD-2026-0002 (moved to TRIP-2026-0046), ORD-2026-0001 (returned to depot)*. **Suresh's run sheet:** ✅ a *Changed by the supervisor* card: Hotel Sea Pearl *moved to TRIP-2026-0046*, The Jade Wok *taken off this trip. Bring the goods back to the depot.*
6. **Activity log → area Dispatch, search `override`:** ✅ *Trip override: stop added*, *loaded outside the gate check* (*confirmed by Arun Varma: …*), *stop moved* (chips TRIP-0045 → TRIP-0046), *stop returned to depot* (status *Out for Delivery → Returned to depot*), each *as Supervisor*.

### Step 4: Fleet board and yards (desktop)
1. **Arun → Management → Fleet board:** ✅ Yard 1: KL-01-CD-4512 *Free*; Yards 2, 3 and 4 empty; **On the road:** KL-01-BR-7567 *On the road* **Mismatch**, *Taken from Yard 3 · last parked Yard 2*, and KL-01-BW-8821. The header reads **1 location mismatch(es)**.
2. Tap **KL-01-BR-7567** → **Location history:** ✅ first row *TRIP-2026-0045 · Suresh Kumar · Yard 3 → on the road*, highlighted, *Recorded at Yard 2, taken from Yard 3*; below it the demo history's trips, each taken from where the previous one parked.
3. **Rename** Yard 1 → `Chackai front yard` ✅ everywhere (the dispatch vehicle list, the drivers' yard buttons, the history). Yard 2's bin is disabled (*A yard with vehicles recorded there cannot be removed*); Yard 4's works. **Add a yard** and **Correct yard** (a yard and a required reason, shown as a *Correction* row in the history) are there too. **Anjali, Manoj and the drivers** have no way to change yards.
4. **Mohan → MD dashboard:** ✅ a **Fleet & yards** card (each yard's vehicles, *On the road 2*, *1 location mismatch(es)*); **Exceptions** adds **Trip overrides 3** (*1 added · 1 returned to depot · 1 moved*) and **Location mismatches 1** (*KL-01-BR-7567 recorded at Yard 2, taken from Yard 3 (TRIP-2026-0045)*).

### Step 5: Offline delivery and close (phone, Suresh)
1. Tap the **Online** pill in the header → **Simulate offline** on. ✅ The pill turns amber *Offline* and a banner reads *Offline (simulated). This phone keeps working: changes wait in the outbox…*. (It behaves exactly like a lost connection: `navigator.onLine` is false.)
2. Open stop 3 **SEABREEZE CAFE**: tick the items, collect ₹378 cash, **Use sample receipt**, receiver `Store manager` → **Submit**. ✅ Toast *Offline: "Deliver CW-05697/26-27 · SEABREEZE CAFE - UD" is saved on this phone…*; the pill shows **Offline 1**; the stop shows **Will sync**; *1/1 stops delivered*.
3. **All stops done — close trip:** ✅ *Cash to hand over ₹378.00* (the queued delivery counts). End odometer `48281`, **Parked at Yard 2** (required) → **Close trip**. ✅ **Offline 2**; the run sheet says *Trip close saved on this phone · Will sync*. The pill's sheet lists both items in order, each *Will sync*.
4. **Desktop window:** ✅ nothing has reached the office yet: TRIP-0045 is still on the road and the stop undelivered.
5. **Simulate offline** off. ✅ *2 change(s) from this phone synced.* TRIP-0045 is closed (31 km), CW-05697 delivered with **RCT-00001/26-27**, and the fleet board shows KL-01-BR-7567 back at **Yard 2**, *Free*. The outbox is empty.

### Step 6: A sync that fails (phone Rajesh + desktop Arun)
1. **Rajesh** (phone): **Simulate offline** on → deliver **Lulu** (CLU-00001, ₹189 cash) → ✅ *Will sync*.
2. **Arun** (desktop, online): **On the road → TRIP-0046 → Lulu → Return to depot**, reason `Lulu cancelled`. ✅ It works: the desktop never sends the phone's waiting delivery.
3. **Rajesh:** **Simulate offline** off. ✅ A red banner *1 change(s) couldn't sync*, the pill turns red, and the outbox shows **Couldn't sync** with *ORD-2026-0003 is no longer on your trip: the supervisor returned it to the depot.* and **Retry / Discard**. **Retry** → ✅ the same error (nothing is delivered twice). **Discard** → ✅ the outbox is empty. Nothing was lost silently, and items that synced never run again.
4. Rajesh delivers **Hotel Sea Pearl** (₹567) online and closes TRIP-0046 at `62910`, **parked at Yard 3**.

### Step 7: The returned orders go out again (desktop)
1. **Anjali → Dispatch:** ✅ The Jade Wok (CR-03009) and Lulu (CLU-00001) are at the bay as *Returned to depot*. Assign both to **KL-01-CD-4512** (*· Chackai front yard*) with **Suresh** → **TRIP-2026-0047**. ✅ The release panel says *2 returned order(s) keep their invoice; only their e-Way Bill Part B is updated*.
2. **Vinod** checks the load as usual (✅ both orders' lines are on his list) and signs off. **Anjali → Release:** ✅ *0 invoice(s), 0 e-Invoice(s), 0 e-Way Bill(s); 2 returned order(s) keep their invoice, e-Way Bill Part B updated*. Each order's e-Way Bill keeps its number with Part B **KL01CD4512** and a new *Part B updated* time; the activity log shows *Out again (already invoiced)* and *e-Way Bill Part B updated* (*KL01BR7567 → KL01CD4512*). ✅ No new invoice number was used; **Reports → Sales register** still has CR-03009 and CLU-00001 once each, on the day they were invoiced.

### Step 8: Desktop screens offline, and the installed app
1. Take the **desktop** window offline for real (browser dev tools → Network → *Offline*, or switch off Wi-Fi). ✅ A banner on every screen: *Saving is paused on this screen: buttons that save are disabled until the connection is back, and nothing has been saved half-way.* Save buttons are greyed with the tooltip *Offline: saving is paused…*; reading, printing and downloads still work. Back online, everything works again.
2. **Installable app** (production build: `npm run build && npm run preview` → `http://localhost:4173`, or the Vercel deployment, which a phone needs because installing requires HTTPS): ✅ the browser offers **Install** (PC: the icon at the right of the address bar; Android: **⋮ → Add to Home screen**; iPhone Safari: **Share → Add to Home Screen**); the installed app opens with no connection (the service worker caches the app shell). After a new deployment, a card says **New version available · Reload**; *Reload* switches to the new build, and waiting outbox items are kept.

> **Single device:** the outbox lives in this browser (each tab is one "device"). Real multi-device sync arrives with the Phase 2 backend.

---

## 15d. Scenario 18: Scan & Identify, and Customer E-mail (F)

**Goal:** Show batch F. Billing scans a handwritten order and a WhatsApp screenshot; the engine matches the customer and each line by code or name with a confidence and a reason, converts units and prices at Cash & Carry, and a person settles what it isn't sure of. An unknown product is asked for, approved by someone else and then exists. Confirming makes a draft that goes through order entry's usual stock and credit rules. Purchase scans a supplier's tax invoice; it is matched to its receiving note and entered through the normal supplier-bill 3-way check. Every e-mail the system raises is rendered and recorded in the outbox, and marked honestly as not sent because delivery is not configured yet.

> Run this on its own: click **Reset demo** first. It mints SCN-00001…00004, NPR-0001 (product CTL1003), ORD-2026-0001…0002, PB-00001, RCT-00001 and NTC-0001. **Reading is simulated in this build:** the three samples return what is written on them; matching, review and everything saved after it are real.

**Before:** on start the app runs the scheduled e-mails. ✅ **Anjali → Sales desk → E-mail outbox** shows **12** e-mails: 5 overdue reminders (e.g. *Reminder: bill CW-05391/26-27 is 12 days overdue* to SEABREEZE, *CW-04987/26-27 is 47 days overdue* to Saatvik, its 30-day stage) and 7 statements for last month. A banner says *E-mail delivery is not configured*. ✅ **8 Not sent** (*Not sent: delivery not configured*) and **4 Skipped** (*No e-mail address on file*: Saatvik ×3, The Jade Wok ×1).

### Step 1: The handwritten order (Anjali, desktop)
1. **Sales desk → Scan order:** ✅ the *Reading is simulated* banner; **Upload photo or PDF** (on a phone also **Take a photo**); two samples. Click **Handwritten order on a notepad**. ✅ *Reading…*, then **SCN-00001/26-27**, status **Needs review**, the notepad beside what was read.
2. ✅ Customer **Hotel Sea Pearl** at **97%** (*Name “Hotel Sea Pearl, Kovalam” ≈ Hotel Sea Pearl*). Price level **Cash & Carry**.
3. ✅ Lines:
   * 1 *MFF - 25 kg* → **MFF · MCCAIN FRENCH FRIES**, 95%, *Code MFF*, 25 Kg @ ₹141.
   * 2 *Fortune sunflower oil 1L - 24 nos* → **FFS**, 83% by name, 24 Nos @ ₹180.
   * 3 *CVM - 6 kg* → **CVM** mayo, 6 Kg @ ₹126.68.
   * 4 *Milky Mist cream 1 ltr - 12* → **MMC**, 12 Nos, *No unit written: taken as Nos*.
   * 5 *Chkn br.. ?? - 5 pkt* (smudged) → best guess **Chicken Breast Boneless 2kg** pre-selected, **51%**, *writing unclear (40% legible)*, **Choose the product** with **Confirm**.
   * 6 *Amul butter 500g - 10 nos* → **Not on the item master**.
   * ✅ *Before you confirm* lists lines 5 and 6, and the confirm button is disabled.
4. Line 5 → **Confirm** (or type `cbb` in the picker and Enter). Line 6 → **New product**: ✅ pre-filled *Amul Butter 500g*, Nos, Dairy, **GST 12%, HSN 0405** (*suggested from the product name — check before asking*), code **ABU**. **Ask for approval** → ✅ **NPR-0001** *waiting for purchase or the supervisor*; line 6 shows *New product waiting for approval*.
5. ✅ Anjali can't approve it (she doesn't hold Purchase); **Divya** can't approve a request she made herself.

### Step 2: Approve the new product (Divya → Purchase)
1. **Purchase → New products** (badge **1**): NPR-0001, *Asked by Anjali M … from SCN-00001/26-27 line 6*. **Approve…** → purchase rate `240`, Cash & Carry price `285` → **Approve and create**. ✅ *Amul Butter 500g created as CTL1003* (code ABU). A selling price below the purchase rate is refused.

### Step 3: Confirm the draft (Anjali)
1. Back on **SCN-00001** (confirm line 5 again: choices are kept only until you leave the page). ✅ Line 6 is now **Amul Butter 500g**, *new product*, 10 Nos @ ₹285. **F4** → ✅ *SCN-00001/26-27 confirmed: draft ORD-2026-0001 is open in order entry.* Order entry shows **Edit draft order** for Hotel Sea Pearl, 6 lines, **₹18,801.00**.
2. **F4** (submit) → ✅ blocked by the stock guard: *Requested 10 exceeds Chackai stock by 10* on Amul Butter (nothing in stock). Remove that line → **F4** → ✅ **ORD-2026-0001**, Pending Inventory, **₹15,609.00**, stock reserved.
3. **Scan order → Converted** tab: ✅ SCN-00001 → **ORD-2026-0001**, scanned and confirmed by Anjali. Opening it shows *#1–#4 as read, #5 chosen on review, #6 as read (the new product)*.

### Step 4: The WhatsApp order (Anjali)
1. **Scan order → WhatsApp order (screenshot)** → ✅ **SCN-00002**, status **Read** (nothing for a person to settle): customer **SEABREEZE CAFE - UD** at **98%** (*Phone +91 94471 02938 matches*); *MFF 20 kg @ 135* shows *Written ₹135.00; Cash & Carry price is ₹141.00*; *FSC 2 dozen* → **24 Nos** (*2 dozen = 24 Nos*); *Mayo 5 kg* → CVM; *Chicken nuggets 8 pkt* → CNG; *2M white chips 2.5 kg* → WCC.
2. **F4** → draft **ORD-2026-0002** → **F4** in order entry → ✅ released to the godown with a **credit warning** (SEABREEZE's bill overdue and 98% of the limit used), **₹7,807.00**.

### Step 5: The supplier's tax invoice (Divya → Purchase)
1. **Purchase → Scan bill → Printed supplier tax invoice** → ✅ **SCN-00003**: supplier **Kerala Cold Chain Poultry** at **100%** (*GSTIN 32AAKFK7701Q1ZY matches*); bill **KCC/26-27/0457** dated 24-10-2026; receiving note **GRN-H0006** ticked (*Delivery note / invoice KCC/26-27/0457 is on GRN-H0006/26-27 · PO-H0006/26-27*).
2. ✅ Line 1 nuggets 12 @ ₹252 (accepted 12, PO ₹252). Line 2 breast 4 @ **₹525**: *Billed ₹525.00; PO rate ₹512.00: the 3-way check will flag it*. Line 3 *Chicken Drumstick (Skin-on) 1kg* is **not on the item master** (New product would pre-fill it with GST 5% and HSN 0207 *as printed on the document*; it would still not be on the receiving note).
3. Line 3 → **Leave off** → `Not ordered; drumsticks returned with the driver`. ✅ **Check against the printed total ₹7,879.00** is ticked; the 3-way check shows **2 differences**: *Rate · Chicken Breast Boneless 2kg: expected ₹512.00, billed ₹525.00 (+₹54.60)* and *Bill total (printed): expected ₹5,380.00, billed ₹7,879.00 (+₹2,499.00)*; bill total **₹7,879.00**.
4. **F4** → ✅ *SCN-00003/26-27 confirmed: PB-00001/26-27 entered — differences wait for the supervisor.* **Supplier bills** shows PB-00001 *Awaiting supervisor*; **Arun → Purchase approvals** accepts it with a note, exactly as a typed bill.
5. Scan the same invoice again → ✅ **SCN-00004** says *This bill number is already entered as PB-00001/26-27*; confirming is refused. **Discard** it with a reason → ✅ *Discarded*.

### Step 6: E-mail (Anjali, Arun, Mohan)
1. **Anjali → Customers & dues → Hotel Sea Pearl → Record payment** `10000` by cheque `123456` → **RCT-00001**. ✅ The outbox gains *Payment received: receipt RCT-00001/26-27* to `stores@hotelseapearl.demo`, then **Not sent: delivery not configured**. Open it: ✅ from *Choice Trade Links <no-reply@choicetradelinks.demo>*, reply-to, the full message with the footer, the attachment name, and its history (*Queued → Not sent*).
2. **Outbox → Customers without e-mail (3):** **Add e-mail** for The Jade Wok `orders@thechinesebox.demo` → ✅ 2 left. **Arun** opens the Jade Wok statement (*Skipped*) → **Queue again** → ✅ queued to the new address, then *Not sent*.
3. **Arun → Supervisor → Customer e-mail:**
   * **Settings:** sender, no-reply address, reply-to, footer, one switch per event, *Credit warning at 80%*, *Overdue reminders at 7 / 15 / 30 days*. ✅ *Mail provider: none (delivery not configured)*.
   * **Templates → Invoice copy:** add ` {receiptNo} {custmer}` to the subject → ✅ *{receiptNo} isn’t available in invoice copy e-mails* and *Unknown merge field {custmer}*; **Save template** is disabled. **Undo changes**. Click a merge-field chip to insert it; ✅ the **Preview with real data** uses the latest invoice (e.g. *Using invoice CR-0…*).
   * **Notices:** title `Holiday on 2 November`, a short text, **Customer types → HoReCa** → ✅ preview and *skipped (no address): Saatvik Foods* → **Send to 5 customer(s)** → ✅ *NTC-0001: 4 e-mail(s) queued, 1 skipped (no address)*.
4. **Mohan → `/billing/email`:** ✅ the same outbox, read-only (no *Queue again*, no *Check reminders now*).
5. **Activity log:** ✅ area **Scanned documents** (*Document scanned*, *New product asked for / approved*, *Scanned document confirmed / discarded*, chips to the scan or NPR-0001) and **Customer e-mail** (*Scheduled e-mails queued* by the system, *Customer e-mail changed*, *E-mails queued again*, *Notice sent to customers*).
6. *(Optional)* When ORD-2026-0001 is picked, load-checked and released, ✅ its invoice copy (*Invoice CW-05696/26-27 from Choice Trade Links*, the invoice PDF's name attached) appears in the outbox; delivering it adds the receipt (if collected) and *Delivered: CW-05696/26-27* with the POD photo.

### Step 7: Phone width
1. At 375 px: ✅ **Scan bill** / **Scan order** fit the screen with **Take a photo** and 48 px buttons; the review screen stacks the original above the lines, and the lines table scrolls inside its card.

> **Not in this phase:** the reading itself (a provider plugs in behind `DocumentReader`), and sending e-mail (a provider plugs in behind `MailSender`). Choices made on a review screen are not saved until confirmed.

---

## 15e. Scenario 19: Two Companies, a Sister-Company Sale, Opening Balances and Real Data (A1)

Start with **Reset demo** in both companies (switch to each in the header and reset it). People are the same in both books.

### Step 1: Two books, two numberings
1. **Sign out** (header → company → *Sign out (company tiles)…*). ✅ Two tiles: CTL *Main · World Market*, series `CW · CR · CLU`; FS *Main*, series `FW · FR · FLU`. Open **CTL → Demo data**.
2. **Arun → Rules & settings → Document numbering.** ✅ CTL's series: `CW` next **CW-05696/26-27**, `CR` **CR-03009**, `CLU` **CLU-00001** (*the Lulu channel*, since A2), and **`CTL/CN` · Credit notes**, next `CTL/CN-1/26-27` (not zero-filled; A4 issues them, and the series can be raised like the others).
3. **Rules & settings → Godowns.** ✅ **Main (Chackai)** (Tally: Main Location) and **World Market** (Tally: WM- stock items), both *Active*, *Company: CTL*; *Deactivate* and *Move to FS* are disabled while they hold stock.
4. Switch the header to **FS · Food Solutions · demo**. ✅ A toast *Now working in Food Solutions*. New order's **Source godown** is only **Pettah**. Numbering: **FW-01201**, **FR-00801**, **FLU-00001**, **FS/CN**. Godowns: one, **Main (Pettah)**, with *with one godown, this company has no transfers*. Manoj's phone has **no Transfers tab**.

### Step 2: A sale and a release in each company
1. **FS, Anjali → New order:** `cash sales` (CASH SALES (Counter)), Counter pickup, Cash; `fruitoman` qty `1` → **Instant counter sale**, Cash `32` → **Finalize**. ✅ **RETAIL INVOICE FR-00801/26-27**, receipt **RCT-00001/26-27**.
2. **FS:** a delivery order for **Pettah Bake House (DEMO)**, Credit, `MILKY MIST UHT CREAM` × `6` → godown confirms → assign, security check, **Release**. ✅ **FW-01201/26-27** with IRN and e-Way Bill, **TRIP-2026-0001** (FS trips start at 0001; CTL's next is 0045).
3. Switch to **CTL** and run Scenario 2's counter sale: ✅ **CR-03009/26-27**. Each company's counters move independently.

### Step 3: Sister-company goods
1. **CTL, Anjali → New order:** customer **FOOD SOLUTIONS (sister company)** (`SIS-FS`), Counter pickup, Cash; `fruitoman` qty `10` (₹28.80) → **Instant counter sale**, Cash `323` → **Finalize**. ✅ **TAX INVOICE CW-05696/26-27**, ₹323.00, with an IRN (the sister is a B2B buyer on the institutional series). (In Scenario 1 order this would take the next CW number.)
2. Switch to **FS**, **Divya → Purchase → Incoming (sister)** (badge **1**). ✅ **CW-05696/26-27 · To receive**, *From Choice Trade Links (CTL)*, ₹323.00, taxable ₹288.00, the line FRUITOMAN'S 8X8 SAUCE-200 GM `10 Nos @ ₹28.80, 12%` already matched to FS's own product. FS stock has not moved.
3. **Arrives at** Main (Pettah), **Inspected by** Manoj K → **Receive**. ✅ *Awaiting inspection*, **PO-00001/26-27** and **GRN-00001/26-27** (FS's own numbers). The PO's supplier is **CHOICE TRADE LINKS (sister company)**, already *Sent* (no approval: the goods are invoiced).
4. **Manoj → Receive → GRN-00001** → received and accepted `10`, batch `CTL-2611`, expiry `2027-06-30`, condition Good → **Sign off**. ✅ FS stock of the sauce rises by 10.
5. **Divya → Incoming → Enter bill from this invoice → Enter bill.** ✅ *CW-05696/26-27 entered as PB-00001/26-27 — matches*; the card reads **Billed**. **Supplier bills** lists PB-00001 with the supplier's bill number `CW-05696/26-27` (3-way check: PO rate, accepted quantity, GST and the printed ₹323 total all agree).
6. Nothing moved in **CTL's** book when FS received or billed it (no automatic stock or ledger link), as Tally books it today.

### Step 4: World Market transfer (CTL)
1. Switch to **CTL**. **Manoj → Transfers:** From **Main (Chackai)** To **World Market**, `FORTUNE FRYOLA SUN 1 LTR` batch `FT-901` qty `10` → dispatch with a vehicle and yard. ✅ **DC-00001/26-27** with an e-Way Bill (CHL). Receive it at World Market (Scenario 13's steps).

### Step 5: Opening balances (FS, supervisor)
1. **FS, Arun → Rules & settings → Opening balances.** ✅ Four counts: Opening stock 0, **Customer outstandings 4 entries ₹1,06,820.00**, **Supplier payables 2 entries ₹63,500.00**, Cash and bank 0.
2. **Customer outstandings → Download sample CSV.** ✅ `opening-customer-bills-sample.csv` with two example rows. Replace them with `FSC-101,FW-01001/26-27,2026-10-01,,5000` and `Nobody Ltd,X-1,2026-10-01,,100` → **Upload CSV**. ✅ **1 ready · 1 refused**, line 3 *Unknown customer “Nobody Ltd” (use the code or the Tally ledger name)*; **Post** is disabled.
3. Replace the bad row with `FSC-102,FW-01002/26-27,2026-10-20,,1250.50` and upload again. ✅ **2 ready**, total **₹6,250.50**, *Replaces 4 earlier entries*; FSC-101's due date fills in as bill date + 21 days (`2026-10-22`).
4. **Post 2 row(s) as opening** → type `REPLACE` → **Replace and post**. ✅ *Imports: Customer outstandings · 2 row(s) · replaced earlier entries*; Hotel Kovalam Sands' outstanding is now ₹5,000.00; the activity log has *Opening balances imported* (company FS).
5. Optional: **Opening stock** with `FRUIT-88,GDN-PTT,120,22.40,FM-OPEN,2027-05-15` and **Cash and bank** with `CASH IN HAND - OFFICE,CASH,15000`. **Mark go-live** (type `GO LIVE`) locks them: a later upload is refused.

### Step 6: Offline outbox per company (phone)
1. **FS, Manoj (375 px) → Damage**, connection sheet → **Simulate offline**. Log `2` FORTUNE FRYOLA SUN (batch FT-902) as Carton crushed. ✅ *Will sync*; the outbox lists it with **FS**.
2. Switch the header to **CTL** and turn Simulate offline off. ✅ The outbox sheet says *1 more change(s) belong to the other company's book*; nothing is written into CTL.
3. Switch back to **FS**. ✅ The damage syncs into FS (quarantined 2).

### Step 7: Reset per company
1. In **FS**, **Reset demo · FS**. ✅ FS's orders are gone; switch to **CTL**: CW-05696, CR-03009 and DC-00001 are still there. (Resetting CTL also withdraws CTL's not-yet-received invoices from FS's Incoming.)

### Step 8: Real data (local PC only)
Needs the local dataset (`client/src/data/real/`, see the client README). Never on the public site.
1. Sign out → **CHOICE TRADE LINKS → Real data (local)**. ✅ A red **REAL DATA · LOCAL ONLY** badge stays in the header. About 3,070 products (A2: the WM- twins are merged, see Scenario 20), ~680 customers, ~280 suppliers, godowns **Main** and **World Market**.
2. **Document numbering:** ✅ next **CW-10171**, **CR-00889**, **CLU-00577**, credit notes **CTL/CN-281**: Tally's last numbers + 1.
3. **Stock ledger:** ✅ the amber *Estimated opening stock (interim)* note and *Estimated* badges; items without a sampled rate open in order entry with a **blank price**.
4. Switch to **FS · REAL (local)**: ✅ next **FW-06110**, **FR-03230**, **FLU-00020**; FS counts `Nos` to 2 decimals.
5. A CTL real sale to FOOD SOLUTIONS arrives in FS real's **Incoming**: lines whose Tally names match are pre-matched; for the rest, **Choose our product…** (search FS's item master) before **Receive**.
6. **Rebuild · CTL** (header) rebuilds the real book from the dataset, clearing what was entered on this PC.

> **Interim until A3:** price = latest sampled rate (else typed); customer type and price level from the samples; estimated opening stock; zero balances until the opening balances import. (A2 merged the WM- items and made the channel pick the series, CLU included: Scenario 20.)

---

## 15f. Scenario 20: World Market Items, Collection Owners, Channels and the Item Master (A2)

**Goal:** Show batch A2. CTL's World Market stock is one product with a Tally name per godown, reviewed by the supervisor; every customer has a collection owner, with totals, filters, "My customers" and a bulk assign; the channel picks the invoice series (CLU is now issued) and can be changed on one order with a reason; brands, categories and dormant items filter the product search.

> Run it on its own: **Reset demo** in CTL first. It mints CLU-00001 and CR-03009 (Steps 4–5). Desktop at full width, plus a 375 px window for Step 10.

### Step 1: World Market items (Arun)
1. **Arun → Rules & settings → World Market items.** ✅ Tiles **Exact twins 2**, **Normalised (check) 1**, **Linked by hand 0**, **World Market only 1**, **No WM- item yet 5**. First card: **FRUITOMAN'S 8X8 SAUCE-200 GM** *Normalised name* · *Check*, `Main → FRUITOMAN'S 8X8 SAUCE-200 GM`, `World Market → WM-FRUITOMAN'S 8X8 SAUCE - 200 GM`, stock Main 150 · World Market 90.
2. ✅ **GREEN PEAS FROZEN/PAGRO/1KG** *World Market only*: `Main → — (no Main Location item)`, `World Market → WM-GREEN PEAS FROZEN/PAGRO/1KG`, 24 kg at World Market. ✅ The five *No WM- item yet* cards read `World Market → WM-<name> (A5 creates it)`.
3. **Confirm** on FRUITOMAN. ✅ *link confirmed*; the *Check* badge is gone and **To check** shows no count.
4. **Unlink** on MCCAIN FRENCH FRIES 9 MM-KG, reason `Different pack at World Market`. ✅ Refused: *MCCAIN FRENCH FRIES 9 MM-KG's World Market stock is already used by … order(s)…* (the 30-day history sold it). On a fresh real book, before any sale, Unlink turns the WM- item into its own World Market-only product with that stock.
5. **Mohan** opens the same tab: ✅ read-only (no buttons).

### Step 2: A World Market-only product stays at World Market (Manoj)
1. **Manoj → Transfers:** From **World Market** To **Main (Chackai)**, `GREEN PEAS FROZEN/PAGRO/1KG` batch `GPW-301` qty `2`, any vehicle and yard → dispatch. ✅ Refused: *GREEN PEAS FROZEN/PAGRO/1KG exists in Tally only as World Market stock (WM-GREEN PEAS FROZEN/PAGRO/1KG): it cannot be stocked at Main (Chackai). Link it to a main product first…*

### Step 3: Link it by hand (Arun)
1. **World Market items → GREEN PEAS FROZEN/PAGRO/1KG → Link to a product.** ✅ The dialog says *Kg · GST 5%: the main product must have the same unit and GST rate, and no WM- item of its own*; candidates show their unit and rate (green when they match).
2. Choose **MILKY MIST UHT CREAM 1LTR** → **Link**. ✅ Refused: *Units differ: WM-GREEN PEAS FROZEN/PAGRO/1KG is in Kg, MILKY MIST UHT CREAM 1LTR in Nos. Fix the unit in Tally first.*
3. Choose **PAGRO GREEN PEAS-1KG (Near-Expiry Alert)** → **Link**. ✅ *WM-GREEN PEAS FROZEN/PAGRO/1KG is now PAGRO GREEN PEAS-1KG (Near-Expiry Alert)'s World Market stock.* Tiles: **Linked by hand 1**, **World Market only 0**.
4. **Stock ledger → PAGRO GREEN PEAS:** ✅ two batches, Chackai `EXP-BATCH-09` 8 kg and World Market `GPW-301` 24 kg; the line *Tally: Main PAGRO GREEN PEAS-1KG (Near-Expiry Alert) · World Market WM-GREEN PEAS FROZEN/PAGRO/1KG*. **Activity log → Rules & settings:** ✅ *World Market link confirmed* and *World Market item linked*.

### Step 4: Lulu bills on the Lulu series (Anjali)
1. **Anjali → New order → `lulu`** → Lulu Hypermarket (Kottiyam). ✅ Badges **Owner: Vishnu**; **Channel · invoice series** with **Lulu · CLU** selected (Institutional · CW / Retail · CR beside it).
2. **Counter pickup**, Cash; `ffs` qty `1` (₹180 + 5%) → **Instant counter sale**, Cash `189` → **Finalize**. ✅ **TAX INVOICE CLU-00001/26-27**, ₹189.00, with an IRN (B2B). **Arun → Document numbering:** ✅ `CLU` next **CLU-00002/26-27**, *Lulu invoices (Sales - Lulu; the Lulu channel)*; CW still **CW-05696**.

### Step 5: One order on another channel (Anjali)
1. **New order → Hotel Sea Pearl.** ✅ **Institutional · CW** selected. Click **Retail · CR**. ✅ A reason box: *Reason for billing as Retail (customer's channel is Institutional)*; the price level resets to Cash & Carry; **Instant counter sale** and **Submit** stay disabled until the reason has 3 characters.
2. Reason `Walked in and paid at the counter`, Counter pickup, Cash, `ffs` × 1 → **Instant counter sale** ₹189 → **Finalize**. ✅ **RETAIL INVOICE CR-03009/26-27**.
3. **Orders → that order:** ✅ *Terms* shows *Channel Retail · not the customer's (Institutional): "Walked in and paid at the counter"*. **Activity log → Orders:** ✅ *Order billed on another channel* — *…billed as Retail (series CR) instead of Institutional: Walked in and paid at the counter*.

### Step 6: A customer's default channel (Anjali)
1. **Customers & dues → ABC Food Services.** ✅ A panel: **Channel · invoice series** *Institutional* `CW-` and **Collection owner** *Lekha*, *Tally group: LEKHA*.
2. **Change** (channel) → **Retail**, reason `Now buys over the counter` → **Save channel**. ✅ *Retail* `CR-`, *set by staff*; the activity log has *Customer channel changed*. Change it back to **Institutional** (reason `Back to route delivery`).

### Step 7: Collection owners (Arun)
1. **Rules & settings → Collection owners.** ✅ **Billing counter** (`BILLING`), **Divya** (`DIVYA`, staff *Divya R (Counter & Purchase)*), **Lekha** (`LEKHA`), **Vishnu · Sales** (`VISHNU`), each with its customers and outstanding; **Unassigned: 2 customer(s)**.
2. **Customers & dues:** ✅ **Totals by collection owner**: Billing counter 0 · ₹0.00; **Divya 2 · ₹2,35,400.00**, overdue ₹1,15,400.00, 30+ ₹80,000.00; **Lekha 2 · ₹7,78,223.00**, overdue ₹3,10,849.00; **Vishnu · Sales 1 · ₹14,20,000.00**, overdue ₹2,90,000.00; **Unassigned 2 · ₹50,835.00**. **CSV** downloads the same table. Each customer row has an **Owner** column.
3. Click the **Unassigned** row (the filter becomes *Unassigned*): ✅ Cape Comorin Caterers and THE JADE WOK. Tick **Select all** → *Assign 2 customer(s) to* **Lekha**, reason `Lekha takes the city route` → **Assign**. ✅ *2 customer(s) now with Lekha.*
4. **THE JADE WOK's ledger:** ✅ *Collection owner Lekha*, *Tally group: Sundry Debtors → LEKHA* **at the next Tally sync (A5)**. **Change** there moves it one customer at a time (reason required). **Activity log → Collections:** ✅ two *Collection owner changed* entries (*…Unassigned → Lekha (bulk, 2 customers); Tally group Sundry Debtors → LEKHA at the next sync (A5): Lekha takes the city route*).

### Step 8: My customers (Divya) and the owner reports
1. **Divya R**, *Acting as* **Billing** → **Customers & dues** → **My customers**. ✅ Hotel Sea Pearl and Saatvik Foods only.
2. **Arun → Reports → Receivables ageing**, owner **Lekha**. ✅ 4 customers, **₹8,29,058.00** outstanding, **₹3,10,849.00** overdue; *Totals by collection owner* has one line, Lekha 4 · ₹8,29,058.00 · ₹3,10,849.00; the note *Showing Lekha's customers only.* **Download CSV:** ✅ the totals row, a blank line, `TOTALS BY COLLECTION OWNER,Customers,Outstanding,Overdue` and the Lekha line. **Collections register** has the same owner filter and an *owner* column.
3. **Mohan → MD dashboard:** ✅ **Receivables by collection owner**: Divya ₹2,35,400.00, Lekha ₹8,29,058.00, Vishnu · Sales ₹14,20,000.00 (Unassigned is gone: nothing is owed there now). A row opens Customers & dues for that owner.

### Step 9: Brands, categories and dormant items
1. **Anjali → New order → Line items:** ✅ **All brands** and **All categories** filters. Brand **PAGRO** → the product search offers only PAGRO GREEN PEAS; category **SAUCES** → FRUITOMAN and CUISINARY. **Clear filters**.
2. **Arun → Stock ledger:** ✅ each card shows brand · category (FORTUNE has no category: *Not Applicable* in Tally) and the same filters. **Chicken Nuggets 1kg → Mark dormant**, reason `Supplier discontinued` → ✅ a **Dormant** badge.
3. **Anjali → New order:** ✅ `cng` finds nothing; tick **Show dormant (1)** → Chicken Nuggets is offered with a *Dormant* badge. **Arun → Mark active** puts it back (both changes in the activity log).

### Step 10: Phone width
1. **Manoj (375 px) → Stock:** ✅ the brand and category filters stack under the search; *Dormant* and *World Market only* badges fit. **Arun at 375 px:** ✅ Customers & dues (owner table scrolls inside its card), the customer ledger panel, World Market items and Collection owners fit without sideways scrolling.

### Step 11: Real data (local PC only)
Needs the dataset rebuilt for A2 (`npm run build:real-data`; a dataset built before A2 is refused with *rebuild it*). Never on the public site.
1. **CTL → Real data (local) → World Market items:** ✅ **Exact twins 129**, **Normalised (check) 6**, **World Market only 72** — four of them with *Not linked to …: unit differs* — **No WM- item yet 0**. Products: about 3,070 (3,202 Tally items less the 135 merged twins).
2. **Collection owners:** ✅ 5 owners from the Sundry Debtors sub-groups; **Unassigned: 538 customer(s)**. Customer ledgers show the channel's source (*from the sampled invoices / from the Tally group or name / default*).
3. **New order:** ✅ dormant items are hidden: **Show dormant (2,427)**. **Document numbering:** ✅ CLU next **CLU-00577**.
4. **FS real:** ✅ *World Market items* says the company has no World Market godown; 7 owners.

---

## 15g. Scenario 21: Price Lists, Customer Prices, Rate Reasons, the Price Hold, Margin, Discount and Freight (A3)

**Goal:** Show batch A3. Each company keeps one price list per level (Lulu added) with dated changes, history and CSV; a customer price overrides the level; a rate other than the price that applies needs a reason; a deep cut, a line below cost or a large discount waits in **Price approval**; billing never sees cost; the invoice discount comes after tax; freight posts to its ledger.

> Run it on its own: **Reset demo** in CTL first. It mints ORD-2026-0001…0004, CR-03009, RCT-00001, CW-05696 and TRIP-2026-0045. Desktop at full width, plus a 375 px window for Step 12.

### Step 1: Price lists (Arun)
1. **Arun → Rules & settings → Price lists.** ✅ Tiles *Institutional · Tally "INSTITUTIONAL"*, *Cash & Carry*, *Retail*, *Lulu (S) · Tally "S"*: each **11 priced · 0 blank**. The table has a **Lulu (S)** column: FORTUNE FRYOLA SUN 1 LTR `172.00 · 180.00 · 190.00 · 180.00`; **Chicken Sausages 500g** `195.00 · 197.00 · 210.00 · 194.00`; MILKY MIST shows *1 customer price(s)*.
2. FORTUNE → **Edit**: list *Cash & Carry*, new price `186`, effective from **tomorrow**, reason `Supplier increase` → **Save price**. ✅ The row shows `180.00` with *→ 186.00 from <tomorrow>*; **History** lists *Cash & Carry: ₹180.00 → ₹186.00 from <tomorrow> · edit by Arun Varma — Supplier increase*. **Cancel change** → ✅ the scheduled line goes. A back-dated price is refused (*cannot be back-dated*).
3. **Export CSV** → ✅ `price-lists_<today>.csv`: `sku,tally_name,item,brand,category,unit,institutional,cash_and_carry,retail,lulu,effective_from`, one row per item. **Import CSV → Download sample CSV** → ✅ `price-lists-sample.csv`; choosing that file unchanged shows ✅ *3 row(s) read · 0 refused · 6 price change(s)* (close without confirming). **Import CSV** with a row for an unknown SKU → ✅ *1 refused · Unknown item "…"*, **Confirm import** stays disabled.
4. **Customer prices** tab → ABC Food Services. ✅ CUISINARY VALUE MAYO REGULAR 1KG `122.00` against the Cash & Carry list `126.68`, *Demo seed*. **Mohan** sees both tabs read-only (no Edit, no Import, no form).

### Step 2: The price that applies (Anjali)
1. **Anjali → New order → ABC Food Services**, `cvm` qty `2`. ✅ The rate fills **122.00** with **Customer ₹122.00** under it (the customer price, not the list).
2. Type `126.68`. ✅ A row under the line: **+3.84% vs customer ₹122.00**, a **Reason for this rate…** picker and a note; the footer says *Give a reason before submitting*; **Submit** and **Instant counter sale** are disabled. Pick **Rate agreed with the customer** → ✅ enabled. **Clear** (nothing is saved).

### Step 3: Below cost → Price approval (Anjali → Arun)
1. **New order → Hotel Sea Pearl** (Credit, route delivery), `csg` qty `3`. ✅ Rate **197.00**, *Cash & Carry ₹197.00*. Type `188`. ✅ **-4.57% vs list ₹197.00** (inside the 5% cut) and **below cost (needs supervisor approval)** — no cost figure anywhere on Anjali's screen. The footer: **Prices need the supervisor — this order will wait in Price approval** · *Chicken Sausages 500g: ₹188.00 is below cost*; *Instant counter sale* is disabled.
2. Reason **Matching a competitor** → **Submit to inventory**. ✅ **Order held for price approval**, **ORD-2026-0001**, ₹632.00 (round-off +₹0.32). The sidebar shows **Price approvals 1**; the godown queue does not show it; its 3 packs are reserved.
3. **Arun → Price approvals.** ✅ The card: *Chicken Sausages 500g · 3 Pack*, price **₹197.00 (list)**, rate **₹188.00 -4.57%**, cost **₹190.00**, margin **−1.06% below cost**, billing's reason *Matching a competitor*. Note `Matching the competitor this week` → **Approve prices**. ✅ *ORD-2026-0001 prices approved*; the order is **Pending Inventory** (*Credit OK*).
4. **Orders → ORD-2026-0001:** ✅ *Prices approved by the supervisor* with the reason and the note; the rate cell reads *list 197.00 · Matching a competitor*. **Activity log → Prices & discounts:** ✅ *Rate other than the price* (*…₹188.00 instead of the Cash & Carry price ₹197.00 (-4.57%) — Matching a competitor*), *Held for price approval*, *Prices approved*.

### Step 4: A cut beyond 5%, rejected (Anjali → Arun)
1. **New order → Hotel Sea Pearl**, `ffs` qty `4`, rate `170`, reason **Short expiry / clearance**. ✅ **-5.56% vs list ₹180.00** and *more than the allowed cut · needs supervisor approval* → **Submit**. ✅ **ORD-2026-0002** in Price approval: *FORTUNE FRYOLA SUN 1 LTR: ₹170.00 is 5.56% below the list price ₹180.00 (more than 5%)*.
2. **Arun → Price approvals → Reject to draft** with `Not below ₹175` → ✅ *returned to billing as a draft; stock released*. ORD-2026-0002 is a **Draft**; FT-901 has nothing reserved for it.

### Step 5: Below the minimum margin (Anjali)
1. **New order → Hotel Sea Pearl**, price level **INSTITUTIONAL**, `csg` qty `2` → ✅ rate **195.00** (*Institutional ₹195.00*), a **below minimum margin** badge and the footer *Below the minimum margin … A warning only*. **Submit** → ✅ **ORD-2026-0003** goes straight to **Pending Inventory**.

### Step 6: The discount, after tax (Anjali)
1. **New order → CASH SALES (Counter)**, Counter pickup, `ffs` qty `10` (₹180). In **Discount after tax · Trade Discount** type `30`, reason **Prompt payment**. ✅ *Your limit: ₹500.00 and 2% of the invoice (up to ₹37.80 here)*. Totals: taxable **₹1,800.00**, CGST **₹45.00**, SGST **₹45.00** (GST on the full value), **Less discount (Trade Discount) −₹30.00**, **Grand total ₹1,860.00**.
2. **Instant counter sale**, Cash `1860` → **Finalize**. ✅ **RETAIL INVOICE CR-03009/26-27** (ORD-2026-0004) with *Less discount (after tax) −₹30.00* above the round-off, receipt **RCT-00001/26-27** ₹1,860.00.
3. Same basket again with discount `40`. ✅ *2.12% of the invoice: above your limit (₹500.00 and 2% of the invoice) — needs supervisor approval*; the hold alert lists *Discount ₹40.00 (2.12% of the invoice) is above billing's limit…*; *Instant counter sale* is disabled (it would go through a counter pickup and the supervisor). **Clear**.

### Step 7: Freight and the e-Invoice values (Manoj, Anjali, Vinod)
1. **Manoj → Pick queue → ORD-2026-0001** → confirm all. **Anjali → Dispatch:** ORD-2026-0001, freight `100`, KL-01-BR-7567, Suresh → assign; **Vinod** ticks and signs off; **Anjali → Release**. ✅ **CW-05696/26-27** on **TRIP-2026-0045**: taxable **₹564.00**, CGST/SGST **₹33.84** each, **Freight ₹100.00**, round-off **+₹0.32**, total **₹732.00** (freight untaxed, posted to CARRIAGE OUTWARDS).
2. **Orders → ORD-2026-0001 → e-Invoice JSON.** ✅ `ValDtls`: `AssVal 564`, `CgstVal 33.84`, `SgstVal 33.84`, `Discount 0`, `OthChrg 100`, `RndOffAmt 0.32`, `TotInvVal 732`; the e-Way Bill print shows *Other 100.32* and *Total 732.00*.

### Step 8: Margin views (Mohan, Arun, Divya, Anjali)
1. **Mohan → MD dashboard → Margin by item · month to date.** ✅ First row **Chicken Sausages 500g** with *1 below cost*, taxable ₹564.00, cost ₹570.00, margin **−₹6.00**, **−1.06%**; *Discounts after tax ₹30.00 on 1 invoice(s)*. **Brand** and **Customer** switch the grouping.
2. **Reports → Margin by item, brand or customer**, **Today**. ✅ By item: sausages ₹564.00 / ₹570.00 / −₹6.00 / −1.06% (1 line below cost), FORTUNE ₹1,800.00 / ₹1,510.00 / ₹290.00 / 16.11%; **Gross margin ₹284.00 · 12.01%**. **By customer:** CASH SALES (Counter) shows *Discounts (after tax)* ₹30.00. **Download CSV** ✅.
3. **Divya R** acting as **Purchase → Reports** ✅ has the margin report; acting as **Billing** on New order ✅ sees *below cost* but no cost. **Anjali → Reports** ✅ lists only Sales register (with the new *Discount (after tax)* column), HSN summary and Collections.

### Step 9: Rules (Arun)
1. **Rules & settings → Credit & compliance.** ✅ *Rate cut held for approval above* **5**, *Minimum margin* **3**, *Billing's discount limit* **500** ₹ and **2** %, *Discount ledger* **Trade Discount**, *Freight ledger* **CARRIAGE OUTWARDS**. Changes are audited (*Rules changed*).
2. **FS · Food Solutions demo:** ✅ *DISCOUNT ALLOWED* and *PACKING AND FORWARDING* (FS has no CARRIAGE OUTWARDS ledger).

### Step 10: Purchase edits prices (Divya)
1. **Divya R → Purchase → Price lists:** ✅ the same lists, **Edit** and **Import CSV** available; **Customer prices** read-only (*Only the supervisor adds, edits or removes customer prices*).

### Step 11: Customer price by the supervisor (Arun)
1. **Price lists → Customer prices → Hotel Sea Pearl:** item FORTUNE, price `175`, reason `Season contract` → **Save**. ✅ The row; **Edit** fills the form; the trash icon removes it with a reason. Each is in the activity log (*Customer price set / removed*) and the item's history.

### Step 12: Phone width
1. **375 px:** ✅ Price lists (tiles two-up, the table scrolls inside its card), Price approvals and New order (the reason row under a line, the discount box) fit without sideways scrolling.

### Step 13: Real data (local PC only)
Rebuild the dataset for A3 first (`npm run build:real-data`; a dataset built before A3 is refused with *built before A3: rebuild it*). Never on the public site.
1. **CTL → Real data (local) → Price lists:** ✅ every list **590 priced · 2,477 blank**; *No … price* filters the blank ones; prices show *sampled dd mmm*.
2. **Customer prices** for a customer billed in the sample: ✅ *Most frequent sampled rate: n×, last dd mmm (Cash & Carry)*. **New order** for that customer: ✅ the rate fills from it with *Customer ₹… · n× to <date>*; an item never sampled shows *No list price* and needs a reason (*No list price yet*).
3. **FS real:** ✅ **376 priced · 2,999 blank**.

---

## 15h. Scenario 22: Credit Notes, Returned Goods, Stock Documents, Office Cash and Petty Cash (A4)

**Goal:** Show batch A4. Billing raises credit notes (the supervisor above ₹5,000 and for any cash refund); the customer's credit is immediate but returned stock moves only when the godown signs off; adjustments, write-offs and releases are numbered documents the supervisor approves and the MD sees; the counter closes into an office cash book that pays the MD, the bank and petty cash and never goes below zero.

> Run it on its own: **Reset demo** in CTL first. It mints CW-05696, CR-03009, RCT-00001, CTL/CN-1…4, PCV-00001/2, CMD-00001, CTR-00001…3, WO-00001, REL-00001 and ADJ-00001. Billing, Arun and Mohan at desktop width; Manoj at 375 px. `26-27` is the financial year of today's date.

### Step 1: Petty cash and the limit (Anjali → Arun)
1. **Anjali → Office cash.** ✅ *Office cash now* **₹10,000.00**; the book lists the history (`PCV-H`, `CMD-H`, closings).
2. **Petty cash voucher:** *Tea and snacks*, paid to `Tea stall`, `350` → **Pay voucher**. ✅ **PCV-00001/26-27**, paid; ₹9,650.00.
3. *Loading and unloading*, `Loading crew`, `2500`. ✅ *Above ₹2,000.00: the supervisor approves it*; the button reads **Send to the supervisor** → **PCV-00002/26-27**, waiting; still ₹9,650.00.
4. **Arun → Cash & stock approvals** (badge 1) → approve with note `Festival load`. ✅ Paid; ₹7,150.00.

### Step 2: Cash to the MD and Contra (Anjali)
1. **Cash to the MD** `5000` → ✅ **CMD-00001/26-27**, a Payment to CASH TAKEN BY MD; ₹2,150.00. Try `3000`: ✅ the button stays disabled, *Office cash holds ₹2,150.00*.
2. **Contra → Cash withdrawn from bank:** Anantha Demo Bank, `8000` → ✅ **CTR-00001/26-27**; ₹10,150.00.
3. **Cash deposited to bank:** Malabar Demo Bank, `3000`, slip `44` → ✅ CTR-00002; ₹7,150.00.
4. **Bank to bank:** Anantha → Malabar, `1000` → ✅ CTR-00003; still ₹7,150.00.

### Step 3: Goods returned; the godown decides what came back (Anjali → Manoj)
1. **Anjali → New order → Hotel Sea Pearl**, **Counter pickup**, `mmc` × 10 at ₹259.20 → **Instant counter sale**. The payment window opens with the whole amount in a **Cash** row, so click **+ On account**, type `2722` in that row and remove the Cash row (✅ *Balanced*, *On account ₹2,722.00*) → **Finalize & print invoice**. ✅ **CW-05696/26-27**, ₹2,722.00; the batch MM-551 falls 80 → 70.
2. **Orders → that invoice → Credit note.** ✅ Goods returned, the invoice chosen, *Left to return* 10. Type `11`: ✅ the box turns red and the total explains it. Type `2`, reason *Goods returned by the customer*. ✅ Taxable ₹518.40, CGST + SGST ₹25.92, rounded off −₹0.32, **₹544.00**, *Within your ₹5,000.00 limit*.
3. **Issue credit note.** ✅ **CTL/CN-1/26-27**, an IRN (DEMO), *Goods: with the godown*, settled *Against bills (CW-05696/26-27)*, with no *Set against bills* button; the bill's pending and Hotel Sea Pearl's outstanding fall ₹544 at once. **Download PDF** ✅ *CREDIT NOTE* with the IRN, the invoice and how it was settled.
4. **Manoj (375 px) → Returns** (badge 1). ✅ Stock has not moved. Open it: `1` good, `1` damaged, `0` not received, batch MM-551 → **Sign off the return**. ✅ MM-551 physical **72**, quarantined **1**. *(Try 1 + 0 + 0 first: ✅ must add up to 2.)*

### Step 4: Above the limit; on account; a price correction (Anjali → Arun)
1. **Credit notes → New → On account:** Hotel Sea Pearl, MILKY MIST cream, value `6000`, reason *Scheme or promotion*. ✅ **₹6,300.00**, *Waits for the supervisor* → send. ✅ No number, no credit yet.
2. **Arun → Cash & stock approvals → Reject**, `Scheme not agreed`. ✅ *Rejected*, still no number.
3. **Anjali:** the same with value `1000`. ✅ **CTL/CN-2/26-27**, ₹1,050.00, on account (New Ref); the customer ledger shows *Credit on account* and the outstanding already net of it.
4. **Set against bills** (on the note or on the ledger's card). ✅ ₹0.00 left on account; the oldest open bill falls; the outstanding does not change again.
5. **New → Price correction:** CW-05696, value `100`, reason *Rate billed too high*. ✅ **CTL/CN-3/26-27**, ₹105.00, value only, no godown step.

### Step 5: Cash goes back only on a cash sale (Anjali → Arun → Manoj)
1. **Anjali → Counter sale:** CASH SALES (Counter), MILKY MIST × 2, Cash ₹544. ✅ **CR-03009/26-27**, **RCT-00001/26-27**.
2. Credit note on it, `1` returned, tick **Pay the credit back in cash**. ✅ ₹272.00, *Waits for the supervisor: Cash goes back to the customer*. (On CW-05696 the box is not offered: billed on account.)
3. **Arun** approves. ✅ **CTL/CN-4/26-27**; office cash **₹6,878.00**; the book shows *Credit note refund*.
4. **Manoj → Returns:** `1` good, MM-551. ✅ Physical 71.

### Step 6: Write-off, release, adjustment (Manoj → Arun)
1. **Manoj → Write-offs → Write off:** MM-551, ✅ *1 Nos quarantined*, quantity `1`, *Damaged beyond sale* → **Send to the supervisor**. ✅ **WO-00001/26-27** waiting, no value shown; stock unchanged.
2. **Arun** sees ₹214.00 *at cost* and approves. ✅ Physical **70**, quarantined **0**.
3. **Manoj → Damage:** MM-551, `3`, *Carton Crushed*. **Write-offs → Release:** `2`, *Quarantined by mistake* → ✅ **REL-00001/26-27**. **Arun** approves. ✅ Physical 70, quarantined 1.
4. **Manoj → Adjust:** MILKY MIST, batch MM-551, *Take off*, `2`, *Less on the rack than the books* → ✅ **ADJ-00001/26-27**. **Arun** approves, `Recounted`. ✅ Physical **68**. *(Picking shortages and approved counts make `ADJ-` documents by themselves.)*

### Step 7: The closing moves cash to the office (Anjali)
**Counter closing:** ✅ Counter sales cash ₹544.00, expected **₹544.00**; petty cash is named under it, not in it. Open the counter, set the float aside, count ₹500 × 1, ₹20 × 2, ₹2 × 2 → **Close**. ✅ *₹544.00 moved to office cash*; office cash **₹7,422.00**.

### Step 8: The MD's view and the reports (Mohan, Anjali)
1. **Mohan → MD dashboard → Today.** ✅ *Net sales today* **₹1,295.00**, returns ₹1,971.00. **Sales, returns & net:** gross **₹3,266.00**, returns **₹1,971.00**, net **₹1,295.00**; Goods returned 2 · ₹816.00, Price correction 1 · ₹105.00, On account 1 · ₹1,050.00.
2. **Cash position:** office **₹7,422.00**, drawer ₹0.00; closings ₹544.00, MD ₹5,000.00 (1 voucher), deposited ₹3,000.00, withdrawn ₹8,000.00, petty ₹2,850.00, refunds ₹272.00.
3. **Stock adjustments & write-offs:** written off ₹214.00, adjustments −₹428.00, released ₹428.00, and all three documents listed with their status. No button anywhere: the MD views.
4. **Reports (Today):** *Sales register* total **₹1,295.00**, with CTL/CN rows negative; *Credit notes register* ₹1,971.00 (against bills ₹1,699.00, cash refund ₹272.00); *Office cash book* in ₹8,544.00, out ₹11,122.00, closing ₹7,422.00; *Petty cash by head* Loading and unloading ₹2,500.00, Tea and snacks ₹350.00; *Stock adjustments & write-offs* 3 lines; *Damage register* shows the damaged return, the write-off and the release. Each downloads as CSV.
5. **Anjali → Reports:** ✅ no *Stock adjustments & write-offs* and no *Damage register*: billing never sees cost.
6. **Activity log, Today:** ✅ *Credit notes & returns* **11**, *Stock adjustments & write-offs* **6**, *Office cash* **7**. **Arun → Document numbering:** ✅ `CTL/CN` next **5**, last used CTL/CN-4/26-27, and it can be raised (not below 5).

### Step 9: Food Solutions and real data
1. **FS demo:** ✅ office cash ₹10,000.00; banks Pettah Demo Bank, Kovalam Demo Co-op Bank; a note numbers **FS/CN-1/26-27**.
2. *(Local PC with the dataset only; rebuild it first — a pre-A4 dataset is refused)* **CTL real:** ✅ *Document numbering* next **CTL/CN-281/26-27**; office cash ₹0.00 until the opening import's CASH rows; **Banks & expense heads** ✅ 13 banks, 112 heads (FS 7 and 69), most used in the sampled cash payments first. An on-account note ✅ **CTL/CN-281/26-27**.

---

## 15i. Scenario 23: The Tally Sync, Simulated (A5)

**Goal:** Show batch A5. Every document gets its Tally job in the same save; the queue goes in order, masters first; each problem can be made to happen and recovered from; nothing is ever posted twice; a difference with Tally goes to a person, who settles it either way. **Simulated: nothing is sent to Tally.**

> Run it on its own: **Reset demo** in CTL first. Anjali and Arun at desktop width (try Arun's console at 375 px too). It mints CW-05696, CW-05697, CW-05698 (from Tally), CW-05699, CW-05700 (in Tally only, left out), PCV-00001, PCV-00002, PCV-00003, CMD-00001. Keep two tabs open if you like, one as Anjali and one as Arun. Each step below stands alone; do them in order.

### Part 1: One document, one step at a time
1. **Arun → Rules & settings → Tally sync.** ✅ The banner *Simulated: nothing is sent to Tally*. ✅ Health all green. ✅ *Not yet in Tally* **0**.
2. Press **Pause**. ✅ The health strip says *Paused*.
3. **Anjali → New order → Hotel Sea Pearl**, Counter pickup, `mmc` × 10 at ₹259.20, a reason for the rate → **Instant counter sale**, all **On account** (₹2,722). ✅ **CW-05696/26-27**.
4. **Anjali → Orders.** ✅ That order shows the chip **Queued**. History orders show none.
5. **Arun → Tally sync.** ✅ *Not yet in Tally* **1**.
6. Press **Send next**. ✅ *Not yet in Tally* **0**. ✅ Anjali's chip reads **In Tally**.
7. Search `CW-05696`; open it. ✅ Lines: Hotel Sea Pearl debit **₹2,722.00**; GST SALES credit **₹2,592.00**; CGST **₹64.80**; SGST **₹64.80**; ROUNDED OFF **₹0.40**. They balance.
8. **Show the exact XML.** ✅ `REMOTEID` and the voucher type `Sales (I) Institutions`, and the sentence saying Tally's acceptance is unproven. **Download XML** ✅ saves a `.xml`.

### Part 2: Tally closed, then recovery in order
1. **Anjali → Office cash:** petty voucher *Tea and snacks*, `Tea stall`, `350`. ✅ **PCV-00001/26-27**.
2. **Arun:** press **Tally closed**. ✅ *Tally reachable* turns red.
3. Press **Send next** five times. ✅ Under *Needs a person*: PCV-00001, **Failed**, and its history shows attempts 1 to 5.
4. **Anjali:** ✅ PCV-00001's chip reads **Failed: see supervisor**. Billing carries on: **Cash to the MD** `500`. ✅ **CMD-00001/26-27**, chip **Queued**.
5. **Arun:** press **Send next** once more. ✅ CMD-00001 has no attempts: the queue just waits.
6. Press **Open Tally again**, then **Send next** twice. ✅ Both **In Tally**, PCV-00001 first.

*Also try:* **Company not open** (the same, with its own reason) and **Backup window** (✅ jobs show *Held*, no attempts used).

### Part 3: A name Tally does not know
1. **Anjali:** the same sale, `mmc` × **1**, on account (₹272). ✅ **CW-05697/26-27**.
2. **Arun:** press **Unknown ledger**, then **Send next**. ✅ Under *Needs a person*: *Tally has no ledger named "Hotel Sea Pearl"*.
3. Press **Fix mapping and retry**. Type `Some name`: ✅ refused, *It holds "Hotel Sea Pearl (RENAMED)"*. Accept the suggested `Hotel Sea Pearl (RENAMED)`.
4. Press **Send next**. ✅ **In Tally**.
5. **Activity log → Tally sync.** ✅ The fix is there, with who did it.

*Also try:* **Lock the date**, a new voucher, **Send next**: ✅ *books are locked*. **Open the period**, then **Retry** and **Send next**: ✅ **In Tally**.

### Part 4: Never posting twice
1. **Anjali:** petty voucher, `100`. ✅ **PCV-00002/26-27**.
2. **Arun:** note *Held by Tally* (say **4 sent**). Press **Lose the next reply**, then **Send next**. ✅ The job stays **Queued**: Tally saved it but the reply was lost.
3. Press **Send next** again. ✅ **In Tally**, and *Held by Tally* is still **5 sent**, not 6.
4. Open the job. ✅ History: *Already in Tally (found by ERP reference): not posted again*.

### Part 5: A voucher edited directly in Tally
1. **Arun → Make a problem happen:** *The latest voucher sent* → **Edit it directly in Tally**. ✅ Toast: PCV-00002, ₹50.00 less.
2. Wait a moment (or **Send next**). ✅ *Differences with Tally*: PCV-00002, **App ₹100.00**, **Tally ₹50.00**, side by side. ✅ Its chip reads **Differs from Tally: see supervisor**.
3. **Re-send the app's version**, then **Send next**. ✅ **In Tally**, no second voucher.
4. Choose **CW-05696** in the list → **Edit it directly in Tally**. ✅ *Differences*: **App ₹2,722.00**, **Tally ₹2,712.00**.
5. **Accept Tally's, with a note:** `Rate agreed by phone`. ✅ It says to raise a credit note for **₹10.00** against CW-05696. ✅ The invoice in **Orders** still says **₹2,722**.

### Part 6: An entry made only in Tally
1. Choose **A sale** → **Enter it directly in Tally**. ✅ *Differences*: *Entered only in Tally*, **CW-05698/26-27**, shown with Tally's lines.
2. **Bring into the app.** ✅ *CW-05698/26-27 is in the app, marked as already in Tally*. ✅ In **Orders**, chip **In Tally**, and stock is down by 1.
3. *Not yet in Tally* stays **0**: it never queues back. Bill one more sale: ✅ it is **CW-05699/26-27**, following Tally's number.
4. Choose **A sale for more stock than is available** → enter, then **Bring into the app**. ✅ Refused, in red on the card: *only … is available*. ✅ No order made.
5. **Resolve with a note:** `Typing mistake in Tally`. ✅ It moves to *Settled*. The entry stays in Tally and still holds **CW-05700/26-27**.
6. *Try it:* bill one more sale. ✅ It is CW-05700 too, so it stops under *Needs a person*: *left out of the app with a note*, and it says accounts renumbers or deletes that entry. **Delete it in Tally** (choose CW-05700 in the list), then **Retry** and **Send next**. ✅ **In Tally**, one voucher. Later figures in this scenario assume you skipped this try.

*Also try each kind:* a receipt, a supplier payment, a supplier bill, a credit note, petty cash, cash to the MD, a Contra, a Stock Journal: ✅ each comes in as its normal document, chip **In Tally**. A sale to an unknown party or item: ✅ refused, nothing created.

### Part 7: The nightly check
1. Press **Send next** until the queue is empty, then **Run nightly check**. ✅ *Clean* (the accepted and left-out items are named with their notes).
2. ✅ The rows say why: *1 difference accepted with a note*, *1 Tally entry left out with a note*. ✅ Hotel Sea Pearl: Tally is **₹10.00** lower than the app.
3. Queue something (a petty voucher, Pause on), run it again. ✅ *Differences found*, cause *still on the way to Tally*. ✅ Both runs are saved.

*Also try:* **Lock the date**, a new sale, **Send next**, **Resolve with a note**: `Accounts entered it by hand`, **Open the period**, **Run nightly check**. ✅ The sale is named under *In the app, never sent to Tally*, and its row says *1 not sent, closed with a note*. The party's Tally balance is lower than the app's by that sale.

### Part 8: Who sees what
1. **Mohan → Dashboard.** ✅ *n not yet in Tally*. **Tally sync** opens read-only: no Send next, no problem buttons, no Bring into the app.
2. **Anjali** or **Manoj:** ✅ no Tally sync in their menu; the address gives *This screen belongs to the supervisor*. Chips show, with no value.
3. **Switch to FS** (Main only). ✅ Its own queue, empty until FS bills. Names read `Sales ( I ) Instituitions` and `FOOD SOLUTIONS`.
4. **Real data, locally:** ✅ the same screens with real names; **Rebuild** first, then UPI, bank, card and cheque receipts go straight to the bank already chosen under *Names in Tally* (the one the sampled receipts show). A way of being paid set back to *Not set* waits under *Needs a person*.

**Pass criteria:** Every chip and count above matches; two reads of one lost reply leave one voucher; no difference is settled without a person; the activity log shows every person's step.

## 16. Automated Verification

```bash
cd client
npm test
```

| Area | What the 432 tests assert |
| :--- | :--- |
| Calculation engine | The API spec's `17 × ₹580 @ 5%` = `₹10,353.00`; counter sale `₹368.00`; IGST `10 × ₹135 @ 5%` = `₹67.50`; amount in Indian words |
| Seed integrity | For every customer, the bill-wise balances add up to `currentOutstanding` |
| Credit control | Standing ratings (Good / Warn / Block); warned orders are released; overdue past grace blocks; cash-on-delivery is never held; the assessment works as a pure function the order screen can preview |
| Scenario 1 | At Cash & Carry (₹620): stock guard; credit hold over the limit by ₹3,067 with reasons and billing's reason; override; unflagged short picks rejected; quarantine; adjustment to ₹9,765 within the approved ₹11,067, re-picking only the changed line; assign → load check → release gives CW-05696 and TRIP-2026-0045; new bill-wise entry; vehicle can't be double-booked; odometer guards; POD photo required; credit stops refuse collection; trip closes at 28 km |
| Cash on delivery | CR series; driver must collect the full amount; split cash + UPI → `RCT-00001/26-27`; ledger unchanged |
| Scenario 2 | Split counter payment with change; receipt; stock deducted; unbalanced payment rolled back; on-account part allowed only within credit |
| Inter-state | IGST and `33-Tamil Nadu` place of supply |
| Invoicing company | Stock shipped from World Market (a CTL godown) is invoiced by Choice Trade Links; each company invoices its own sales (A1) |
| Scenario 3 | Quarantine without double counting; wrong godown and over-quantity rejected |
| Priority | Queue order: counter pickup → urgent → wanted-by; past dates rejected |
| Credit rules | Rejected order returns to draft and releases stock; reopened draft can be resubmitted as cash on delivery |
| Demo sequence | Replays §2–§6 in order at Cash & Carry prices and checks the quoted numbers: CW-05696, CR-03009, RCT-00001, CR-03010, CW-05697, RCT-00002, ORD-…-0001, TRIP-…-0045/0046 — once on the plain seed and once on the seed with 30 days of demo history |
| Demo history | Every customer's open bills still add up to its outstanding; stock, odometers and next document numbers are untouched; nothing is dated today; every ledger closes at the outstanding; every closing's count matches its denominations; the opener figures are unchanged |
| Ageing & collections | Bucket edges (0 / 1–7 / 8–15 / 16–30 / 30+ days past due) and the seeded totals; oldest-first and selected-bill allocation; over-payment refused; cheque number required; Saatvik pays CW-04987 → Warning → its next credit order is released |
| Counter closing | The blueprint example (₹34,200 counted vs ₹34,500 expected = −₹300); C2: the counter opens with a float count that must total ₹4,000; expected = counter cash + collections + driver cash billing received − expenses, never the float; the float set aside at closing must total the day's float; handed to MD = counted collected cash; handover only after the trip closes, once, with a note for any difference; a variance needs a note and is audited; one closing per day |
| Dashboard maths | Margin at estimated cost; on-time %; stage times from the audit trail (re-verification counts from the first submit); low-stock list; cash with drivers clears on handover |
| Phase A sequence | Replays §2–§7 on the demo seed, then checks every figure quoted in §8–§10 |
| CSV export | Commas, quotes, line breaks and ₹ survive a write → parse round trip. Amounts are plain decimals (`286223.00`), quantities are not padded (`2.375`, `17`), and there is no `-0.00`. Text starting with `= + - @` is neutralised. The file starts with a UTF-8 BOM and uses CRLF; file names follow the report and range |
| Reports reconcile | Each sales row: taxable + GST + freight + round-off = total. Sales, collections, ageing, stock and damage totals equal the dashboard for today, month to date and the last 30 days. HSN taxable and tax equal the sales register, and HSN value + freight + round-off = sales total. Each receipt's modes add up to its total. Every report's CSV totals row equals the on-screen totals. A bad range is refused |
| Ageing buckets | Saatvik's seeded bills land in 30+ and 8–15. A bill moves across the 0 / 7 / 8 / 15 / 16 / 30 / 31-day edges |
| Godown alerts | Same low-stock list as the dashboard, with the per-godown split and the shortfall. Exactly at the reorder level is included; above it is not. Reserved stock counts as gone. Expired and near-expiry batches follow `nearExpiryDays`. A fully quarantined batch drops off |
| Activity log | Every Phase A action (collection, handover, counter closing, variance, settings, damage, manifest, trip start and close, counter sale, delivery) is logged with its area and the records it touched. No action in the history or the services is unlabelled. Newest first. Status before → after is replayed per order. Filters by user, area, action, dates, order and free text. Append-only: earlier entries never change. CSV export |
| Phase B sequence | Replays §2–§10 on the demo seed, then checks every figure quoted in §11–§13 |
| Compliance documents | SHA-256 matches reference vectors. The IRN is GSTIN + FY + `INV` + number. FY rolls over in April. e-Way Bill validity is 1 day per 200 km, ending at midnight. Every dispatched bill gets an e-Way Bill with the trip's vehicle as Part B and the customer's distance. Only B2B buyers get an IRN, and its QR payload carries the invoice and IRN. A raised threshold skips the e-Way Bill. Counter B2B sales get an IRN but no e-Way Bill. Inter-state uses 86 km. The history's Ack and e-Way Bill numbers sit below the live ones |
| G2G transfers | Challan `DC-00001`, plus an e-Way Bill of type `CHL`. Stock leaves the source on dispatch and lands as the same batch number and expiry on receipt. Receiving twice is refused. Over-stock, the wrong godown, the same godown and a vehicle on a trip are all refused, and nothing is written |
| C1 dispatch | Assigning creates no invoice, IRN or e-Way Bill and keeps the stock reserved; release is refused without the load check and the driver cannot start before release; only security ticks and signs off, and only with every line ticked |
| C1 recheck | A security flag sends the order to Recheck (every line re-verified, stock still reserved) and blocks sign-off; a recheck round-trips to dispatch staging or back onto its truck (the load check must be redone); a confirmed shortage takes the discrepancy route |
| C1 edits | Edits re-pick only changed or added lines; a rate-only change re-prices without a re-pick; the audit reads old → new; an added line on a load-checked order goes to the godown and back to security; a raised total re-runs the credit check, and an approved override covers up to its amount |
| C1 revoke & lock | Revoke returns the order to staging and makes security sign the rest off again; revoking the last order cancels the trip and frees the vehicle; after release (and after the trip starts) edit, recheck and revoke are refused; counter pickups stay editable until paid |
| C1 cheques | A driver cheque needs a 6-digit number, the bank, the date and a photo; it shows on the receipt, the order, the collections register and the activity log; cheques stay out of the cash to hand over and the counter's expected cash; a cheque-only trip hands over with ₹0 cash |
| Scenario 14 | Replays §15 on a fresh seed with the numbers it quotes |
| C2 roles | Biju holds Godown + Security and passes both gates; roles granted on Staff & roles open the supervisor and driver gates; at least one role; the MD role is fixed; a supervisor keeps their own role; `ROLES_CHANGED` is audited |
| C2 acting role | Audit entries record the role the person acted as: the gate's role, else the acting role if held, else the primary role; the activity log shows it |
| C2 collector & custody | Only staff other than billing, the trip's driver and the MD can collect; driver → collector → billing, a note for any difference at each step; only billing-received cash counts in the drawer; cash held per person on the dashboard; the counter flow stays one step |
| C2 float | Float counts at opening and closing must total the float; expected excludes it; a missing note is a collected-cash shortage; a new float amount applies from the next opening; the demo history follows the same model |
| C2 handovers | The MD neither sends nor receives; the receiver must hold the stage's role; accept / decline / supervisor force; a claimed pick or load check is that person's; a driver changes only before the trip starts and only to a free driver; stale requests are refused |
| C2 crew board & codes | The crew board carries no money field; each order lists its items (code, name, quantity, godown; the ordered quantity beside a short pick) and each trip a load list summed per product; codes are 3 letters, unique, set by billing or the supervisor, suggested from the name; an exact code match ranks first |
| Scenario 15 | Replays §15a on a fresh seed with the numbers it quotes |
| E suppliers & roles | Five DEMO suppliers with valid GSTINs (one inter-state) and opening payables as open bills; GSTIN check digit and duplicates refused; supplier work is Purchase or Supervisor only; Divya's purchase work is audited *as Purchase* |
| E purchase orders | Totals as sales (CGST + SGST, IGST inter-state); above `poApprovalLimit` (₹50,000, editable) the PO needs approval before it can be sent, at or under it is sent straight away; reject (note required) returns a draft; an edit clears an approval; one line per item; cancel before arrival, short-close a partly received PO |
| E receiving | Arrival changes no stock and is assigned to a godown person; only the assignee inspects (reassign possible); every line needs batch and expiry; only the accepted quantity enters stock (new or existing batch, same expiry only; expired goods refused); not-accepted goods need a reason; part-deliveries keep the PO partly received with pending = ordered − accepted; excess is flagged at arrival and never accepted; `lastPurchaseRate` becomes the PO rate; low-stock alerts show the quantity on order |
| E supplier bills | The 3-way check flags quantity, rate, GST and total differences with their value; a flagged bill waits for the supervisor (or carries purchase's note) before it can be paid; each receiving note is billed once, only after inspection; input IGST for the inter-state supplier; due date from the supplier's terms |
| E payments & ledger | Oldest-first or chosen bills; cheque number and UTR required; advances refused; the supplier ledger closes at the open bills; payables ageing buckets; cash paid from the counter is an expense line (with its voucher) in that day's closing and is refused once the counter is closed |
| E numbering | PO, GRN, PB and PAY in Document numbering with the same guard (never back to a used number) |
| E stock-take | Schedules by items, group or godown (supervisor only, a godown counter); counts due with a badge; the counter's read model carries no system quantity; variances change physical stock only after the supervisor approves, never below reserved + quarantined; reject leaves stock; no-variance counts close by themselves; the next due date rolls forward |
| E reports | PO ledger, purchase register, payables ageing, supplier payments and stock variance reconcile with the ledgers and the MD dashboard's Purchase & payables card |
| E demo history | Stock, item rates and every existing dashboard figure are identical with and without the purchase history; history payments never touch the counter; PO-00001 etc. are still minted next |
| Scenario 16 | Replays §15b on the demo seed with the numbers it quotes |
| E reorder | Suggested = 2 × reorder level − available − on order, rounded up to the unit (no float noise), 0 when open POs cover it; the supplier is the latest PO that went out (drafts don't count); any item can be pre-filled in the order asked |
| E movement history | Receipts (GRN, inspector), sales (invoice), pick shortages, damage (quarantine column, physical unchanged), transfers out and in, and count adjustments (supervisor), per godown or both; opening + movements = physical stock now; on the demo history every item reconciles and no balance goes below zero |
| Note dialog | Resolves to the trimmed note or null on cancel; a new question cancels an open one |
| D trip overrides | Supervisor only (billing, MD, driver and security refused), a reason every time, trips on the road only; an added stop is released as billing would (CW/CR invoice, IRN for B2B, e-Way Bill with the trip's vehicle, credit charged), audited as loaded outside the gate check, next stop number, on the run sheet; a removed stop is Returned to depot with its invoice, IRN and e-Way Bill, stock billed and sales unchanged, not editable; on a later trip the gate checks it and release mints no new number and only updates Part B; a returned order revoked from a loading truck goes back to the depot; moves to a trip on the road (Part B now) or still loading (into its load check, Part B at release); cash on delivery follows the delivering driver |
| D yards | Start and close need a yard; the close sets the vehicle's yard; a taken-from yard other than the record is accepted and flagged (`KL-01-BR-7567 recorded at Yard 2, taken from Yard 3`) on the MD dashboard and the fleet board; only the supervisor adds, renames, removes yards and corrects a vehicle (with a reason); a yard with a vehicle recorded there cannot be removed; transfers record both yards and keep the vehicle busy; the demo history ends at the seeded yards with no mismatch |
| F matching engine | Words without sizes, units and filler; prefixes, shorthand (*chkn*) and spelling slips; a written 3-letter code (upper case, or a short line) or SKU first, a lower-case word inside a sentence never; names with the group as a weaker hint; unclear writing lowers confidence and leaves the choice to a person; ambiguous candidates; a code contradicted by the name; unknown products unmatched. Units: kg ↔ g, litres, packs ↔ Nos, dozens, pack sizes from the item name; box / case, unknown units, part packs and too many decimals go to a person. Customers and suppliers by GSTIN, phone (any format) or name |
| F scans | Registering saves only the scan (nothing else) and is for the document's desk; the handwritten sample's lines, prices, godowns and states; a person's picks and price level re-run the engine; every line converted or left off with a reason, once; the draft goes through order entry's rules and, submitted, through the stock and credit checks; the supplier bill finds GRN-H0006 by the invoice number, maps PO lines, and goes through the bill service (rate and printed-total flags, supervisor acceptance, duplicate bill number refused, a line not on the receiving note refused); converted / discarded scans are closed; the conversion records as read / chosen / left off; the simulated reader is deterministic |
| F new products | GST slab, HSN digits, unique code and name, desk roles; pending until purchase or the supervisor approves (never the requester); approval creates the next CTL SKU with its prices and resolves the scanned line; rejection needs a note and the line can be asked for again; an approved product not on the PO still can't be billed against the receiving note |
| F e-mail | Invoice copies at release / counter with the PDF name, receipts, delivery with the POD photo, credit hold, the credit warning once between payments; skipped with a reason for no address or a switched-off event; dedupe; scheduled overdue stages and statements, once each, nothing written when nothing is due; the sender: Not sent (delivery not configured), retries with backoff then Failed, Sent with the provider id, claimed so two runs send once; re-queue by the supervisor (a skipped one once there is an address); merge fields checked per event, save / reset audited, the preview uses real data; settings validated and audited; customer addresses validated; notices to a group with skips; outbox filters |
| Scenario 18 | Replays §15d on the demo seed with the numbers it quotes |
| A1 two companies | CTL book (Main + World Market) and FS book (Main) with their own masters, the same users, and each other as customer + supplier ledgers; the 30-day history is CTL's; switching books; every document and audit row carries its company |
| A1 numbering | CW / CR and FW / FR with separate counters; CLU / FLU and the not-zero-filled credit-note series; the financial year from the Indian business date (00:30 IST on 1 April is the new year), counters restart in a new year, running counters do not |
| A1 godowns | Supervisor only; duplicate code / name refused; a godown with stock or open work cannot be deactivated or moved; an empty godown moves to the sister's book, which adds it when it opens; transfers only between active godowns of one company |
| A1 sister goods | A CTL sale to FS arrives as Incoming (invoice no., lines, rates, GST, IRN, total); FS receives it (PO + GRN, purchase or supervisor only), inspects it (stock rises only then) and bills it through the 3-way check (MATCHED); an unmatched line needs a product; resetting the seller withdraws its invoices |
| A1 opening balances | Unknown parties / items, future dates and bad godowns refused and the file not posted; re-import needs a confirmation; customer outstandings, stock (replacing estimates), supplier payables and cash/bank posted as OPENING entries and audited; go-live locks them |
| A1 real data | The book builder on a synthetic dataset: Tally last numbers + 1, WM- items at World Market, latest sampled rate or no price, estimated stock labelled, zero balances, sister ledgers; the v11 migration (Pettah → World Market, FW / FR → CW / CR); the outbox keeps company and mode; git tracks nothing under the real-data folder; production builds get the empty stub; no committed file holds the real GSTINs, PAN or bank account |
| D outbox | Offline writes queue in order and replay in order once online; the queue survives a reload; a failed item keeps its error, blocks what follows, and Retry / Discard carry on; overlapping replays run each item once; a tab replays only its own items (and those of a tab that has gone); writes are refused while offline with nothing half-saved; a replayed delivery for a stop the supervisor returned fails visibly |
| A2 World Market items | Twins post Main stock to the plain item and World Market stock to the WM- item (or `WM-<name>` to create); review counts with flagged links first; confirm, unlink (World Market stock moves with the WM- item, refused once used) and link by hand (refused for a different unit or GST rate or an already linked target); a World Market-only product is never transferred or opening-imported at Main; a sale from World Market reaches the sister with the WM- name and matches the plain product |
| A2 collection owners | Demo owners and Unassigned customers; supervisor-only single and bulk assign with a reason, one audit entry per customer and the pending Tally group; totals by owner equal the receivables and the MD dashboard; ageing and collections reports filter by owner and add totals by owner to the CSV; one staff member per owner |
| A2 channels | Demo channels; Lulu → CLU-00001 while CW / CR stay as the script expects; FLU in FS; an order on another channel needs a reason, is audited and its series follows; a customer's default channel changes with a reason (never the sister's); default price level per channel; Lulu history numbered CLU-H… |
| A2 item master and real data | Brand / category filters and dormant items (supervisor, audited); the v2 synthetic dataset: one product per twin with the estimate split per godown, normalised links flagged, WM-only products, dormant items, channels with their source, owners from the Sundry Debtors sub-groups, CLU continuing from Tally |
| A3 price lists | Four lists per company (Lulu added; the Lulu channel defaults to it); a customer price overrides the level, else the level, else none; supervisor or purchase edit a list from a date (never back-dated), a later date waits, a scheduled change can be cancelled, each change audited and in the item's history; CSV export and an import that refuses the whole file for one bad row, then applies as one audit entry; customer prices supervisor-only and audited |
| Sample CSVs | Each opening-balance kind and the price lists offer a sample whose rows all pass the import, in CTL, FS and a real book; previewing one saves nothing |
| A3 rate reasons and the hold | Another rate needs a reason (Other needs a note), audited once per line; above the price: a reason only; more than 5% below, or below cost: Price approval with stock reserved; approve → credit check → godown (or back to staging after picking), reject → Draft and stock released; an approval covers the same or higher rates only; an instant counter sale needing approval is refused |
| A3 margin guard | Cost = the latest supplier bill or accepted receiving-note rate, else the item's purchase rate; below the minimum margin warns only; billing (and Divya acting as Billing) never gets cost: not in the preview, the order view's items, the hold reasons or the audit text; the supervisor, the MD and purchase see cost and margin; the margin report by item / brand / customer is refused to billing and agrees with the MD dashboard |
| A3 discount, freight and rounding | The discount is after tax (GST on the full value, its own line before the round-off) and needs a reason; above ₹500 / 2% of the invoice it is held; e-Invoice `AssVal + taxes + OthChrg − Discount + RndOffAmt = TotInvVal`; the e-Way Bill's other value makes its parts add up; the sales register carries freight and discount; 175.80 @ 5% gives CGST 4.40 (Tally), not 4.39 |
| A4 credit notes | Three kinds; returned quantity capped at invoiced less earlier returns, a rejected note frees it; rate and GST from the invoice; pro rata discount; reason required; above the limit no number or credit until approved; no gap after a rejection; the bill reduces, the rest stays on account; set-off leaves the outstanding alone; ledger, ageing and the credit check use it; cash refund only on a cash sale, from office cash; the series can be raised |
| A4 return inspection | Good + damaged + not received must add up; stock moves only at the sign-off; damaged to quarantine; new batches; the WM- name at World Market, a World Market-only product refused at Main; not received flagged and acknowledged |
| A4 stock documents | Picking shortage and approved count post a numbered adjustment at once; manual ones wait; held stock guarded; write-off (physical and quarantined fall, at cost) and release (quarantined falls); no double asking; the godown, billing and audit lines never carry a cost; every manual document on the MD dashboard |
| A4 office cash | Closing moves the counted cash in, float outside, E's supplier cash still off expected, petty cash not on it; cash to the MD, three Contra types, petty limit with approve and reject, never below zero; opening import; demo balance ₹10,000 after the history; reports and dashboard reconcile |
| A4 netting | Sales register negative rows add up; HSN and margin net (not received keeps its cost); dashboard gross, returns and net equal the register; Scenario 22 replayed with the numbers it quotes |
| A3 real data | The v3 synthetic dataset: each list from the latest sampled rate for its label (else any level), never-sampled items blank, customer prices with count, last date and label, the Lulu level from S; a dataset built before A3 is refused |

> The REST endpoints in `API_SPECIFICATION.md` arrive with the Phase 2 backend. The mock API in `client/src/services/` uses the same request and response shapes.

---

## 17. Success Acceptance Criteria

| Flow | Expected Result | Pass/Fail |
| :--- | :--- | :--- |
| **Stock Guard** | A line over its godown's available stock cannot be submitted; **Split across godowns** fixes it in one click. | [ ] |
| **Stock Lock** | Submitting immediately moves the quantity to *Reserved*. | [ ] |
| **Two-Stage Credit** | Overdue bills inside the grace window, or ≥ 80% utilisation, **warn** but release the order. Going over the limit, or a bill overdue past the grace window, **blocks** it until the supervisor approves with a logged note. | [ ] |
| **Discrepancy Loop** | A godown flag returns the order to billing with the reason; billing adjusts and re-submits, with no invoice created or cancelled. | [ ] |
| **Quarantine** | Damaged or expired stock is excluded from availability at once, without double counting. | [ ] |
| **Priority** | Urgent and counter-pickup orders top the picking queue; the dispatch board sorts by urgency, then wanted-by date. | [ ] |
| **Assign → Load Check → Release** | Assigning puts orders on a truck with no documents. Security ticks every line and signs off; a short or missing line sends the order back to the godown as a recheck and blocks sign-off. Release then mints sequential CW/CR invoices, an e-Way Bill per stop (Part B = vehicle), IRNs for B2B buyers and a printable manifest in one click. The driver can start only after release. | [ ] |
| **Edit Until Release** | Billing can change quantities and rates, remove lines and add items on any order not yet released; only changed lines are re-picked, a truck order is re-checked by security, a higher total re-runs the credit check, and every change is audited. Billing can revoke an order from a truck back to staging. After release nothing can be edited, rechecked or revoked. | [ ] |
| **Recheck** | Godown, billing or security can send a verified, loading or load-checked order back for a recheck with a reason; it shows in the picking queue with a Recheck badge and returns to staging or to its truck once confirmed. | [ ] |
| **Document Downloads** | One click per kind (tax invoices with 1–3 copies, e-Invoices, e-Way Bills, manifest, all) gives one merged PDF for every stop on the trip. | [ ] |
| **G2G Delivery Challan** | A godown transfer issues `DC-…` with an e-Way Bill, takes stock out on dispatch and lands the same batch at the other godown on receipt. | [ ] |
| **GST Place of Supply** | An out-of-state buyer is billed IGST; Kerala buyers get CGST + SGST. | [ ] |
| **Split Payment & Receipts** | Counter bills split across cash, UPI, card, bank, cheque and on account must balance; every non-credit settlement issues an `RCT-` receipt. | [ ] |
| **Driver POD & Collection** | A stop needs every item ticked, the receiver's name, a photo, and full collection on cash-on-delivery stops, in cash, UPI or a cheque (number, bank, date and a mandatory cheque photo); trip close shows cash separately from UPI and cheques. | [ ] |
| **Odometer** | The start reading can't go below the last recorded value; the end reading must exceed the start. | [ ] |
| **Traceability** | Every order records the billing clerk, checker, credit approver, driver and a full audit trail. | [ ] |
| **MD Dashboard** | Sales, margin (marked estimate), collections, receivables, ageing, order flow, godown health, fleet, staff and exceptions are live; every tile drills down to its list; billing cannot open it. | [ ] |
| **Collections** | A payment against old bills settles them oldest-first or as selected, issues an `RCT-` receipt naming the bills, and the credit standing recomputes at once. | [ ] |
| **Driver Handover** | Cash collected on delivery shows as "with drivers" until the counter receives it after the trip closes; a different amount needs a note. The trip's cheques show on the handover card to check against their photos and never count as drawer cash. | [ ] |
| **Counter Closing** | The ₹4,000 change float is counted at opening and set aside at closing, by denomination, and kept out of the books. Expected = counter cash + collections + driver cash received by billing − expenses; the collected-cash count gives the variance; a variance needs a note and is logged; all collected cash goes to the MD; one closing per day. | [ ] |
| **Several Roles (C2)** | A person can hold several roles; the persona bar picks the person and the role they act as; every screen of a held role opens; the activity log shows the acting role. The supervisor sets roles on Staff & roles. | [ ] |
| **Trip Collector (C2)** | Billing picks who collects each trip's driver cash (the counter by default). A named collector receives it on their own screen, holds it until billing confirms receipt, and the MD dashboard shows cash held per person. | [ ] |
| **Responsibility Handover (C2)** | Anyone except the MD can hand a stage to a colleague who holds its role; the receiver accepts or declines; the supervisor can force a pending request; a trip's driver changes only before the start and only to a free driver. | [ ] |
| **Crew Board (C2)** | Drivers, godown and security (and billing) see today's orders and trips by stage with customer, area, phone, items, vehicle, driver and trip — and no money — at 375 px. | [ ] |
| **Product Codes (C2)** | Billing sets 3-letter codes (Suggest, unique, A–Z); typing a code in order entry brings that product first. | [ ] |
| **Purchase Orders (E)** | Purchase raises a PO (rates default to the last purchase rate, GST as sales); above ₹50,000 the supervisor approves or rejects with a note before it can be marked sent; the PO prints as a PDF. | [ ] |
| **Two-Step Receiving (E)** | Arrival is recorded against a sent PO and assigned; the godown person checks every line on the phone (received, batch, expiry, condition, accepted vs not accepted with a reason). Only accepted goods enter stock; excess is flagged and refused; the PO stays partly received until later deliveries complete it. | [ ] |
| **Supplier Bills & Payments (E)** | The 3-way check flags rate, quantity and GST differences, which need a note or the supervisor's acceptance; payments by cash (from the counter), bank or cheque settle bills oldest-first or as chosen, with a PAY voucher; the supplier ledger and payables ageing agree with the reports and the MD dashboard. | [ ] |
| **Stock-Take (E)** | The supervisor schedules counts; the godown sees counts due with a badge and counts blind; every variance needs supervisor approval before physical stock changes. | [ ] |
| **Reorder & Stock History (E)** | Low-stock items can be raised as a PO pre-filled with the last supplier, last rate and a suggested quantity; the godown sees deliveries due; every item's movement history explains its physical stock line by line. | [ ] |
| **Activity Log** | Every action on every desk appears with user, time, area and links to the order, customer, trip, receipt, batch or closing it touched. Order entries show the status before → after. It filters by user, area, dates and document number. There is no way to edit or delete an entry, and billing cannot open it. | [ ] |
| **Reports & CSV** | Sales register, HSN summary, collections, receivables ageing, stock position and damage register show on screen for any date range. Their totals equal the MD dashboard for the same dates. Each downloads as a CSV that opens cleanly in Excel (₹, commas and quotes intact, numbers summable, TOTAL row). | [ ] |
| **Trip Overrides (D)** | On a trip that has started, only the supervisor can add a stop (loaded outside the gate check, released with invoice, IRN and e-Way Bill on that vehicle), take an undelivered stop back to the depot (it keeps its invoice and e-Way Bill) or move it to another open trip; each needs a reason and is logged. A returned order goes out again with only its e-Way Bill Part B updated. | [ ] |
| **Yards & Fleet Board (D)** | Every trip and transfer records taken-from and parked-at yards chosen by the person doing it; a different yard from the record is flagged; the fleet board shows each yard's vehicles and state and each vehicle's location history; only the supervisor manages yards. | [ ] |
| **Offline Mode (D)** | The app installs and opens with no connection; phone apps queue writes as "Will sync" and replay them in order, showing "Couldn't sync" with Retry / Discard when the data changed; desktop screens pause saving; a new build offers a reload. | [ ] |
| **Credit Notes (A4)** | Billing raises goods, price-correction and on-account notes with a reason; up to ₹5,000 issued at once, above it (and any cash refund) the supervisor approves or rejects; numbered `CTL/CN-n`, `FS/CN-n` only when issued, with a simulated IRN for GST customers and a PDF; the credit reduces the bill or sits on account and shows in the ledger, ageing, credit checks, sales, HSN, margin and the MD dashboard. | [ ] |
| **Returned Goods (A4)** | The godown phone records good, damaged and not received per line; stock moves only at that sign-off; World Market stock posts to the WM- name; goods not received are flagged to billing and the supervisor. | [ ] |
| **Stock Documents (A4)** | Picking shortages and approved counts make numbered adjustments; manual adjustments, write-offs (at cost) and releases wait for the supervisor and all show on the MD dashboard; billing and the godown never see cost. | [ ] |
| **Office Cash & Petty Cash (A4)** | Closing moves counted cash into a per-company book with a running balance; cash to the MD, Contra, petty vouchers and refunds draw on it and can never take it below zero; petty cash above ₹2,000 waits for the supervisor; the expected-cash formula stays right, with E's supplier cash. | [ ] |
| **Godown Alerts** | The godown's Alerts tab badges and lists items at or below reorder level (by godown and in total, with the shortfall) and batches within the near-expiry window or expired. Tapping a batch opens the damage logger pre-filled as Expired. Quarantining it clears the alert. | [ ] |
