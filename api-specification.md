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
