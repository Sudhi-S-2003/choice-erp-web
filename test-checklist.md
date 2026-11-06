# Choice ERP MVP: Combined Test Run

One pass through every feature, from MVP through Phase A, Phase B, the compliance add-on, C1 (security load check, recheck, edits until release, revoke, driver cheques), C2 (several roles per person, trip collectors, the change float, handovers, the crew board, product codes), E (purchase: suppliers, POs with approval, two-step receiving, supplier bills, payments; stock-take blind counts) D (supervisor overrides on trips on the road, yards and vehicle location, offline mode), F (scan & identify, customer e-mail) A1 (two companies, a sister-company sale, opening balances, real data locally), A2 (World Market items, collection owners, channels, the item master), A3 (price lists, customer prices, rate reasons, the price hold, margin, the discount after tax, freight) and A4 (credit notes, returned goods, stock adjustments and write-offs, office cash, petty cash). It takes about two and three-quarter hours.

The full narrative, with every expected value spelled out, is in `testing-and-demo-script.md` (§ numbers are given in brackets). This checklist runs the same steps once, in one order, and checks each figure in one place.

> **Rules**
> * **A1:** sign in with **CHOICE TRADE LINKS → Demo data**. Parts 1–12d run in the CTL book: its invoices are **CW / CR** and its second godown is **World Market** (Chackai is **Main**). Part 12e switches to Food Solutions.
> * Start from **Reset demo** (it resets the open company only).
> * Run the parts **in order**: invoice, receipt, trip and challan numbers depend on it.
> * Godown (Manoj), Security (Vinod) and Driver (Suresh / Rajesh) are phone apps, so use a 375 px window for them. Billing, Supervisor (Arun) and MD (Mohan) use a desktop window. The two windows stay in sync.
> * Every customer defaults to the **Cash & Carry** price level (C1), so the amounts below are at Cash & Carry rates.
> * The persona bar picks a **person** (dropdown beside the desk buttons when a desk has several people) and, for someone with several roles, the role they **act as** (C2: Biju Thomas, Godown + Security; E: Divya R, Billing + Purchase).
> * The counter's **₹4,000 change float** is kept out of the books (C2): counted at opening, set aside at closing, never in expected cash.
> * e-Invoice Ack and e-Way Bill numbers are DEMO series that continue after the 30-day demo history. Check their format, not the exact digits.

---

## Part 1: Delivery with credit hold, discrepancy, load check and POD (§2)

1. **Anjali → New order.**
   * Press `F2` and pick **ABC Food Services**. The card shows **Warning**.
   * ✅ Price level **Cash & Carry**. Set Credit, route delivery, **Urgent**.
2. Add Chicken Breast (`CTL1001`, ₹620) qty `20`. It is blocked, because only 12 are in Chackai.
   * Click **Split across godowns**: 12 Chackai + 5 World Market = **₹11,067**.
3. The order is now over the limit by ₹3,067, so it is **Blocked**. Enter a reason and press `F4`.
   * ✅ **ORD-2026-0001** goes to **Credit Hold**.
4. **Arun:** enter a note → **Approve credit override**.
5. **Manoj:**
   * Chackai line: found `10`, **Damaged** (2 torn).
   * World Market: confirm `5`.
   * → **Report Discrepancy**.
6. **Anjali → Discrepancies:** accept qty 10 (**₹9,765**) → re-submit.
   * ✅ There is no second credit hold.
7. **Manoj:** ✅ the card reads **Re-pick 1 of 2** (the World Market line keeps its verification). Confirm 10 → stage for dispatch.
8. **Anjali → Dispatch:** tick the order, vehicle **KL-01-BR-7567**, driver **Suresh**.
   * ✅ The violet *Generated with this trip — at release* box lists 1 tax invoice, 1 e-Invoice and 1 e-Way Bill, with Part B **KL01BR7567**.
   * Click **Assign to vehicle for loading**.
   * ✅ **TRIP-2026-0045** appears *On the loading bay* as **Loading**; the order has **no invoice** yet and *Release after the security load check* is disabled.
   * **Suresh:** ✅ the run sheet says *Loading · security is checking the load* and has no start button.
9. **Vinod (375 px):** ✅ **Load check** shows `KL-01-BR-7567`, `0/2`, and no horizontal scroll.
   * Open it. ✅ Each line shows quantity and unit, item, batch (`B-2610-CHK`, `B-2610-WM`), expiry and godown.
   * Tick both lines. ✅ *Sign off load check* enables only now. Sign off.
10. **Anjali → Dispatch:** ✅ the trip reads *Checked by Vinod S*. Click **Release trip: invoices, e-Invoices & e-Way Bills**.
    * ✅ **CW-05696/26-27**, and the manifest opens with the **Trip documents** bar showing Tax invoices 1, e-Invoices 1 and e-Way Bills 1.
    * Click **All documents**. ✅ One PDF downloads, containing the manifest, the tax invoice with its IRN/QR strip, the e-Invoice and the e-Way Bill (EWB-01).
    * ✅ **Orders → ORD-2026-0001** now says *Released with invoice CW-05696/26-27* and has no Edit / Recheck / Revoke buttons.
11. **Suresh:**
   * ✅ A start odometer of `48000` is rejected. Start at `48250`.
   * Deliver with a photo, receiver *Chef Rajesh (Head Kitchen)*.
   * Close the trip at `48278`. ✅ 28 km.
12. **Anjali → Orders → ORD-2026-0001.** Check:
    * ✅ The chain of custody: billed, approved, verified, delivered.
    * ✅ **Invoice & receipts** shows *Place of supply 32-Kerala*, *Rupees Nine Thousand Seven Hundred Sixty Five Only*, *On account · 30 days*, the IRN strip with QR and the e-Way Bill number.
    * ✅ The footer has **Invoice PDF / e-Invoice / e-Way Bill** buttons.
    * ✅ ABC's outstanding is **₹5,01,765.00**.

## Part 2: Counter sale with split payment (§3)

1. **Anjali → New order → CASH SALES (Counter).** Add Fruitoman ×2 and 2M White ×1 = **₹368**.
2. Click **Instant counter sale**:
   * Cash `168` + UPI `200` (ref `UPI/42890123`).
   * Notes tendered `200`. ✅ Change is ₹32.
3. ✅ Invoice **CR-03009/26-27** and receipt **RCT-00001/26-27**.
4. ✅ Stock: FM-110 goes 150 → 148, and 2M-771 goes 35 → 34.
5. ✅ There is **no** IRN strip on this invoice, because a walk-in buyer is B2C.

## Part 3: Damage quarantine (§4)

1. **Manoj → Damage log:** Chackai → Pagro green peas → batch **EXP-BATCH-09** (8 kg).
2. Qty `2`, **Carton Crushed** → Log.
   * ✅ Available goes 8 → 6 kg, with 2 kg quarantined.

## Part 4: Blocked account → reject → cash on delivery (§5)

1. **Anjali:** pick **Saatvik Foods**. ✅ It is **Blocked**: over the limit by ₹15,400, and CW-04987 is 47 days overdue.
2. Add MCC-9MM ×10 at ₹141 (**₹1,481**) → `F4` → Credit Hold.
3. **Arun → Reject / request advance.** ✅ The order returns as a Draft and its stock is released.
4. **Anjali → Orders → Draft → Open in order entry.** Switch to **Cash (COD)** → `F4`.
   * ✅ It goes straight to **Pending Inventory**.

## Part 5: Inter-state IGST + split cash on delivery (§6)

1. **Anjali:** create two orders:
   * **Cape Comorin Caterers**: MCC-9MM ×10 @ ₹141. ✅ IGST ₹70.50, total ₹1,481 → `F4`.
   * **THE JADE WOK**: COD, Fort-Sun ×10 @ ₹180 = ₹1,890 → `F4`.
2. **Manoj:** confirm both picks.
3. **Anjali → Dispatch:**
   * Jade Wok is stop 1, Cape Comorin stop 2.
   * Vehicle **KL-01-BW-8821**, driver **Rajesh**.
   * ✅ The box lists 2 invoices, 2 e-Invoices (both buyers have a GSTIN) and 2 e-Way Bills, with Part B **KL01BW8821**.
   * **Assign to vehicle for loading.** ✅ **TRIP-2026-0046**, Loading.
   * **Vinod:** tick both lines → **Sign off load check**.
   * **Anjali → Release.** ✅ Invoices **CR-03010** and **CW-05697**.
4. In the manifest, set **Invoice copies = 3** → **Tax invoices**.
   * ✅ One PDF of 6 pages: Original / Duplicate / Triplicate for each stop.
   * Then **e-Way Bills**. ✅ 2 pages. Cape Comorin's shows *33-Tamil Nadu* and **86 km**.
