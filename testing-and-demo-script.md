# Choice ERP MVP: Testing & Demo Walkthrough Script
## Complete End-to-End Acceptance Verification & Demonstration Guide

> **MVP scope:** frontend-only. The Billing, Inventory, Driver and Management apps run in the browser on the seed data from `DATABASE_AND_SEED.md` (§2 plus the MVP additions in §3); there is no backend or database yet. Every figure below comes from that seed. Run the scenarios **in order, starting from a fresh seed**, so that order, trip, invoice and receipt numbers match.
>
> The app also carries **30 days of demo history** (§3.4 of `DATABASE_AND_SEED.md`) so the MD dashboard and ledgers are not empty. It is simulated, never dated today, and leaves every number quoted in Scenarios 1–6 unchanged.

---

## 1. Setup & Environment Verification

### 1.1 Start the App
```bash
cd client
npm install
npm run dev      # http://localhost:3000
```

### 1.2 Access the Application
* Open `http://localhost:3000`.
* Check that the dark **persona bar** at the top shows all five seeded personas:
  * `[ 👩‍💼 Anjali M · Billing ]`
  * `[ 📦 Manoj K · Godown ]`
  * `[ 🚚 Suresh Kumar · Driver ]` (a dropdown next to it switches to Rajesh Nair)
  * `[ 🛡️ Arun Varma · Supervisor ]`
  * `[ 📊 Mohan Krishnan · MD ]`
* Click **`Reset demo`** (top right) and confirm. This restores the original seed.

### 1.3 Demo Tips
* Clicking a persona opens that role's home screen. Red badges show work waiting: discrepancies for Billing, picks for the Godown, credit holds for the Supervisor.
* Billing and Supervisor use a desktop sidebar. Godown and Driver are phone apps, so show them at phone width (dev tools → device toolbar, 375 px).
* Data syncs across browser tabs: keep Billing on a desktop tab and the Godown/Driver views on a phone-width tab.
* **Optional opener:** Billing → **Overview** shows live receivables of `₹24,84,458.00` and overdue of `₹7,16,249.00` across 4 customers, all computed from the bill-wise seed. The MD dashboard (Scenario 7) shows the same two figures on a fresh seed.
* Billing, Supervisor and MD use desktop screens; the MD can open every screen, so dashboard tiles click straight through to orders, receipts, customers and the stock ledger.

---

## 2. Scenario 1: Flagship Delivery Flow (Credit Block + Discrepancy Loop + Driver POD)

**Goal:** Show the two-stage credit control, the stock guard, a paperless shortage loop, and tamper-proof proof of delivery.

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
4. Under the customer you'll see `POS 32-Kerala · CGST + SGST`. Leave Payment terms on **Credit** and Fulfilment on **Route delivery**. Set **Priority → Urgent**.
5. Type `chicken breast` and press **Enter** to select **CTL1001**. The stock chips read `Chackai 12 · Pettah 5 = 17 Pk`.
6. Type quantity `20`. The row turns amber: *"Requested 20 exceeds Chackai stock by 8."* **Submit to inventory** is disabled.
7. Click **`[ Split across godowns ]`**. The line becomes 12 from Chackai + 5 from Pettah, and a toast warns *"3 Pack short across both godowns"*.
8. **Observe the totals:** Taxable `₹9,860.00`, CGST `₹246.50`, SGST `₹246.50`, Grand total **`₹10,353.00`**.
9. **The credit card switches to Blocked:**
   * *"Exceeds credit limit by ₹2,353.00"*
   * This order `− ₹10,353.00`
   * Available after `−₹2,353.00`
   * Utilisation `100%`
10. The footer shows **"Credit blocked — this order will go on Credit Hold"** with a box for a reason. Type *"Weekend banquet order; customer promised payment on Friday"*.
11. Press **`F4`**.
12. **Verify:**
    * The dialog *"Order placed on credit hold"* shows **`ORD-2026-0001`** and lists both reasons.
    * Stock is already reserved: the Godown **Stock** tab shows `B-2610-CHK` with Reserved `12`.

