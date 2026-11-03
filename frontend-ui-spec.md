# Frontend UI & Component Specification
## Choice ERP Distribution MVP (React + Vite + Tailwind CSS)

---

## 1. UI Architecture & Core Design System

### 1.1 Tech Stack
* **Framework:** React 18+ with Vite and TypeScript
* **Styling:** Tailwind CSS with `@tailwindcss/forms`
* **Icons:** `lucide-react`
* **State Management:** React Context + lightweight custom hooks (or Zustand)
* **API Client:** Axios or Fetch with a centralized API service module
* **Notifications:** `react-hot-toast` or custom notification banner

### 1.2 Layout & Global Theme
* **Theme:** Professional, high-density enterprise distribution dashboard. Clean neutral slate/gray backgrounds (`bg-slate-50`), crisp white card containers (`bg-white border border-slate-200 shadow-sm`), and clear status badges.
* **Density:** High-density table layouts and input fields (`py-1.5 px-2.5 text-sm`) for the Billing desk; medium-density touch-friendly cards (`min-h-[48px]` tap targets) for Inventory and Driver views.
* **Color Palette:**
  * Primary / Brand: Indigo / Blue (`bg-blue-600 hover:bg-blue-700 text-white`)
  * Success / Verified: Emerald (`bg-emerald-50 text-emerald-700 border-emerald-200`)
  * Warning / Attention: Amber (`bg-amber-50 text-amber-700 border-amber-200`)
  * Danger / Discrepancy: Rose / Red (`bg-rose-50 text-rose-700 border-rose-200`)
  * Neutral / Draft: Slate (`bg-slate-100 text-slate-700 border-slate-200`)

---

## 2. Floating Demo Role Switcher Bar

To make demonstration effortless without requiring constant login/logout cycles, mount a persistent floating bar at the very top of the application viewport (`z-50`).

```tsx
// Component: components/RoleSwitcherBar.tsx
<div className="bg-slate-900 text-slate-100 px-4 py-2 flex items-center justify-between shadow-md">
  <div className="flex items-center space-x-3">
    <span className="font-semibold text-xs tracking-wider uppercase text-slate-400">Demo Active Persona:</span>
    <div className="flex space-x-1">
      <button className={activeRole === 'BILLING' ? 'active-pill' : 'inactive-pill'}>
        👩‍💼 Anjali (Billing Desk)
      </button>
      <button className={activeRole === 'INVENTORY' ? 'active-pill' : 'inactive-pill'}>
        📦 Babu (Godown Supervisor)
      </button>
      <button className={activeRole === 'DRIVER' ? 'active-pill' : 'inactive-pill'}>
        🚚 Suresh (Driver KL-01-BR-7567)
      </button>
      <button className={activeRole === 'ADMIN' ? 'active-pill' : 'inactive-pill'}>
        🛡️ Arun (Branch Manager)
      </button>
    </div>
  </div>
  <div className="text-xs text-slate-400 flex items-center space-x-4">
    <span>Godown: <b>Food Solutions (Pettah)</b></span>
    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-emerald-900 text-emerald-200">
      ● System Online
    </span>
  </div>
</div>
```

---

## 3. Route Hierarchy & Component Breakdown

```
/
├── /billing
│   ├── /billing/new              -> Screen B.1: Fast Order Intake & Line Items
│   ├── /billing/orders           -> Order List & Status Tracker
│   ├── /billing/discrepancies    -> Screen B.2: Flagged Order Resolution Queue
│   └── /billing/dispatch         -> Screen B.3: Vehicle Assignment & 1-Click Manifest
├── /inventory
│   ├── /inventory/queue          -> Screen I.1: Live Picking & Staging Queue
│   ├── /inventory/verify/:id     -> Screen I.2: Line-by-Line Pick Verification
│   └── /inventory/damaged        -> Screen I.3: Standalone Ad-Hoc Damage/Expiry Logger
├── /driver
│   ├── /driver/run-sheet         -> Screen D.1: Daily Trip Overview & Start Odometer
│   ├── /driver/stops/:id         -> Screen D.2 & D.3: Stop Verification & Photo POD Upload
│   └── /driver/trip-end          -> Screen D.4: Return Odometer & Trip Closure
└── /admin
    └── /admin/overrides          -> Credit Limit Breach Approval Queue
```