5. **Rajesh:**
   * Start at `62890`.
   * Stop 1 (*COLLECT CASH ₹1,890*): Cash `1000` + UPI `890` (ref `UPI/88213`). ✅ **RCT-00002/26-27**.
   * Stop 2 is credit: ✅ nothing to collect.
   * Leave the trip **open** for now; it closes in Part 8.

## Part 6: Supervisor rules (§7)

1. **Arun → Rules & settings:**
   * ✅ The e-Way Bill threshold reads `0` (every dispatched bill).
   * Change overdue grace `30` → `10` → Save.
2. **Anjali:** create a credit order for **SEABREEZE CAFE** and press `F4`.
   * ✅ It is blocked: *"CW-05391/26-27 overdue 12 days (grace 10)"*. It stays on Credit Hold.
3. **Arun:** set the grace back to `30`.
4. **Arun → Rules & settings → Company master:** ✅ CTL shows GSTIN `32AAAPX****F1Z3`, PAN `AAAPX****F`, A/c `************0007` tagged **Masked**, South Indian Bank, Kumarapuram, IFSC `SIBL0000773`. Change the GSTIN's last character → ✅ refused (a masked value can only be kept as it is); **Discard changes**. ✅ The CR-03009 invoice footer shows PAN, bank, branch, A/c and IFSC.
5. **Arun → Document numbering:** ✅ FR last used `CR-03010/26-27`, next `CR-03011/26-27`. Type `3008` → ✅ refused (*must be above 3010*), Save stays disabled. Leave it unsaved.

## Part 7: Collection unblocks Saatvik (§9)

1. **Anjali → Customers & dues.** ✅ Saatvik is **Blocked**, with ₹35,400 at 8–15 days and ₹80,000 at 30+ days.
2. Open Saatvik. Choose **Selected bills**, tick **CW-04987** (₹80,000), then **Collect ₹80,000**:
   * Cash `30000`.
   * **+ Cheque** `50000`, cheque no. `004512`.
   * **Record payment & print receipt**.
3. Check:
   * ✅ Receipt **RCT-00003/26-27**.
   * ✅ The toast reads *Blocked → Warning*.
   * ✅ Outstanding ₹35,400, available ₹64,600.
4. **New order:** Saatvik, Credit, MCC-9MM ×10 = ₹1,481. The card shows **Warning**. Press `F4`.
   * ✅ It goes straight to **Pending Inventory**.

## Part 8: Driver cash handover and counter closing (§10)

1. **Rajesh:** **All stops done — close trip**, end odometer `62912`. ✅ 22 km.
   * ✅ A yellow **Hand over ₹1,000.00** card appears.
   * ✅ The MD dashboard shows cash with drivers **₹1,000** and **50 km** today.
2. **Anjali → Counter closing:**
   * **Change float:** type ₹500 × 7 → ✅ the total shows ₹3,500 of ₹4,000 and **Open counter** stays disabled. Click **Fill the usual make-up** (₹100 × 20, ₹50 × 20, ₹20 × 25, ₹10 × 50) → **Open counter**. ✅ *Counted at opening by Anjali M*.
   * TRIP-2026-0046 shows ₹1,000. Type `900`: ✅ a note becomes required. Put it back to `1000`.
   * Click **Receive cash**. ✅ Cash with drivers is ₹0.
3. **Office cash → Petty cash voucher:** *Tea and snacks*, `Tea stall`, `120`. ✅ **PCV-00001**, office cash ₹10,000 → ₹9,880. **Counter closing:** ✅ Expected collected cash **₹31,168** (168 + 30,000 + 1,000; the float and petty cash are not in it).
4. Count:
   * **Float set aside:** the usual make-up. ✅ ₹4,000 in green. (Change ₹10 × 50 to 49: ✅ *Set aside exactly ₹4,000.00 as the float*, Close disabled. Put it back.)
   * **Collected cash:** ₹500 × 61, ₹200 × 2, ₹100 × 1, ₹20 × 3, ₹5 × 1, ₹2 × 1, ₹1 × 1. ✅ ₹31,068, **short ₹100**.
   * ✅ **Close counter** stays disabled until you add a note.
5. Close. Check:
   * ✅ A warning toast: *₹31,068.00 moved to office cash … Shortage of ₹100.00*.
   * ✅ The card shows Expected ₹31,168, Counted ₹31,068, Variance −₹100, Moved to office cash ₹31,068, and the float set aside. Office cash **₹40,948**.
   * ✅ Today is top of *Recent closings*.
   * ✅ A second closing for today is refused.

---

## Part 9: End-of-day review (§8, §11, §12, one pass instead of three)

**MD dashboard** (Mohan, period **Today**). These are end-of-day figures.

| Tile | Expected |
| :--- | :--- |
| Sales today | **₹13,504** from 4 invoices (CW-05696, CR-03009, CR-03010, CW-05697) |
| Collected today | **₹82,258** from 3 receipts |
| Receivables / overdue | **₹24,15,704** / **₹6,36,249** across 4 customers |
| Ageing | Not due ₹17,79,455 · 0–7 ₹4,00,849 · 8–15 ₹2,35,400 · 16–30 ₹0 · **30+ ₹0** (Saatvik cleared) |
| Top overdue risk | Lulu first, then SEABREEZE (Saatvik is no longer listed) |
| Order flow | Credit Hold **1** (SEABREEZE) · Pending Inventory **2** (both Saatvik orders) · Recheck / Loading / Load Checked **0** · on-time **100%** (3 of 3) |
| Godown health | Chackai quarantined **₹1,192** · Low stock: Chicken Breast 0 / 20, green peas 6 / 10 |
| Fleet | 0 on the road, 0 loading, 2 trips closed, **50 km**, ₹0 cash with drivers |
| Exceptions | Credit overrides 1 (₹11,067) · Pick discrepancy 1 Damaged (₹1,024) · Damage 1 Carton Crushed (₹168) · Cash variance 1 of 1, short ₹100 |

Then:
* Hover and click a day on the 14-day chart, and click a staff row: each opens the filtered list.
* Switch to **Month to date**: the lower sections now include the demo history.

**Activity log** (Arun → Management → Activity log, **Today**):

* ✅ **56 entries**:
  * Orders 9 · Credit 2 · Picking 4 · Damage 1 · Counter sales 1
  * **Security & loading 10** (3 *Assigned for loading*, 3 *Load checked*, 2 *Trip assigned for loading*, 2 *Load check signed off*)
  * **Dispatch 11** (3 *Invoiced & released*, 3 *e-Invoice IRN generated*, 3 *e-Way Bill generated*, 2 *Trip released*) · Delivery 10 · Collections 1 · **Cash 4** · Office cash 1 · Staff & handovers 0 · Settings 2
* ✅ Search `CW-05696`. The trail runs:
  1. Submitted (→ Credit Hold)
  2. Override approved
  3. Discrepancy flagged
  4. Lines adjusted
  5. Submitted
  6. Pick verified
  7. Assigned for loading (Verified → Loading)
  8. Load checked (Loading → Load Checked, Vinod S)
  9. Invoiced & released (Load Checked → Released)
  10. e-Invoice IRN generated
  11. e-Way Bill generated
  12. Trip released
  13. Out for delivery
  14. Delivered
* ✅ **Cash & counter**: driver cash received (the TRIP-2026-0046 chip opens the manifest), counter opened (float counted), counter closed and cash variance.
* ✅ Each entry's user shows the role acted as (e.g. *as Billing*).
* ✅ The user filter set to **Rajesh** shows trip closed, delivered ×2, trip started at 62890 km, and out for delivery ×2.
* ✅ **Rules & settings** shows *30 → 10* and *10 → 30*. **Download CSV** works.

**Reports** (Arun → Reports, **Today**). Each total must match the dashboard above:

| Report | Expected |
| :--- | :--- |
| Sales register | 4 invoices, taxable ₹12,824.74, CGST/SGST ₹304.10 each, IGST ₹70.50, **total ₹13,504.00** |
| HSN summary | 5 lines, tax **₹678.70**, HSN value + round-off = ₹13,504.00 |
| Collections | **₹82,258.00** = Cash ₹31,168 + UPI ₹1,090 + Cheque ₹50,000 (RCT-00001 to RCT-00003); the *Cheque no. · bank · date* column shows `004512` |
| Receivables ageing | **₹24,15,704.00**, overdue ₹6,36,249.00, 30+ ₹0 |
| Stock position | Chackai ₹1,32,229.20 · World Market ₹73,570.00 (**₹2,05,799.20** in all: A2 added the green peas at World Market, A3 the sausages at Chackai) · quarantined ₹1,192 · near-expiry ₹504 |
| Damage register | **₹1,192.00** = chicken damaged at pick ₹1,024 + peas carton crushed ₹168 |

* ✅ Open any CSV in Excel: the ₹ signs render, amounts can be summed, and the last row is **TOTAL**.
* ✅ Under **Month to date**, sales and collections equal the dashboard's month-to-date tiles.

---

## Part 10: Godown alerts (§13)

Run this after Part 9, because it changes the damage totals.