### Step 2: Supervisor Approves the Override
1. Click **`[ 🛡️ Arun Varma ]`**. The app opens **Credit approvals** with badge `1`.
2. **Observe the card:**
   * `ORD-2026-0001` with an **Urgent** badge and order value `₹10,353.00`.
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
5. On the **Pettah** line, tap **`[ Confirm 5 ]`**.
6. Tap **`[ Report Discrepancy to Billing ]`**.
7. **Verify:**
   * The toast says *"Alert sent back to billing agent Anjali M."*
   * In the **Stock** tab, `B-2610-CHK` shows Physical `12`, Reserved `10`, Quarantined `2`, Available `0`.

### Step 4: Billing Resolves the Discrepancy
1. Click **`[ 👩‍💼 Anjali M ]`** and open **Discrepancies** (badge `1`).
2. Click **`[ Accept inventory qty (change to 10) ]`**. The revised total is **`₹9,135.00`**.
3. Click **`[ Re-submit to Inventory ]`**.
4. **Verify:** there's no second credit hold, because ₹9,135 is within the ₹10,353 the supervisor approved.

### Step 5: Godown Confirms the Pick
1. Click **`[ 📦 Manoj K ]`**, open the order, and tap **`[ Confirm 10 ]`** and **`[ Confirm 5 ]`**.
2. Tap **`[ Complete Pick & Stage for Dispatch ]`**.

### Step 6: One-Click Dispatch & Invoicing
1. Click **`[ 👩‍💼 Anjali M ]`** and open **Dispatch**.
2. Tick the order. It shows Urgent, Credit, and `wanted <date>`.
3. Vehicle **`KL-01-BR-7567`**, driver **`Suresh Kumar`**. The route name fills in automatically.
4. Click **`[ ⚡ 1-Click Generate Trip Manifest & Invoices ]`**.
5. **Verify:**
   * **`TRIP-2026-0045`** and invoice **`FW-05696/26-27`** are created, and the manifest opens.
   * **Orders → ORD-2026-0001 → Invoice & receipts** shows the A4 **TAX INVOICE**:
     * company GSTIN and FSSAI
     * `Place of supply: 32-Kerala`
     * dispatch details (vehicle and trip)
     * batch and expiry on each line
     * HSN summary
     * *"Rupees Nine Thousand One Hundred Thirty Five Only"*
     * *"On account · 30 days, due <date>"* with bank details
   * ABC Food Services' outstanding is now `₹5,01,135.00`, and `FW-05696/26-27` has joined its bill-wise list.

### Step 7: Driver Run & Proof of Delivery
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

### Step 8: Chain of Custody
**Orders → ORD-2026-0001** shows:
* Billing `Anjali M`
* Verified by `Manoj K`
* Credit decision `Arun Varma`
* Delivered by `Suresh Kumar`
* Billing's reason and the supervisor's note
* The POD photo with GPS location
* A full audit timeline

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
   * The **RETAIL INVOICE `FR-03008/26-27`** lists Cash `₹168.00` and UPI `₹200.00` under receipt **`RCT-00001/26-27`**.
   * The **Receipt RCT-00001/26-27** button shows the printable receipt.
   * **Receipts** lists it with Cash and UPI chips.
   * Stock is deducted: `FM-110` `150 → 148`, `2M-771` `35 → 34`.

> **Guard:** **Finalize** stays disabled until the payment lines add up to the bill total. Bank transfers and cheques require a reference.

---

## 4. Scenario 3: Ad-Hoc Damage Quarantine

1. Click **`[ 📦 Manoj K ]`** at phone width and open **Damage log**.
2. Godown **Godown 1 (Chackai)**. Product `pagro` → **Enter**.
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
   * *"Bill FW-04987/26-27 overdue 47 days (grace 30)"*
2. Add `MCC-9MM`, qty `10`. Grand total **`₹1,418.00`** (round-off `+₹0.50`). Press **`F4`**. The order goes on **Credit Hold**.
3. Supervisor: note *"Collect advance - account overdue"* → **`[ Reject / request advance ]`**. The order returns to billing as a **Draft** and its stock is released.
4. Billing → **Orders** → filter **Draft** → open the order → **`[ Open in order entry ]`**.
5. Change Payment terms to **Cash (COD)** and press **`F4`**.
6. **Verify:** the order goes straight to **Pending Inventory**, because cash-on-delivery orders never add to the ledger.

---

## 6. Scenario 5: Inter-State IGST + Split Cash-on-Delivery Collection

