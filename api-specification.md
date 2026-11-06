# API_SPECIFICATION.md — REST API Contracts & Payloads

This document specifies the complete REST API interface for the Choice ERP MVP, detailing HTTP endpoints, query parameters, request bodies, and response structures.

---

## 1. Authentication & Role Switcher API

For the lightweight MVP, authentication supports both standard Bearer tokens and a quick role-switching endpoint to facilitate rapid demoing between Billing (`B`), Inventory (`I`), and Driver (`D`).

### `POST /api/auth/login`
* **Request Body:**
  ```json
  {
    "username": "anjali.billing",
    "password": "demo123"
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "token": "jwt-token-string",
    "user": {
      "id": "u-billing-01",
      "username": "anjali.billing",
      "fullName": "Anjali M (Billing)",
      "role": "BILLING"
    }
  }
  ```

---

## 2. Master Data & Lookups

### `GET /api/customers?search=seabreeze`
Returns customer ledgers with real-time financial health and credit stats.
* **Response (200 OK):**
  ```json
  [
    {
      "id": "cust-001",
      "code": "CUST-001",
      "name": "SEABREEZE CAFE - UD",
      "customerType": "HORECA",
      "gstin": "32AAJFO9812K1Z4",
      "area": "Kuravankonam",
      "creditLimit": 300000.00,
      "currentOutstanding": 286223.00,
      "availableCredit": 13777.00,
      "creditDays": 15,
      "isOverdue": false,
      "defaultPriceLevel": "INSTITUTIONAL"
    }
  ]
  ```

### `GET /api/items?search=mccain`
Returns stock items with dual-godown physical, reserved, and available stock.
* **Response (200 OK):**
  ```json
  [
    {
      "id": "item-mcc-9mm",
      "sku": "MCC-9MM",
      "name": "MCCAIN FRENCH FRIES 9 MM-KG",
      "primaryUom": "Kg",
      "uomPrecision": 3,
      "gstRate": 5.00,
      "mrp": 155.00,
      "prices": {
        "INSTITUTIONAL": 135.00,
        "Cash & Carry": 141.00,
        "Retail": 148.00
      },
      "stock": {
        "totalAvailable": 940.00,
        "godown1_Chackai": { "physical": 600.00, "reserved": 0.00, "available": 600.00 },
        "godown2_Pettah": { "physical": 340.00, "reserved": 0.00, "available": 340.00 }
      }
    }
  ]
  ```

---

## 3. Billing Module APIs (B)

### `POST /api/orders`
Creates a draft order or directly submits it to the inventory picking queue.
* **Request Body:**
  ```json
  {
    "customerId": "cust-002",
    "priceLevel": "INSTITUTIONAL",
    "deliveryRequired": true,
    "submitToInventory": true,
    "items": [
      {
        "itemId": "item-ctl1001",
        "godownId": "gdn-chk",
        "quantity": 20,
        "unitPrice": 580.00,
        "gstRate": 5.00
      }
    ]
  }
  ```
* **Response (201 Created):**
  ```json
  {
    "id": "ord-2026-0001",
    "orderNo": "ORD-2026-0001",
    "status": "PENDING_INVENTORY",
    "subtotal": 11600.00,
    "cgstAmount": 290.00,
    "sgstAmount": 290.00,
    "roundOff": 0.00,
    "grandTotal": 12180.00,
    "creditCheck": {
      "limit": 500000.00,
      "previousOutstanding": 492000.00,
      "newProjectedOutstanding": 504180.00,
      "creditLimitExceeded": true,
      "overrideRequired": true
    }
  }
  ```

### `PUT /api/orders/:id/adjust`
Used by the billing clerk to adjust line quantities or substitute items after inventory reports a discrepancy.
* **Request Body:**
  ```json
  {
    "adjustedItems": [
      {
        "itemId": "item-ctl1001",
        "godownId": "gdn-chk",
        "quantity": 17,
        "unitPrice": 580.00
      }
    ],
    "resubmitToInventory": true
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "id": "ord-2026-0001",
    "status": "PENDING_INVENTORY",
    "grandTotal": 10353.00,
    "message": "Order adjusted and resubmitted to godown picking queue."
  }
  ```