1. **Manoj:** ✅ the **Alerts** badge reads **3**.
   * Expiring: EXP-BATCH-09, 10 days, 6 kg.
   * Reorder: Chicken Breast 0 / 20, peas 6 / 10.
2. Tap the peas batch. ✅ The damage log opens pre-filled (Chackai, EXP-BATCH-09, Expired). Enter `6` → Log.
3. Check:
   * ✅ The badge reads **2** and the expiring list is empty.
   * ✅ The activity log's newest entry is *Stock quarantined*.
   * ✅ The damage register is **₹1,696**.
   * ✅ The dashboard shows Chackai quarantined at ₹1,696.

## Part 11: Godown-to-godown transfer with delivery challan (§14)

1. **Manoj → Transfers.** Set From **Chackai**, To **World Market**.
2. Add FORTUNE FRYOLA SUN 1 LTR, batch **FT-901**, qty `10`. ✅ The line shows **₹1,510.00** at cost.
3. Vehicle **KL-01-CD-4512**; distance defaults to 4 km. Tap **Dispatch · challan + e-Way Bill**.
   * ✅ **DC-00001/26-27** with an e-Way Bill, Part B **KL01CD4512**.
   * ✅ The Transfers badge reads **1**.
   * ✅ Chackai stock is down by 10.
4. Tap **Delivery challan**. ✅ The PDF shows:
   * from and to godowns, vehicle and e-Way Bill number
   * batch FT-901 with its expiry
   * value at cost and the *no sale / no tax* line
   * three signature boxes
5. Tap **e-Way Bill**. ✅ Doc type is *Delivery Challan*, reason *Own use (stock transfer)*.
6. Tap **Confirm received at World Market**. Check:
   * ✅ World Market has a new batch **FT-901**, 10 Nos, expiry 31 Jul 2027.
   * ✅ The badge clears.
   * ✅ The activity log shows *Transfer dispatched (challan)* and *Transfer received*.

## Part 12: C1 — recheck, edit with an added item, revoke and a driver cheque (§15)

Run this after **Reset demo** (it is a separate run; its numbers start again at ORD-2026-0001, TRIP-2026-0045, CW-05696 and RCT-00001).

1. **Anjali:** Hotel Sea Pearl, **Cash (COD)**, FORT-SUN ×6 = **₹1,134** → `F4`. Lulu, Credit, MCC-9MM ×20 = **₹2,961** → `F4` (✅ *Credit warned*).
2. **Manoj:** confirm both.
3. **Anjali → Dispatch:** both orders on **KL-01-CD-4512** with **Suresh** → **Assign to vehicle for loading**. ✅ TRIP-2026-0045, Loading.
4. **Vinod (375 px):** tick Sea Pearl's line. On Lulu's line: **Flag → Short**, `18` on the truck, reason *Only 18 kg on the truck* → **Send to recheck**.
   * ✅ Lulu shows *With the godown for a recheck* and the reason; **Sign off** is disabled (*1 order(s) are with the godown*).
5. **Manoj:** ✅ Lulu is in the queue with a **Recheck** badge, TRIP-2026-0045 and the reason. Confirm 20 → **Complete Pick & Return to TRIP-2026-0045**.
6. **Anjali → Orders → ORD-2026-0001 → Edit order:** add MILKY MIST UHT CREAM ×4 → ✅ **₹2,223.00** (round-off +₹0.36) → **Save changes** (`F4`).
   * ✅ The order is **Pending Inventory**, still on TRIP-2026-0045.
7. **Manoj:** ✅ **Re-pick 1 of 2**; the oil shows *already verified, unchanged*. Confirm 4 → return to the truck.
8. **Anjali → Dispatch → Revoke** Lulu (*Lulu asked to deliver tomorrow*). ✅ Lulu is back in *Verified at the dispatch bay*.
9. **Vinod:** ✅ Sea Pearl's ticks were cleared by the edit. **Tick all** → **Sign off load check**.
10. **Anjali → Release.** ✅ **CW-05696/26-27**, IRN and e-Way Bill (Part B KL01CD4512). ✅ The order shows *Released with invoice…* and no Edit button.
11. **Suresh:** start at `31410`. Stop 1: clear Cash, **Cheque `2223`**, cheque no. `004517`, today's date, bank *Federal Bank*.
    * ✅ Submit stays disabled until the cheque photo is taken (or *No camera? Sample cheque*).
    * POD photo, receiver *Head chef* → ✅ **RCT-00001/26-27**.
    * Close the trip at `31432`. ✅ Cash to hand over ₹0.00; *Cheques to hand over · 1 · ₹2,223.00*.
12. **Anjali → Counter closing:** ✅ the handover card shows the cheque with its photo, number, bank and date. **Receive cash & cheques** with ₹0. ✅ Expected collected cash stays **₹0.00** (cheques are not cash; the float is not in it).
13. **Arun:** ✅ the collections register (Today) shows RCT-00001 under **Cheque** with `004517 · Federal Bank · <date>`; the activity log's **Security & loading** area shows the flag, the revoke and the sign-off.

## Part 12a: C2 — several roles, a collector, handovers, crew board, product codes (§15a)

Run this after **Reset demo** (a separate run: ORD-2026-0001, TRIP-2026-0045, CR-03009, RCT-00001 again).

1. **Persona bar:** Godown → person **Biju Thomas**. ✅ *Acting as Godown | Security*. Click **Security** ✅ *Security · Biju Thomas*; back to **Godown**.
2. **Anjali → New order:** THE JADE WOK, Cash (COD); in the product cell type `ffs`. ✅ FORTUNE FRYOLA SUN (chip `FFS`) is first. Qty 10 → ✅ **₹1,890** → `F4` → ORD-2026-0001.
   * **Product codes** page: ✅ every product has a code; `MFF` on another product → ✅ *Already used*; **Suggest** fills a free code.
3. **Manoj:** open ORD-2026-0001 → **Claim pick** → **Hand over** → ✅ only Biju is offered → reason → send. ✅ *Handover to Biju Thomas pending*.
4. **Biju (Godown):** ✅ *Handed over to you · 1* → **Accept** → ✅ queue shows **You** → confirm the pick.
5. **Anjali → Dispatch:** KL-01-BW-8821, Rajesh, **Driver's cash goes to: Vinod S** → assign. ✅ TRIP-2026-0045.
6. **Vinod:** tick → sign off. **Anjali:** release ✅ **CR-03009**.
7. **Rajesh:** start `62890`, Cash 1,000 + UPI 890 → ✅ **RCT-00001**, close at `62912`. ✅ *Hand over cash to Vinod S (collector) · ₹1,000.00*.
8. **Vinod:** ✅ *Cash to receive from drivers* → `950` needs a note → `1000` → **Receive cash**. ✅ *Cash you hold for billing · ₹1,000.00*.
   * ✅ **MD dashboard:** cash with drivers ₹0, *+ ₹1,000.00 with collectors*; Fleet lists *Vinod S · collector*.
9. **Anjali:** save a draft for ABC Food Services (FRUIT-88 ×12) → ORD-2026-0002 → **Hand over** to Divya R.
   * **Arun → Staff & roles:** ✅ Biju has Godown + Security; MD role is locked; unticking someone's only role is impossible. **Force handover** → ✅ *Forced by supervisor*; ORD-2026-0002 reads *responsible now Divya R*.
10. **Anjali → Counter closing:** open the counter (usual make-up) → **Receive from Vinod** ₹1,000 → ✅ Expected collected **₹1,000** → float set aside ₹4,000, collected ₹500 × 2 → ✅ **Balanced**, handed to MD **₹1,000**.
11. **Rajesh → Crew (375 px):** ✅ Delivered: TRIP-2026-0045 (1/1) and CR-03009 THE JADE WOK with phone 9744556677. ✅ **Items · 1** opens `FFS` FORTUNE FRYOLA SUN 1 LTR · Main (Chackai) · 10 Nos; the trip's **Load list** shows the same 10 Nos. No ₹ amounts; no sideways scroll. ✅ Godown and Security have a **Crew** tab too; billing has **Crew board** in the sidebar.
12. **Arun → Activity log → Staff & handovers:** ✅ 4 entries (requested / accepted / requested / forced), each with *as Godown*, *as Billing* or *as Supervisor*.

## Part 12b: E — purchase order to payment, and a blind stock count (§15b)

Run this after **Reset demo** (a separate run: PO-00001, GRN-00001/2, PB-00001, PAY-00001, SC-00001). Approve / reject / accept notes come up in the app's note dialog.

1. **Persona bar:** ✅ a 🧾 **Purchase** desk (Divya R). Billing → person **Divya R** → ✅ *Acting as Billing | Purchase*. Act as **Purchase**: ✅ the sidebar shows only the **Purchase** group (Purchase orders, Receiving, Supplier bills, Supplier payments, Suppliers, Reports).
   * **Suppliers:** ✅ 5 DEMO suppliers; SUP-004 Coimbatore has the **IGST** badge. **Add supplier** with GSTIN `32AAKFK7701Q1ZZ` → ✅ *check digit does not match*. (Close without saving.)
   * ✅ **MD dashboard → Purchase & payables:** payables **₹2,56,063**, overdue **₹70,464**.
