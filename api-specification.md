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