---

## 4. Screen-by-Screen Component Specifications

### 4.1 Screen B.1: Fast Order Intake (`/billing/new`)

#### Layout & Hierarchy:
1. **Customer Header Panel (`CustomerHeader.tsx`):**
   * **Type-ahead Customer Selector:** `<input>` with autocomplete dropdown searching `name`, `gstin`, and `area`.
   * **Financial Health Badges:** Renders automatically once a customer is picked:
     * *Current Ledger Balance:* `₹2,86,223.00 Dr` (Colored Red if > 80% of limit).
     * *Credit Limit:* `₹3,00,000.00`
     * *Available Credit Margin:* `₹13,777.00`
     * *Credit Terms:* `15 Days`
   * **Price Level Selector:** Dropdown defaulted from customer (`INSTITUTIONAL`, `Cash & Carry`, `Retail`, `MRP`, `S`).
   * **Source Godown Selector:** Radio or Pill selector: `Godown 1 (Chackai)` vs `Godown 2 (Pettah)`.

2. **Line Item Grid (`OrderItemsTable.tsx`):**
   * High-density table with keyboard navigation:
     * Column 1: `#` (Row index)
     * Column 2: `Stock Item Search` (Type-ahead searching SKU or Description)
     * Column 3: `Godown Availability Glance` (Displays: `Chackai: 12 Pk | Pettah: 5 Pk | Total: 17`)
     * Column 4: `Quantity` (Numeric input, validates against stock)
     * Column 5: `Unit` (Pack, Kg, Nos, Tin)
     * Column 6: `Price Level Rate` (Auto-filled, editable if permitted)
     * Column 7: `GST %` (0%, 5%, 12%, 18% pill badge)
     * Column 8: `Amount` (Net line total)
     * Column 9: `Actions` (Delete row button)
   * `[ + Add Line Item ]` button (or automatic new row on `Enter` from the last column).

3. **Order Summary Footer (`OrderSummaryFooter.tsx`):**
   * Subtotal (Taxable Value)
   * CGST Breakdown
   * SGST Breakdown
   * Auto Round-Off adjustment
   * **Grand Total (₹)** (Bold, large font e.g., `text-2xl font-black text-slate-900`)
   * **Action Buttons:**
     * `[ Clear Form ]` (Secondary button)
     * `[ Instant Counter Cash Sale ]` (Green button, opens payment modal)
     * `[ Submit to Inventory for Picking ]` (Primary blue button)

#### Keyboard Shortcut Rules:
* `F2` or `Ctrl + K`: Focus Customer search field
* `Enter` on last column: Adds and moves focus to next line item
* `Ctrl + Enter`: Triggers `[ Submit to Inventory ]`

---

### 4.2 Screen B.2: Discrepancy Resolution Queue (`/billing/discrepancies`)

#### Layout & Hierarchy:
* Displays orders with status `DISCREPANCY_FLAGGED`.
* **Discrepancy Card:**
  * Order Number, Customer Name, and Timestamp of rejection.
  * **Alert Box (`bg-rose-50 border-rose-200 text-rose-800`):**
    * *Flagged By:* Babu (Godown Supervisor)
    * *Item:* `Chicken Breast Boneless 2kg`
    * *Issue:* `Physical Shortage / Damage`
    * *Notes:* "Requested 20, but only 17 good packs found in freezer. 3 packs packaging torn."
  * **Interactive Adjustment Area:**
    * Single-click button: `[ Accept Inventory Qty (Change to 17) ]`
    * Alternative: `[ Substitute with Alternative Item ]`
    * Alternative: `[ Cancel Order ]`
  * Action: `[ Re-Submit Updated Order to Inventory ]`

