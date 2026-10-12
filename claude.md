# CLAUDE.md — Choice ERP MVP Implementation Guide

This document is the master instruction file for AI agents (Claude Code, Claude Engineer) and human developers building the **Choice Distribution ERP MVP**.

---

## 1. Project Overview & Core Philosophy

Choice ERP is a lightweight, high-performance distribution operations system designed for wholesale and institutional food distributors (**Choice Trade Links** & **Food Solutions**). 

The primary business objective is to eliminate operational latency, remove physical paper loops between billing and godowns, and prevent stock/credit leakage.

### Phase 1 MVP Scope (Strictly Scoped)
The MVP covers **three core operational modules** connected by a unified order state machine:
1. **Billing Module (B):** High-speed desktop order intake, multi-godown stock checks, customer credit alerts, discrepancy resolution, and counter vs. dispatch split.
2. **Inventory Module (I):** Tablet/mobile pick-list verification, stock discrepancy reporting (shortages, damage, wrong brands), and ad-hoc warehouse damage logging.
3. **Driver & Dispatch Module (D):** Vehicle manifest generation, odometer start/end tracking, route checklist, and mandatory photo Proof of Delivery (POD).

> **NOTE ON TALLY:** Tally integration is **decoupled and excluded from Phase 1 MVP runtime**. The MVP uses internal sequential numbering (`FW-05696/26-27`, `FR-03008/26-27`) and data schemas designed to seamlessly plug into Tally XML queues in Phase 2 without schema changes.

---

## 2. Tech Stack Architecture

The MVP is structured as a lightweight, type-safe full-stack application:

* **Backend:** Node.js (v20+) + Express with TypeScript.
* **Database:** PostgreSQL with Prisma ORM.
* **Frontend:** React (v18+) with Vite, TypeScript, and Tailwind CSS.
* **Component Library / Icons:** Radix UI primitives / Shadcn patterns + Lucide React.
* **State Management & Data Fetching:** TanStack Query (React Query) + Zustand (for active draft orders).
* **Validation:** Zod schemas shared between client and server.

---

## 3. Repository Structure

```
choice-erp-mvp/
├── CLAUDE.md                      # This file
├── PRD_REQUIREMENTS.md            # Detailed business rules & screen specs
├── DATABASE_AND_SEED.md           # Prisma schema & seed data
├── API_SPECIFICATION.md           # REST API contracts
├── package.json                   # Monorepo/Root scripts
├── server/                        # Express Backend
│   ├── src/
│   │   ├── controllers/           # Route controllers (orders, inventory, drivers)
│   │   ├── services/              # Business logic (stock lock, credit check, numbering)
│   │   ├── routes/                # Express router definitions
│   │   ├── middleware/            # Auth/Role simulation & error handling
│   │   ├── prisma/
│   │   │   ├── schema.prisma      # Prisma database schema
│   │   │   └── seed.ts            # Authentic dataset seeder
│   │   └── server.ts              # Express application entrypoint
│   ├── tsconfig.json
│   └── package.json
└── client/                        # React Frontend
    ├── src/
    │   ├── components/            # Reusable UI (Button, Modal, Badge, Table)
    │   ├── layouts/               # Role-based headers & navigation
    │   ├── modules/
    │   │   ├── billing/           # Order Entry, Discrepancy Queue, Dispatch Assign
    │   │   ├── inventory/         # Picking Queue, Verification Modal, Damage Logger
    │   │   └── driver/            # Odometer Log, Stop Checklist, Photo POD Uploader
    │   ├── hooks/                 # React Query hooks
    │   ├── store/                 # Active order state
    │   ├── types/                 # Shared TypeScript interfaces
    │   ├── App.tsx
    │   └── main.tsx
    ├── vite.config.ts
    ├── tailwind.config.js
    └── package.json
```

---

## 4. Environment Setup & Execution Commands

### Prerequisites
- Node.js 20+
- PostgreSQL 15+ running locally (or Docker container)

### Step 1: Backend Setup
```bash
cd server
npm install
# Set DATABASE_URL in .env (e.g. postgresql://postgres:postgres@localhost:5432/choice_erp_mvp?schema=public)
npx prisma migrate dev --name init
npx prisma db seed
npm run dev # Starts server on http://localhost:5000
```

### Step 2: Frontend Setup
```bash
cd ../client
npm install
npm run dev # Starts Vite dev server on http://localhost:3000
```

---

## 5. Order State Machine & Critical Rules

Every order passes through the following strictly enforced lifecycle:

```
[ DRAFT ] (Billing creates line items)
    │
    ▼ (Submit to Inventory)
[ PENDING_INVENTORY ] (Stock locked in 'qty_reserved_in_progress')
    │
    ├─── Discrepancy Flagged ──► [ DISCREPANCY_FLAGGED ]
    │                                   │ (Billing adjusts/substitutes)
    │                                   └──► (Resubmit to Inventory)
    ▼ (All Lines Verified)
[ VERIFIED ] (Goods staged at dispatch bay)
    │
    ├─── [ BRANCH A: Counter Sale (No Delivery) ]
    │        └─► [ COMPLETED_COUNTER ] (Collect Cash/UPI, Print Invoice)
    │
    └─── [ BRANCH B: Route Delivery ]
             └─► [ ASSIGNED_TO_VEHICLE ] (Batch assigned + Stop Priority)
                     └─► [ OUT_FOR_DELIVERY ] (Driver logs Start Odometer)
                             └─► [ DELIVERED ] (Mandatory Photo POD upload)
                                     └─► [ TRIP_CLOSED ] (Driver logs End Odometer)
```

### The 4-Stage Stock Reservation Rules
1. **`qty_physical`:** Total physical stock sitting in the warehouse rack.
2. **`qty_reserved_in_progress`:** Stock locked the instant Billing clicks `Submit to Inventory`.
   * **Formula for Available Stock:** `qty_available = qty_physical - qty_reserved_in_progress - qty_quarantined_damaged`.
   * If `qty_available < requested_qty`, the UI must block submission or prompt for inter-godown split.
3. **`qty_quarantined_damaged`:** Stock logged via Ad-Hoc Damage logger or Inventory discrepancy. Never available for sale.
4. **`qty_billed`:** When an order reaches `COMPLETED_COUNTER` or `ASSIGNED_TO_VEHICLE`, `qty_physical` and `qty_reserved_in_progress` decrement permanently.

---

## 6. Coding & Implementation Guidelines for Claude

1. **Keyboard-First Billing UI:**
   * The Billing Line-Item Grid must support keyboard navigation: `Enter` to advance fields, `ArrowUp`/`ArrowDown` for product selection, and quick-keys (e.g., `F2` for Customer Search, `F4` to Submit).
2. **Mobile/Tablet Optimization:**
   * The Inventory screen must use large touch targets (minimum 48px height buttons), clear green/red status indicators, and collapsible line cards suitable for workers walking warehouse aisles.
   * The Driver screen must support clean camera simulation/file input for the mandatory photo POD.
3. **Optimistic Locking & State Guards:**
   * Never permit an order to move from `PENDING_INVENTORY` to `VERIFIED` if any line has an unacknowledged discrepancy.
   * Never allow a driver to mark an order `DELIVERED` without a valid `pod_photo_url` string.
4. **Realistic Mock Media:**
   * For the Driver photo upload, provide a fallback mock receipt image preview if running in local environments without cloud storage (e.g., Base64 data URL or local placeholder image).
5. **No Hardcoded Values:**
   * All party balances, pricing levels, and batch numbers must strictly derive from the database seed defined in `DATABASE_AND_SEED.md`.