1. Billing → **New order** → `cape comorin` → **Cape Comorin Caterers (Inter-State IGST Demo)**.
   * The violet badge reads `Inter-state · IGST · 33-Tamil Nadu`, and credit shows **Good**.
2. Add `MCC-9MM`, qty `10` at `₹135.00`. Totals show **IGST `₹67.50`** with no CGST/SGST, rounded off `+₹0.50`, Grand total **`₹1,418.00`**. Press **`F4`**. It goes straight to Pending Inventory.
3. Raise a second order: **THE CHINESE BOX**, Payment terms **Cash (COD)**, `FORT-SUN` qty `10` at `₹190.00` = **`₹1,995.00`**. Press **`F4`**.
4. Godown: confirm and complete both picks.
5. Dispatch:
   * Tick both orders (Chinese Box stop `1`, Cape Comorin stop `2`).
   * Vehicle **KL-01-BW-8821**, driver **Rajesh Nair**. Generate.
   * **Verify:** invoices `FR-03009/26-27` (retail) and `FW-05697/26-27` (institutional). The Cape Comorin invoice prints `Place of supply: 33-Tamil Nadu`, `Inter-state supply (IGST)` and an IGST column in the HSN summary.
6. Driver (switch to **Rajesh Nair**):
   * Start at `62890`.
   * At stop 1 (`COLLECT CASH: ₹1,995.00`), enter **Cash `1000`** and **UPI `995`** with ref `UPI/88213`. It shows *Matches amount due*.
   * Add the photo and receiver, then submit. The toast says *"Receipt RCT-00002/26-27 issued."*
   * Deliver stop 2; it's credit, so nothing to collect.
   * **Close trip** shows **Cash to hand over `₹1,000.00`** and **UPI (already in bank) `₹995.00`**.

---

## 7. Scenario 6: Supervisor Rules (Blueprint Module M)

1. Supervisor → **Rules & settings**. Change **Overdue grace** from `30` to `10` and **Save rules**.
2. Billing → raise a credit order for **OLDSKOOL CAFE - UD** (any small line).
3. **Verify:** the order is now **blocked**, because *"Bill FW-05391/26-27 overdue 12 days (grace 10)"*. Before the change it was only a warning.
4. Set the grace back to `30`.

---

## 8. Scenario 7: Management Dashboard Tour (Blueprint Module K)

**Goal:** Show the MD one live screen for sales, margin, cash, receivables, the order pipeline, godowns, fleet, staff and exceptions — every tile clicking through to the list behind it.

Run it after Scenarios 1–6, while Rajesh is still on the road (before he closes his trip in Scenario 9). Month-to-date figures include the 30 days of **demo history**, so they change with the demo date; today's figures below come only from Scenarios 1–6.