### `POST /api/orders/:id/counter-complete`
Used for walk-in retail sales to collect payment immediately and mint the invoice.
* **Request Body:**
  ```json
  {
    "paymentMode": "CASH",
    "amountPaid": 5835.00
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "id": "ord-counter-01",
    "invoiceNo": "FR-03008/26-27",
    "status": "COMPLETED_COUNTER",
    "paymentStatus": "PAID"
  }
  ```

---

## 4. Inventory Module APIs (I)

### `GET /api/inventory/queue`
Retrieves orders awaiting warehouse pick-verification.
* **Response (200 OK):**
  ```json
  [
    {
      "id": "ord-2026-0001",
      "orderNo": "ORD-2026-0001",
      "customerName": "ABC Food Services",
      "createdAt": "2026-10-11T09:30:00Z",
      "itemCount": 1,
      "items": [
        {
          "orderItemId": "oi-01",
          "sku": "CTL1001",
          "itemName": "Chicken Breast Boneless 2kg",
          "batchNumber": "B-2610-CHK",
          "requestedQty": 20.0,
          "godownName": "Godown 1 (Chackai)"
        }
      ]
    }
  ]
  ```

### `POST /api/inventory/orders/:id/verify`
Submits pick verification results for all lines in the order.
* **Request Body (When Flagging Discrepancy):**
  ```json
  {
    "verificationResults": [
      {
        "orderItemId": "oi-01",
        "verifiedQty": 17.0,
        "isDiscrepancy": true,
        "reason": "SHORTAGE",
        "notes": "Requested 20, only 17 packs available in sound condition."
      }
    ]
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "orderId": "ord-2026-0001",
    "status": "DISCREPANCY_FLAGGED",
    "notification": "Alert sent back to billing agent Anjali M."
  }
  ```

### `POST /api/inventory/damage-log`
Standalone ad-hoc reporting of damaged or expired goods.
* **Request Body:**
  ```json
  {
    "godownId": "gdn-chk",
    "batchId": "batch-exp-09",
    "quantity": 2.0,
    "category": "LEAKING",
    "remarks": "Carton crushed by pallet jack, liquid leaking."
  }
  ```
* **Response (201 Created):**
  ```json
  {
    "success": true,
    "auditLogId": "dmg-901",
    "quarantinedQty": 2.0,
    "message": "Stock quarantined successfully."
  }
  ```

---

## 5. Dispatch & Driver APIs (D)

### `POST /api/dispatch/create-manifest`
Assigns verified orders to a vehicle and driver, sets route sequence, and mints sequential tax invoices.
* **Request Body:**
  ```json
  {
    "vehicleId": "veh-tata-ace",
    "driverId": "usr-suresh",
    "routeName": "Route 1: Kazhakkoottam & Kovalam",
    "stops": [
      { "orderId": "ord-2026-0001", "priority": 1 },
      { "orderId": "ord-2026-0002", "priority": 2 }
    ]
  }
  ```
* **Response (201 Created):**
  ```json
  {
    "tripId": "trip-0045",
    "tripNumber": "TRIP-2026-0045",
    "vehicleReg": "KL-01-BR-7567",
    "generatedInvoices": [
      { "orderId": "ord-2026-0001", "invoiceNo": "FW-05696/26-27" },
      { "orderId": "ord-2026-0002", "invoiceNo": "FW-05697/26-27" }
    ],
    "status": "STAGED"
  }
  ```

### `POST /api/driver/trips/:tripId/start`
Driver records the vehicle starting odometer before departing.
* **Request Body:**
  ```json
  {
    "startOdometer": 48250.0
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "tripId": "trip-0045",
    "status": "OUT_FOR_DELIVERY",
    "startedAt": "2026-10-11T10:15:00Z"
  }
  ```

### `POST /api/driver/orders/:orderId/deliver`
Submits recipient delivery sign-off and mandatory photo of signed invoice.
* **Request Body:**
  ```json
  {
    "podPhotoUrl": "https://storage.local/receipts/pod-fw05696-signed.jpg",
    "notes": "Delivered to store manager Mr. Biju. Signed & stamped."
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "orderId": "ord-2026-0001",
    "status": "DELIVERED",
    "deliveredAt": "2026-10-11T11:42:15Z"
  }
  ```

### `POST /api/driver/trips/:tripId/complete`
Driver records ending odometer upon returning to the central godown.
* **Request Body:**
  ```json
  {
    "endOdometer": 48292.0
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "tripId": "trip-0045",
    "status": "TRIP_CLOSED",
    "startOdometer": 48250.0,
    "endOdometer": 48292.0,
    "totalDistance": 42.0
  }
  ```