---

### 4.3 Screen B.3: Dispatch Assignment & 1-Click Manifest (`/billing/dispatch`)

#### Layout & Hierarchy:
* Split view layout:
  * **Left Column: Unassigned Verified Orders**
    * List of orders with status `VERIFIED_READY_FOR_DISPATCH`.
    * Checkbox multi-select to assign to a vehicle load.
    * Drag-and-drop or priority input number (1, 2, 3) to set route sequence.
  * **Right Column: Vehicle & Manifest Staging**
    * Vehicle Selector: `KL-01-BR-7567 (Tata Ace - Suresh Kumar)`
    * Load Capacity Progress Bar: e.g., `350 Kg / 1,000 Kg (35% Capacity)`
    * Consolidated Stop Preview: Stop 1 (ABC Food Services), Stop 2 (SEABREEZE CAFE).
    * **Action Button:**
      ```tsx
      <button className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg shadow">
        ⚡ 1-Click Generate Trip Manifest, Invoices & e-Way Bills
      </button>
      ```
    * Generates official sequential invoice numbers (`FW-05696/26-27`) and opens print preview.

---

### 4.4 Screen I.1 & I.2: Inventory Pick & Verification Queue (`/inventory/queue`, `/inventory/verify/:id`)

#### Layout & Hierarchy (Optimized for Mobile/Tablet):
* **Order Card List:** Shows incoming orders waiting for picking. Big tap targets.
* **Line-by-Line Pick Screen:**
  * Order Header: `Order #ORD-2026-0001` - `ABC Food Services`
  * For each line item:
    ```tsx
    <div className="p-4 bg-white border rounded-xl mb-3 shadow-sm">
      <div className="flex justify-between items-start">
        <div>
          <h4 className="font-bold text-slate-900 text-base">Chicken Breast Boneless 2kg</h4>
          <span className="text-xs text-slate-500">SKU: CTL1001 | Godown: Chackai | Rack: FZ-02</span>
        </div>
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800">
          Pick: 20 Packs
        </span>
      </div>
      
      {/* Pick Action Controls */}
      <div className="mt-4 flex space-x-2">
        <button className="flex-1 py-2.5 bg-emerald-600 text-white rounded-lg font-semibold flex items-center justify-center">
          ✓ Confirm 20 Available
        </button>
        <button className="px-3 py-2.5 bg-rose-100 text-rose-700 rounded-lg font-semibold flex items-center justify-center">
          ⚠ Flag Issue
        </button>
      </div>
    </div>
    ```
* **Flag Issue Modal:**
  * Input: `Quantity actually found in good condition` (e.g., `17`)
  * Reason radio list:
    * `[x] Insufficient Physical Stock`
    * `[ ] Physical Damage / Packaging Leak`
    * `[ ] Near Expiry / Expired Batch`
    * `[ ] Wrong Brand Stored in Location`
  * Action: `[ Push Discrepancy Back to Billing ]`
* **Completion Button:**
  * When all lines are confirmed: Big sticky bottom button `[ Confirm All & Move to Dispatch Bay ]`.

---

### 4.5 Screen I.3: Standalone Damaged & Expiry Logger (`/inventory/damaged`)

#### Layout & Hierarchy:
* Dedicated warehouse aisle utility:
  * Select Godown: `Godown 1 (Chackai)`
  * Item Selector: Search stock item
  * Batch Number selector: Auto-fills expiry date
  * Damaged Quantity: `<input type="number">`
  * Damage Reason: `Expired`, `Pest Attack`, `Defective Seal`, `Transit Damage`
  * Photo Attachment: File input or Camera button
  * Button: `[ Log Damaged Stock & Quarantine ]` (Deducts from available physical stock immediately).