1. Click **`[ 📊 Mohan Krishnan ]`**. The app opens **MD dashboard** (`/management/dashboard`). Leave the period switch on **Today** for the lower sections.
2. **KPI row:**
   * Sales today **`₹12,916.00`** from `4` invoices (FW-05696, FR-03008, FR-03009, FW-05697).
   * Gross margin month to date, marked **ESTIMATE** (cost = each item's demo last-purchase rate).
   * Collected today **`₹2,363.00`** from `2` receipts (`₹368` counter + `₹1,995` on delivery).
   * Receivables **`₹24,95,011.00`** (the opener figure plus ABC's `₹9,135` and Cape Comorin's `₹1,418`); Overdue **`₹7,16,249.00`** across `4` customers.
   * Cash with drivers **`₹1,000.00`** — Rajesh's cash from THE CHINESE BOX, not yet handed over.
3. **Sales — last 14 days:** stacked columns by customer type (HoReCa, Supermarket, Retail, Walk-in). Hover a day for the split; click it to open that day's invoices in **Orders**. Sundays are empty.
4. **Receivables ageing:** Not yet due `₹17,78,762.00` · 0–7 days `₹4,00,849.00` · 8–15 days `₹2,35,400.00` · 16–30 days `₹0.00` · 30+ days **`₹80,000.00`**. Click **30+ days** → **Customers & dues** filtered to Saatvik Foods.
5. **Top 5 overdue risk** (₹ overdue × days): **Saatvik Foods** first, Blocked. Click it to open its ledger.
6. **Order flow:** Credit Hold `1` (OLDSKOOL from Scenario 6), Pending Inventory `1` (Saatvik's COD order from Scenario 4). The three stage-time cards average billed → verified → dispatched → delivered from the audit log. On-time delivery **100%** (3 of 3 delivered on or before the wanted-by date).
7. **Godown health:** Godown 1 (Chackai) shows quarantined **`₹1,192.00`** at cost (2 chicken packs from Scenario 1 + 2 kg peas from Scenario 3). **Low stock** lists **Chicken Breast `0 / 20`** and **PAGRO GREEN PEAS `6.000 / 10.000`**; **Reorder list** opens the stock ledger filtered to them.
8. **Fleet today:** `1` trip on the road, **`28`** km (Suresh's TRIP-2026-0045), cash with drivers `₹1,000.00` (Rajesh · TRIP-2026-0046, on road).
9. **Staff** (orders per clerk, picks and discrepancy rate per checker, drops and on-time per driver). Click a name for their orders.
10. **Exceptions:**
    * Credit overrides granted `1`, worth **`₹10,353.00`**; `1` waiting on hold now.
    * Pick discrepancies: Physical Damage / Packaging Leak `1` · `₹1.0k` at cost (2 packs × ₹512).
    * Damage written off: Carton Crushed `1` (`₹168`). **List** opens the write-off log.
    * Counter cash variance: none yet today.
11. Switch the period to **Month to date** or **Last 30 days**: staff, stage times, on-time and exceptions now include the demo history.

> The Supervisor (Arun) sees the same dashboard under **Management → MD dashboard**. Billing does not.

---

## 9. Scenario 8: Collection Against Old Bills Unblocks Saatvik (Blueprint Module H)

**Goal:** A payment against the 47-day bill brings Saatvik Foods back inside the rules, and its next credit order is released without a supervisor.

1. Click **`[ 👩‍💼 Anjali M ]`** → **Customers & dues** (`/billing/customers`). Saatvik Foods shows **Blocked**, `₹35,400.00` in 8–15 days and **`₹80,000.00`** in 30+ days.
2. Open **Saatvik Foods**. **Open bills:** `FW-04987/26-27` **47d overdue** `₹80,000.00` and `FW-05420/26-27` 9d overdue `₹35,400.00`. The ledger below runs to `₹1,15,400.00 Dr`.
3. Under **Record a payment**, choose **Selected bills** and tick **FW-04987/26-27**. The amount defaults to `80000` and the bill shows `₹80,000.00` under *This payment*.
4. Click **`[ Collect ₹80,000.00 ]`**. In **Collect against old bills**:
   * Change Cash to `30000`.
   * Click **`+ Cheque`**; it pre-fills `50000`. Cheque no. `004512` (required).
   * The header reads **Balanced ✓**. Click **`[ Record payment & print receipt ]`**.
5. **Verify:**
   * Receipt **`RCT-00003/26-27`** lists *Bill settled* `FW-04987/26-27 ₹80,000.00`, Cash `₹30,000.00`, Cheque `004512 ₹50,000.00`, *Rupees Eighty Thousand Only*.
   * The toast says *"Credit standing Blocked → Warning."*
   * Outstanding **`₹35,400.00`**, available credit **`₹64,600.00`**; the only reason left is *"₹35,400.00 overdue, oldest 9 days past due"* (inside the 30-day grace).
   * **Receipts** lists it with an *old bill* tag.
6. **New order** → Saatvik Foods, Payment terms **Credit**, `MCC-9MM` qty `10` → **`₹1,418.00`**. The credit card shows **Warning**, not Blocked. Press **`F4`**: the order goes straight to **Pending Inventory** (credit warned) — no hold.
7. **MD dashboard:** receivables drop by `₹80,000` to **`₹24,15,011.00`**, overdue to **`₹6,36,249.00`**, the 30+ bucket to `₹0.00`; collected today is **`₹82,363.00`**.

> Paying oldest-first works the same: **Oldest bills first** with `100000` settles FW-04987 in full and `₹20,000` of FW-05420. A payment above what is owed is refused (advances are not supported yet).

---

## 10. Scenario 9: Driver Cash Handover & Counter Closing with a Variance (Blueprint Module H)

**Goal:** Driver cash reaches the drawer, the cashier counts by denomination, and a shortage is logged for management.

1. Click **`[ 🚚 Rajesh Nair ]`** at phone width → **All stops done — close trip**. End odometer `62912` (**22 km**) → **`[ Close trip & submit run-sheet ]`**. The toast reminds him to hand `₹1,000.00` to the billing counter.
2. **Verify** the run sheet now shows a yellow card **"Hand over cash at the billing counter · ₹1,000.00"** for TRIP-2026-0046. On the MD dashboard, cash with drivers still reads `₹1,000.00` (back, not handed over) and km today is `50`.
3. Click **`[ 👩‍💼 Anjali M ]`** → **Counter closing** (`/billing/counter`). Under **Driver cash handover**, Rajesh · TRIP-2026-0046 shows `₹1,000`.
   * Change the amount to `900`: a note becomes mandatory (*"Why short ₹100.00?"*). Put it back to `1000`.
   * Click **`[ Receive cash ]`**. Rajesh's run sheet now shows *"₹1,000.00 handed over"*; the dashboard's cash with drivers drops to `₹0.00`.
4. **Expected cash in drawer:**
   * Opening float **`₹2,000.00`** (carried forward from the last closing)
   * \+ Counter sales — cash **`₹168.00`** (Scenario 2)
   * \+ Old-bill collections — cash **`₹30,000.00`** (Scenario 8)
   * \+ Driver cash handed over **`₹1,000.00`**
   * − Cash expenses: **Add cash expense** → *"Tea & snacks"* `120`
   * = Expected cash **`₹33,048.00`**
5. **Physical count:** ₹500 × `65`, ₹200 × `2`, ₹20 × `2`, ₹5 × `1`, ₹2 × `1`, ₹1 × `1` → Physical cash **`₹32,948.00`**, **Shortage `₹100.00`**.
6. **`[ Close counter for today ]`** stays disabled until a closing note is entered: *"₹100 short — checked against the day book"*. Cash handed to MD defaults to **`₹30,948.00`**, leaving a float of **`₹2,000.00`**.
7. Click **`[ Close counter for today ]`**.
8. **Verify:**
   * The toast warns *"Shortage of ₹100.00 logged for management."*
   * The closing card shows Expected `₹33,048.00`, Counted `₹32,948.00`, Variance `-₹100.00`, Handed to MD `₹30,948.00`, the notes counted, and the note.
   * **Recent closings** has today on top with **Short ₹100.00**; earlier days come from the demo history.
   * A second closing for today is refused, and further driver cash goes into tomorrow's drawer.
   * **MD dashboard → Exceptions → Counter cash variance:** `1` of `1` closings, short `₹100.00`; the activity log has a `CASH_VARIANCE` entry.

---

## 11. Automated Verification

```bash
cd client
npm test
```

| Area | What the 42 tests assert |
| :--- | :--- |
| Calculation engine | `17 × ₹580 @ 5%` = `₹10,353.00`; counter sale `₹368.00`; IGST `10 × ₹135 @ 5%` = `₹67.50`; amount in Indian words |
| Seed integrity | For every customer, the bill-wise balances add up to `currentOutstanding` |
| Credit control | Standing ratings (Good / Warn / Block); warned orders are released; overdue past grace blocks; cash-on-delivery is never held; the assessment works as a pure function the order screen can preview |
| Scenario 1 | Stock guard; credit hold with reasons and billing's reason; override; unflagged short picks rejected; quarantine; adjustment within the approved amount; FW-05696 and TRIP-2026-0045; new bill-wise entry; vehicle can't be double-booked; odometer guards; POD photo required; credit stops refuse collection; trip closes at 28 km |
| Cash on delivery | FR series; driver must collect the full amount; split cash + UPI → `RCT-00001/26-27`; ledger unchanged |
| Scenario 2 | Split counter payment with change; receipt; stock deducted; unbalanced payment rolled back; on-account part allowed only within credit |
| Inter-state | IGST and `33-Tamil Nadu` place of supply |
| Invoicing company | Stock shipped from the Food Solutions godown (Pettah) is still invoiced by Choice Trade Links |
| Scenario 3 | Quarantine without double counting; wrong godown and over-quantity rejected |
| Priority | Queue order: counter pickup → urgent → wanted-by; past dates rejected |
| Credit rules | Rejected order returns to draft and releases stock; reopened draft can be resubmitted as cash on delivery |
| Demo sequence | Replays §2–§6 in order and checks the quoted numbers: FW-05696, FR-03008, RCT-00001, FR-03009, FW-05697, RCT-00002, ORD-…-0001, TRIP-…-0045/0046 — once on the plain seed and once on the seed with 30 days of demo history |
| Demo history | Every customer's open bills still add up to its outstanding; stock, odometers and next document numbers are untouched; nothing is dated today; every ledger closes at the outstanding; every closing's count matches its denominations; the opener figures are unchanged |
| Ageing & collections | Bucket edges (0 / 1–7 / 8–15 / 16–30 / 30+ days past due) and the seeded totals; oldest-first and selected-bill allocation; over-payment refused; cheque number required; Saatvik pays FW-04987 → Warning → its next credit order is released |
| Counter closing | The blueprint example (₹34,200 counted vs ₹34,500 expected = −₹300); expected = float + counter cash + collections + driver cash − expenses; handover only after the trip closes, once, with a note for any difference; a variance needs a note and is audited; one closing per day |
| Dashboard maths | Margin at estimated cost; on-time %; stage times from the audit trail (re-verification counts from the first submit); low-stock list; cash with drivers clears on handover |
| Phase A sequence | Replays §2–§7 on the demo seed, then checks every figure quoted in §8–§10 |

> The REST endpoints in `API_SPECIFICATION.md` arrive with the Phase 2 backend. The mock API in `client/src/services/` uses the same request and response shapes.

---

## 12. Success Acceptance Criteria

| Flow | Expected Result | Pass/Fail |
| :--- | :--- | :--- |
| **Stock Guard** | A line over its godown's available stock cannot be submitted; **Split across godowns** fixes it in one click. | [ ] |
| **Stock Lock** | Submitting immediately moves the quantity to *Reserved*. | [ ] |
| **Two-Stage Credit** | Overdue bills inside the grace window, or ≥ 80% utilisation, **warn** but release the order. Going over the limit, or a bill overdue past the grace window, **blocks** it until the supervisor approves with a logged note. | [ ] |
| **Discrepancy Loop** | A godown flag returns the order to billing with the reason; billing adjusts and re-submits, with no invoice created or cancelled. | [ ] |
| **Quarantine** | Damaged or expired stock is excluded from availability at once, without double counting. | [ ] |
| **Priority** | Urgent and counter-pickup orders top the picking queue; the dispatch board sorts by urgency, then wanted-by date. | [ ] |
| **Single-Click Dispatch** | Sequential FW/FR invoice numbers, a trip number and a printable manifest in one click; invoices above ₹50,000 are flagged for an e-Way Bill. | [ ] |
| **GST Place of Supply** | An out-of-state buyer is billed IGST; Kerala buyers get CGST + SGST. | [ ] |
| **Split Payment & Receipts** | Counter bills split across cash, UPI, card, bank, cheque and on account must balance; every non-credit settlement issues an `RCT-` receipt. | [ ] |
| **Driver POD & Collection** | A stop needs every item ticked, the receiver's name, a photo, and full collection on cash-on-delivery stops; trip close shows cash separately from UPI. | [ ] |
| **Odometer** | The start reading can't go below the last recorded value; the end reading must exceed the start. | [ ] |
| **Traceability** | Every order records the billing clerk, checker, credit approver, driver and a full audit trail. | [ ] |
| **MD Dashboard** | Sales, margin (marked estimate), collections, receivables, ageing, order flow, godown health, fleet, staff and exceptions are live; every tile drills down to its list; billing cannot open it. | [ ] |
| **Collections** | A payment against old bills settles them oldest-first or as selected, issues an `RCT-` receipt naming the bills, and the credit standing recomputes at once. | [ ] |
| **Driver Handover** | Cash collected on delivery shows as "with drivers" until the counter receives it after the trip closes; a different amount needs a note. | [ ] |
| **Counter Closing** | Expected = float + counter cash + driver cash − expenses; the denomination count gives the variance; a variance needs a note and is logged; one closing per day. | [ ] |