---

## 6. A2 additions: World Market items, collection owners, channels, item master (3 Nov)

The MVP's mock services (`client/src/services/`) implement these with the same names; the backend keeps the shapes. Every write is audited and refused with `403` for the wrong role, `400` for a bad body and `409` for a state conflict.

### Changed shapes
* `GET /api/customers` — each customer also carries `channel` (`INSTITUTIONAL` | `RETAIL` | `LULU`), `channelSource` (`SAMPLES` | `GROUP` | `DEFAULT` | `MANUAL`, real data), `seriesPrefix` (the prefix that channel bills on in this company: `CW` / `CR` / `CLU`, `FW` / `FR` / `FLU`), `owner` (`{ id, name, title, tallyGroup, staffUserId }` or `null` = Unassigned), `tallyGroup` and `tallyGroupPending`.
* `GET /api/items` — each item also carries `brand`, `category`, `dormant`, and (CTL) `tallyName`, `wmTallyName`, `wmLink` (`EXACT` | `NORMALISED` | `MANUAL` | `WM_ONLY`), `wmCheck`, `wmNote`. Stock per godown is unchanged: one product, a row per godown.
* `POST /api/orders` and the counter sale — optional `channel` and `channelReason`. Absent = the customer's channel. A channel other than the customer's needs a reason of at least 3 characters (`400 CHANNEL_REASON`) and writes `ORDER_CHANNEL_SET`. The invoice series follows the order's channel when the invoice is minted. Orders return `channel` and `channelReason`.
* `GET /api/reports/:id` — `owner=<ownerId>|UNASSIGNED` filters the collections register (`COLLECTIONS`) and the receivables ageing (`AGEING`); both rows carry `owner` / `ownerId`, and the report carries `byOwner: { labels: [count, amount, overdue|null], rows: [{ owner, count, amount, overdue }] }` (Unassigned last; the sister ledger left out). The CSV appends a blank line, `TOTALS BY COLLECTION OWNER` and one line per owner.
* `GET /api/management/dashboard` — adds `byOwner: [{ ownerId, name, customers, outstanding, overdue, buckets[5] }]` (owners with nothing due left out).

### Tally stock item per godown (CTL; for A5's sync)
| ERP godown (`tallyPosting`) | Tally stock item posted | When missing |
| :--- | :--- | :--- |
| Main (`MAIN_LOCATION`) | `tallyName` (`X`) | A World Market-only product has none: it cannot be stocked at Main |
| World Market (`WM_ITEMS`) | `wmTallyName` (`WM-X`, exactly as in Tally, e.g. `WM- X`) | `WM-<tallyName>`, which A5 creates (same unit, HSN, GST rate) |

Both post to Tally godown *Main Location*. Sales lines, purchase lines, receiving and transfers use the godown of the line; a transfer Main ↔ World Market is a Stock Journal from one name to the other (tally-mapping §6).

### `PUT /api/customers/:id/channel` (billing, supervisor)
* **Body:** `{ "channel": "RETAIL", "reason": "Now buys over the counter" }` → the customer, `channelSource: "MANUAL"`. The sister company stays Institutional (`400 SISTER_CHANNEL`). Audit `CUSTOMER_CHANNEL_CHANGED`.

### `GET /api/owners`
* **Response:** `{ owners: [{ id, name, title, tallyGroup, staffUserId, staff, customerCount, totals: { outstanding, overdue, customers, buckets } }], unassigned: { customerCount, totals } }`.

### `PUT /api/owners/:id/staff` (supervisor)
* **Body:** `{ "staffUserId": "usr-anjali" }` or `{ "staffUserId": null }`. One person per owner (`409 STAFF_LINKED`). Audit `OWNER_STAFF_LINKED`.

### `PUT /api/customers/owner` (supervisor; one customer or bulk)
* **Body:** `{ "customerIds": ["cust-003", "cust-008"], "ownerId": "own-lekha", "reason": "Lekha takes the city route" }` (`ownerId: null` = Unassigned).
* **Response:** `{ "changed": 2, "unchanged": 0, "owner": { … } }`. Each changed customer: `ownerId`, `tallyGroupPending` = the owner's Tally group (null when Tally already has it there) and an audit entry `CUSTOMER_OWNER_CHANGED` with `refs.customerId`. The sister ledger is refused (`400 SISTER_OWNER`). Nothing is sent to Tally until A5.

