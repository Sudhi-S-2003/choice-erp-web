# PRD_REQUIREMENTS.md — Functional Specification & Screen Logic

This document specifies the complete functional requirements, screen layouts, validation logic, and business rules for the Choice ERP MVP.

---

## 1. User Roles & Permission Boundaries

Every user in the system is assigned a primary operational role with strict UI access:

| Role Code | Role Name | Primary Device | Access Permissions |
| :--- | :--- | :--- | :--- |
| **`B`** | **Billing Clerk** | Desktop / Laptop | Create orders, manage customer balances, adjust discrepancies, dispatch assignment, counter finalize. |
| **`I`** | **Inventory Checker** | Mobile / Tablet | View picking queue, verify pick quantities, report line discrepancies, log ad-hoc damaged stock. |
| **`D`** | **Delivery Driver** | Smartphone (Android/iOS) | View assigned vehicle trip, log odometer readings, stop checklist, upload mandatory POD photo. |
| **`A`** | **Supervisor / Admin** | Desktop / Mobile | Credit limit override approvals, full audit logs, cancel orders, view all module screens. |

> **Traceability Mandate:** Every order record must permanently record `created_by_billing_id`, `verified_by_inventory_id`, and `delivered_by_driver_id` for complete chain-of-custody tracking.

---

## 2. Module 1: Billing Application (B)

### Screen B.1: High-Speed Order Intake & Line Items

#### Purpose
Enables billing clerks to capture incoming orders from WhatsApp, phone calls, or walk-ins in under 60 seconds with instant stock and credit verification.

#### UI Layout & Components
1. **Header Section:**
   * **Customer Search Input:** Type-ahead lookup with fuzzy search matching customer name, phone, or GSTIN.
   * **Financial Health Card (Auto-populated upon customer selection):**
     * *Current Balance:* Displays formatted ledger balance (e.g., `₹2,86,223.00 Dr`).
     * *Credit Limit:* Displays configured credit threshold (e.g., `₹3,00,000.00`).
     * *Available Credit:* Calculated as `Credit Limit - Current Balance` (e.g., `₹13,777.00`).
     * *Credit Period:* Payment terms in days (e.g., `15 Days`).
     * *Overdue Warning Badge:* Displays red warning if unpaid bills exceed credit days or if available credit is negative.
   * **Price Level Selector:** Dropdown defaulting to customer's assigned price list (`INSTITUTIONAL`, `Cash & Carry`, `Retail`, `MRP`).
   * **Source Godown Defaults:** Primary godown for stock pull (defaults to *Godown 1 - Chackai* or *Godown 2 - Pettah*).

2. **Line-Item Data Grid:**
   * Columns: `#`, `Product Name / SKU`, `Godown`, `Available Stock`, `Quantity`, `UOM`, `Price/Unit`, `GST %`, `Total (Incl. Tax)`, `Actions`.
   * **Dual-Godown Stock Indicator:** Hovering or focusing on the stock field displays stock split: `Chackai: 12 Packs | Pettah: 5 Packs`.
   * **Line Calculation Engine:**
     * `Line Taxable = Quantity * Price/Unit`
     * `CGST = Line Taxable * (GST% / 2)`
     * `SGST = Line Taxable * (GST% / 2)`
     * `Line Total = Line Taxable + CGST + SGST`

3. **Footer & Action Bar:**
   * Subtotal, CGST Total, SGST Total, Round-Off (`+₹0.20` or `-₹0.30`), and Net Payable.
   * **Action 1: `[ Submit to Inventory (F4) ]`:**
     * Triggers Credit Limit Validation. If order pushes balance over credit limit, triggers **Credit Lock Modal** (demanding Supervisor PIN or password override).
     * If approved, locks requested quantities in `qty_reserved_in_progress` across item batches and shifts status to `PENDING_INVENTORY`.
   * **Action 2: `[ Immediate Counter Cash Sale ]`:**
     * Used for walk-in retail customers. Bypasses warehouse picking queue. Opens payment collection dialog.