---

### 4.6 Screen D.1 & D.2: Driver Route Run-Sheet (`/driver/run-sheet`, `/driver/stops/:id`)

#### Layout & Hierarchy (Mobile Phone Viewport):
* **Trip Header:**
  * Vehicle: `KL-01-BR-7567` | Driver: `Suresh Kumar`
  * Route: `Route 1: Kazhakkoottam & Kovalam`
* **Mandatory Trip Start Card:**
  * If Trip Not Started:
    * Input: `Start Odometer Reading (km)` (Default placeholder: `48,250`)
    * Button: `[ Start Delivery Trip ]`
* **Prioritized Stop Cards:**
  * **Stop 1: ABC Food Services**
    * Address: Technopark Phase 1, Kazhakkoottam
    * Delivery Items: 17 Packs Chicken Breast Boneless
    * Amount to Collect: `₹0.00 (Credit Account - 30 Days)`
    * Buttons: `[ 📞 Call Receiver ]` | `[ 🗺️ Open Map ]` | `[ Deliver & Upload POD ]`

---

### 4.7 Screen D.3: Stop Verification & Photo Proof of Delivery (POD)

#### Layout & Hierarchy:
* Step 1: Check off items delivered.
* Step 2: **Mandatory Photo Capture:**
  ```tsx
  <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50">
    <Camera className="w-10 h-10 mx-auto text-slate-400 mb-2" />
    <p className="text-sm font-semibold text-slate-700">Capture Signed & Stamped Invoice</p>
    <p className="text-xs text-slate-500 mb-4">Customer signature and rubber stamp must be clearly visible</p>
    <input type="file" accept="image/*" capture="environment" className="hidden" id="pod-camera" />
    <label htmlFor="pod-camera" className="px-4 py-2 bg-indigo-600 text-white rounded-lg font-medium cursor-pointer">
      Open Camera / Take Photo
    </label>
  </div>
  ```
* Step 3: Input Receiver Name: `e.g., Chef Rajesh (Kitchen In-Charge)`
* Step 4: Button: `[ Submit Proof & Mark as Delivered ]` (Disabled until image is uploaded).

---

### 4.8 Screen D.4: Trip Closure & End Odometer (`/driver/trip-end`)

#### Layout & Hierarchy:
* Displayed once all stops are marked `DELIVERED`.
* Input: `Ending Odometer Reading (km)` (Must be >= Start Odometer).
* Auto-calculation: `Trip Distance: 28 km`
* Supervisor Sign-off button: `[ Finalize & Close Trip ]`.

---

### 4.9 Screen A.1: Branch Manager Credit Override (`/admin/overrides`)

#### Layout & Hierarchy:
* Displays orders currently in `CREDIT_HOLD`.
* Details presented:
  * Customer: `ABC Food Services`
  * Credit Limit: `₹5,00,000.00`
  * Current Outstanding: `₹4,92,000.00`
  * New Order Total: `₹14,322.00`
  * Total Exposure: `₹5,06,322.00` (Breached by `₹6,322.00`)
  * Oldest Overdue Invoice: `18 Days (Within 30-day grace)`
* Action:
  * Input: `Override Reason / Notes` (e.g., "Approved by MD - VIP regular customer")
  * Button: `[ Approve Credit Override ]` (Releases order to `PENDING_INVENTORY_VERIFICATION`)
  * Button: `[ Reject / Request Advance Payment ]`

---

## 5. UI Feedback & Notification Standards

* **Stock Validation Toasts:** If quantity entered > available stock:
  * Amber toast: `"Note: Requested 20 exceeds Chackai stock (12). 8 units will be allocated from Pettah godown."`
* **Credit Warning Banner:** Appears inline in real-time as line items are added if current order total + outstanding > credit limit.
* **Network / Offline Resilience:** Local storage caching of pending POD image uploads in case of driver mobile connection drop.