### `GET /api/items/world-market` (supervisor, MD)
* **Response:** `{ applies, counts: { EXACT, NORMALISED, MANUAL, WM_ONLY, NONE, check }, rows: [{ item, link, mainTallyName, wmTallyName, check, note, stockMain, stockWm }] }`. `NONE` = World Market stock with no WM- item yet. `applies` is false for a company without a World Market godown.

### `POST /api/items/:id/world-market/confirm` (supervisor)
Clears the *check* flag of a normalised link (`409 NOT_FLAGGED` otherwise). Audit `WM_LINK_CONFIRMED`.

### `POST /api/items/:id/world-market/unlink` (supervisor)
* **Body:** `{ "reason": "Different pack size at World Market" }` → the new World Market-only product (`sku` = `<sku>-WM`, prices copied, the World Market batches moved to it). `409 WM_STOCK_USED` once the product's World Market stock was used. Audit `WM_LINK_REMOVED`.

### `POST /api/items/:id/world-market/link` (supervisor; `:id` = the World Market-only product)
* **Body:** `{ "targetItemId": "item-…" }` → the target with `wmTallyName` set and `wmLink: "MANUAL"`; the WM-only product's batches move to it and the product is removed. Refused: `400 UNIT_DIFFERS`, `400 GST_DIFFERS`, `409 ALREADY_LINKED`, `400 TARGET_WM_ONLY`, `409 WM_STOCK_USED` (the WM-only product was used). Audit `WM_LINK_ADDED`.

### `PUT /api/items/:id/dormant` (supervisor)
* **Body:** `{ "dormant": true, "reason": "Season over" }`. Audit `ITEM_MARKED_DORMANT` / `ITEM_MARKED_ACTIVE`. Billing search hides dormant items unless *Show dormant* is ticked (a client-side filter over `GET /api/items`).

---

## 7. A3 additions: price lists, customer prices, rate reasons, the price hold, margin, discount, freight (3 Nov)

Same conventions as §6 (`403` wrong role, `400` bad body, `409` state conflict; every write audited). Cost and margin % are returned only to `ADMIN`, `MANAGEMENT` and `PURCHASE` — by the role the caller acts as when they hold several (the acting-role header); everyone else gets the same shapes without `cost` / `marginPct`.

### Changed shapes
* **Price levels:** `INSTITUTIONAL` | `Cash & Carry` | `Retail` | `Lulu` | `MRP` (`Lulu` = Tally's `S`; the Lulu channel's default).
* `GET /api/items` — `prices` holds the price **in force today** per list (a scheduled change waits for its date), plus `MRP`.
* `POST /api/orders`, `PUT /api/orders/:id/adjust`, the counter sale — each line may carry `rateReason` (`CUSTOMER_AGREED` | `COMPETITOR` | `BULK` | `CLEARANCE` | `DAMAGED_PACK` | `LIST_OUTDATED` | `SCHEME` | `NO_LIST_PRICE` | `OTHER`) and `rateNote`; the order may carry `discountAmount` (rupees, after tax), `discountReason` (`PROMPT_PAYMENT` | `CUSTOMER_AGREED` | `SHORT_OR_DAMAGED` | `ROUNDING` | `SCHEME` | `OTHER`) and `discountNote` (absent on adjust = unchanged). At submit / edit: a line whose rate differs from the price that applies (customer, else the level, else none) without a reason, or a discount without one → `400 PRICE_REASON`. A cut more than `rateCutHoldPct` below the price, a line below cost or a discount over billing's limit → status `PRICE_HOLD` (stock reserved), unless the order's `priceApproval` covers it. The instant counter sale refuses an order that needs approval: `409 PRICE_APPROVAL_NEEDED`.
* Orders return `discountAmount`, `discountReason`, `discountNote`, `priceHoldReasons` (wording billing may read) and `priceApproval` (`{ by, at, note, lines: [{ itemId, rate }], discount }`); each line returns `listPrice`, `priceSource` (`CUSTOMER` | `LEVEL` | `NONE`), `rateReason`, `rateNote`; the embedded `item` has **no** `lastPurchaseRate`.
* Totals: `grandTotal = round(subtotal + CGST + SGST + IGST + extraCharges − discountAmount)`; `extraCharges` is the freight line (Settings `freightLedger`), `discountAmount` the discount line (`discountLedger`).
* `GET /api/reports/:id` — `SALES` rows add `discount`; new report `MARGIN` with `marginBy=ITEM|BRAND|CUSTOMER` and the caller (`actorId`; supervisor, MD, purchase only — else `403`): rows `{ key, label, qty|null, revenue, cost, margin, pct, belowCost, discounts }`, lowest margin first.
* `GET /api/management/dashboard` — adds `marginViews: { ITEM, BRAND, CUSTOMER }` (rows as the margin report) and `discountsGiven: { total, invoices }` for the period.
* `GET /api/settings`, `PUT /api/settings` (supervisor only from A3) — adds `rateCutHoldPct`, `minMarginPct`, `discountLimitAmount`, `discountLimitPct`, `discountLedger`, `freightLedger`.