---

### Screen B.2: Discrepancy Resolution & Sales Adjustment

#### Purpose
Alerts the billing clerk when the inventory team flags an item shortage, damaged stock, or batch discrepancy.

#### UI Layout & Rules
* **Queue Filter:** Displays orders with status `DISCREPANCY_FLAGGED`.
* **Visual Diff View:**
  * Displays the order with flagged lines highlighted in orange/red.
  * Shows Inventory Checker's comment (e.g., *"Requested: 20 Packs. Found 17 Packs in sound condition; 3 packs damaged/leaking"*).
* **Resolution Actions:**
  * *Option A (Accept Partial Qty):* Clerk clicks `[ Adjust to 17 ]` → Line quantity updates, totals recalculate.
  * *Option B (Substitute SKU):* Clerk adds an alternative SKU (e.g., substitute 1kg pack for 2kg pack) after consulting the customer.
  * *Option C (Split from Other Godown):* If Godown 2 has the remaining 3 packs, clerk splits the line into two allocations.
* **Submit Action:** Clerk clicks `[ Re-submit to Inventory ]` → Order moves back to `PENDING_INVENTORY` for godown sign-off.

---

### Screen B.3: Dispatch Assignment & Consolidated Manifest

#### Purpose
Consolidates verified orders awaiting delivery, assigns them to vehicles, and generates documentation in one single operation.

#### UI Layout & Rules
* **Staging Table:** Shows all orders with status `VERIFIED` and delivery required.
* **Vehicle & Driver Selector:** Dropdown listing active fleet vehicles (e.g., `KL-01-BR-7567 - Tata Ace`) and assigned drivers.
* **Stop Priority Ordering:** Numerical input or drag-and-drop handles allowing the dispatcher to set delivery sequence (`Stop 1`, `Stop 2`, `Stop 3`).
* **Extra Charges Input:** Optional freight, loading, or handling charges per order.
* **1-Click Generation Action `[ Dispatch Vehicle & Generate Manifest ]`:**
  * Mints sequential tax invoice numbers for all assigned orders using the configured series format:
    * Institutional: `FW-05696/26-27`, `FW-05697/26-27`...
    * Retail: `FR-03008/26-27`...
  * Updates all orders to status `ASSIGNED_TO_VEHICLE`.
  * Creates a unified **Trip Manifest Sheet** displaying total weight, stops, customer contact details, and collectable amounts.

---

## 3. Module 2: Inventory & Godown Application (I)

### Screen I.1: Live Warehouse Picking Queue

#### Purpose
Optimized for warehouse personnel on mobile or tablet devices walking the godown floor.

#### UI Layout & Rules
* **Order Cards:** Displays pending pick tasks sorted by priority (Urgent / Standard / Route Departure Time).
* **Card Information:** Order ID, Customer Name, Destination Area, Total Carton/Pack Count, Creation Timestamp.
* **Action:** Tapping an order card opens Screen I.2 (Verification View).

---

### Screen I.2: Line-by-Line Pick Verification

#### Purpose
Enforces physical verification of products, packaging condition, and batch numbers before items leave the warehouse floor.

#### UI Layout & Rules
* **Item Verification Card:**
  * Product Title, SKU, and target quantity.
  * Batch Number selector/display with expiration date badge (e.g., `Batch: B-2610-A | Exp: 12/2027`).
* **Quick Verification Controls:**
  * `[ Green Check / Confirm Full ]` → Marks line as 100% verified.
  * `[ Flag Discrepancy ]` → Expands issue reporting panel:
    * Input: *Verified Sound Quantity* (e.g., `17`).
    * Radio: *Issue Type* (`Physical Damage`, `Short Stock`, `Wrong Brand/SKU`, `Near Expiry`).
    * Textarea: *Worker Notes* (optional).