2. **New purchase order:** SUP-001 Kerala Cold Chain Poultry, Chackai; Breast × 60 (✅ rate ₹512 fills in), Nuggets × 80 (✅ ₹252). ✅ Total **₹53,424** with the *above the ₹50,000 approval limit* banner → **Save draft** → ✅ **PO-00001/26-27**; only **Send for approval** is offered → send.
3. **Arun → Purchase approvals** (✅ sidebar badge 1, persona badge too) → **Approve**. **Divya:** ✅ *Approved by Arun Varma* → **Mark as sent** ✅ **Sent**. **PO PDF** ✅ downloads.
4. **Divya → Record goods arrived:** DN-4471, Manoj, Breast 40, Nuggets 80 → ✅ **GRN-00001**, *Awaiting inspection*; ✅ stock unchanged (Manoj's alerts still show Breast at 17).
5. **Manoj (375 px) → Receive** (✅ badge 1; the bottom bar scrolls sideways: Pick queue, Receive, Counts, Alerts, Transfers, Damage, Stock, Crew):
   * Breast: received 40, batch `KCC-B-2611`, expiry 31-10-2027, Good, accepted 40.
   * Nuggets: received 80, batch `KCC-N-2611`, same expiry, accepted 74 → ✅ *Not accepted: 6 Pack — why?* → **Damaged**, *Packs torn*.
   * ✅ Without a reason, or with a blank batch, *Complete inspection* stays disabled. **Complete inspection.**
   * ✅ Alerts: Breast gone from the low-stock list (available 57). ✅ PO-00001 **Partly received**: pending Breast 20, Nuggets 6; Nuggets *not accepted 6*.
6. **Divya → Record goods arrived** (✅ 20 and 6 pre-filled) → DN-4502 → ✅ GRN-00002. **Manoj:** tap the **KCC-B-2611** / **KCC-N-2611** chips → complete. ✅ PO **Received**; stock Breast 77, Nuggets 120.
7. **Divya → Supplier bills → Enter supplier bill:** SUP-001, `KCC/26-27/0918`, tick both GRNs, breast rate **515**. ✅ *Rate … expected ₹512.00, billed ₹515.00 (+₹189.00)*; total **₹53,613**. **Enter bill** ✅ **PB-00001 · Awaiting supervisor**.
   * **Pay** dialog: ✅ PB-00001 is listed as waiting for the supervisor and cannot be ticked.
8. **Arun → Purchase approvals → Accept difference** ✅ *Difference accepted*.
9. **Divya → Suppliers → Kerala Cold Chain Poultry → Pay:** Bills I tick → PB-00001, ₹30,000, Cheque `004512` → ✅ **PAY-00001**, **Voucher PDF**.
   * ✅ Payable **₹78,841**, overdue **₹28,600**; ledger closes at **₹78,841** = open bills.
   * ✅ **Reports → Payables ageing:** payables **₹2,79,676**, overdue **₹70,464** = MD dashboard. **PO ledger** (Month to date): PO-00001 lines ordered 60 / 80, not accepted 0 / 6, accepted 60 / 80, pending 0. **Purchase register:** PB-00001 taxable ₹51,060, input CGST / SGST ₹1,276.50 each. **Supplier payments register:** PAY-00001 cheque ₹30,000. Each **Download CSV** opens in Excel.
10. **Arun → Stock-take:** schedule *Oils weekly* (Chackai, group Oils, weekly, today, Manoj) ✅ *Due*.
11. **Manoj → Counts** (✅ badge 1) → **Start blind count** → ✅ SC-00001, FT-901, **no system quantity** → `117` → **Submit count**.
12. **Arun → Stock-take:** ✅ FT-901 system 120, counted 117, **−3 Nos, −₹453.00** → **Approve adjustment** ✅ FT-901 physical 117 (Stock ledger). ✅ **Reports → Stock variance register** lists the line, *Adjusted*.
13. **Arun → Activity log:** ✅ **Purchase** and **Stock-take** areas with every step above, *as Purchase / as Godown / as Supervisor*, with supplier and document chips that open the PO, receiving note, bill, voucher or stock-take.
14. *(Optional)* **Counter cash to a supplier:** Anjali opens the counter; Divya pays Southern Edible Oils ₹300 **Cash from counter** → ✅ Counter closing lists *Supplier payment PAY-00002/26-27 · Southern Edible Oils Agency (DEMO)* and expected cash falls by ₹300.
15. **Arun → Rules & settings:** ✅ *Purchase order approval limit* ₹50,000. **Document numbering:** ✅ PO, GRN, PB and PAY rows; setting PO back to 1 is refused.

16. **Note dialog:** ✅ every approve / reject / accept / cancel / recheck note (also billing's cancel and revoke, the godown's and security's recheck) opens an in-app dialog, a bottom sheet on the phone; a required note can't be confirmed blank; **Esc** closes only the dialog, not the window under it.
17. **Reorder** (fresh **Reset demo**): **Divya → Purchase orders** ✅ *Low stock to reorder · 2*: Chicken Breast *covered by open POs* (30 on order); PAGRO GREEN PEAS suggested **12.000 Kg at ₹84.00** → **Raise PO** ✅ new PO with that line. ✅ **Arun** has **Raise PO** on the MD dashboard low-stock card and Stock ledger → Low stock; **Mohan** doesn't.
18. **Manoj → Receive:** ✅ *Expected deliveries · 1*: PO-H0005, late, Chicken Breast 30 Pack. **Biju:** ✅ a note assigned to Manoj is greyed, *0 for you*, no Receive badge.
19. **Arun → Stock ledger → FORTUNE FRYOLA SUN → Movement history:** ✅ receipts, sales, damage and the SC-00001 −3 adjustment, each with document and person; *Physical stock now* = the batches' total; no negative balance anywhere.

## Part 12c: D — trip overrides on the road, yards, offline mode (§15c)

Run this after **Reset demo** (a separate run: ORD-2026-0001…0004, TRIP-2026-0045…0047, CR-03009, CW-05696…05697, CLU-00001, RCT-00001). Keep a desktop window and a 375 px phone window; *Simulate offline* is per window.

1. **Anjali:** four COD orders of FORTUNE FRYOLA SUN from Chackai: Jade Wok × 2 (₹378), Hotel Sea Pearl × 3 (₹567), Lulu × 1 (₹189), Seabreeze × 2 (₹378); **Manoj** picks them. **Dispatch:** ✅ vehicles show their yard (*KL-01-BR-7567 … · Yard 2*). 0001 + 0002 → KL-01-BR-7567 / Suresh = **TRIP-0045**; 0003 → KL-01-BW-8821 / Rajesh = **TRIP-0046**. **Vinod** signs both off; **Anjali** releases: ✅ CR-03009, CW-05696, **CLU-00001** (Lulu, A2).
2. **Suresh (phone):** ✅ *Taken from (yard)* is required; choose **Yard 3** → ✅ the *recorded at Yard 2* warning; start at 48250 → ✅ *from Yard 3*. **Rajesh** starts from **Yard 3** at 62890.
3. **Arun → Dispatch → On the road** (✅ Anjali sees it read-only):
   * **Add stop** to TRIP-0045: ORD-0004 with a reason → ✅ stop 3, **CW-05697** (A2; was CW-05698), e-Invoice and e-Way Bill with Part B KL01BR7567; on Suresh's run sheet. A blank reason can't be confirmed.
   * **Move** Hotel Sea Pearl → TRIP-0046 → ✅ stop 2 there, Part B **KL01BW8821**, same EWB number.
   * **Return to depot** The Jade Wok → ✅ *still invoiced as CR-03009*; back at the bay with the *Returned to depot* badge; ✅ not editable.
   * ✅ Suresh's run sheet: *Changed by the supervisor* (moved / taken off).
   * ✅ **Activity log** (Dispatch, `override`): stop added, loaded outside the gate check, stop moved (TRIP-0045 → TRIP-0046), stop returned to depot (*Out for Delivery → Returned to depot*), all *as Supervisor*.
4. **Arun → Fleet board:** ✅ Yard 1 Bolero *Free*; On the road: 7567 **Mismatch** (*taken from Yard 3 · last parked Yard 2*) and 8821; *1 location mismatch(es)*. 7567's **Location history** ✅ first row highlighted *Recorded at Yard 2, taken from Yard 3*; older rows chain yard to yard. **Rename** Yard 1 → *Chackai front yard* ✅ everywhere. ✅ Yard 2's bin is disabled; Yard 4's works. ✅ **Correct yard** needs a reason and shows as a *Correction* row.
   * **Mohan → MD dashboard:** ✅ **Fleet & yards** card; Exceptions **Trip overrides 3** (1 added · 1 returned · 1 moved), **Location mismatches 1**.
5. **Suresh (phone) → Online pill → Simulate offline:** ✅ amber pill and banner. Deliver Seabreeze (₹378 cash, sample receipt) → ✅ **Will sync**, pill **Offline 1**. Close trip at **48281**, parked at **Yard 2** → ✅ **Offline 2**; *Trip close saved on this phone*. ✅ Desktop: TRIP-0045 still on the road.
   * Simulate offline **off** → ✅ *2 change(s) from this phone synced*; TRIP-0045 closed, 31 km; **RCT-00001**; fleet board: 7567 at **Yard 2**, *Free*.
6. **Rajesh (phone) → Simulate offline** → deliver Lulu (₹189) → ✅ *Will sync*. **Arun (desktop) → Return to depot** on Lulu ✅ works. **Rajesh → online:** ✅ red banner and pill, **Couldn't sync** *…no longer on your trip: the supervisor returned it to the depot*, **Retry** (✅ same error), **Discard** (✅ empty). Rajesh delivers Hotel Sea Pearl (₹567) and closes at 62910, parked at Yard 3.
7. **Anjali:** The Jade Wok + Lulu (*Returned to depot*) → KL-01-CD-4512 (*Chackai front yard*) / Suresh = **TRIP-0047**; ✅ *2 returned order(s) keep their invoice*. **Vinod** checks both; **Release** ✅ *0 invoice(s)… 2 returned order(s) keep their invoice, e-Way Bill Part B updated*; same EWB numbers, Part B **KL01CD4512**; ✅ sales register has CR-03009 and CLU-00001 once each.
8. **Desktop offline** (dev tools → Network → Offline): ✅ banner *Saving is paused…*; save buttons disabled with the tooltip; print and downloads work.
9. **Production build** (`npm run build && npm run preview`, or Vercel): ✅ **Install** offered; offline reload opens the app; after a new build, ✅ *New version available · Reload*.

## Part 12d: F — scan & identify, customer e-mail (§15d)

Run this after **Reset demo** (a separate run: SCN-00001…00004, NPR-0001 → CTL1003, ORD-2026-0001…0002, PB-00001, RCT-00001, NTC-0001). Reading is simulated; everything after it is real.

1. **Anjali → E-mail outbox:** ✅ 12 e-mails from the start-up run (5 overdue reminders, 7 statements), banner *delivery is not configured*; ✅ 8 **Not sent: delivery not configured**, 4 **Skipped** (no address).
2. **Anjali → Scan order → Handwritten order:** ✅ *Reading…* → **SCN-00001**, *Needs review*; Hotel Sea Pearl 97%; lines 1–4 matched (MFF 25 Kg @ ₹141, FFS 24 @ ₹180, CVM 6 Kg, MMC 12 *No unit written*); line 5 best guess Chicken Breast **51%**, *writing unclear*; line 6 *Not on the item master*; the confirm button is disabled with a *Before you confirm* list.
3. Line 5 **Confirm**; line 6 **New product** → ✅ pre-filled Amul Butter 500g, Nos, Dairy, GST 12%, HSN 0405, code ABU → **NPR-0001**. ✅ A wrong HSN (`04A5`), GST 7% or a taken code (`MFF`) is refused.
4. **Divya → Purchase → New products:** **Approve…** 240 / 285 → ✅ **CTL1003** created. (✅ Approving your own request is refused.)
5. **Anjali → SCN-00001:** line 5 Confirm again; ✅ line 6 is Amul Butter (new product). **F4** → ✅ draft **ORD-2026-0001** ₹18,801.00 open in order entry; **F4** → ✅ stock guard on Amul Butter; remove it → ✅ submitted, **₹15,609.00**.
6. **WhatsApp order:** ✅ **SCN-00002** *Read*; SEABREEZE by phone (98%); *Written ₹135.00; Cash & Carry price is ₹141.00*; *2 dozen = 24 Nos*. **F4**, then **F4** in order entry → ✅ **ORD-2026-0002** ₹7,807.00 with a credit warning.
7. **Divya → Scan bill → tax invoice:** ✅ Kerala Cold Chain 100% by GSTIN; **GRN-H0006** by the invoice number; line 2 *Billed ₹525.00; PO rate ₹512.00*; line 3 not on the item master. Leave line 3 off (reason) → ✅ 3-way check **+₹54.60** rate and **+₹2,499.00** printed total, total **₹7,879.00** → **F4** → ✅ **PB-00001** *Awaiting supervisor*; **Arun** accepts it in Purchase approvals.
8. Scan the invoice again → ✅ *already entered as PB-00001/26-27*, confirm disabled → **Discard** with a reason ✅.
9. **Anjali:** Hotel Sea Pearl payment ₹10,000 cheque 123456 → ✅ *Payment received: receipt RCT-00001/26-27* → *Not sent*; the preview shows from / reply-to / to / body with footer / history. **Customers without e-mail (3)** → add The Jade Wok's → ✅ 2 left.
10. **Arun:** Jade Wok statement → **Queue again** ✅. **Customer e-mail → Templates:** `{receiptNo}` / `{custmer}` in the invoice subject → ✅ refused, Save disabled; preview with real data. **Notices** → HoReCa → ✅ *NTC-0001: 4 queued, 1 skipped*.
11. **Mohan → `/billing/email`:** ✅ read-only. **Activity log:** ✅ *Scanned documents* and *Customer e-mail* areas with the steps above.
12. **375 px:** ✅ the scan desks fit with **Take a photo**; the review stacks the original above the lines.

## Part 12e: A1 — two companies, sister-company goods, opening balances, real data (§15e)

A separate run: **Reset demo** in CTL and in FS first (header → company → reset each).

1. **Sign out** → ✅ two tiles: CTL *Main · World Market*, `CW · CR · CLU`; FS *Main*, `FW · FR · FLU` (and **Real data (local)** only on a PC with the dataset). **CTL → Demo data.**
2. **Arun → Document numbering (CTL):** ✅ CW-05696, CR-03009, CLU-00001, **CTL/CN** next 1 (*not zero-filled*). **Godowns:** ✅ Main (Chackai) + World Market, *Company: CTL*, Deactivate / Move disabled while stocked.
3. Header → **FS**: ✅ order entry's source godown is only **Pettah**; numbering **FW-01201, FR-00801, FLU-00001, FS/CN**; one godown, *no transfers*; Manoj's phone has **no Transfers tab**.
4. **FS sale + release:** counter sale to CASH SALES (1 sauce, ₹32) → ✅ **FR-00801**, **RCT-00001**; delivery to Pettah Bake House (6 cream, credit) → load check → release → ✅ **FW-01201** with IRN and e-Way Bill, **TRIP-2026-0001**.
5. **CTL sale to the sister:** CTL → New order → **FOOD SOLUTIONS (sister company)**, counter pickup, cash, 10 sauces → **Instant counter sale**, ₹323 → ✅ **CW-05696** with IRN.
6. **FS → Divya → Incoming (sister)** (badge 1): ✅ CW-05696, ₹323.00, line matched to FS's sauce. **Receive** into Main (Pettah), inspected by Manoj → ✅ **PO-00001 / GRN-00001**, *Awaiting inspection*. **Manoj** inspects (10 accepted, batch CTL-2611) → ✅ FS stock +10. **Enter bill from this invoice** → ✅ **PB-00001 — matches**, card **Billed**. ✅ CTL's book unchanged.
7. **CTL → Manoj → Transfers:** Main (Chackai) → World Market, FT-901 × 10 → ✅ **DC-00001/26-27** + e-Way Bill; receive it at World Market.
8. **FS → Arun → Opening balances:** ✅ customer outstandings 4 entries ₹1,06,820.00. Upload `FSC-101,FW-01001/26-27,2026-10-01,,5000` + `Nobody Ltd,…` → ✅ **1 refused** (*Unknown customer*), Post disabled. Upload `FSC-101,…,5000` + `FSC-102,FW-01002/26-27,2026-10-20,,1250.50` → ✅ 2 ready, ₹6,250.50, *Replaces 4 earlier entries* → Post → type **REPLACE** → ✅ imported; Hotel Kovalam Sands owes ₹5,000.00. *(Optional: opening stock, cash/bank, Mark go-live → further uploads refused.)*
9. **FS, Manoj 375 px:** Simulate offline → log 2 Fortune oil damaged → ✅ *Will sync*, item tagged **FS**. Header → **CTL**, back online → ✅ *1 more change(s) belong to the other company's book*, nothing in CTL. Header → **FS** → ✅ synced.
10. **Reset demo · FS** → ✅ FS cleared; **CTL** still has CW-05696, CR-03009 (if Part 2 was run) and DC-00001.
11. *(Local PC with the dataset only)* **CTL → Real data (local):** ✅ red **REAL DATA · LOCAL ONLY** badge; numbering **CW-10171, CR-00889, CLU-00577, CTL/CN-281**; stock ledger *Estimated opening stock (interim)*; WM- items flagged (A2: merged into their products, Part 12f). **FS real:** ✅ **FW-06110, FR-03230, FLU-00020**; `Nos` to 2 decimals. A CTL real sale to FOOD SOLUTIONS → ✅ FS real Incoming; unmatched lines ask *Choose our product…*. **Rebuild · CTL** rebuilds from the dataset.
12. **375 px:** ✅ sign-in tiles, Godowns, Opening balances and Incoming fit without sideways scrolling; the company switcher and the REAL DATA badge stay in the header.

## Part 12f: A2 — World Market items, collection owners, channels, item master (§15f)

A separate run: **Reset demo** in CTL first.

1. **Arun → Rules & settings → World Market items:** ✅ Exact twins **2**, Normalised (check) **1**, Linked by hand **0**, World Market only **1**, No WM- item yet **5**; FRUITOMAN first with *Check* and both Tally names. **Confirm** → ✅ the flag goes. **Unlink** MCCAIN with a reason → ✅ refused (*World Market stock is already used by … order(s)*, from the demo history). **Mohan:** ✅ read-only.
2. **Manoj → Transfers:** World Market → Main, `GPW-301` (GREEN PEAS FROZEN/PAGRO/1KG) × 2 → ✅ refused (*exists in Tally only as World Market stock*).
3. **Arun → Link to a product** on the green peas: MILKY MIST → ✅ *Units differ*; PAGRO GREEN PEAS → ✅ linked; tiles Linked by hand **1**, World Market only **0**; the stock ledger shows PAGRO with World Market `GPW-301` 24 kg and *Tally: Main … · World Market WM-GREEN PEAS FROZEN/PAGRO/1KG*.
4. **Anjali → New order → Lulu:** ✅ *Owner: Vishnu*, channel **Lulu · CLU**. Counter sale `ffs` × 1, cash ₹189 → ✅ **CLU-00001/26-27** with IRN; Document numbering CLU next **00002**, CW still **05696**.
5. **New order → Hotel Sea Pearl → Retail · CR:** ✅ reason box, price level Cash & Carry, buttons disabled until a reason. Reason `Walked in and paid at the counter` → counter sale → ✅ **RETAIL INVOICE CR-03009/26-27**; order detail *Channel Retail · not the customer's (Institutional)*; activity log *Order billed on another channel*.
6. **ABC Food Services ledger → Channel → Change** to Retail with a reason → ✅ `CR-`, *set by staff*, audited; change it back.
7. **Arun → Collection owners:** ✅ 4 owners, Divya linked to Divya R, *Unassigned: 2*. **Customers & dues:** ✅ totals Divya 2 · ₹2,35,400 (overdue ₹1,15,400), Lekha 2 · ₹7,78,223 (₹3,10,849), Vishnu · Sales 1 · ₹14,20,000 (₹2,90,000), Unassigned 2 · ₹50,835; **CSV** ✅. Unassigned → **Select all** → Lekha, reason → ✅ *2 customer(s) now with Lekha*; THE JADE WOK's ledger ✅ *Tally group: Sundry Debtors → LEKHA at the next Tally sync (A5)*; two *Collection owner changed* entries.
8. **Divya (acting as Billing) → Customers & dues → My customers:** ✅ Hotel Sea Pearl and Saatvik only.
9. **Reports → Receivables ageing**, owner Lekha → ✅ 4 customers, ₹8,29,058.00, overdue ₹3,10,849.00, totals by owner; CSV ends with `TOTALS BY COLLECTION OWNER`. **Collections register** ✅ owner filter. **Mohan → MD dashboard** ✅ *Receivables by collection owner*: Divya ₹2,35,400, Lekha ₹8,29,058, Vishnu ₹14,20,000.
10. **Brands / categories / dormant:** New order ✅ brand PAGRO → only PAGRO GREEN PEAS; category SAUCES → FRUITOMAN, CUISINARY. **Arun → Stock ledger → Chicken Nuggets → Mark dormant** → ✅ *Dormant*; Anjali's search hides it until **Show dormant (1)**; **Mark active** ✅. Both audited.
11. **375 px:** ✅ Manoj's Stock (filters stacked), Customers & dues, the customer ledger, World Market items and Collection owners fit without sideways scrolling.
12. *(Local PC with the dataset only; rebuild it first — a pre-A2 dataset is refused)* **CTL real:** ✅ World Market items 129 / 6 to check / 72 WM-only (4 with *unit differs*); 5 owners, Unassigned 538; New order **Show dormant (2,427)**; CLU next **CLU-00577**. **FS real:** ✅ no World Market godown; 7 owners.

## Part 12g: A3 — price lists, rate reasons, the price hold, margin, discount, freight (§15g)

A separate run: **Reset demo** in CTL first (it mints ORD-2026-0001…0004, CR-03009, RCT-00001, CW-05696, TRIP-2026-0045).

1. **Arun → Rules & settings → Price lists:** ✅ four tiles (Lulu (S) · Tally "S" included), each **11 priced · 0 blank**; FORTUNE `172 · 180 · 190 · 180`, Chicken Sausages `195 · 197 · 210 · 194`. Edit FORTUNE Cash & Carry `186` from **tomorrow** → ✅ *→ 186.00 from …*, in the History; **Cancel change** ✅; a past date is refused. **Export CSV** ✅; **Import CSV → Download sample CSV**, then choose that file ✅ 3 rows read, 0 refused (close without confirming); an import with an unknown SKU ✅ refused (Confirm disabled). **Customer prices → ABC Food Services:** ✅ mayo `122.00` vs list `126.68`. **Mohan:** ✅ read-only.
2. **Anjali → New order → ABC Food Services**, `cvm` × 2: ✅ rate **122.00**, *Customer ₹122.00*. Type `126.68` → ✅ *+3.84% vs customer ₹122.00*, reason picker, Submit disabled until a reason. **Clear**.
3. **Hotel Sea Pearl**, `csg` × 3 at `188`: ✅ *-4.57% vs list ₹197.00*, **below cost (needs supervisor approval)**, no cost shown; reason *Matching a competitor* → **Submit** → ✅ **Order held for price approval**, ORD-2026-0001, ₹632.00; *Price approvals 1*.
4. **Arun → Price approvals:** ✅ price ₹197.00, rate ₹188.00, **cost ₹190.00**, **margin −1.06% below cost**, billing's reason. Approve with a note → ✅ **Pending Inventory**. Order detail ✅ *Prices approved* + note; activity log ✅ *Rate other than the price*, *Held for price approval*, *Prices approved* (Prices & discounts area).
5. **Hotel Sea Pearl**, `ffs` × 4 at `170`, reason *Short expiry / clearance* → ✅ ORD-2026-0002 held (*5.56% below … (more than 5%)*). **Arun → Reject to draft** → ✅ Draft, stock released.
6. **Hotel Sea Pearl**, level **INSTITUTIONAL**, `csg` × 2 at `195` → ✅ *below minimum margin* (warning only) → **Submit** → ✅ ORD-2026-0003 **Pending Inventory**.
7. **CASH SALES (Counter)**, Counter pickup, `ffs` × 10, discount `30` *Prompt payment*: ✅ *up to ₹37.80 here*; taxable ₹1,800.00, CGST/SGST ₹45.00, **Less discount (Trade Discount) −₹30.00**, **₹1,860.00** → instant counter sale → ✅ **CR-03009/26-27** with *Less discount (after tax)*, **RCT-00001**. Discount `40` on the same basket → ✅ *2.12% … needs supervisor approval*, instant sale disabled.
8. **Manoj** picks ORD-2026-0001; **Anjali** assigns it with freight `100`; **Vinod** signs off; **Release** → ✅ **CW-05696/26-27**, TRIP-2026-0045: ₹564.00 + ₹33.84 + ₹33.84 + freight ₹100.00 + round-off ₹0.32 = **₹732.00**. **e-Invoice JSON** ✅ `AssVal 564`, `Discount 0`, `OthChrg 100`, `RndOffAmt 0.32`, `TotInvVal 732`; e-Way Bill print ✅ *Other 100.32*, *Total 732.00*.
9. **Mohan → MD dashboard → Margin by item:** ✅ sausages first, *1 below cost*, −₹6.00 (−1.06%); discounts ₹30.00 on 1 invoice. **Reports → Margin**, Today: ✅ gross margin **₹284.00 · 12.01%**; by customer CASH SALES shows discounts ₹30.00; CSV ✅. **Divya** as Purchase ✅ sees it; as Billing ✅ no cost on New order. **Anjali → Reports** ✅ 3 reports, Sales register with *Discount (after tax)*.
10. **Arun → Rules & settings:** ✅ 5% · 3% · ₹500 · 2% · Trade Discount · CARRIAGE OUTWARDS. **FS demo:** ✅ DISCOUNT ALLOWED · PACKING AND FORWARDING.
11. **Divya → Purchase → Price lists:** ✅ Edit and Import CSV; customer prices read-only. **Arun → Customer prices → Hotel Sea Pearl**, FORTUNE `175` with a reason → ✅ saved, editable, removable, audited.
12. **375 px:** ✅ Price lists, Price approvals and New order (reason row, discount box) fit without sideways scrolling.
13. *(Local PC with the dataset only; rebuild it first — a pre-A3 dataset is refused)* **CTL real → Price lists:** ✅ **590 priced · 2,477 blank** per list; a sampled customer's prices ✅ *Most frequent sampled rate: n×, last …*; New order ✅ *Customer ₹… · n× to …*; a never-sampled item ✅ *No list price* + reason. **FS real:** ✅ **376 priced · 2,999 blank**.

## Part 12h: A4 — credit notes, returned goods, stock documents, office cash, petty cash (§15h)

A separate run: **Reset demo** in CTL first (it mints CW-05696, CR-03009, RCT-00001, CTL/CN-1…4, PCV-00001/2, CMD-00001, CTR-00001…3, WO-00001, REL-00001, ADJ-00001). Manoj at 375 px.

1. **Anjali → Office cash:** ✅ **₹10,000.00**. Petty *Tea and snacks* `350` → ✅ PCV-00001 paid, ₹9,650. *Loading and unloading* `2500` → ✅ PCV-00002 waiting, ₹9,650. **Arun → Cash & stock approvals** approves → ✅ ₹7,150.
2. **Cash to the MD** `5000` → ✅ CMD-00001, ₹2,150; `3000` → ✅ disabled, *holds ₹2,150.00*. Contra: withdrawn Anantha `8000` ✅ ₹10,150; deposited Malabar `3000` ✅ ₹7,150; bank to bank `1000` ✅ ₹7,150.
3. **Hotel Sea Pearl**, Counter pickup, `mmc` × 10 at ₹259.20 → **Instant counter sale**: **+ On account**, type `2722`, remove the Cash row → ✅ **CW-05696**, ₹2,722; MM-551 80 → 70. **Credit note** on it, `2`, *Goods returned* → ✅ ₹518.40 + ₹25.92, **₹544**, **CTL/CN-1**, IRN, *Goods: with the godown*; outstanding down ₹544; stock still 70. **Download PDF** ✅ CREDIT NOTE.
4. **Manoj → Returns** (badge) → `1` good, `1` damaged → ✅ MM-551 **72**, quarantined **1**; no sideways scroll, 48 px targets.
5. **On account** ₹6,000 → ✅ ₹6,300, waits, no number. **Arun rejects** ✅ no number. **On account** ₹1,000 → ✅ **CTL/CN-2**, ₹1,050 on account; ledger *Credit on account*; **Set against bills** ✅ ₹0 left, outstanding unchanged. **Price correction** ₹100 on CW-05696 → ✅ **CTL/CN-3**, ₹105, no godown step.
6. **Counter sale** CASH SALES, cream × 2, cash ₹544 → ✅ CR-03009. Credit note `1`, tick cash refund → ✅ waits. **Arun approves** → ✅ **CTL/CN-4**, office cash **₹6,878**. **Manoj** signs it off `1` good ✅ 71.
7. **Manoj → Write-offs:** write off `1` → ✅ WO-00001, no value. **Arun:** ✅ ₹214.00 at cost → approve → ✅ 70 / 0. Damage `3`, release `2` → ✅ REL-00001 → approve → ✅ 70 / 1. Adjust take off `2` → ✅ ADJ-00001 → approve → ✅ 68.
8. **Anjali → Counter closing:** ✅ expected **₹544**. Open, close with ₹544 → ✅ *moved to office cash*, **₹7,422**.
9. **Mohan → MD dashboard, Today:** ✅ net **₹1,295**, gross ₹3,266, returns ₹1,971; cash position; the three stock documents, no buttons.
10. **Reports, Today:** ✅ sales total ₹1,295 with negative rows; credit notes ₹1,971; office cash in ₹8,544, out ₹11,122; petty by head; stock documents 3 lines; each with CSV. **Anjali:** ✅ no stock documents or damage register.
11. **Activity log, Today:** ✅ *Credit notes & returns* 11, *Stock adjustments & write-offs* 6, *Office cash* 7. **Document numbering:** ✅ CTL/CN next 5.
12. **FS demo:** ✅ ₹10,000; its own banks; FS/CN-1. *(Local PC, dataset rebuilt)* **CTL real:** ✅ next CTL/CN-281, office cash ₹0, 13 banks, 112 heads.

## Part 12i: A5 — the Tally sync, simulated (§15i)

**Reset demo** in CTL. Anjali and Arun at desktop width.

1. **Arun → Rules & settings → Tally sync.** ✅ *Simulated: nothing is sent to Tally*. ✅ *Not yet in Tally* 0. **Pause.**
2. **Anjali:** instant counter sale, Hotel Sea Pearl, `mmc` × 10 at ₹259.20, on account. ✅ **CW-05696/26-27**. ✅ Orders shows the chip **Queued**.
3. **Arun:** ✅ *Not yet in Tally* 1. **Send next.** ✅ 0, and the chip reads **In Tally**.
4. Search `CW-05696`, open it. ✅ Debit ₹2,722.00; GST SALES ₹2,592.00; CGST ₹64.80; SGST ₹64.80; ROUNDED OFF ₹0.40. **Download XML** ✅ a `.xml`.
5. **Anjali:** petty voucher `350`. ✅ PCV-00001. **Arun: Tally closed**, **Send next** × 5. ✅ Needs a person, *Failed*. ✅ Chip **Failed: see supervisor**.
6. **Anjali:** Cash to the MD `500`. ✅ CMD-00001, **Queued**. **Arun: Open Tally again**, **Send next** × 2. ✅ Both **In Tally**, in order.
7. **Anjali:** sale `mmc` × 1, on account. ✅ CW-05697. **Arun: Unknown ledger**, **Send next.** ✅ Needs a person. **Fix mapping and retry**: `Hotel Sea Pearl (RENAMED)`; **Send next.** ✅ **In Tally**.
8. **Anjali:** petty voucher `100`. ✅ PCV-00002. **Arun: Lose the next reply**, **Send next** × 2. ✅ **In Tally**; *Held by Tally* went up by 1 only; history says *not posted again*.
9. **Edit it directly in Tally** (latest). ✅ Differences: App ₹100.00, Tally ₹50.00. **Re-send the app's version**, **Send next.** ✅ **In Tally**.
10. Choose CW-05696 → **Edit it directly in Tally.** ✅ App ₹2,722.00, Tally ₹2,712.00. **Accept Tally's**, `Rate agreed by phone`. ✅ It says to raise a credit note for ₹10.00; the invoice stays ₹2,722.
11. **A sale → Enter it directly in Tally.** ✅ CW-05698 under Differences. **Bring into the app.** ✅ In Orders, chip **In Tally**; never queued back. The next invoice is CW-05699.
12. **A sale for more stock than is available → enter**, **Bring into the app.** ✅ Refused with the reason; no order. **Resolve with a note.**
13. **Send next** until empty; **Run nightly check.** ✅ *Clean*, naming the accepted and left-out items; Hotel Sea Pearl ₹10.00 lower in Tally. A job closed with **Resolve with a note** is named under *In the app, never sent to Tally*.
14. **Mohan:** ✅ the dashboard's count; Tally sync read-only. **Anjali / Manoj:** ✅ no Tally sync; chips only, no value.
15. **Arun at 375 px:** ✅ the console fits with no sideways scroll.
16. **FS:** ✅ its own queue; `Sales ( I ) Instituitions`.

## Part 13: Access control and optional checks

* **Anjali:**
  * ✅ **Reports** lists only Sales register, HSN summary and Collections.
  * ✅ `/admin/activity` says *"This screen belongs to the supervisor"*.
  * ✅ `/purchase/orders` says *"This screen belongs to the purchase desk"* (Anjali does not hold Purchase).
* **Mohan (MD):** ✅ sees the Purchase pages but no buttons to raise, approve or pay.
* **Old trips:** Dispatch → Trips → **Documents** on any demo-history trip. ✅ e-Invoices and e-Way Bills download there too.
* *(Optional)* **Arun:**
  * Set Near-expiry days to `180`. ✅ The mayo batches CS-441 / CS-442 join Manoj's alerts. Set it back to `30`.
  * Set the e-Way Bill threshold to `50000`. ✅ A small dispatched order now gets no e-Way Bill. Set it back to `0`.

---

## Sign-off

| Area | Pass |
| :--- | :---: |
| Stock guard, split across godowns, stock lock | [ ] |
| Two-stage credit: warn / block, override, reject → COD | [ ] |
| Discrepancy loop and quarantine without double counting | [ ] |
| Assign → security load check → one-click release: CW/CR invoices, IRN (B2B), e-Way Bill per stop with Part B; driver starts only after release | [ ] |
| Recheck (security flag / request) → godown → back to the truck or staging | [ ] |
| Edit until release: only changed lines re-picked, security re-check, credit re-check; revoke; locked after release | [ ] |
| Driver cheque with mandatory photo; cheques shown at handover, not counted as cash | [ ] |
| Merged PDF per kind: tax invoices (1–3 copies), e-Invoices, e-Way Bills, manifest, all | [ ] |
| Driver: odometer guards, mandatory POD, cash + UPI collection | [ ] |
| Counter sale: split payment, change, auto-receipt, no IRN for B2C | [ ] |
| IGST for the inter-state buyer | [ ] |
| Collections unblock credit; driver handover; counter closing with variance | [ ] |
| Dashboard, reports and activity log agree to the rupee | [ ] |
| Godown alerts → quarantine in two taps | [ ] |
| G2G transfer: DC challan + e-Way Bill, stock in transit → received | [ ] |
| Role restrictions (billing cannot open the activity log; sees 3 reports) | [ ] |
| C2: several roles per person, acting role in the activity log, Staff & roles | [ ] |
| C2: trip collector holds cash until billing confirms; cash held per person on the dashboard | [ ] |
| C2: ₹4,000 change float counted at opening and closing, kept out of expected cash | [ ] |
| C2: handover request → accept / decline; supervisor force; MD excluded; role required | [ ] |
| C2: crew board at 375 px with item lists and trip load lists, no money; 3-letter product codes in billing search | [ ] |
| E: PO above ₹50,000 → supervisor approval → sent; PO PDF | [ ] |
| E: arrival → godown inspection at 375 px; only accepted goods into stock; part-delivery pending; damaged line not accepted | [ ] |
| E: supplier bill 3-way check (rate difference) → supervisor acceptance; cheque part payment with voucher | [ ] |
| E: supplier ledger and payables ageing agree with the reports and the MD dashboard | [ ] |
| E: stock-take schedule → blind count (no system quantity) → variance → supervisor approval | [ ] |
| E: in-app note dialogs everywhere (no browser prompts) | [ ] |
| E: reorder from low stock → pre-filled PO; expected deliveries on the godown phone; own-only badges | [ ] |
| E: item movement history reconciles to physical stock | [ ] |
| D: supervisor-only overrides on the road with a reason: add (outside the gate check, documents on that vehicle), move, return to depot | [ ] |
| D: a returned order keeps its invoice, IRN and e-Way Bill; out again with only Part B updated; sales unchanged | [ ] |
| D: taken-from / parked-at yards on trips and transfers; mismatch flagged on the MD dashboard; fleet board and location history; yards managed by the supervisor only | [ ] |
| D: installable PWA opens offline; phone outbox "Will sync" → synced in order; "Couldn't sync" with Retry / Discard; desktop saving paused offline; new-version reload | [ ] |
| F: scan (upload, photo or sample) → review: customer / supplier and every line matched with confidence and reason; unclear lines and unknown products left to a person; units converted; nothing saved before confirming | [ ] |
| F: scanned order → draft at Cash & Carry → order entry's stock guard and credit check on submit | [ ] |
| F: scanned supplier bill → receiving note by invoice number → existing 3-way check (rate, printed total), supervisor acceptance, duplicate refused | [ ] |
| F: new product from an unmatched line, approved by someone else (purchase / supervisor), then resolves the line | [ ] |
| F: e-mail events and scheduled reminders / statements in the outbox, rendered from templates, "Not sent: delivery not configured", skips with reasons, no duplicates | [ ] |
| F: supervisor e-mail settings, templates (merge fields refused when unknown, live preview, reset), notices; customer e-mail addresses; MD read-only | [ ] |
| A1: sign-in company tiles and the header switcher; each company's data separate; people shared; Reset demo per company | [ ] |
| A1: numbering per company and financial year (CW / CR / CLU, FW / FR / FLU; credit-note series not zero-filled); the go-live numbering screen per company | [ ] |
| A1: godowns per company (CTL Main + World Market, FS Main); Company master → Godowns; World Market transfer in CTL; no transfers in FS | [ ] |
| A1: sister-company sale → "Incoming from" on the buyer's Purchase desk → GRN with inspection → supplier bill via the 3-way check; no automatic link between the books | [ ] |
| A1: opening balances import (stock, customer and supplier bills, cash/bank): a sample CSV per kind, every row validated, preview with totals, OPENING entries audited, re-import with confirmation, go-live lock | [ ] |
| A1: storage in IndexedDB per company (survives reload, syncs across tabs); offline outbox items tagged and replayed only in their company | [ ] |
| A1 (local only): real data from the Tally exports, REAL DATA badge, Tally's next numbers, interim rules labelled; the production build has none of it | [ ] |
| A2: WM- twins are one product with a Tally name per godown; World Market items review (confirm, unlink refused once used, link by hand refused for a different unit / GST / an already linked target); a World Market-only product never goes to Main | [ ] |
| A2: collection owners from the Tally sub-groups; staff link and My customers; totals by owner (Customers & dues with CSV, ageing and collections reports, MD dashboard); supervisor bulk / single assign with a reason, audited, Tally group pending for A5 | [ ] |
| A2: the channel picks the series (CW / CR / CLU, FW / FR / FLU; CLU-00001 issued); one order on another channel with a reason (audited); customer default channel changed with a reason; Scenario 17's Lulu invoice is CLU-00001 | [ ] |
| A2: brand / category filters in billing search, stock view and stock ledger; dormant items hidden until Show dormant, labelled, set by the supervisor (audited); real data rebuilt as dataset v2, still local only | [ ] |
| A3: price lists per level (Lulu added) with dated changes, history, CSV export, a sample CSV and a validated import (preview, confirm); supervisor or purchase edit, the MD views | [ ] |
| A3: customer prices override the level (supervisor only, audited); order entry shows customer / level / no price; real data from the most frequent sampled rate with count and date | [ ] |
| A3: another rate needs a reason (audited per line); a cut beyond 5% or a line below cost waits in Price approval — approve (then credit) or reject to Draft; an instant counter sale needing approval is refused | [ ] |
| A3: cost and margin only for the supervisor, the MD and purchase (not Divya acting as Billing); below minimum margin warns; margin by item / brand / customer on the MD dashboard and in Reports | [ ] |
| A3: one discount after tax (GST on the full value, Trade Discount line before the round-off), reason required, above ₹500 / 2% held; on the invoice PDF, sales register, e-Invoice (`Discount`) and e-Way Bill (other value) | [ ] |
| A3: freight on CARRIAGE OUTWARDS (FS: PACKING AND FORWARDING), untaxed; Tally rounding (175.80 @ 5% → CGST 4.40); real data rebuilt as dataset v3, still local only | [ ] |
| A4: credit notes (goods, price correction, on account) with a reason; ₹5,000 limit and supervisor approve / reject; number only when issued, IRN, PDF, no e-Way Bill; bill reduced or credit on account, set-off; cash refund only on a cash sale | [ ] |
| A4: returned goods on the godown phone: good, damaged, not received; stock moves only at the sign-off; WM- name at World Market; not received flagged | [ ] |
| A4: automatic adjustments for a picking shortage and an approved count; manual adjustments, write-offs at cost and releases approved by the supervisor; no cost for billing or the godown; all on the MD dashboard | [ ] |
| A4: counter closing into office cash; cash to the MD, Contra, petty cash limit and approval; never below zero; banks and expense heads per company; expected cash right, with supplier cash | [ ] |
| A4: credit notes register, office cash book, petty cash by head, stock adjustments & write-offs with CSV; sales, HSN, margin and the dashboard net of credit notes; go-live CN series editable; real data rebuilt as dataset v4, still local only | [ ] |
| A5: the console says Simulated: nothing is sent to Tally; supervisor runs it, MD read-only, others chip only with no value; a job in the same save; masters first, number order, Pause and Send next | [ ] |
| A5: Tally closed, company not open, backup window, lock the date, unknown ledger, duplicate number: each recovers in order; Retry, Fix mapping and retry, Resolve with a note, all audited | [ ] |
| A5: never posting twice: a lost reply is found by ERP reference; a brought-in entry never queues back; re-send of an edit leaves one voucher | [ ] |
| A5: edited in Tally shown side by side, re-send or accept with a note; the issued invoice unchanged; entered only in Tally brought in (nine voucher types) or resolved; unknown party, item or no stock refused with the reason, nothing created | [ ] |
| A5: nightly check: counts and totals per type and date, balances, quantities (WM- items), likely cause, saved runs; chips on documents; not-yet-in-Tally count; Download XML with the honest label; console fits 375 px | [ ] |

Automated: `cd client && npm test`, 427 tests (§16 of the demo script).