### `POST /api/pricing/preview` (order entry's live check; no writes)
* **Body:** `{ customerId, priceLevel, items: [{ lineId?, itemId, quantity, unitPrice, rateReason?, rateNote? }], discountAmount?, discountReason?, discountNote? }`.
* **Response:** `{ lines: [{ index, lineId, itemId, name, rate, listPrice, source, customer: { source, sampleCount, lastDate, levelLabel } | null, deviationPct, needsReason, reasonMissing, cutHold, above, belowCost, belowMinMargin, cost?, marginPct? }], discount: { amount, reason, note, gross, pct, limitAmount, limitPct, allowed, over, reasonMissing }, needsApproval, holdReasons, warnings, missing, rules: { rateCutHoldPct, minMarginPct } }`.

### `GET /api/orders/:id/price-review` (supervisor, MD, purchase)
* **Response:** `{ check (as the preview, with cost and marginPct), approval, holdReasons }`. Anyone else `403`.

### `POST /api/orders/:id/price-approve` · `POST /api/orders/:id/price-reject` (supervisor)
* **Body:** `{ "note": "Clearance agreed with the MD" }` (required). Approve stores `priceApproval` (the held lines' rates and the discount) and runs the credit check: `CREDIT_HOLD`, `PENDING_INVENTORY`, or back to `LOADING` / `VERIFIED` after an edit. Reject → `DRAFT`, stock released, taken off an unreleased truck. Audit `PRICE_APPROVED` / `PRICE_REJECTED`; the hold itself is `PRICE_HOLD`, each other-rate line `RATE_OVERRIDE`, a discount change `DISCOUNT_SET`.

### `GET /api/price-lists?search=&brand=&category=&blankOn=`
* **Response:** `{ rows: [{ item, levels: { <level>: { price, effectiveFrom, source, sampledAt, scheduled: { price, effectiveFrom } | null } }, customerPrices }], total, blank: { <level>: n }, date }`.

### `PUT /api/price-lists/:itemId` (supervisor, purchase)
* **Body:** `{ "level": "Cash & Carry", "price": 185, "effectiveFrom": "2026-11-04", "reason": "Supplier increase" }`. `effectiveFrom` today or later (`400 PAST_DATE`); a row for the same date is replaced. Audit `PRICE_CHANGED`; a `PriceChange` row.

### `DELETE /api/price-lists/:itemId/scheduled` (supervisor, purchase)
* **Body:** `{ "level", "effectiveFrom" }` — a change not in force yet (`400 IN_FORCE` otherwise). Audit `PRICE_SCHEDULE_CANCELLED`.

### `GET /api/price-lists/:itemId/history`
* **Response:** `{ item, origins: [{ level, price, source, sampledAt }], changes: [{ priceLevel|null, customerId|null, customerName, oldPrice, newPrice, effectiveFrom, reason, source, by, byName, at }] }`, newest first.

### `GET /api/price-lists.csv` · `GET /api/price-lists/sample.csv` · `POST /api/price-lists/import/preview` · `POST /api/price-lists/import` (import: supervisor, purchase)
* **CSV:** `sku,tally_name,item,brand,category,unit,institutional,cash_and_carry,retail,lulu,effective_from` (BOM, CRLF; blank = no price). Import matches items by SKU, Tally name (or WM- name) or name; blank price cells change nothing; `effective_from` optional (today or later).
* **Sample:** the same columns with three example rows from the company's items (one price from today; every list from tomorrow; an item named without a SKU). Every row passes the import; prices are examples, never from cost.
* **Preview response:** `{ rows: [{ line, ok, error, itemId, item, changes: [{ level, old, price, effectiveFrom }] }], valid, invalid, changes, unchanged }`.
* **Import body:** the file text and `{ "reason": "November revision" }`. Any refused row → `400 ROWS_REFUSED`; nothing to change → `400 NO_CHANGES`. One audit entry `PRICE_LIST_IMPORTED`, a `PriceChange` row per change.

### `GET /api/customers/:id/prices` · `PUT /api/customers/:id/prices/:itemId` · `DELETE /api/customers/:id/prices/:itemId` (writes: supervisor)
* **GET:** `[{ id, itemId, unitPrice, source, sampleCount, lastDate, levelLabel, updatedAt, item, levelPrice, level }]`.
* **PUT body:** `{ "price": 122, "reason": "Annual contract" }`; **DELETE body:** `{ "reason": "Contract ended" }`. Audit `CUSTOMER_PRICE_SET` / `CUSTOMER_PRICE_REMOVED`.

### e-Invoice and e-Way Bill values
* `GET /api/orders/:id/einvoice.json` — the INV-01 payload: `ItemList[].AssAmt` = the line's taxable value (item `Discount` 0); `ValDtls` = `{ AssVal, CgstVal, SgstVal, IgstVal, CesVal, StCesVal, Discount (the after-tax invoice discount), OthChrg (freight), RndOffAmt, TotInvVal }` with `AssVal + taxes + OthChrg − Discount + RndOffAmt = TotInvVal`.
* e-Way Bill: `totalValue` = taxable, the taxes as invoiced, `otherValue` = freight − discount + round-off, `totInvValue` = the invoice total.

---

## 8. A4 additions: credit notes, returns, stock documents, office cash, petty cash (5 Nov)

Same conventions as §6 (`403` wrong role, `400` bad body, `409` state conflict; every write audited). Cost is returned only to `ADMIN`, `MANAGEMENT` and `PURCHASE`, by the role the caller acts as; no credit note, return or cash response carries a cost.

### Changed shapes
* **Counter closing:** `cashHandedToMd` → `cashToOffice`; `POST /api/counter/close` no longer takes `expenses` (free-text lines became petty vouchers). `GET /api/counter/day` adds `officeCash` and `pettyToday`.
* **Customer ledger:** entries add kinds `CREDIT_NOTE` (credit) and `CASH_REFUND` (debit), with `creditNoteId`; the response adds `credits: [{ id, cnNo, issuedAt, total, onAccount }]` and `creditOnAccount`.
* **`GET /api/settings`, `PUT /api/settings`:** add `creditNoteLimit`, `pettyCashLimit`, `officeCashLedger`, `mdCashLedger`.
* **`GET /api/settings/numbering`, `PUT`:** the `CN` series is editable; `readOnly` is gone.
* **`GET /api/reports/:id`:** new `CREDIT_NOTES`, `OFFICE_CASH`, `PETTY_CASH`, `STOCK_DOCS` (with `actorId`; supervisor, MD and purchase only). `SALES` rows add `docType`, `against`, `creditNoteId` (a credit note is a negative row) and tiles for gross and returns. `HSN` and `MARGIN` are net of credit notes issued in the range. `AGEING` rows add `onAccount`. `DAMAGE` rows add sources `Damaged return`, `Write-off`, `Release` and `writtenOff`.
* **`GET /api/management/dashboard`:** `kpis` adds `grossMtd`, `returnsMtd`, `returnsToday`; `salesToday`, `salesMtd`, `trend`, `typeSplit` and `marginViews` are net. Adds `returns`, `stockDocs` and `cash`.
* **Numbering:** an unissued credit note has `cnNo: null`.

### `POST /api/credit-notes` (billing)
```json
{ "kind": "GOODS_RETURN", "orderId": "ord-…", "reason": "GOODS_RETURNED", "note": "2 cartons came back", "refundCash": false,
  "lines": [{ "orderItemId": "line-…", "qty": 2 }] }
```
`PRICE_CORRECTION`: `lines: [{ orderItemId, value }]` (taxable). `ON_ACCOUNT`: `customerId`, `lines: [{ itemId, value }]` or `[{ itemId, qty, rate }]`. Returns the note: `status: ISSUED` with `cnNo` and `einvoice` within the limit, else `AWAITING_APPROVAL` with `approvalReasons`. `409`: `NOT_DELIVERED`, `OVER_RETURN`, `OVER_CREDIT`, `NOT_CASH_SALE`, `REFUND_ABOVE_CASH`. `400`: `NOTE_REQUIRED`, `ITEM_REQUIRED`, `CUSTOMER_REQUIRED`.

### `POST /api/credit-notes/preview` (the form's live check; no writes) · `GET /api/credit-notes` · `GET /api/credit-notes/:id` · `GET /api/credit-notes/invoices?search=`
The last lists invoices that can take a note, with `qtyLeft` and `valueLeft` per line, `refundable`, `openOnBill` and `roomLeft`.

### `POST /api/credit-notes/:id/approve` · `POST /api/credit-notes/:id/reject` (supervisor)
Approve (optional note) issues it: number, IRN, credit, cash refund, the godown's inspection; `409 OFFICE_CASH_SHORT` leaves it waiting. Reject needs a note: no number, credit or stock.

### `POST /api/credit-notes/:id/set-off` (billing, supervisor)
`{ "amount": 300, "billIds": ["bill-…"] }`, both optional (default: everything left, oldest bills first). The outstanding does not change a second time.

### `GET /api/returns` · `GET /api/returns/:id` · `POST /api/returns/:id/inspect` (godown)
```json
{ "lines": [{ "lineId": "ril-…", "goodQty": 1, "damagedQty": 1, "notReceivedQty": 0, "godownId": "gdn-chk", "batchId": "batch-…", "note": "" }] }
```
Or `batchNumber` + `expiryDate` for a new batch. The three quantities must add up to the note's (`400 QTY_MISMATCH`). `400 WM_ONLY_ITEM` for a World Market-only product at Main.

### `POST /api/returns/:id/acknowledge` (billing, supervisor)
`{ "note": "…" }` for goods flagged as not received.

### `GET /api/stock-docs?actorId=` · `POST /api/stock-docs` (godown)
```json
{ "kind": "WRITE_OFF", "reason": "DAMAGED", "note": "", "lines": [{ "batchId": "batch-…", "qty": 1 }] }
```
An adjustment's `qty` is signed. `409 HELD_STOCK`, `NOT_QUARANTINED`; `400 REASON`, `NOTE_REQUIRED`, `ONE_GODOWN`. List rows carry `costRate`, `value`, `totalValue` for cost viewers and `null` for everyone else.

### `POST /api/stock-docs/:id/approve` · `POST /api/stock-docs/:id/reject` (supervisor)
Approve applies it to stock and fixes the value at the last purchase rate. Reject needs a note.

### `GET /api/office-cash`
`{ balance, inToday, outToday, pettyLimit, ledgers, rows (latest 200, with balance), entries, petty, pettyWaiting, mdVouchers, contras, banks, heads }`.

### `POST /api/office-cash/cash-to-md` (billing, supervisor) · `POST /api/office-cash/contra` (billing, supervisor)
`{ "amount": 5000, "note": "" }`; `{ "type": "DEPOSIT" | "WITHDRAWAL" | "BANK_TO_BANK", "amount": 3000, "fromBankId": null, "toBankId": "bank-2", "reference": "" }`. `409 OFFICE_CASH_SHORT` if it would take the book below zero.

### `POST /api/office-cash/petty` (billing) · `POST /api/office-cash/petty/:id/approve` · `POST /api/office-cash/petty/:id/reject` (supervisor)
`{ "headId": "head-05", "paidTo": "Tea stall", "amount": 350, "note": "" }`. Paid at once up to `pettyCashLimit`, else `AWAITING_APPROVAL`.

### `GET /api/office-cash/lists` · `PUT /api/office-cash/banks` · `PUT /api/office-cash/heads` (writes: supervisor)
`{ "id": "bank-1", "name": "…", "active": true }`; no `id` adds one.

## A5: the Tally sync (simulated)

Nothing here reaches a real Tally: every "send" is a call to the stand-in in the browser. Reads: the supervisor and the MD (`403` for anyone else). Writes: the supervisor only. Chips are for everyone and carry no values. Every person's step is audited (`TALLY_*`, activity area *Tally sync*); the queue itself adds no audit lines.

### `GET /api/tally/chips` (everyone)
`{ "SALES:ord-…": { "label": "In Tally", "tone": "emerald" } }`. Labels: *Queued*, *In Tally*, *Failed: see supervisor*, *Differs from Tally: see supervisor*, *Settled by supervisor*. A document from before the sync start has none.

### `GET /api/tally/not-yet`
`{ count, masters, needsPerson, differences }`.

### `GET /api/tally/console`
`{ banner, xmlHonesty, company, tallyCompany, mode, health { connector, reachable, companyOpen, backup, paused, locked, lastSendAt, lastReadAt, text }, armed, syncStart, counts (per state), lanes, oldestAgeMs, averageDelayMs, needsPerson, queue, recent, differences, nightly, tallyVouchers, tallyDirect, editable, mapping, systemLedgers, banks, units }`.

### `GET /api/tally/sister`
The other company's queue from its stored book, or `null`. It moves only while that book is open.

### `GET /api/tally/search?q=`
By document number, party or ERP reference; latest 50.

### `GET /api/tally/jobs/:id`
The job, `plain` (debit and credit lines), `xml` (the exact request), `total`, `tallyIds`, `dependsOn`, `history` (every job of the document), `honesty`.

### `GET /api/tally/xml?jobId=` · `GET /api/tally/xml?from=&to=`
`{ filename, xml, count }`: one job, or every voucher in a date range, in one import envelope naming the company. `409 NO_XML`, `NOTHING`; `400 DATE_RANGE`.

### `POST /api/tally/pause` · `POST /api/tally/send-next`
`{ "paused": true }`. Send next takes one job all the way and reads what changed: `{ did, text, jobId }`.

### `POST /api/tally/sim/fault`
`{ "fault": "CLOSED" | "COMPANY_CLOSED" | "BACKUP" | "LOCKED" | "RENAME_LEDGER" | "DUPLICATE" | "LOSE_REPLY", "on": true }`.

### `POST /api/tally/sim/enter` · `POST /api/tally/sim/edit` · `POST /api/tally/sim/delete`
`{ "kind": "SALE" | "RECEIPT" | "SUPPLIER_PAYMENT" | "SUPPLIER_BILL" | "CREDIT_NOTE" | "PETTY_CASH" | "CASH_TO_MD" | "CONTRA" | "STOCK_JOURNAL" | "SALE_UNKNOWN_PARTY" | "SALE_UNKNOWN_ITEM" | "SALE_NO_STOCK" }`; `{ "voucherId": null }` (the latest voucher sent). `409 NO_DATA`, `NO_VOUCHER`.

### `POST /api/tally/jobs/:id/retry` · `/fix` · `/resolve`
Needs-a-person jobs only (`409 INVALID_STATE`). `/fix`: `{ "name": "Hotel Sea Pearl (RENAMED)" }`: gives what the job needed its Tally name (a bank, for a tender), rebuilds every waiting job with the same problem and requeues it; `409 NOT_IN_TALLY` when Tally holds another name, `NOTHING_TO_MAP`. `/resolve`: `{ "note": "…" }`: the job goes no further, and its series can go on.

### `POST /api/tally/differences/:id/resend`
An edited voucher: an alteration of it. A deleted one: a fresh post, looked up first. `409 ALREADY_SETTLED`, `INVALID_STATE`, `NO_DOCUMENT`.

### `POST /api/tally/differences/:id/accept`
`{ "note": "…" }`. Records it against the document, which does not change; `appEffect` says what would still be needed.

### `POST /api/tally/differences/:id/bring-in`
An entry made only in Tally. `{ "brought": true, "docNo": "CW-05698/26-27" }`, or `{ "brought": false, "reason": "…" }`: the reason is kept on the difference and audited, and nothing is created.

### `POST /api/tally/differences/:id/resolve` · `/removed`
`{ "note": "…" }`. Resolve leaves the entry out. Removed: it was deleted in Tally (settling a duplicate number).

### `POST /api/tally/nightly`
A `NightlyRun` (saved): `compared`, `vouchers`, `parties`, `items` (each with its `cause`), `verified`, `newDifferences`, `unsent` (documents never sent because a person closed the job with a note), `clean`.

### `PUT /api/tally/sync-start` · `PUT /api/tally/tender-banks/:mode`
`{ "date": "2026-11-06" }`; `{ "bankId": "bank-1" | null }`.