* **Completion Gate:**
  * If all items are 100% verified: Button `[ Complete Pick & Stage for Dispatch ]` becomes active → Sets order status to `VERIFIED`.
  * If one or more lines have discrepancies: Button `[ Report Discrepancy to Billing ]` becomes active → Sets order status to `DISCREPANCY_FLAGGED` and releases unverified reserved stock.

---

### Screen I.3: Standalone Ad-Hoc Damaged & Expiry Logger

#### Purpose
Allows warehouse workers to log damaged, leaking, or expired goods discovered during routine shelf audits, immediately sequestering them from available sales stock.

#### UI Layout & Fields
* **Godown Selector:** Dropdown (Chackai or Pettah).
* **Product Search:** Item name or barcode lookup.
* **Batch Selector:** Lists all active batches for that item in the selected godown.
* **Damaged Quantity:** Number of units/packs damaged.
* **Defect Classification:** `Pest Damage`, `Carton Crushed`, `Liquid Leaking`, `Seal Tampered`, `Expired`.
* **Action `[ Quarantine Stock ]`:**
  * Atomically transfers quantity from `qty_physical` to `qty_quarantined_damaged`.
  * Generates an internal Damage Audit Log record.

---

## 4. Module 3: Driver & Logistics Application (D)

### Screen D.1: Daily Trip Overview & Start Odometer

#### Purpose
Mobile phone interface for delivery drivers upon starting their daily delivery route.

#### UI Layout & Rules
* **Vehicle Card:** Vehicle Registration Number, Model, Assigned Route Name.
* **Trip Metric Summary:** Total Stops (e.g., 5 Stops), Total Cases (e.g., 34 Crates), Total Collectable Cash (e.g., ₹14,320.00).
* **Trip Start Form:**
  * Input field: **Starting Odometer (KM)** (Must be numeric and >= previous recorded odometer).
  * Action button: `[ Begin Delivery Run ]`.
  * Transition: Updates trip status to `OUT_FOR_DELIVERY`.

---

### Screen D.2: Route Stop Checklist

#### Purpose
Guides driver through delivery stops in the prioritized sequence determined by dispatch.

#### UI Layout & Rules
* **Stop List Cards:** Sorted by `trip_stop_priority` (1, 2, 3...).
* **Stop Card Elements:**
  * Customer Business Name & Address.
  * One-tap phone call button (`tel:xxxxxxxxx`).
  * Invoice Number and Total Item Count.
  * Payment Badge: `COLLECT CASH: ₹5,835.00` (highlighted in yellow) or `CREDIT / PREPAID` (blue).
  * Status Badge: `PENDING` vs. `DELIVERED`.

---

### Screen D.3: Proof of Delivery (POD) & Recipient Sign-off

#### Purpose
Secures legally binding proof of receipt before an order is completed, preventing customer payment disputes.

#### UI Layout & Rules
* **Delivery Verification Checklist:** Driver taps checkmarks for delivered cartons/items.
* **Payment Collection Field (If COD/Counter):** Confirms cash collected with reference input.
* **Mandatory Photo Capture:**
  * Uses device camera: `Capture Signed & Stamped Invoice`.
  * Image preview displays with timestamp and GPS coordinates overlay (simulated or browser geolocation).
  * **Strict Validation:** The `[ Complete Delivery ]` button remains disabled until an image file is attached.
* **Completion Effect:** Transitions order status to `DELIVERED`.

---

### Screen D.4: Trip Closure & End Odometer

#### Purpose
Finalizes the vehicle run when the driver returns to the central warehouse.

#### UI Layout & Rules
* **Trip Summary:** Displays all stops completed and total cash collected to hand over to accounts.
* **End Odometer Form:**
  * Input: **Ending Odometer (KM)** (Must be greater than Starting Odometer).
  * Auto-calculated metric: `Total Trip Distance = End KM - Start KM`.
* **Action `[ Close Trip & Submit Run-Sheet ]`:**
  * Updates trip status to `TRIP_CLOSED`.
  * Frees vehicle for subsequent assignment.
