# DATABASE_AND_SEED.md — Complete Schema & Seed Data

This document contains the production-ready **Prisma Schema (`schema.prisma`)** and the **Executable Seeder Script (`seed.ts`)** pre-loaded with authentic Choice Trade Links & Food Solutions operational records.

---

## 1. Complete Prisma Schema (`schema.prisma`)

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

// -------------------------------------------------------------
// ENUMS
// -------------------------------------------------------------

enum UserRole {
  BILLING
  INVENTORY
  DRIVER
  ADMIN
}

enum CustomerType {
  HORECA
  RETAIL
  SUPERMARKET
  WALKIN
}

enum OrderStatus {
  DRAFT
  PENDING_INVENTORY
  DISCREPANCY_FLAGGED
  VERIFIED
  COMPLETED_COUNTER
  ASSIGNED_TO_VEHICLE
  OUT_FOR_DELIVERY
  DELIVERED
  CANCELLED
}

enum TripStatus {
  STAGED
  OUT_FOR_DELIVERY
  TRIP_CLOSED
}

enum DiscrepancyReason {
  DAMAGED
  SHORTAGE
  WRONG_BRAND_BATCH
  EXPIRED
}

enum DamageCategory {
  PEST_DAMAGE
  CARTON_CRUSHED
  LEAKING
  SEAL_BROKEN
  EXPIRED
}

// -------------------------------------------------------------
// MODELS
// -------------------------------------------------------------

model Company {
  id          String   @id @default(uuid())
  code        String   @unique // "CTL" (Choice Trade Links), "FS" (Food Solutions)
  name        String
  gstin       String
  godowns     Godown[]
  createdAt   DateTime @default(now())
}

model Godown {
  id          String         @id @default(uuid())
  companyId   String
  company     Company        @relation(fields: [companyId], references: [id])
  name        String         // "Godown 1 (Chackai)", "Godown 2 (Pettah)"
  code        String         @unique
  address     String
  batches     ItemBatch[]
  orderItems  OrderItem[]
  damageLogs  DamageAuditLog[]
  createdAt   DateTime       @default(now())
}

model User {
  id             String         @id @default(uuid())
  username       String         @unique
  fullName       String
  passwordHash   String         // Default demo password "demo123"
  role           UserRole
  phone          String
  createdOrders  SalesOrder[]   @relation("BillingAgent")
  verifiedOrders SalesOrder[]   @relation("InventoryChecker")
  deliveryTrips  DeliveryTrip[] @relation("DriverUser")
  createdAt      DateTime       @default(now())
}

model Customer {
  id                 String       @id @default(uuid())
  code               String       @unique
  name               String
  customerType       CustomerType
  gstin              String?
  address            String
  area               String
  pincode            String
  phone              String
  creditLimit        Decimal      @db.Decimal(12, 2)
  currentOutstanding Decimal      @db.Decimal(12, 2)
  creditDays         Int
  defaultPriceLevel  String       // "INSTITUTIONAL", "Cash & Carry", "Retail"
  orders             SalesOrder[]
  createdAt          DateTime     @default(now())
}

model StockItem {
  id           String      @id @default(uuid())
  sku          String      @unique
  name         String
  primaryUom   String      // "Kg", "Nos", "Pack", "Tin", "Roll"
  uomPrecision Int         @default(2) // 3 for decimal Kg (12.500), 2 for packs
  hsnCode      String
  gstRate      Decimal     @db.Decimal(5, 2) // 0.00, 5.00, 12.00, 18.00
  mrp          Decimal     @db.Decimal(10, 2)
  batches      ItemBatch[]
  prices       ItemPrice[]
  orderItems   OrderItem[]
  createdAt    DateTime    @default(now())
}

model ItemPrice {
  id          String    @id @default(uuid())
  itemId      String
  item        StockItem @relation(fields: [itemId], references: [id])
  priceLevel  String    // "INSTITUTIONAL", "Cash & Carry", "Retail"
  unitPrice   Decimal   @db.Decimal(10, 2)

  @@unique([itemId, priceLevel])
}

model ItemBatch {
  id                      String      @id @default(uuid())
  itemId                  String
  item                    StockItem   @relation(fields: [itemId], references: [id])
  godownId                String
  godown                  Godown      @relation(fields: [godownId], references: [id])
  batchNumber             String
  expiryDate              DateTime
  qtyPhysical             Decimal     @db.Decimal(12, 3)
  qtyReservedInProgress   Decimal     @default(0) @db.Decimal(12, 3)
  qtyQuarantinedDamaged   Decimal     @default(0) @db.Decimal(12, 3)
  orderItems              OrderItem[]
  damageLogs              DamageAuditLog[]
  createdAt               DateTime    @default(now())
  updatedAt               DateTime    @updatedAt

  @@unique([itemId, godownId, batchNumber])
}

model SalesOrder {
  id                    String       @id @default(uuid())
  orderNo               String       @unique // "ORD-2026-0001"
  invoiceNo             String?      @unique // "FW-05696/26-27" or "FR-03008/26-27"
  customerId            String
  customer              Customer     @relation(fields: [customerId], references: [id])
  billingAgentId        String
  billingAgent          User         @relation("BillingAgent", fields: [billingAgentId], references: [id])
  inventoryCheckerId    String?
  inventoryChecker      User?        @relation("InventoryChecker", fields: [inventoryCheckerId], references: [id])
  priceLevel            String
  status                OrderStatus  @default(DRAFT)
  deliveryRequired      Boolean      @default(true)
  deliveryTripId        String?
  deliveryTrip          DeliveryTrip? @relation(fields: [deliveryTripId], references: [id])
  tripStopPriority      Int?
  subtotal              Decimal      @default(0) @db.Decimal(12, 2)
  cgstAmount            Decimal      @default(0) @db.Decimal(12, 2)
  sgstAmount            Decimal      @default(0) @db.Decimal(12, 2)
  roundOff              Decimal      @default(0) @db.Decimal(6, 2)
  grandTotal            Decimal      @default(0) @db.Decimal(12, 2)
  paymentMode           String?      // "CASH", "UPI", "CREDIT", "CHEQUE"
  creditOverrideApproved Boolean     @default(false)
  creditOverrideBy      String?
  podPhotoUrl           String?
  discrepancyNote       String?
  items                 OrderItem[]
  createdAt             DateTime     @default(now())
  updatedAt             DateTime     @updatedAt
}

model OrderItem {
  id                String             @id @default(uuid())
  orderId           String
  order             SalesOrder         @relation(fields: [orderId], references: [id], onDelete: Cascade)
  itemId            String
  item              StockItem          @relation(fields: [itemId], references: [id])
  batchId           String?
  batch             ItemBatch?         @relation(fields: [batchId], references: [id])
  godownId          String
  godown            Godown             @relation(fields: [godownId], references: [id])
  requestedQty      Decimal            @db.Decimal(12, 3)
  verifiedQty       Decimal?           @db.Decimal(12, 3)
  unitPrice         Decimal            @db.Decimal(10, 2)
  gstRate           Decimal            @db.Decimal(5, 2)
  taxableAmount     Decimal            @db.Decimal(12, 2)
  cgstAmount        Decimal            @db.Decimal(12, 2)
  sgstAmount        Decimal            @db.Decimal(12, 2)
  lineTotal         Decimal            @db.Decimal(12, 2)
  isDiscrepancy     Boolean            @default(false)
  discrepancyReason DiscrepancyReason?
  discrepancyNotes  String?
}

model Vehicle {
  id              String         @id @default(uuid())
  regNumber       String         @unique // "KL-01-BR-7567"
  model           String         // "Tata Ace Gold"
  payloadCapacity Decimal        @db.Decimal(10, 2) // in Kg
  currentOdometer Decimal        @db.Decimal(10, 2)
  trips           DeliveryTrip[]
  createdAt       DateTime       @default(now())
}

model DeliveryTrip {
  id             String       @id @default(uuid())
  tripNumber     String       @unique // "TRIP-2026-0045"
  vehicleId      String
  vehicle        Vehicle      @relation(fields: [vehicleId], references: [id])
  driverId       String
  driver         User         @relation("DriverUser", fields: [driverId], references: [id])
  routeName      String
  startOdometer  Decimal?     @db.Decimal(10, 2)
  endOdometer    Decimal?     @db.Decimal(10, 2)
  totalDistance  Decimal?     @db.Decimal(10, 2)
  status         TripStatus   @default(STAGED)
  orders         SalesOrder[]
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
}

model DamageAuditLog {
  id             String         @id @default(uuid())
  godownId       String
  godown         Godown         @relation(fields: [godownId], references: [id])
  batchId        String
  batch          ItemBatch      @relation(fields: [batchId], references: [id])
  quantity       Decimal        @db.Decimal(12, 3)
  category       DamageCategory
  remarks        String?
  loggedBy       String
  loggedAt       DateTime       @default(now())
}
```

---

## 2. Executable Database Seeder (`server/src/prisma/seed.ts`)

```typescript
import { PrismaClient, UserRole, CustomerType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting Choice ERP Database Seeding...');

  // Clear existing demo tables in reverse order of foreign keys
  await prisma.damageAuditLog.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.salesOrder.deleteMany();
  await prisma.deliveryTrip.deleteMany();
  await prisma.vehicle.deleteMany();
  await prisma.itemPrice.deleteMany();
  await prisma.itemBatch.deleteMany();
  await prisma.stockItem.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.user.deleteMany();
  await prisma.godown.deleteMany();
  await prisma.company.deleteMany();

  // 1. COMPANIES & GODOWNS
  const fsCompany = await prisma.company.create({
    data: {
      code: 'FS',
      name: 'Food Solutions',
      gstin: '32AAJFF1122K1Z5',
    },
  });

  const ctlCompany = await prisma.company.create({
    data: {
      code: 'CTL',
      name: 'Choice Trade Links',
      gstin: '32AACCC9988L1Z3',
    },
  });

  const godown1 = await prisma.godown.create({
    data: {
      companyId: ctlCompany.id,
      code: 'GDN-CHK',
      name: 'Godown 1 (Chackai)',
      address: 'Chackai Bypass Road, Trivandrum',
    },
  });

  const godown2 = await prisma.godown.create({
    data: {
      companyId: fsCompany.id,
      code: 'GDN-PTT',
      name: 'Godown 2 (Pettah)',
      address: 'Pettah Industrial Estate, Trivandrum',
    },
  });

  // 2. USERS (Roles: B, I, D, A)
  const passwordHash = await bcrypt.hash('demo123', 10);

  const billingUser = await prisma.user.create({
    data: {
      username: 'anjali.billing',
      fullName: 'Anjali M (Billing)',
      role: UserRole.BILLING,
      phone: '9847011001',
      passwordHash,
    },
  });

  const inventoryUser = await prisma.user.create({
    data: {
      username: 'manoj.godown',
      fullName: 'Manoj K (Inventory)',
      role: UserRole.INVENTORY,
      phone: '9847022002',
      passwordHash,
    },
  });

  const driverSuresh = await prisma.user.create({
    data: {
      username: 'suresh.driver',
      fullName: 'Suresh Kumar (Driver)',
      role: UserRole.DRIVER,
      phone: '9847133003',
      passwordHash,
    },
  });

  const driverRajesh = await prisma.user.create({
    data: {
      username: 'rajesh.driver',
      fullName: 'Rajesh Nair (Driver)',
      role: UserRole.DRIVER,
      phone: '9847244004',
      passwordHash,
    },
  });

  const adminUser = await prisma.user.create({
    data: {
      username: 'arun.admin',
      fullName: 'Arun Varma (Supervisor)',
      role: UserRole.ADMIN,
      phone: '9847099999',
      passwordHash,
    },
  });

  // 3. VEHICLES
  const vehicleTata = await prisma.vehicle.create({
    data: {
      regNumber: 'KL-01-BR-7567',
      model: 'Tata Ace Gold (Mini-truck)',
      payloadCapacity: 1000.0,
      currentOdometer: 48250.0,
    },
  });

  const vehicleBolero = await prisma.vehicle.create({
    data: {
      regNumber: 'KL-01-CD-4512',
      model: 'Mahindra Bolero Maxi-Truck',
      payloadCapacity: 1500.0,
      currentOdometer: 31410.0,
    },
  });

  const vehicleDost = await prisma.vehicle.create({
    data: {
      regNumber: 'KL-01-BW-8821',
      model: 'Ashok Leyland Dost',
      payloadCapacity: 1250.0,
      currentOdometer: 62890.0,
    },
  });

  // 4. CUSTOMERS (Real Tally Archetypes)
  const customersData = [
    {
      code: 'CUST-001',
      name: 'SEABREEZE CAFE - UD',
      customerType: CustomerType.HORECA,
      gstin: '32AAJFO9812K1Z4',
      address: 'Near Cafe Coffee Day, Kuravankonam',
      area: 'Kuravankonam',
      pincode: '695003',
      phone: '9447102938',
      creditLimit: 300000.0,
      currentOutstanding: 286223.0,
      creditDays: 15,
      defaultPriceLevel: 'INSTITUTIONAL',
    },
    {
      code: 'CUST-002',
      name: 'ABC Food Services',
      customerType: CustomerType.HORECA,
      gstin: '32AAJFA4521K1Z8',
      address: 'Technopark Phase 1, Kazhakkoottam',
      area: 'Kazhakkoottam',
      pincode: '695581',
      phone: '9847123456',
      creditLimit: 500000.0,
      currentOutstanding: 492000.0,
      creditDays: 30,
      defaultPriceLevel: 'INSTITUTIONAL',
    },
    {
      code: 'CUST-003',
      name: 'THE JADE WOK',
      customerType: CustomerType.RETAIL,
      gstin: '32BBBPK8821L1Z2',
      address: 'MG Road, Statue Junction',
      area: 'Trivandrum Central',
      pincode: '695001',
      phone: '9744556677',
      creditLimit: 50000.0,
      currentOutstanding: 5835.0,
      creditDays: 7,
      defaultPriceLevel: 'Retail',
    },
    {
      code: 'CUST-004',
      name: 'Lulu Hypermarket (Kottiyam)',
      customerType: CustomerType.SUPERMARKET,
      gstin: '32AACCL2341M1Z1',
      address: 'National Highway 66, Kottiyam',
      area: 'Kollam / Kottiyam',
      pincode: '691571',
      phone: '9995123123',
      creditLimit: 2500000.0,
      currentOutstanding: 1420000.0,
      creditDays: 45,
      defaultPriceLevel: 'INSTITUTIONAL',
    },
    {
      code: 'CUST-005',
      name: 'Hotel Sea Pearl',
      customerType: CustomerType.HORECA,
      gstin: '32AAEFH6612M1Z3',
      address: 'Lighthouse Beach Road, Kovalam',
      area: 'Kovalam',
      pincode: '695527',
      phone: '9895001122',
      creditLimit: 300000.0,
      currentOutstanding: 120000.0,
      creditDays: 21,
      defaultPriceLevel: 'INSTITUTIONAL',
    },
    {
      code: 'CUST-006',
      name: 'CASH SALES (Counter)',
      customerType: CustomerType.WALKIN,
      gstin: null,
      address: 'Retail Billing Counter',
      area: 'Local',
      pincode: '695024',
      phone: '9000000000',
      creditLimit: 0.0,
      currentOutstanding: 0.0,
      creditDays: 0,
      defaultPriceLevel: 'Cash & Carry',
    },
    {
      code: 'CUST-007',
      name: 'Saatvik Foods (Blocked Overdue Demo)',
      customerType: CustomerType.HORECA,
      gstin: '32AADFS1122K1Z9',
      address: 'Pettah Junction',
      area: 'Pettah',
      pincode: '695024',
      phone: '9846098765',
      creditLimit: 100000.0,
      currentOutstanding: 115400.0, // Over limit & overdue
      creditDays: 15,
      defaultPriceLevel: 'INSTITUTIONAL',
    },
  ];

  for (const c of customersData) {
    await prisma.customer.create({ data: c });
  }

  // 5. STOCK ITEMS, DUAL-PRICES, AND BATCHES
  const itemsData = [
    {
      sku: 'CTL1001',
      name: 'Chicken Breast Boneless 2kg',
      primaryUom: 'Pack',
      uomPrecision: 0,
      hsnCode: '0207',
      gstRate: 5.0,
      mrp: 650.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 580.0 },
        { level: 'Cash & Carry', price: 620.0 },
        { level: 'Retail', price: 640.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'B-2610-CHK',
          expiryDate: new Date('2027-08-31'),
          qtyPhysical: 12.0, // Deliberately set to demo 12+5=17 shortage for orders of 20
        },
        {
          godownId: godown2.id,
          batchNumber: 'B-2610-PTT',
          expiryDate: new Date('2027-08-31'),
          qtyPhysical: 5.0,
        },
      ],
    },
    {
      sku: 'CTL1002',
      name: 'Chicken Nuggets 1kg',
      primaryUom: 'Pack',
      uomPrecision: 0,
      hsnCode: '1602',
      gstRate: 5.0,
      mrp: 340.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 290.0 },
        { level: 'Cash & Carry', price: 310.0 },
        { level: 'Retail', price: 325.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'NGT-101',
          expiryDate: new Date('2027-06-30'),
          qtyPhysical: 26.0,
        },
        {
          godownId: godown2.id,
          batchNumber: 'NGT-102',
          expiryDate: new Date('2027-06-30'),
          qtyPhysical: 14.0,
        },
      ],
    },
    {
      sku: 'MCC-9MM',
      name: 'MCCAIN FRENCH FRIES 9 MM-KG',
      primaryUom: 'Kg',
      uomPrecision: 3,
      hsnCode: '2004',
      gstRate: 5.0,
      mrp: 155.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 135.0 },
        { level: 'Cash & Carry', price: 141.0 },
        { level: 'Retail', price: 148.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'MC-881',
          expiryDate: new Date('2027-10-31'),
          qtyPhysical: 600.0,
        },
        {
          godownId: godown2.id,
          batchNumber: 'MC-882',
          expiryDate: new Date('2027-10-31'),
          qtyPhysical: 340.0,
        },
      ],
    },
    {
      sku: 'MILK-UHT',
      name: 'MILKY MIST UHT CREAM 1LTR',
      primaryUom: 'Nos',
      uomPrecision: 0,
      hsnCode: '0401',
      gstRate: 5.0,
      mrp: 270.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 245.0 },
        { level: 'Cash & Carry', price: 259.2 },
        { level: 'Retail', price: 265.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'MM-551',
          expiryDate: new Date('2027-04-30'),
          qtyPhysical: 80.0,
        },
        {
          godownId: godown2.id,
          batchNumber: 'MM-552',
          expiryDate: new Date('2027-04-30'),
          qtyPhysical: 45.0,
        },
      ],
    },
    {
      sku: 'FORT-SUN',
      name: 'FORTUNE FRYOLA SUN 1 LTR',
      primaryUom: 'Nos',
      uomPrecision: 0,
      hsnCode: '1512',
      gstRate: 5.0,
      mrp: 195.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 172.0 },
        { level: 'Cash & Carry', price: 180.0 },
        { level: 'Retail', price: 190.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'FT-901',
          expiryDate: new Date('2027-07-31'),
          qtyPhysical: 120.0,
        },
        {
          godownId: godown2.id,
          batchNumber: 'FT-902',
          expiryDate: new Date('2027-07-31'),
          qtyPhysical: 60.0,
        },
      ],
    },
    {
      sku: 'FRUIT-88',
      name: "FRUITOMAN'S 8X8 SAUCE-200 GM",
      primaryUom: 'Nos',
      uomPrecision: 0,
      hsnCode: '2103',
      gstRate: 12.0,
      mrp: 36.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 26.5 },
        { level: 'Cash & Carry', price: 28.8 },
        { level: 'Retail', price: 32.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'FM-110',
          expiryDate: new Date('2027-05-15'),
          qtyPhysical: 150.0,
        },
        {
          godownId: godown2.id,
          batchNumber: 'FM-111',
          expiryDate: new Date('2027-05-15'),
          qtyPhysical: 90.0,
        },
      ],
    },
    {
      sku: 'CUIS-MAYO',
      name: 'CUISINARY VALUE MAYO REGULAR 1KG',
      primaryUom: 'Kg',
      uomPrecision: 3,
      hsnCode: '2103',
      gstRate: 12.0,
      mrp: 145.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 120.0 },
        { level: 'Cash & Carry', price: 126.68 },
        { level: 'Retail', price: 135.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'CS-441',
          expiryDate: new Date('2027-03-31'),
          qtyPhysical: 45.0,
        },
        {
          godownId: godown2.id,
          batchNumber: 'CS-442',
          expiryDate: new Date('2027-03-31'),
          qtyPhysical: 30.0,
        },
      ],
    },
    {
      sku: '2M-WHITE',
      name: '2M WHITE COMPOUND CHIPS 1KG',
      primaryUom: 'Kg',
      uomPrecision: 3,
      hsnCode: '1806',
      gstRate: 18.0,
      mrp: 290.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 245.0 },
        { level: 'Cash & Carry', price: 257.14 },
        { level: 'Retail', price: 275.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: '2M-771',
          expiryDate: new Date('2027-09-30'),
          qtyPhysical: 35.0,
        },
        {
          godownId: godown2.id,
          batchNumber: '2M-772',
          expiryDate: new Date('2027-09-30'),
          qtyPhysical: 20.0,
        },
      ],
    },
    {
      sku: 'EXP-TEST',
      name: 'PAGRO GREEN PEAS-1KG (Near-Expiry Alert)',
      primaryUom: 'Kg',
      uomPrecision: 3,
      hsnCode: '0710',
      gstRate: 5.0,
      mrp: 120.0,
      prices: [
        { level: 'INSTITUTIONAL', price: 100.0 },
        { level: 'Cash & Carry', price: 107.95 },
        { level: 'Retail', price: 115.0 },
      ],
      batches: [
        {
          godownId: godown1.id,
          batchNumber: 'EXP-BATCH-09',
          expiryDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000), // Expiring in 10 days
          qtyPhysical: 8.0,
        },
      ],
    },
  ];

  for (const item of itemsData) {
    const createdItem = await prisma.stockItem.create({
      data: {
        sku: item.sku,
        name: item.name,
        primaryUom: item.primaryUom,
        uomPrecision: item.uomPrecision,
        hsnCode: item.hsnCode,
        gstRate: item.gstRate,
        mrp: item.mrp,
      },
    });

    for (const p of item.prices) {
      await prisma.itemPrice.create({
        data: {
          itemId: createdItem.id,
          priceLevel: p.level,
          unitPrice: p.price,
        },
      });
    }

    for (const b of item.batches) {
      await prisma.itemBatch.create({
        data: {
          itemId: createdItem.id,
          godownId: b.godownId,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          qtyPhysical: b.qtyPhysical,
        },
      });
    }
  }

  console.log('✅ Choice ERP Database Seeded Successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
```

---

## 3. Phase-1 MVP Schema & Seed Additions

The frontend MVP (`client/src/types`, `client/src/data/seed.ts`) adds the following on top of §1–§2. Every addition is additive, so the Phase 2 Prisma schema can take them without changing anything in §1.

### 3.1 Schema additions

```prisma
enum OrderStatus   { /* … §1 values … */ CREDIT_HOLD }        // frontend-ui-spec.md §4.9
enum OrderPriority { URGENT STANDARD }                        // PRD I.1 picking priority
enum CreditStatus  { APPROVED WARNED BLOCKED OVERRIDDEN }     // blueprint sales_orders.credit_status
enum TenderMode    { CASH UPI CARD BANK CHEQUE }              // blueprint Module D split payments

model Company {
  // … §1 fields …
  stateCode   String   // "32" — supplier state for place of supply
  address     String
  city        String
  phone       String
  email       String
  fssai       String
  bankName    String
  bankAccount String
  bankIfsc    String
}

model Customer {
  // … §1 fields …
  stateCode String          // GST state code (first two digits of GSTIN when registered)
  bills     CustomerBill[]
}

/// Bill-wise outstanding (Tally "Bill-wise Details"); drives overdue ageing.
model CustomerBill {
  id         String   @id @default(uuid())
  customerId String
  customer   Customer @relation(fields: [customerId], references: [id])
  ref        String   // invoice number, e.g. "FW-05695/26-27"
  billDate   DateTime @db.Date
  dueDate    DateTime @db.Date   // billDate + customer.creditDays
  amount     Decimal  @db.Decimal(12, 2)
  pending    Decimal  @db.Decimal(12, 2)
  orderId    String?
}

model SalesOrder {
  // … §1 fields …
  priority             OrderPriority @default(STANDARD)
  wantedBy             DateTime      @db.Date
  placeOfSupply        String        // buyer state code
  isInterState         Boolean       @default(false)
  igstAmount           Decimal       @default(0) @db.Decimal(12, 2)
  extraCharges         Decimal       @default(0) @db.Decimal(12, 2)
  amountReceived       Decimal       @default(0) @db.Decimal(12, 2)
  creditAmount         Decimal       @default(0) @db.Decimal(12, 2)  // on-account portion
  creditStatus         CreditStatus?
  creditReasons        String[]
  creditRequestNote    String?       // billing's reason shown to the supervisor
  creditOverrideNote   String?
  creditApprovedAmount Decimal?      @db.Decimal(12, 2)
  invoicedAt           DateTime?
  dueDate              DateTime?     @db.Date
  paymentReference     String?
  podReceiverName      String?
  podNotes             String?
  podGeo               String?
  deliveredByDriverId  String?       // PRD §1 traceability mandate
  deliveredAt          DateTime?
  discrepancyFlaggedAt DateTime?
  receipts             Receipt[]
}

model OrderItem {
  // … §1 fields …
  igstAmount  Decimal @default(0) @db.Decimal(12, 2)
  reservedQty Decimal @default(0) @db.Decimal(12, 3)  // what this line holds in qtyReservedInProgress
}

/// Auto-receipt for every non-credit settlement (counter or driver).
model Receipt {
  id         String             @id @default(uuid())
  receiptNo  String             @unique   // "RCT-00001/26-27"
  orderId    String
  order      SalesOrder         @relation(fields: [orderId], references: [id])
  customerId String
  total      Decimal            @db.Decimal(12, 2)
  change     Decimal            @default(0) @db.Decimal(12, 2)
  context    String             // "COUNTER" | "DELIVERY"
  createdBy  String
  createdAt  DateTime           @default(now())
  components ReceiptComponent[]
}

model ReceiptComponent {
  id        String     @id @default(uuid())
  receiptId String
  receipt   Receipt    @relation(fields: [receiptId], references: [id], onDelete: Cascade)
  mode      TenderMode
  amount    Decimal    @db.Decimal(12, 2)
  reference String?
}

model DeliveryTrip {
  // … §1 fields …
  startedAt DateTime?
  closedAt  DateTime?
}

/// Blueprint Module L — immutable activity log.
model AuditEvent {
  id      String   @id @default(uuid())
  at      DateTime @default(now())
  userId  String
  orderId String?
  action  String
  detail  String
}

/// Blueprint Module M — single-row rules table.
model Settings {
  id               Int     @id @default(1)
  creditWarnPct    Decimal @default(80)    // Stage 1 Warn threshold (% of limit)
  overdueGraceDays Int     @default(30)    // Stage 2 Block when a bill is overdue longer
  ewayThreshold    Decimal @default(0)     // dispatched invoices above this get an e-Way Bill; 0 = every dispatched bill (14 Oct)
  companyStateCode String  @default("32")
  invoicingCompanyCode String @default("CTL") // all invoices & receipts issued by Choice Trade Links for now
  nearExpiryDays   Int     @default(30)
}
```

### 3.2 Seed additions

| Data | Values |
| :--- | :--- |
| Company print details | State `32`, address, city Thiruvananthapuram, phone, e-mail, FSSAI, PAN, bank and branch. Choice Trade Links carries its real master with GSTIN, PAN and account number masked; Food Solutions is still demo placeholders (see §3.7). |
| Customer `stateCode` | `32` (Kerala) for CUST-001 … CUST-007 |
| New customer **CUST-008** | `Cape Comorin Caterers (Inter-State IGST Demo)`, HORECA, GSTIN `33AAKFC4471M1Z6`, Nagercoil (Tamil Nadu, state `33`), limit ₹2,00,000, outstanding ₹45,000, 21 days, Cash & Carry (every customer's default since C1, §3.8) |
| Bill-wise opening balances | For each customer, the bills add up to `currentOutstanding`. Bill dates are relative to seed time, so the ageing looks the same on any demo day. SEABREEZE's `FW-05695/26-27` (₹16,924) is its most recent opening bill (DEMO; A1 renumbers it `CW-05695`). |
| Settings | warn 80%, grace 30 days, e-Way threshold `0` (every dispatched bill), supplier state `32`, invoicing company `CTL` (Choice Trade Links issues every invoice, whichever godown ships), near-expiry 30 days |
| Number series (next to mint) | `FW-05696/26-27`, `FR-03009/26-27` (Tally already used FR-03008), `RCT-00001/26-27`, `DC-00001/26-27`; editable by the supervisor under Document numbering (§3.7) |

Credit standing that results from the seeded bills:

| Customer | Outstanding / Limit | Overdue | Standing |
| :--- | :--- | :--- | :--- |
| SEABREEZE CAFE - UD | ₹2,86,223 / ₹3,00,000 | ₹1,70,849 (oldest 12 days) | Warn |
| ABC Food Services | ₹4,92,000 / ₹5,00,000 | ₹1,40,000 (8 days) | Warn |
| THE JADE WOK | ₹5,835 / ₹50,000 | — | Good |
| Lulu Hypermarket (Kottiyam) | ₹14,20,000 / ₹25,00,000 | ₹2,90,000 (7 days) | Warn |
| Hotel Sea Pearl | ₹1,20,000 / ₹3,00,000 | — | Good |
| CASH SALES (Counter) | cash only | — | Good |
| Saatvik Foods | ₹1,15,400 / ₹1,00,000 | ₹1,15,400 (oldest 47 days) | Block |
| Cape Comorin Caterers | ₹45,000 / ₹2,00,000 | — | Good |

### 3.3 Phase A schema additions (dashboard, collections, counter closing)

Additive again: nothing above changes meaning.

```prisma
enum UserRole { /* … §1 values … */ MANAGEMENT }              // MD persona, blueprint Module K

model StockItem {
  // … §1 fields …
  lastPurchaseRate Decimal @default(0) @db.Decimal(10, 2)  // blueprint inventory_ledger.last_purchase_rate; DEMO estimate until Tally sync
  reorderLevel     Decimal @default(0) @db.Decimal(12, 3)  // low-stock alert, available qty across all godowns
}

model Receipt {
  // … §3.1 fields …
  orderId     String?            // null for a collection against old bills
  context     String             // "COUNTER" | "DELIVERY" | "COLLECTION"
  allocations BillAllocation[]
}

/// Part of a collection receipt settled against one bill-wise entry (Module H).
model BillAllocation {
  id        String       @id @default(uuid())
  receiptId String
  receipt   Receipt      @relation(fields: [receiptId], references: [id], onDelete: Cascade)
  billId    String
  bill      CustomerBill @relation(fields: [billId], references: [id])
  ref       String       // bill number, e.g. "FW-04987/26-27"
  amount    Decimal      @db.Decimal(12, 2)
}

/// One flagged pick line (PRD I.2), kept after billing adjusts the order. Feeds discrepancy stats.
model PickDiscrepancy {
  id           String            @id @default(uuid())
  orderId      String
  itemId       String
  batchId      String?
  godownId     String
  reason       DiscrepancyReason
  requestedQty Decimal           @db.Decimal(12, 3)
  verifiedQty  Decimal           @db.Decimal(12, 3)
  checkerId    String
  at           DateTime          @default(now())
}

/// Driver cash received at the billing counter after a trip closes (Module H).
model CashHandover {
  id         String   @id @default(uuid())
  tripId     String   @unique
  driverId   String
  expected   Decimal  @db.Decimal(12, 2)   // cash on the trip's delivery receipts
  amount     Decimal  @db.Decimal(12, 2)   // cash actually received
  note       String?                       // required when amount ≠ expected
  receivedBy String
  at         DateTime @default(now())
}

/// Daily counter closing (blueprint counter_closings). One per counter per business day.
model CounterClosing {
  id              String   @id @default(uuid())
  date            DateTime @db.Date
  counterId       String   // "COUNTER-01"
  closedBy        String
  closedAt        DateTime @default(now())
  openingFloat    Decimal  @db.Decimal(12, 2)  // previous closing's carryForward, else settings.counterOpeningFloat
  cashSales       Decimal  @db.Decimal(12, 2)  // cash parts of counter-sale receipts
  cashCollections Decimal  @db.Decimal(12, 2)  // cash parts of collections against old bills
  driverCash      Decimal  @db.Decimal(12, 2)  // handovers received that day
  expenses        Json     // [{ note, amount }]
  expectedCash    Decimal  @db.Decimal(12, 2)  // float + sales + collections + driver − expenses
  denominations   Json     // { "500": 65, "200": 2, … }
  countedCash     Decimal  @db.Decimal(12, 2)  // Σ(count × denomination)
  variance        Decimal  @db.Decimal(12, 2)  // counted − expected (+ excess / − shortage)
  cashHandedToMd  Decimal  @db.Decimal(12, 2)  // A4: renamed cashToOffice (§3.16)
  carryForward    Decimal  @db.Decimal(12, 2)  // counted − handed to MD = tomorrow's float
  notes           String?  // required when variance ≠ 0
  @@unique([counterId, date])
}

model Settings {
  // … §3.1 fields …
  counterOpeningFloat Decimal @default(2000) // blueprint counter-closing example float
}
```

### 3.4 Phase A seed additions

| Data | Values |
| :--- | :--- |
| New users | `usr-mohan` **Mohan Krishnan (MD)**, role `MANAGEMENT`; `usr-divya` **Divya R (Counter)**, `BILLING`; `usr-biju` **Biju Thomas (Inventory)**, `INVENTORY`. **Demo names.** The persona bar still acts as Anjali and Manoj for billing and godown. |
| Item cost (estimate) | `lastPurchaseRate`: CTL1001 512 · CTL1002 252 · MCC-9MM 117.50 · MILK-UHT 214 · FORT-SUN 151 · FRUIT-88 22.40 · CUIS-MAYO 103 · 2M-WHITE 214 · EXP-TEST 84 — **demo values**, about 85–88% of the institutional rate |
| Reorder levels | CTL1001 20 · CTL1002 25 · MCC-9MM 300 · MILK-UHT 60 · FORT-SUN 80 · FRUIT-88 100 · CUIS-MAYO 40 · 2M-WHITE 40 · EXP-TEST 10. Chicken Breast (17) and the green peas (8) start below. |
| Settings | `counterOpeningFloat` ₹2,000 |
| Storage | the browser store moves to `choice-erp-mvp-db-v3`, so older saved demo data is ignored |

**Demo history (`client/src/data/demoHistory.ts`, not part of the production seed).** The frontend
demo layers 30 days of simulated activity on top of the seed: roughly 250–300 invoices (walk-in counter
sales, HoReCa and retail deliveries, Lulu twice a week), their receipts, 44 closed trips, settled
credit bills with their collection receipts, a few pick discrepancies, credit overrides and damage
write-offs, daily cash handovers and counter closings. Rules it keeps:

* Nothing is dated today; Sundays are skipped.
* Every historical credit invoice is settled, so the open bills are still exactly the §3.2 opening balances and add up to `currentOutstanding`.
* Stock and vehicle odometers are untouched (trips are laid out backwards from the current odometer); history write-offs count as already disposed of, not as current quarantine.
* Numbering stays below what the demo script mints next: FW < 05696 and FR < 03009 (skipping the opening-bill numbers), TRIP-2026-0001…0044. Orders and receipts carry an `H` marker (`ORD-2026-H001`, `RCT-H0001/26-27`).
* Every closing hands everything above the ₹2,000 float to the MD, so each day, including today, opens on ₹2,000.

### 3.5 Phase B schema additions (activity log, reports, godown alerts)

Additive only. Reports and alerts are read models over existing tables, so they add no tables; the audit trail gains links to the records an action touched (in the frontend they sit together in `AuditEvent.refs`).

```prisma
model AuditEvent {
  // … §3.1 fields (id, at, userId, orderId, action, detail) …
  // What else the action touched (blueprint Module L "affected document ID"). Ids only: receipt,
  // trip and batch numbers are looked up when the log is read, so renumbering never rewrites history.
  customerId String?   // COLLECTION
  tripId     String?   // MANIFEST_CREATED, ASSIGNED_TO_VEHICLE, TRIP_STARTED, OUT_FOR_DELIVERY, DELIVERED, TRIP_CLOSED, CASH_HANDOVER
  receiptId  String?   // COUNTER_SALE, COUNTER_COMPLETE, DELIVERED (cash on delivery), COLLECTION
  batchId    String?   // DAMAGE_LOGGED
  closingId  String?   // COUNTER_CLOSED, CASH_VARIANCE
  @@index([at])
  @@index([userId, at])
}
// Append-only: the API exposes no update or delete for AuditEvent, and the Phase 2 database
// role used by the app should be granted INSERT and SELECT only on this table.
```

* **New audit actions.** `MANIFEST_CREATED`, written by billing when a trip is created, with the route, vehicle, driver and invoice numbers. `TRIP_STARTED`, written by the driver, with the start odometer and the number of stops. Both are trip-level entries written after the per-order `ASSIGNED_TO_VEHICLE` / `OUT_FOR_DELIVERY` entries.
* **Areas** (activity-log grouping, not stored):
  * Orders
  * Credit control
  * Godown picking
  * Damage & quarantine
  * Counter sales
  * Dispatch
  * Driver & delivery
  * Collections
  * Cash & counter
  * Rules & settings

  The mapping from action to area is in `client/src/services/activity.ts`.
* **Order status before → after** is not stored. It is replayed from each order's own entries in time order, so older entries get it too.
* **Storage**: the browser store moves to `choice-erp-mvp-db-v4`, so older saved demo data (without the links) is ignored. The demo history writes the same links and the two new trip entries.

### 3.6 Phase B add-on: e-Invoice, e-Way Bill & G2G delivery challans (14 Oct)

Additive. Business rules: e-Way Bill on every dispatched bill (threshold `0`), e-Invoice for B2B buyers, delivery challan only for godown-to-godown transfers. Numbers are DEMO series until the GSP / EWB API is connected (Phase 2).

```prisma
model Godown   { /* … */ pincode String }                       // dispatch-from on e-Way Bills
model Customer { /* … */ distanceKm Int }                       // road km from the godowns (e-Way Bill validity)

model SalesOrder {
  // … existing fields …
  irn          String?  @unique   // SHA-256(supplier GSTIN + FY + "INV" + invoice no.)
  ackNo        String?
  ackDate      DateTime?
  signedQr     String?            // IRP signed QR (JWT); DEMO: unsigned token
  ewayBill     EwayBill?
}

model EwayBill {
  id             String   @id @default(uuid())
  ewbNo          String   @unique           // 12 digits
  generatedAt    DateTime
  validUpto      DateTime                   // 1 day per 200 km or part, ending at midnight
  docType        EwbDocType                 // INV | CHL
  docNo          String                     // invoice or challan number
  fromGodownId   String
  distanceKm     Int
  vehicleNo      String                     // Part B, e.g. KL01BR7567
  partBUpdatedAt DateTime
  orderId        String?  @unique
  transferId     String?  @unique
}

model StockTransfer {
  id           String   @id @default(uuid())
  challanNo    String   @unique             // DC-00001/26-27
  fromGodownId String
  toGodownId   String
  vehicleId    String
  totalValue   Decimal                      // at last purchase rate; no tax (same GSTIN)
  notes        String?
  status       TransferStatus               // IN_TRANSIT | RECEIVED
  createdBy    String
  createdAt    DateTime @default(now())
  receivedBy   String?
  receivedAt   DateTime?
  lines        StockTransferLine[]
  ewayBill     EwayBill?
}

model StockTransferLine {
  id         String  @id @default(uuid())
  transferId String
  itemId     String
  batchId    String                         // source batch
  toBatchId  String?                        // batch credited at the destination on receipt
  qty        Decimal
  value      Decimal
}
```

* **Number series:** `ACK`, `EWB` and `DC` join `FW` / `FR` / `RCT`. The 30-day demo history uses the first Ack and e-Way Bill numbers, in invoice order, so live documents continue after them. `DC` starts at `DC-00001`.
* **Stock rule for transfers:**
  * On dispatch, `qty_physical` at the source drops by the moved quantity, which must be ≤ available.
  * In transit, the stock sits in no godown.
  * On receipt, it is added to the destination batch with the same batch number, which is created if missing and keeps the expiry.
* **Audit actions:**
  * `EINVOICE_GENERATED` and `EWAY_BILL_GENERATED` (order-level; the trip is in `refs`)
  * `TRANSFER_DISPATCHED` and `TRANSFER_RECEIVED`, with `refs.transferId` and `refs.batchId`
* **Seed:**
  * both godowns get pincode `695024`
  * customer distances: Kuravankonam 7, Kazhakkoottam 11, Statue 5, Kottiyam 62, Kovalam 14, counter/Pettah 3, Nagercoil 86 km
  * `ewayThreshold: 0`
  * `transfers: []`
* **Storage:** the browser store moves to `choice-erp-mvp-db-v5`.

### 3.7 Company master & go-live document numbering (16 Oct)

Additive. Two supervisor screens under **Rules & settings**, so the go-live details change without a developer.

```prisma
model Company {
  // … §1 / §3.1 fields …
  pan        String   // equals GSTIN characters 3–12 when both are unmasked
  bankBranch String
}
```

* **Company master** (`/admin/settings/company`; ADMIN edits, MANAGEMENT views). Edits every Company field except `id` and `code`. Validation (`companyInputSchema` in `services/schemas.ts`):
  * GSTIN: 15 characters, starts with `stateCode`, and the check digit passes. Check digit, base 36: for each of the first 14 characters, value × (1 at even index, 2 at odd); sum the quotient and remainder of each product ÷ 36; check = (36 − sum mod 36) mod 36.
  * PAN `[A-Z]{5}[0-9]{4}[A-Z]`, equal to GSTIN characters 3–12 when both are unmasked.
  * IFSC `^[A-Z]{4}0[A-Z0-9]{6}$`; FSSAI 14 digits; bank account 6–18 digits.
  * **Masked values:** a GSTIN, PAN or account number containing `*` skips the format / checksum rules and is accepted only if it equals the stored value — so the masked seed can be saved back unchanged, but never edited into another masked value.
  * Changing the invoicing company's state code also updates `settings.companyStateCode` (place of supply).
* **Document numbering** (`/admin/settings/numbering`; ADMIN only). Sets the next number for `FW`, `FR`, `RCT` and `DC`, with a preview (e.g. `FR-03009/26-27`). Guard: the new value must be greater than the highest number already used in that series for the current financial year — order invoice numbers, bill-wise `bills.ref` (opening balances included, e.g. FW-05695, FR-02961), receipt numbers and challan numbers. Integers 1–99999.
* **Audit actions** (area *Rules & settings*):
  * `COMPANY_UPDATED` — lists the changed field **names** only (e.g. `Choice Trade Links: GSTIN, PAN updated`). Values never reach the activity log or its CSV.
  * `NUMBERING_CHANGED` — e.g. `FR next 3009 → 3150`.
* **Seed:**
  * Choice Trade Links: GSTIN `32AAAPX****F1Z3`, PAN `AAAPX****F`, phone `0471-2474799, 8590947470`, e-mail `ctltvm@gmail.com`, FSSAI `11318001001900`, South Indian Bank, Kumarapuram branch, A/c `************0007`, IFSC `SIBL0000773`. GSTIN, PAN and account are masked in the repo and on the public demo; full values typed into the Company master stay in that browser's local storage only. Phone, e-mail, FSSAI and IFSC print on every invoice and are real.
  * Food Solutions keeps DEMO placeholders, with `pan` and `bankBranch` added (its placeholder GSTIN now carries a valid check digit, `32AAJFF1122K1ZT`).
  * `series.FR` starts at **3009**: Tally shows FR-03008/26-27 already saved on 8 Oct and FW-05695 as the last institutional voucher. `FW` stays 5696. Demo history stays below FR-03009.
* **Printing:** the invoice footer always shows the company PAN with the bank, branch, account and IFSC.
* **Storage:** the browser store moves to `choice-erp-mvp-db-v6`.

### 3.8 C1: security load check, release, recheck, edits until release, driver cheques (22 Oct)

Additive. The dispatch flow splits in three: billing **assigns** verified orders to a vehicle (no documents), **security** checks the load, and billing **releases** the trip, which is when invoices, IRNs, e-Way Bills and credit charges are created.

```prisma
enum UserRole {
  // … BILLING, INVENTORY, DRIVER, ADMIN, MANAGEMENT …
  SECURITY            // gate load check
}

enum OrderStatus {
  // … §1 / §3.1 values …
  RECHECK             // back with the godown to re-verify every line
  LOADING             // on an assigned truck, waiting for (or under) the security check
  LOAD_CHECKED        // security signed the load off; billing may release
  // ASSIGNED_TO_VEHICLE now means "released": invoiced, IRN and e-Way Bill minted
}

enum TripStatus {
  LOADING             // assigned, goods going on the truck
  LOAD_CHECKED        // security signed off
  STAGED              // released by billing; the driver may start
  OUT_FOR_DELIVERY
  TRIP_CLOSED
  CANCELLED           // every order was revoked before release
}

model OrderItem {
  // … §1 / §3.1 fields …
  loaded      Boolean  @default(false)   // security ticked this line as loaded
}

model SalesOrder {
  // … §1 / §3.1 fields …
  recheckReason       String?
  recheckRequestedBy  String?   // user id: godown, billing or security
  recheckRequestedAt  DateTime?
}

model DeliveryTrip {
  // … §1 / §3.1 fields …
  loadCheckedBy  String?     // security user who signed off
  loadCheckedAt  DateTime?
  releasedBy     String?     // billing user who released (documents minted)
  releasedAt     DateTime?
}

// Receipt components (Json) gain an optional cheque block for driver cheques:
// { mode: 'CHEQUE', amount, reference: '<6-digit cheque no.>',
//   cheque: { bankName, chequeDate: 'YYYY-MM-DD', photoUrl } }

model AuditEvent {
  // … §3.5 fields …
  status  OrderStatus?   // the order's status right after the entry (replayed by the activity log)
}
```

* **Lifecycle.** VERIFIED → *assign* → LOADING → *security ticks every line and signs off* → LOAD_CHECKED → *release* → ASSIGNED_TO_VEHICLE → *trip start* → OUT_FOR_DELIVERY → DELIVERED. Stock stays in `qtyReservedInProgress` until release, which bills it (§5 of `claude.md`). Vehicle and driver are busy from assignment.
* **Recheck.** Godown, billing or security can send a VERIFIED, LOADING or LOAD_CHECKED order back with a reason; security's *flag* on one line (short with the count on the truck, or missing) does the same. The godown re-verifies every line; a clean result returns the order to dispatch staging (VERIFIED) or to its truck (LOADING, ticks cleared). A confirmed shortage takes the existing discrepancy route.
* **Edits until release.** Any status before release can be edited (DRAFT … LOAD_CHECKED; a counter pickup until it is paid). A line that keeps its item, godown and quantity keeps its batch, reservation, verification and tick (a rate change only re-prices it); changed and new lines are re-reserved FEFO and re-picked; removed lines release their stock. An order on a truck stays on it and security re-checks it. A higher total re-runs the credit check (an approved override covers up to `creditApprovedAmount`). **Revoke** takes an order off a truck before release and back to VERIFIED; a trip with no orders left becomes CANCELLED. After release, edit, recheck and revoke are refused.
* **Driver cheques.** Delivery collection accepts `CHEQUE` with a 6-digit number, bank, date and a mandatory photo (compressed like the POD). Cheques never count as driver cash: `tripCash` and the counter's expected cash are cash only; the handover card lists the trip's cheques for checking.
* **Audit actions.** New area *Security & loading*: `ASSIGNED_FOR_LOADING`, `TRIP_ASSIGNED`, `RECHECK_REQUESTED`, `LOAD_LINE_FLAGGED`, `LOAD_RECHECK`, `LOAD_CHECKED`, `TRIP_LOAD_CHECKED`, `REVOKED_FROM_TRIP`, `TRIP_CANCELLED`. Dispatch: `ASSIGNED_TO_VEHICLE` (now *Invoiced & released*) and `TRIP_RELEASED` (replaces `MANIFEST_CREATED`). Orders: `RESTAGED`. Security's line ticks are saved but not audited one by one; the sign-off is.
* **Seed:**
  * New user `usr-security`, **Vinod S (Security)**, role `SECURITY` (DEMO placeholder name).
  * **Every customer's `defaultPriceLevel` is `Cash & Carry`** (was INSTITUTIONAL for HoReCa and supermarkets, Retail for THE JADE WOK). Billing can still pick another level per order.
  * The 30-day demo history prices each order at its customer's default level and records each trip's assignment, load check (by Vinod S) and release, so stage times and the activity log replay the same way as live trips.
* **Storage:** the browser store moves to `choice-erp-mvp-db-v7`.

### 3.9 C2: several roles per person, trip collectors, the change float, handovers, crew board, product codes (22 Oct)

Additive, except that `User.role` becomes a list and the counter closing drops its carried-forward float.

```prisma
model User {
  // … §1 fields, without `role` …
  roles  UserRole[]          // at least one; roles[0] is the primary role shown where one label fits
}

model AuditEvent {
  // … §3.5 / §3.8 fields …
  role  UserRole?           // the role the person acted as (older entries: their primary role)
}

model StockItem {
  // … §1 / §3.3 fields …
  shortCode  String?  @unique   // exactly 3 letters A–Z, stored upper case
}

model SalesOrder {
  // … §1 / §3.1 / §3.8 fields …
  billingOwnerId  String?   // clerk responsible at billing stages after a handover (null = billingAgentId)
  pickerId        String?   // godown person who claimed the pick / recheck (cleared once verified)
}

model DeliveryTrip {
  // … §1 / §3.8 fields …
  securityId   String?    // security person who claimed the load check
  collectorId  String?    // who receives the driver's cash; null = the billing counter
}

model CashHandover {
  // … §3.3 fields (step 1: driver → collector: expected, amount, note, receivedBy, at) …
  collectorId        String?
  billingAmount      Decimal?   // step 2: what billing received (same as amount when billing collected)
  billingNote        String?
  billingReceivedBy  String?
  billingAt          DateTime?  // null while a collector holds the cash
}

model CounterOpening {          // the change float counted at the start of a business day
  id             String   @id
  date           String   // YYYY-MM-DD, one per day
  counterId      String
  changeFloat    Decimal  // settings.changeFloat at opening; closing must set aside exactly this
  denominations  Json     // { "100": 20, "50": 20, "20": 25, "10": 50 }
  openedBy       String
  openedAt       DateTime
}

model CounterClosing {
  // … §3.3 fields, minus openingFloat and carryForward …
  changeFloat         Decimal  // set aside, outside the books
  floatDenominations  Json     // must total changeFloat
  // expectedCash, denominations, countedCash, variance: collected cash only
  // cashHandedToMd = countedCash
}

enum DutyKind { ORDER_BILLING  PICK  LOAD_CHECK  TRIP }
enum HandoverStatus { PENDING  ACCEPTED  DECLINED  FORCED }

model HandoverRequest {
  id            String          @id
  kind          DutyKind
  orderId       String?         // ORDER_BILLING, PICK
  tripId        String?         // LOAD_CHECK, TRIP
  fromUserId    String
  toUserId      String
  reason        String
  status        HandoverStatus
  requestedAt   DateTime
  decidedBy     String?
  decidedAt     DateTime?
  decisionNote  String?         // decline reason or the supervisor's note when forcing
}

model Settings {
  // … §3.3 fields, minus counterOpeningFloat …
  changeFloat  Decimal  @default(4000)
}
```

* **Roles.** Role gates check the roles a person holds (`requireRole`); ADMIN and MANAGEMENT keep their access to every screen. The app sends the acting role with each call (as a request header would) and audit entries record it: the role the gate accepted, else the acting role if held, else the primary role. **Staff & roles** (supervisor) ticks roles per person; at least one is required, MANAGEMENT can be neither granted nor removed there, and a supervisor cannot remove their own supervisor role. Logged as `ROLES_CHANGED`.
* **Trip collector (point 10).** Billing picks the collector at assignment: the billing counter (default, `null`) or any staff member except billing (who *is* the counter), the trip's driver and the MD. A named collector receives the cash (and checks the cheques) after the trip closes, with a note for any difference (`CASH_HANDOVER`); it is then in their custody until billing confirms receipt from them, again with a note for any difference (`COLLECTOR_CASH_RECEIVED`). Only cash billing has received counts in the counter closing. The MD dashboard lists cash held per person: drivers, and collectors who have not handed it over.
* **Change float (point 14).** `settings.changeFloat` (₹4,000, editable; a new amount applies from the next opening) replaces the carried-forward opening float. The clerk counts it by denomination to open the counter (`COUNTER_OPENED`, must total the float) and sets it aside by denomination at closing (must total the day's float). Expected cash = counter cash sales + old-bill collection cash + driver cash received by billing − cash expenses; variance is on collected cash only; handed to MD = counted collected cash. The float never reaches the books, reports or dashboard cash figures.
* **Handovers (point 16).** One light responsible-person field per stage: billing stages (DRAFT, CREDIT_HOLD, DISCREPANCY_FLAGGED, VERIFIED) → `billingOwnerId ?? billingAgentId`, needs BILLING; pick / recheck → `pickerId` (claimed), needs INVENTORY; load check (trip LOADING) → `securityId` (claimed, or by the first tick), needs SECURITY; trip before start → `driverId`, needs DRIVER and a driver with no other open trip. The responsible person asks a named colleague with a reason; the receiver accepts or declines; the supervisor can force a pending request. The MD can neither send nor receive. Acceptance re-checks every rule. A claimed pick or load check can only be worked by that person. Audit: `PICK_CLAIMED`, `LOAD_CHECK_CLAIMED`, `HANDOVER_REQUESTED`, `HANDOVER_ACCEPTED`, `HANDOVER_DECLINED`, `HANDOVER_FORCED` (new area *Staff & handovers*, with `ROLES_CHANGED`).
* **Crew board (point 15).** A read model, not a table: today's orders and trips grouped by stage (waiting for pick, recheck, verified/staging, loading, load checked, released, on the road, delivered) with customer, area, phone, vehicle, driver and trip number, each order's item lines (code, name, quantity — verified once picked, with the ordered quantity when it differs — and godown) and each trip's load list summed per product, built field by field so it carries no prices, totals, credit or balances.
* **Product codes (point 17).** Billing staff or the supervisor set or clear `shortCode` (`SHORTCODE_SET`); **Suggest** derives an unused code from the name (initials first). The product search matches the code, name or SKU and puts an exact code match first.
* **Seed:**
  * **Biju Thomas** holds `['INVENTORY', 'SECURITY']`; everyone else keeps one role.
  * Product codes: CTL1001 `CBB`, CTL1002 `CNG`, MCC-9MM `MFF`, MILK-UHT `MMC`, FORT-SUN `FFS`, FRUIT-88 `FSC`, CUIS-MAYO `CVM`, 2M-WHITE `WCC`, EXP-TEST `PGP`.
  * `settings.changeFloat = 4000`.
  * The 30-day demo history opens every day with the ₹4,000 float (₹100 × 20, ₹50 × 20, ₹20 × 25, ₹10 × 50), closes it on the new model (expenses only out of takings, all collected cash to the MD), sends every trip's cash straight to the counter (`collectorId` null) and records each trip's load check as claimed by Vinod S.
* **Storage:** the browser store moves to `choice-erp-mvp-db-v8`; the session store to `choice-erp-session-v2` (a person plus an acting role).

### 3.10 E: purchase (suppliers, POs, two-step receiving, supplier bills, payments) and stock-take (23 Oct)

Additive. `UserRole` gains `PURCHASE`; `StockItem` gains `group`; `Settings` gains `poApprovalLimit`; `CashExpense` gains an optional `paymentId`; `NumberSeries` gains `PO`, `GRN`, `PB`, `PAY` and `SC`.

```prisma
enum UserRole { BILLING  INVENTORY  DRIVER  ADMIN  MANAGEMENT  SECURITY  PURCHASE }

model StockItem {
  // … §1 / §3.3 / §3.9 fields …
  group  String              // product group a stock-take can cover ("Frozen chicken", "Oils", …)
}

model Settings {
  // … §3.9 fields …
  poApprovalLimit  Decimal  @default(50000)   // a PO above this needs supervisor approval before it is sent
}

model Supplier {
  id                String   @id
  code              String   @unique          // SUP-001
  name              String
  gstin             String   @unique          // GST check digit verified; first two digits = stateCode
  stateCode         String                    // ≠ company state → input IGST
  address           String
  city              String
  phone             String
  email             String
  paymentTermsDays  Int                       // bill due date = bill date + terms
  openingBalance    Decimal  @default(0)      // payable carried from Tally → an OPENING bill
  openingAsOf       String                    // YYYY-MM-DD
  createdBy         String
  createdAt         DateTime
}

enum PoStatus { DRAFT  AWAITING_APPROVAL  APPROVED  SENT  PARTLY_RECEIVED  RECEIVED  CLOSED  CANCELLED }

model PurchaseOrder {
  id            String    @id
  poNo          String    @unique             // PO-00001/26-27
  supplierId    String
  godownId      String                        // receive into
  expectedDate  String
  notes         String?
  isInterState  Boolean
  subtotal      Decimal                       // lib/calc.ts totals, as sales
  cgstAmount    Decimal
  sgstAmount    Decimal
  igstAmount    Decimal
  roundOff      Decimal
  grandTotal    Decimal
  status        PoStatus
  approvalBy    String?   // supervisor decision (latest)
  approvalAt    DateTime?
  approvalNote  String?
  rejectedBy    String?
  rejectedAt    DateTime?
  rejectedNote  String?
  sentBy        String?
  sentAt        DateTime?
  closedReason  String?   // short-close or cancel reason
  closedBy      String?
  closedAt      DateTime?
  createdBy     String
  createdAt     DateTime
  updatedAt     DateTime
  lines         PoLine[]
}

model PoLine {           // one line per item
  id             String  @id
  poId           String
  itemId         String
  qty            Decimal
  rate           Decimal  // before GST; defaults to StockItem.lastPurchaseRate
  gstRate        Decimal
  taxableAmount  Decimal
  cgstAmount     Decimal
  sgstAmount     Decimal
  igstAmount     Decimal
  lineTotal      Decimal
}

enum GrnStatus { AWAITING_INSPECTION  INSPECTED }
enum GoodsCondition { GOOD  PACKAGING_DAMAGED  DAMAGED }
enum RejectReason { DAMAGED  WRONG_ITEM  SHORT_EXPIRY  EXCESS }

model GoodsReceipt {     // receiving note: step 1 arrival, step 2 inspection
  id               String    @id
  grnNo            String    @unique   // GRN-00001/26-27
  poId             String
  supplierId       String
  godownId         String
  supplierDocNo    String              // supplier's delivery note / invoice no. (unique per supplier)
  supplierDocDate  String
  vehicleNo        String?
  notes            String?
  assignedTo       String              // godown person who inspects
  status           GrnStatus
  createdBy        String
  createdAt        DateTime
  inspectedBy      String?
  inspectedAt      DateTime?
  billId           String?             // billed once
  lines            GrnLine[]
}

model GrnLine {
  id            String          @id
  grnId         String
  poLineId      String
  itemId        String
  deliveredQty  Decimal                 // as per the supplier's note
  receivedQty   Decimal?                // inspection
  batchNumber   String?                 // required when anything was received
  expiryDate    String?
  condition     GoodsCondition?
  acceptedQty   Decimal?                // only this enters stock
  notAccepted   Json                    // [{ reason: RejectReason, qty, note }]; EXCESS is added automatically
  batchId       String?                 // batch credited (new, or existing with the same number and expiry)
}

enum PurchaseBillStatus { OPENING  MATCHED  NOTED  AWAITING_ACCEPTANCE  ACCEPTED  CANCELLED }

model PurchaseBill {
  id              String   @id
  billRef         String   @unique   // PB-00001/26-27 (OPENING/<supplier code> for an opening balance)
  supplierId      String
  supplierBillNo  String             // unique per supplier among live bills
  billDate        String
  dueDate         String             // billDate + supplier.paymentTermsDays
  grnIds          String[]
  lines           Json               // [{ poLineId, itemId, qty, rate, gstRate, taxable…, expectedQty, expectedRate, expectedGstRate }]
  isInterState    Boolean
  subtotal        Decimal
  cgstAmount      Decimal            // input tax
  sgstAmount      Decimal
  igstAmount      Decimal
  roundOff        Decimal
  total           Decimal
  supplierTotal   Decimal?           // printed total, when entered
  flags           Json               // 3-way check: [{ kind: QTY|RATE|TAX|TOTAL, itemId, expected, billed, amount }]
  status          PurchaseBillStatus
  differenceNote  String?            // purchase's note → NOTED (payable)
  acceptedBy      String?            // supervisor → ACCEPTED (payable)
  acceptedAt      DateTime?
  acceptedNote    String?
  pending         Decimal
  createdBy       String
  createdAt       DateTime
}

enum SupplierPayMode { CASH  BANK  CHEQUE }

model SupplierPayment {
  id           String           @id
  voucherNo    String           @unique   // PAY-00001/26-27
  supplierId   String
  mode         SupplierPayMode
  amount       Decimal
  reference    String?          // cheque no. (6 digits) or UTR
  bankName     String?
  chequeDate   String?
  fromCounter  Boolean          // cash = from the billing counter drawer
  allocations  Json             // [{ billId, ref, amount }]: oldest-first or chosen bills
  note         String?
  createdBy    String
  createdAt    DateTime
}

enum CountScope { ITEMS  GROUP  GODOWN }
enum CountFrequency { WEEKLY  BIWEEKLY  FOURWEEKLY }
enum CountStatus { OPEN  AWAITING_APPROVAL  APPROVED  REJECTED  MATCHED }

model CountSchedule {
  id          String          @id
  name        String
  godownId    String
  scope       CountScope
  itemIds     String[]        // ITEMS
  group       String?         // GROUP
  frequency   CountFrequency  // 7 / 14 / 28 days
  startDate   String
  nextDue     String          // rolls forward when a count is submitted
  assignedTo  String          // godown person
  active      Boolean
  createdBy   String
  createdAt   DateTime
}

model StockCount {
  id            String       @id
  countNo       String       @unique   // SC-00001/26-27
  scheduleId    String
  godownId      String
  dueDate       String
  assignedTo    String
  status        CountStatus
  lines         Json         // [{ batchId, itemId, countedQty, systemQty (snapshot at submit), variance }]
  startedAt     DateTime
  submittedBy   String?
  submittedAt   DateTime?
  decidedBy     String?
  decidedAt     DateTime?
  decisionNote  String?
}
```

* **Roles.** Purchase work (suppliers, POs, arrivals, bills, payments) needs `PURCHASE` or `ADMIN`; approvals (POs, bill differences, stock adjustments) and count schedules need `ADMIN`; inspection and counting need `INVENTORY` and the assignment. Arrivals can also be recorded by the godown.
* **PO rules.** Totals as sales (`lineAmounts` / `orderTotals`; IGST when the supplier's state differs). Above `poApprovalLimit` a PO goes Draft → Awaiting approval → Approved (or back to Draft with the rejection note) before it can be Sent; at or under the limit, Draft → Sent. An edit before sending returns it to Draft and clears the approval. Cancel only before anything arrived; short-close only when partly received with no note waiting for inspection.
* **Receiving rules.** Accepted ≤ received and ≤ what the PO still has open (ordered − accepted on earlier notes); anything received above that is `EXCESS` and never accepted. Any other quantity not accepted needs a reason. Expired goods are not accepted. Accepted stock adds to `qtyPhysical` of the batch with the same number and expiry at the PO's godown (or a new batch) and sets `StockItem.lastPurchaseRate` to the PO rate. After an inspection the PO is Received when every line's pending (ordered − accepted) is zero, otherwise Partly received. Goods not accepted never enter stock; **purchase returns and debit notes are a later phase**.
* **3-way check.** Per PO line on the chosen notes: expected = accepted quantity × PO rate at the PO's GST. Quantity, rate and GST differences are flagged with their value (quantity at the PO rate, then rate on the billed quantity, then GST on the billed value, so the parts add up to billed − expected); a printed total more than ₹1 off is flagged too. A flagged bill is payable once purchase notes it or the supervisor accepts it.
* **Payments.** Oldest-first or chosen bills (`allocatePayment`, as customer collections); advances are refused. A cash payment is a cash-expense line in that day's counter closing (`CashExpense { note: "Supplier payment PAY-…/26-27 · <supplier>", amount, paymentId }`), lowering expected collected cash; it is refused once the day's counter is closed. The float is untouched.
* **Supplier ledger and ageing.** Bills (opening balances included) on the Cr side, payments on the Dr side, closing = Σ pending of the open bills. Ageing buckets as receivables: not due / 0–7 / 8–15 / 16–30 / 30+ days past due.
* **Stock-take.** Blind count: the counter's read model never carries the system quantity. On submit `systemQty` = `qtyPhysical` and `variance = counted − system`; no variance → MATCHED, otherwise AWAITING_APPROVAL. Approval applies each variance to today's `qtyPhysical` and refuses to go below reserved + quarantined; reserved and quarantined stock are never touched. The schedule's `nextDue` steps forward by its period until it is after today.
* **Audit.** New areas *Purchase* (`SUPPLIER_CREATED`, `SUPPLIER_UPDATED`, `PO_SAVED`, `PO_SUBMITTED`, `PO_APPROVED`, `PO_REJECTED`, `PO_SENT`, `PO_CANCELLED`, `PO_SHORT_CLOSED`, `GRN_RECORDED`, `GRN_REASSIGNED`, `STOCK_RECEIVED`, `GRN_INSPECTED`, `BILL_ENTERED`, `BILL_DIFFERENCE_ACCEPTED`, `BILL_CANCELLED`, `SUPPLIER_PAYMENT`) and *Stock-take* (`COUNT_SCHEDULED`, `COUNT_SCHEDULE_CHANGED`, `COUNT_STARTED`, `COUNT_SUBMITTED`, `STOCK_ADJUSTED`, `STOCK_ADJUSTMENT_APPROVED`, `STOCK_ADJUSTMENT_REJECTED`). `AuditRefs` gains `supplierId`, `poId`, `grnId`, `billId`, `paymentId`, `countId`, `scheduleId`.
* **Numbering.** PO, GRN, PB and PAY join FW / FR / RCT / DC under *Document numbering*, with the same guard: a series can only move above the highest number used this financial year. SC is internal.
* **Seed:**
  * **Divya R** (`usr-divya`) holds `['BILLING', 'PURCHASE']` (full name *Divya R (Counter & Purchase)*); the persona bar's Purchase desk opens as her.
  * `settings.poApprovalLimit = 50000`; `series`: PO 1, GRN 1, PB 1, PAY 1, SC 1.
  * Product groups: CTL1001 / CTL1002 *Frozen chicken*; MCC-9MM / EXP-TEST *Frozen fries & veg*; MILK-UHT *Dairy*; FORT-SUN *Oils*; FRUIT-88 / CUIS-MAYO *Sauces & mayo*; 2M-WHITE *Bakery & confectionery*.
  * DEMO suppliers (synthetic names, and GSTINs that only carry a valid check digit; dates relative to seed time):

    | Code | Name | GSTIN | Terms | Opening payable |
    | :--- | :--- | :--- | ---: | :--- |
    | SUP-001 | Kerala Cold Chain Poultry (DEMO) | 32AAKFK7701Q1ZY | 15 days | ₹48,600 as of 22 days ago (7 days overdue) |
    | SUP-002 | Southern Edible Oils Agency (DEMO) | 32AAGFS7702Q1ZT | 21 days | ₹36,250 as of 12 days ago (not due) |
    | SUP-003 | Frozen Fries Distributors (DEMO) | 32AAHFF7703Q1Z4 | 30 days | none |
    | SUP-004 | Coimbatore Sauces & Spreads (DEMO, inter-state) | 33AAEFC7704Q1Z7 | 30 days | ₹22,480 as of 48 days ago (18 days overdue) |
    | SUP-005 | Travancore Dairy Distributors (DEMO) | 32AAJFT7705Q1ZM | 7 days | ₹14,900 as of 45 days ago (38 days overdue) |

    On the plain seed, payables are ₹1,22,230 and overdue ₹85,980.
  * **Demo history** (`data/purchaseHistory.ts`, after the 30-day sales history): PO-H0001 fries 400 kg (SUP-003, received, billed, ₹25,000 paid by bank); PO-H0002 oil 300 (SUP-002, 4 leaking bottles not accepted, short-closed, billed for 300 with a noted quantity difference); PO-H0003 cream 120 (SUP-005, received, billed, about a week overdue); PO-H0004 sauces (600), mayo and chips (SUP-004, inter-state IGST, ₹58,326, approved by Arun above the limit, delivered to Pattom 32 days ago, before the sales history starts, and billed 8 days ago with the supplier's monthly statement, ₹30,000 paid by bank, the opening balance first); PO-H0005 chicken (SUP-001, 20 of 50 breast and all 60 nuggets received, so 30 breast are **on order**; billed; a ₹20,000 cheque against the opening balance). Every receipt went into an existing seed batch with the same expiry, at the current rate, so stock and cost estimates are exactly the seed's; payments are bank or cheque only, so past counter closings are unchanged. Payables on the demo seed: **₹2,56,063**, overdue **₹70,464**. (F, 27 Oct: the sauce delivery is 600, not 1,200: Pattom holds 90 and the 30-day history sells 716–1,110 depending on the weekday, so 1,200 made the stock before the delivery negative on some days.)
* **Storage:** the browser store moves to `choice-erp-mvp-db-v9`.

### 3.11 D: trip overrides on the road, yards & vehicle location, offline outbox (26 Oct)

Additive. `OrderStatus` gains `RETURNED_TO_DEPOT`; `Vehicle` gains `currentYardId`; `DeliveryTrip` and `StockTransfer` gain the journey's yards; new `Yard` and `YardCorrection` tables; `AuditRefs` gains `fromTripId`, `vehicleId` and `yardId`.

```prisma
enum OrderStatus { /* … §3.8 values … */  RETURNED_TO_DEPOT }   // taken off a trip on the road; still invoiced

model Yard {
  id         String    @id                 // yard-1 … yard-4 in the seed
  name       String                        // unique among active yards; the supervisor renames
  active     Boolean   @default(true)      // "removed" = inactive, kept so old journeys keep the name
  createdAt  DateTime
}

model Vehicle {
  // … §1 fields …
  currentYardId  String?                   // set by each journey's "parked at" or a supervisor correction
}

model DeliveryTrip {
  // … §3.9 fields …
  takenFromYardId  String?                 // chosen by the driver at the start
  recordedYardId   String?                 // the vehicle's yard on record at that moment (≠ taken from → mismatch)
  parkedAtYardId   String?                 // chosen by the driver at the close; becomes Vehicle.currentYardId
}

model StockTransfer {
  // … §3.6 fields …
  takenFromYardId  String?                 // chosen by the godown person dispatching it
  recordedYardId   String?
  parkedAtYardId   String?                 // chosen by the godown person receiving it
}

model YardCorrection {
  id          String    @id
  vehicleId   String
  fromYardId  String?
  toYardId    String
  reason      String                       // required
  by          String                       // the supervisor
  at          DateTime
}
```

* **Overrides (supervisor only, a reason each time, trips that are `OUT_FOR_DELIVERY`):**
  * *Add a stop* — a `VERIFIED` delivery order (or a `RETURNED_TO_DEPOT` one) gets `deliveryTripId` and the next `tripStopPriority`; its lines are marked `loaded` (audited `LOADED_OUTSIDE_GATE`); a verified order is then billed as at release (`finalizeBilling`, IRN, an e-Way Bill whose Part B is the trip's vehicle, `chargeToAccount` for credit) and goes `ASSIGNED_TO_VEHICLE` → `OUT_FOR_DELIVERY`; a returned order only has its Part B updated. Trip-level `STOP_ADDED`.
  * *Remove* — an undelivered stop: `deliveryTripId` and `tripStopPriority` cleared, `loaded` cleared, status `RETURNED_TO_DEPOT`; `invoiceNo`, `einvoice`, `ewayBill`, totals, freight, receipts, bills and stock (billed) are untouched. `STOP_REMOVED`.
  * *Move* — an undelivered stop to a trip in `LOADING`, `LOAD_CHECKED`, `STAGED` or `OUT_FOR_DELIVERY` as its next stop. To `LOADING` / `LOAD_CHECKED`: status `LOADING`, `loaded` cleared, the trip back to `LOADING` for a new sign-off, Part B at that trip's release. To `STAGED`: `ASSIGNED_TO_VEHICLE`, loaded outside the gate check, Part B now. To `OUT_FOR_DELIVERY`: stays out for delivery, Part B now. `STOP_MOVED` with `refs.tripId` = to, `refs.fromTripId` = from.
* **Invoiced orders back on a truck.** An order with an `invoiceNo` is never editable (`isEditable` = editable status **and** no invoice). A `RETURNED_TO_DEPOT` order can be assigned like a verified one (its totals and freight stay as invoiced); security ticks it as usual (flagging or rechecking it is refused); revoking it returns it to `RETURNED_TO_DEPOT`; release skips billing for it and only updates its e-Way Bill: `vehicleNo` = the new vehicle, `partBUpdatedAt` = now (`RERELEASED`, `EWB_PART_B_UPDATED`). No new FW/FR, IRN or EWB number.
* **Yards.** Start (`takenFromYardId`) and close (`parkedAtYardId`) of a trip and dispatch (`takenFromYardId`) and receipt (`parkedAtYardId`) of a transfer require an active yard. `recordedYardId` = the vehicle's `currentYardId` at the start; a difference is audited `YARD_MISMATCH` with `refs.vehicleId`. Parked at sets `Vehicle.currentYardId`. Yard master changes (`YARD_ADDED`, `YARD_RENAMED`, `YARD_REMOVED`) and `VEHICLE_YARD_SET` corrections are supervisor only; a yard with any vehicle recorded there cannot be removed; at least one yard stays. A vehicle with an `IN_TRANSIT` transfer is busy for trips and other transfers.
* **Audit.** Dispatch area: `STOP_ADDED`, `STOP_REMOVED`, `STOP_MOVED`, `LOADED_OUTSIDE_GATE`, `RERELEASED`, `EWB_PART_B_UPDATED`, `YARD_ADDED`, `YARD_RENAMED`, `YARD_REMOVED`, `VEHICLE_YARD_SET`, `YARD_MISMATCH`. Order entries carry their status, so the log replays *Out for Delivery → Returned to depot*.
* **Offline outbox (browser only, not in the database).** `localStorage['choice-erp-outbox-v1']`: an ordered list of `{ id, op, args, label, refs, role, device, createdAt, status: PENDING | FAILED, error, attempts }`, replayed in order by the device (tab) that queued it; a successful item is removed before the next runs; a failed one keeps its error until retried or discarded. Real multi-device sync (a server-side outbox with idempotency keys) is Phase 2.
* **Seed:** yards `yard-1` … `yard-4` named *Yard 1* … *Yard 4* (placeholders); `currentYardId`: veh-bolero `yard-1`, veh-tata-ace `yard-2`, veh-dost `yard-3`; Yard 4 empty. **Demo history:** every historical trip has `takenFromYardId` = `recordedYardId` = the previous trip's `parkedAtYardId` and the last one parks at the seeded yard (deterministic, no random draws), so no mismatch and no existing figure changes. There are no historical transfers.
* **Storage:** the browser store moves to `choice-erp-mvp-db-v10`.

### 3.12 F: scan & identify, customer e-mail (27 Oct)

Additive. `Customer` gains `email`; new tables `ScannedDocument`, `ProductRequest`, `EmailMessage` (the outbox), `EmailTemplate` (edited templates only; defaults live in code), `CustomerNotice` and one `EmailSettings` row; `NumberSeries` gains `SCN`, `NPR`, `NTC`; `AuditRefs` gains `scanId`, `productRequestId`, `noticeId`, `emailId`.

```prisma
model Customer {
  // … §3.8 fields …
  email  String?                             // validated, lower case; null = none on file (e-mails are skipped)
}

enum ScanKind   { CUSTOMER_ORDER  SUPPLIER_BILL }
enum ScanStatus { READ  NEEDS_REVIEW  CONVERTED  DISCARDED }   // READ / NEEDS_REVIEW are recomputed while open

model ScannedDocument {
  id              String     @id
  scanNo          String     @unique         // SCN-00001/26-27 (not editable)
  kind            ScanKind
  fileName        String
  fileMimeType    String                     // image/jpeg | image/png | image/webp | application/pdf
  fileUrl         String                     // data URL of the downscaled upload, or /samples/<file>.png (Phase 2: object storage URL)
  sampleId        String?
  extraction      Json                       // what the reader returned: reader {name, simulated}, party, docNo, docDate, lines[], totals, notes
  status          ScanStatus
  createdOrderId  String?                    // the DRAFT sales order made from it
  createdBillId   String?                    // the supplier bill made from it
  partyId         String?                    // customer or supplier confirmed
  conversion      Json                       // per line: lineNo, itemId, qty, rate, how (AUTO | PERSON | SKIPPED), confidence, note (the reason a line was left off)
  scannedBy       String
  scannedAt       DateTime
  confirmedBy     String?
  confirmedAt     DateTime?
  discardedBy     String?
  discardedAt     DateTime?
  discardReason   String?
}

enum ProductRequestStatus { PENDING  APPROVED  REJECTED }

model ProductRequest {
  id            String   @id
  requestNo     String   @unique             // NPR-0001
  status        ProductRequestStatus
  name          String                       // unique (normalised) among items and pending requests
  primaryUom    String                       // Kg | Ltr (3 decimals) | Nos | Pack (whole)
  uomPrecision  Int
  gstRate       Decimal                      // 0 | 5 | 12 | 18 | 28
  hsnCode       String                       // 4, 6 or 8 digits
  shortCode     String?                      // 3 letters, unique among items and pending requests
  group         String
  purchaseRate  Decimal?                     // settled by the approver
  sellingPrice  Decimal?                     // Cash & Carry price, settled by the approver
  mrp           Decimal?
  sourceScanId  String?
  sourceLineNo  Int?
  sourceRaw     String?
  requestedBy   String
  requestedAt   DateTime
  decidedBy     String?                      // purchase or the supervisor, never requestedBy
  decidedAt     DateTime?
  decisionNote  String?                      // required to reject
  itemId        String?                      // the StockItem created on approval (next CTL SKU)
}

enum EmailEvent  { INVOICE  RECEIPT  CREDIT_WARNING  CREDIT_HOLD  OVERDUE  STATEMENT  DELIVERY  NOTICE }
enum EmailStatus { QUEUED  SENDING  SENT  NOT_SENT  FAILED  SKIPPED }

model EmailSettings {                         // one row
  senderName      String
  senderAddress   String                      // the no-reply address
  replyTo         String
  footer          String
  events          Json                        // { INVOICE: true, … } one switch per event
  creditWarnPct   Int                         // 80
  overdueDays     Int[]                       // [7, 15, 30], ascending, 1–3 stages
}

model EmailTemplate {                         // only edited templates; the built-in default otherwise
  event      EmailEvent  @id
  subject    String                           // merge fields {customer} … checked against the event on save
  body       String
  updatedBy  String
  updatedAt  DateTime
}

model EmailMessage {                          // the outbox; also the record of every automatic e-mail
  id                 String       @id
  messageNo          String       @unique      // EM-000001
  event              EmailEvent
  dedupeKey          String       @unique      // INVOICE:<order>, RECEIPT:<receipt>, OVERDUE:<bill>:<stage>, STATEMENT:<customer>:<YYYY-MM>, CREDIT_WARNING:<customer>:<last collection>, CREDIT_HOLD:<order>, DELIVERY:<order>, NOTICE:<notice>:<customer>
  customerId         String?
  to                 String?                   // null when skipped for no address
  fromName           String
  fromAddress        String
  replyTo            String
  subject            String                    // rendered
  body               String                    // rendered, footer included
  attachments        Json                      // [{ name, kind: INVOICE_PDF | RECEIPT_PDF | STATEMENT_PDF | POD_PHOTO, refId }]
  status             EmailStatus
  reason             String?                   // why skipped / not sent / failed / retrying
  attempts           Int
  maxAttempts        Int                       // 5
  nextAttemptAt      DateTime?
  lastAttemptAt      DateTime?
  providerMessageId  String?
  history            Json                      // [{ at, status, note }]
  refs               Json                      // { orderId?, receiptId?, billId?, noticeId?, tripId? }
  triggeredBy        String                    // user id, or 'system' for scheduled e-mails
  createdAt          DateTime
}

model CustomerNotice {
  id          String   @id
  noticeNo    String   @unique                 // NTC-0001
  title       String
  body        String
  audience    Json                             // { kind: ALL } | { kind: TYPES, types } | { kind: CUSTOMERS, customerIds }
  recipients  Int
  createdBy   String                           // the supervisor
  createdAt   DateTime
}
```

* **Scans.** Registering stores the document and the reader's `extraction` only (`SCAN_READ`). The analysis (party, each line's product with confidence and reason, normalised quantity, rate, PO line, state) is recomputed from the live masters while the scan is open, so an approved new product resolves its line. Converting is one transaction: a customer order saves a `DRAFT` through order entry's rules (`DRAFT_SAVED` with `refs.scanId`, then `SCAN_CONVERTED`); a supplier bill goes through the supplier-bill service (duplicate refusal, 3-way check, acceptance; `BILL_ENTERED` names the scan, then `SCAN_CONVERTED`). Every extracted line must be converted or left off with a reason, once. Discarding needs a reason (`SCAN_DISCARDED`). A converted or discarded scan cannot change.
* **New products.** `PRODUCT_REQUESTED` (billing for customer orders, purchase for supplier bills, or the supervisor); `PRODUCT_APPROVED` by purchase or the supervisor (not the requester) creates the `StockItem` (next `CTL` SKU, `reorderLevel` 0, `lastPurchaseRate` = purchase rate, `mrp` = MRP or the selling price) with an `ItemPrice` at the selling price for INSTITUTIONAL, Cash & Carry and Retail; `PRODUCT_REJECTED` needs a note.
* **E-mail.** Live events are queued in the same transaction as the invoice, receipt, delivery or credit hold; a message is `QUEUED`, or `SKIPPED` with a reason (no address; event switched off). `EMAIL_SCHEDULE_RUN` (user `system`) queues overdue reminders (the highest stage a bill has reached) and last month's statements for customers with a credit limit. The dispatcher claims due messages (`SENDING`, `attempts + 1`), sends them through `MailSender`, and sets `SENT`, `NOT_SENT` (refused for good: *delivery not configured* today), `QUEUED` again with `nextAttemptAt` after a temporary failure (backoff 1 min, 5 min, 15 min, 1 h, 6 h), or `FAILED` after 5 attempts. A `SENDING` message older than 2 minutes is picked up again. The supervisor re-queues `NOT_SENT` / `FAILED` mail, or `SKIPPED` mail once the customer has an address and the event is on (`EMAIL_REQUEUED`). Other audit actions: `CUSTOMER_EMAIL_CHANGED`, `EMAIL_SETTINGS_CHANGED`, `EMAIL_TEMPLATE_SAVED`, `EMAIL_TEMPLATE_RESET`, `NOTICE_SENT`. Automatic e-mails are not repeated in the activity log: the outbox is their record.
* **Seed:** customer e-mails (`.demo` domains): CUST-001 `accounts@seabreezecafe.demo`, CUST-002 `purchase@abcfoodservices.demo`, CUST-004 `kottiyam.receiving@lulu-hyper.demo`, CUST-005 `stores@hotelseapearl.demo`, CUST-008 `accounts@capecomorincaterers.demo`; CUST-003, CUST-006 and CUST-007 have none on purpose. E-mail settings: sender *Choice Trade Links* `no-reply@choicetradelinks.demo`, reply-to `accounts@choicetradelinks.demo` (DEMO addresses until the domain is set up), every event on, warning 80%, reminders 7 / 15 / 30 days. Series `SCN: 1, NPR: 1, NTC: 1`. Empty scans, requests, templates, notices and outbox.
* **Demo history:** `PO-H0006` (Kerala Cold Chain Poultry → Godown 2 (Pettah): Chicken Nuggets 1kg × 12 @ ₹252, Chicken Breast Boneless 2kg × 4 @ ₹512) sent 4 days ago and received 2 days ago on `GRN-H0006`, delivery note `KCC/26-27/0457`, inspected by Biju, all accepted into NGT-102 / B-2610-PTT, **not billed**: the sample tax invoice is billed against it. The goods are already in the seed's stock (no batch changes) and nothing is on order, so every existing figure is unchanged.
* **Sample documents** (`client/public/samples/`, DEMO, generated): the handwritten order and the chat screenshot from seed customers, and the tax invoice from SUP-001 with its synthetic GSTIN and Choice Trade Links' **masked** GSTIN. Their fixtures are in `client/src/data/scanSamples.ts`.
* **Storage:** the browser store moves to `choice-erp-mvp-db-v11`.

### 3.13 A1: two companies, per-company numbering, godowns per company, sister-company goods, opening balances, real data (3 Nov)

Batch A1 of *Option A: make the ERP match the real business* (confirmed 3 Nov). Decisions: two companies now; fully real data but **local only**; godown → company is a setting (World Market belongs to CTL).

**One book per company.** Each company is its own database (in the backend: its own schema, or a `company_code` on every table and every query). In the MVP each book is an IndexedDB database `choice-erp-book-<CTL|FS>-<demo|real>`; users and personas are shared (`choice-erp-shared-<mode>` holds the users and the sister-company invoices). Every document row and audit entry carries its company (gap G1):

```prisma
enum CompanyCode { CTL FS }
model SalesOrder     { /* … */ companyCode CompanyCode }   // and Receipt, DeliveryTrip, StockTransfer, DamageAuditLog, CustomerBill,
model AuditEvent     { /* … */ companyCode CompanyCode }   // PurchaseOrder, GoodsReceipt, PurchaseBill, SupplierPayment, StockCount,
                                                           // ScannedDocument, EmailMessage, CustomerNotice
model Company   { /* … */ tallyName String }               // SVCURRENTCOMPANY: "CHOICE TRADE LINKS" / "FOOD SOLUTIONS"
model Godown    { /* … */ active Boolean @default(true)
                  tallyPosting GodownTallyPosting           // MAIN_LOCATION | WM_ITEMS (World Market's WM- stock items, tally-mapping §6)
                  movedTo CompanyCode? }                    // an empty godown handed to the sister company's book
model Customer  { /* … */ sisterCompany CompanyCode?  tallyName String?  tallyGroup String? }   // tallyGroup = collector sub-group
model Supplier  { /* … */ sisterCompany CompanyCode?  tallyName String? }
model StockItem { /* … */ worldMarket Boolean @default(false)  tallyName String? }               // worldMarket: interim; A2 merged the WM- twins (§3.14)
model ItemBatch { /* … */ source BatchSource? }             // ESTIMATE (real-data estimate) | OPENING (opening balances import)
model CustomerBill  { /* … */ opening Boolean @default(false) }
model PurchaseOrder { /* … */ incomingId String? }          // raised from a sister-company invoice

model IncomingInvoice {                                     // a sale to the sister company, kept outside both books
  id String @id  mode String  fromCompany CompanyCode  toCompany CompanyCode
  sellerName String  sellerGstin String  orderId String  invoiceNo String  invoiceDate DateTime @db.Date  invoicedAt DateTime
  isInterState Boolean  lines Json                          // [{ lineNo, sku, name, tallyName, hsnCode, uom, qty, rate, gstRate, taxable, cgst, sgst, igst, total }]
  subtotal Decimal  cgstAmount Decimal  sgstAmount Decimal  igstAmount Decimal  extraCharges Decimal  roundOff Decimal  grandTotal Decimal
  irn String?  ewbNo String?  vehicleNo String?  createdAt DateTime
}

model OpeningImport   { id String @id  kind OpeningKind  rows Int  total Decimal  replaced Boolean  at DateTime  by String }  // STOCK | CUSTOMER_BILLS | SUPPLIER_BILLS | CASH_BANK
model CashBankOpening { account String  kind String  amount Decimal  asOf DateTime @db.Date }                               // CASH | BANK
model OpeningState    { goLiveAt DateTime?  goLiveBy String?  stockEstimated Boolean }
```

**Numbering per company and financial year (gap G5).** `NumberSeries` now holds `fy` (the Indian financial year the yearly counters belong to), `prefix`, and the counters `INST`, `RET`, `LULU`, `CN` in place of `FW` / `FR`. Format: prefix + 5 digits + `/yy-yy`; credit notes are not zero-filled (`CTL/CN-281/26-27`). The year comes from the document's **Indian business date** (00:30 IST on 1 April is the new year); a document in a later year restarts the yearly counters (`INST RET LULU CN RCT DC PO GRN PB PAY SC SCN`) at 1; orders, trips, Ack, EWB, NPR and NTC keep running.

| Series (Tally voucher type) | CTL | FS | Demo start (CTL / FS) | Real start = Tally last + 1 |
| :--- | :--- | :--- | :--- | :--- |
| Institutional (`Sales (I) …`) | `CW-` | `FW-` | CW-05696 / FW-01201 | CW-10171 / FW-06110 |
| Retail (`Sales (R) …`) | `CR-` | `FR-` | CR-03009 / FR-00801 | CR-00889 / FR-03230 |
| Lulu (`Sales - Lulu`) | `CLU-` | `FLU-` | CLU-00001 / FLU-00001 | CLU-00577 / FLU-00020 |
| Credit note (issued from A4) | `CTL/CN-n` | `FS/CN-n` | 1 / 1 | 281 / 49 |

Institutional vs retail still follows the customer type (HoReCa / supermarket → INST); the Lulu channel that selects `LULU` comes in A2/A3 (**A2:** the customer's channel now picks the series, §3.14). The go-live numbering screen is per company (the credit-note row is read-only).

**Godowns per company.** CTL: **Main** (Chackai in the demo; Tally *Main Location*) and **World Market** (Tally WM- items). FS: **Main** (Pettah in the demo). Rules & settings → **Godowns**: the supervisor adds (code `GDN-…`, address, pincode, Tally posting), edits and deactivates godowns (`GODOWN_ADDED` / `_UPDATED` / `_DEACTIVATED` / `_REACTIVATED`), and moves an **empty** godown (no stock, no open order, transfer, PO or inspection, not the last active one) to the sister company (`GODOWN_MOVED`; the sister's book adds it when it opens, `GODOWN_RECEIVED`). Transfers and challans stay within one company, between active godowns; a company with one godown has no Transfers tab.

**Sister-company goods.** Each book has the other company as a customer (`SIS-FS` / `SIS-CTL`, institutional series, Cash & Carry, ₹10,00,000 limit in the demo) and a supplier (`SIS-…`, 30 days). A sale to it is an ordinary invoice (IRN + e-Way Bill). When it commits, an `IncomingInvoice` is recorded for the buyer, whose Purchase → **Incoming (sister)** lists it pre-filled. **Receive** (purchase / supervisor) matches each line to the buyer's item (same SKU, else the same Tally / item name, else purchase chooses) and creates a PO from the sister (already invoiced: status `SENT`, no approval; `incomingId` set) and a receiving note for the whole invoice (`INCOMING_RECEIVED`). The godown inspects it as usual. **Enter bill from this invoice** runs the ordinary bill service with the invoice number, date, lines, rates, GST and printed total (duplicate check, 3-way check, acceptance; `INCOMING_BILLED`). No stock or ledger moves in either book automatically. Sister ledgers get no statements or notices.

**Opening balances import** (supervisor, per company; Rules & settings → **Opening balances**). **Download sample CSV** gives example rows from the book's own masters, each one valid. Columns: `item,godown,qty,rate,batch,expiry` · `customer,bill_ref,bill_date,due_date,amount` · `supplier,bill_no,bill_date,due_date,amount` · `account,kind,amount`. Items match by SKU, Tally name or name; parties by code, Tally ledger name or name; godowns by code or name. Any refused row (unknown item / party / godown, bad number, future date, duplicate, a bill ref already invoiced) blocks the whole file. Posting writes **OPENING** entries: stock batches (`source OPENING`, expiry `2099-12-31` when none) **replacing** the estimated and earlier opening batches; `CustomerBill.opening` bills (outstandings adjusted); `PurchaseBill` `OPENING` bills (`openingBalance` re-summed); cash and bank lines. A re-import replaces the kind's earlier entries after a typed confirmation, only before **go-live** (`GO_LIVE_MARKED`), and not once collections or payments touched the old entries or open orders reserve the old stock. Audited as `OPENING_IMPORTED`.

**Demo seed (A1).** `buildSeed(now, company)`:
* **CTL** = the earlier seed: the CTL company only; godowns `gdn-chk` *Main (Chackai)* and `gdn-wm` *World Market* (`GDN-WM`, 695029, WM_ITEMS), which holds the stock that sat at Pettah (batch `B-2610-PTT` is now `B-2610-WM`); customers CUST-001…008 + `cust-sister-fs`; opening bills renumbered `FW-…` → `CW-…`, `FR-…` → `CR-…`; suppliers SUP-001…005 + `sup-sister-fs`; the 30-day sales and purchase history (World Market where Pettah was).
* **FS** = the FS company only; godown `gdn-ptt` *Main (Pettah)* with its own copy of the Pettah stock; DEMO customers FSC-101 *Hotel Kovalam Sands*, FSC-102 *Pettah Bake House*, FSC-103 *Ammu Stores* (retail), FSC-104 *CASH SALES (Counter)*, FSC-105 *Technocity Food Court* + `cust-sister-ctl` (synthetic names; GSTINs with a valid check digit only); opening bills FW-01188, FW-01154, FW-01192, FR-00796 (₹1,06,820); suppliers SUP-001 and SUP-005 (opening payables ₹63,500) + `sup-sister-ctl`; e-mail sender *Food Solutions*; no 30-day history. Vehicles and yards are copies of the demo fleet in each book (one fleet across both books comes later).

**Real data (local only).** `client/scripts/build-real-data.py` reads `essential docs/` (master exports, `last_numbers.json`, the 17 sampled Day Book days, streamed) and writes `client/src/data/real/ctl.json` and `fs.json` (git-ignored, never deployed): company master, godowns, series and last numbers, units with Tally's decimals (FS `Nos` 2, CTL 3), stock items (Tally name, unit, HSN, GST rate), customers (Sundry Debtors tree), suppliers (Sundry Creditors tree) and the sister ledger. The book built from it (`buildRealBook`) applies the **interim rules** until A2/A3 (A2 replaced the WM- rule and the series rule, §3.14): WM- items as their own products (flagged *World Market (WM-)*, estimated stock at World Market); price = the most recent sampled rate at every level, else none (billing types it); customer type and price level from the sampled invoices (retail series → RETAIL, Lulu → SUPERMARKET, `CASH SALES` → WALKIN, else HORECA; INSTITUTIONAL only where the samples show it); credit limits only where Tally has one above ₹1, credit days from Tally; **estimated opening stock** = about 10 days of sampled sales per item (`source ESTIMATE`, labelled); every balance zero; reorder levels 0 (no low-stock alerts until set). The export has no company address, so the demo address stands in until the supervisor sets it.

* **Storage:** schema 12. One IndexedDB database per company and mode; a v11 localStorage demo (`choice-erp-mvp-db-v11`) is migrated into the CTL demo book once (its Pettah godown becomes World Market, FW / FR counters continue as CW / CR) and the old key is removed. Phone outbox items carry `company` and `mode` and replay only into that book.

### 3.14 A2: World Market items merged, collection owners, channels and series, brands, categories and dormant items (3 Nov)

Batch A2 of *Option A* (confirmed 3 Nov; the four decisions as recommended). Price lists, margin guard, discounts and rounding are A3; credit notes and stock adjustments A4; the sync console A5.

```prisma
enum Channel       { INSTITUTIONAL RETAIL LULU }
enum ChannelSource { SAMPLES GROUP DEFAULT MANUAL }     // real data: sampled vouchers / Tally group or name hint / default; MANUAL = changed by staff
enum WmLink        { EXACT NORMALISED MANUAL WM_ONLY }

model CollectionOwner {                                  // a Tally Sundry Debtors sub-group, per company
  id          String  @id
  name        String                                     // tidied display name ("Billing counter", a first name)
  title       String?                                    // job title written in the group name, if any
  tallyGroup  String                                     // the group exactly as in Tally: where A5 moves an assigned ledger
  staffUserId String? @unique                            // the person who gets "My customers"
}

model Customer {
  /* … */
  channel           Channel                              // picks the invoice series and the default price level
  channelSource     ChannelSource?
  ownerId           String?                              // null = Unassigned (directly under Sundry Debtors)
  tallyGroupPending String?                              // after an owner change: the group A5 must move the ledger to (tallyGroup keeps Tally's)
}

model SalesOrder {
  /* … */
  channel       Channel                                  // the customer's, or billing's choice for this order
  channelReason String?                                  // required when it differs from the customer's (audited ORDER_CHANNEL_SET)
}

model StockItem {
  /* … */                                                // A1's worldMarket flag is gone: twins are one product
  tallyName   String?                                    // the Main Location item (X); null for a World Market-only product
  wmTallyName String?                                    // the World Market item (WM-X) holding this product's World Market stock
  wmLink      WmLink?
  wmCheck     Boolean @default(false)                    // a normalised auto-link the supervisor has not confirmed
  wmNote      String?                                    // why the builder did not link a twin (unit / GST rate differs)
  brand       String?                                    // Tally stock group (not Primary / WOLRD MARKET)
  category    String?                                    // Tally category (not "Not Applicable")
  dormant     Boolean @default(false)                    // hidden from billing search unless "Show dormant"
}
```

**Tally stock item per godown (CTL).** A product posts its Main stock to `tallyName` and its World Market stock to `wmTallyName`; a product with World Market stock and no WM- item posts as `WM-<tallyName>`, which A5 creates (same unit, HSN and GST rate; tally-mapping §6). A World Market-only product (`wmLink WM_ONLY`, `tallyName` null) can never be stocked at a Main Location godown: transfers and the opening stock import refuse it. FS has no WM- items. A sale to the sister carries the Tally name for the godown it shipped from; the sister matches a WM- name to its plain product.

**WM- twins (real data builder).** `WM-X`, `WM- X` and `wm -X` strip to `X` (the research matcher's rule). Exact: a main item named `X` → `EXACT`. Else the same name key (upper case, no spaces around `-` and `/`, spaces collapsed) and exactly one candidate → `NORMALISED`, `wmCheck` true. A pair whose unit or GST rate differs, or a main item already linked, is not linked: the WM- item becomes a `WM_ONLY` product with `wmNote`. WM-only products show the name without the prefix (`(WM)` appended when the name is taken). CTL dataset (22-Oct export): 129 exact, 6 normalised, 4 refused (unit), 72 WM-only → 3,067 products from 3,202 stock items. Merged products take the main item's rate, purchase rate, MRP, category and brand, else the WM- item's. **Estimated opening stock** is split: the plain item's sampled sales at Main, the WM- item's at World Market (batch `EST-OPENING`, ids `batch-est-<item>` and `…-wm`).

**World Market review (Rules & settings → World Market items).** Supervisor (the MD views): `POST /items/:id/world-market/confirm` clears `wmCheck` (`WM_LINK_CONFIRMED`); `…/unlink` with a reason makes the WM- item a new `WM_ONLY` product (`<sku>-WM`, the product's prices copied) and moves the World Market batches to it — refused once anything used the product's World Market stock (orders, transfers, POs, receiving notes, counts, schedules, damage, reserved or quarantined stock) (`WM_LINK_REMOVED`); `…/link` merges a WM-only product into a main product (`wmLink MANUAL`), moving its batches (same godown + batch number → quantities added) and removing it — refused when units or GST rates differ, the target already has a WM- item or is WM-only, or the WM-only product has been used anywhere (`WM_LINK_ADDED`).

**Collection owners.** The owner list is built from the sub-groups directly under Sundry Debtors (real data: CTL 5, FS 7 — one with no customers). A customer under one (at any depth) belongs to it; customers directly under Sundry Debtors are Unassigned. The supervisor links an owner to one person (`OWNER_STAFF_LINKED`) and assigns owners to one customer or many with a reason; each changed customer gets `CUSTOMER_OWNER_CHANGED` and `tallyGroupPending` = the owner's `tallyGroup` (`Sundry Debtors` for Unassigned), or null when that is where Tally already has it. The sister company's ledger (a Sundry Creditor) has no owner. Receivables, the ageing report, the collections register and the MD dashboard total by owner (Unassigned last; the sister ledger left out).

**Channels and series.** `INSTITUTIONAL → INST` (CW / FW), `RETAIL → RET` (CR / FR), `LULU → LULU` (CLU / FLU); the order's channel picks the series when the invoice is minted. Default price level: Institutional → the customer's level; Retail → Cash & Carry; Lulu → the customer's level (no Lulu list until A3). Real data: the sampled sales voucher types (the Lulu series wins ties; otherwise the majority of institutional vs retail), else a Lulu name → Lulu, a *CASH SALE* / *STORE(S)* / *MART* name or the billing-counter group → Retail, else Institutional. CTL: 638 Institutional, 36 Retail, 2 Lulu (153 from samples, 26 from hints, 497 default); FS: 1,473 / 82 / 4. A customer's channel changes on the ledger (billing or supervisor, with a reason; `CUSTOMER_CHANNEL_CHANGED`; source `MANUAL`); the sister company is always Institutional.

**Dormant.** Real data: dormant = in no sampled voucher of any type (sales, purchases, journals, notes) and no estimated stock — CTL 2,427 of 3,067, FS 2,975 of 3,375. The supervisor marks items dormant or active (`ITEM_MARKED_DORMANT` / `_ACTIVE`).

**Demo seed (A2).**
* **Items:** brands and categories on every demo item (FORTUNE FRYOLA SUN 1 LTR has no category, as *Not Applicable*). CTL WM- links: `MCC-9MM` ↔ `WM-MCCAIN FRENCH FRIES 9 MM-KG` and `FORT-SUN` ↔ `WM-FORTUNE FRYOLA SUN 1 LTR` (exact); `FRUIT-88` ↔ `WM-FRUITOMAN'S 8X8 SAUCE - 200 GM` (normalised, check); new World Market-only product `item-wm-peas` *GREEN PEAS FROZEN/PAGRO/1KG* (`WM-PEAS`, code `GPF`, Kg, HSN 0710, GST 5%, ₹100 / ₹107.95 / ₹115, cost ₹84, no reorder level; batch `GPW-301` 24 kg at World Market, expiry 2027-06-30; Tally name `WM-GREEN PEAS FROZEN/PAGRO/1KG`, invented) — named differently from PAGRO GREEN PEAS (`EXP-TEST`, same unit and GST), so it can be linked by hand. FS gets neither the green peas nor any WM- names.
* **Owners:** CTL `own-counter` Billing counter (`BILLING`), `own-divya` Divya (`DIVYA`, linked to `usr-divya`), `own-lekha` Lekha (`LEKHA`), `own-vishnu` Vishnu · Sales (`VISHNU`); CUST-001/002 → Lekha, CUST-004 → Vishnu, CUST-005/007 → Divya, CUST-006 → Billing counter, CUST-003 and CUST-008 Unassigned. FS `own-counter` (`BILLING COUNTER`), `own-asha` Asha · Accountant, `own-vishnu`; FSC-101 → Asha, FSC-104 → Billing counter, FSC-105 → Vishnu, FSC-102/103 Unassigned. All invented names.
* **Channels:** CUST-004 Lulu Hypermarket → Lulu; CUST-003 and CUST-006, FSC-103 and FSC-104 → Retail; the rest (and the sister ledgers) → Institutional. Next numbers unchanged: CW-05696, CR-03009, **CLU-00001**, FW-01201, FR-00801, FLU-00001.
* **Demo history:** Lulu's history invoices are `CLU-H0001/26-27`… (H marker); the rest stay CW / CR below the demo starts. Lulu's opening bills keep their CW numbers (carried in before the channel rule).
* **Storage:** schema 13; books saved under 12 are rebuilt on first open. Real dataset version 2 (`DATASET_VERSION`); a version-1 file is refused with a *rebuild* message.

### 3.15 A3: price lists, customer prices, rate reasons, the price hold, margin guard, invoice discount, freight, rounding (3 Nov)

Batch A3 of *Option A* (confirmed 3 Nov). Tally keeps no price lists — every sales invoice carries a price-level label (UDF `_UDF_788535242`: `Cash & Carry`, `INSTITUTIONAL`, `S` = Lulu) and a typed rate — so the app keeps the lists, and checks every rate against them.

```prisma
enum PriceLevel     { INSTITUTIONAL CASH_AND_CARRY RETAIL LULU MRP }   // MRP = the item's MRP, not a list
enum PriceSource    { CUSTOMER LEVEL NONE }                            // which price a line's rate was checked against
enum RateReason     { CUSTOMER_AGREED COMPETITOR BULK CLEARANCE DAMAGED_PACK LIST_OUTDATED SCHEME NO_LIST_PRICE OTHER }
enum DiscountReason { PROMPT_PAYMENT CUSTOMER_AGREED SHORT_OR_DAMAGED ROUNDING SCHEME OTHER }
enum OrderStatus    { /* … */ PRICE_HOLD }                             // after DRAFT / before the credit check

model ItemPrice {                     // one row per item, list and effective date
  id            String  @id
  itemId        String
  priceLevel    PriceLevel            // not MRP
  unitPrice     Decimal               // before GST
  effectiveFrom DateTime? @db.Date    // null = always; the row in force is the latest on or before the day; later rows are scheduled
  source        String?               // SEED | SAMPLES (real data) | MANUAL | CSV
  sampledAt     DateTime? @db.Date    // real data: the date of the sampled rate the row started from
  @@unique([itemId, priceLevel, effectiveFrom])
}

model CustomerPrice {                 // overrides the level price on that customer's orders
  id          String  @id
  customerId  String
  itemId      String
  unitPrice   Decimal
  source      String                  // SEED | SAMPLES | MANUAL
  sampleCount Int?                    // real data: invoice lines at the customer's most frequent sampled rate …
  lastDate    DateTime? @db.Date      // … the last of them …
  levelLabel  String?                 // … and their Tally price-level label
  updatedBy   String?
  updatedAt   DateTime
  @@unique([customerId, itemId])
}

model PriceChange {                   // the per-item history (lists and customer prices)
  id String @id  itemId String  priceLevel PriceLevel?  customerId String?
  oldPrice Decimal?  newPrice Decimal?  effectiveFrom DateTime? @db.Date  reason String?  source String  by String  at DateTime
}

model OrderItem {
  /* … */
  listPrice   Decimal?                // the price that applied when the line was priced (null = none)
  priceSource PriceSource?
  rateReason  RateReason?             // required when unitPrice differs from listPrice (or there is none)
  rateNote    String?                 // required for OTHER
}

model SalesOrder {
  /* … */
  discountAmount   Decimal @default(0) // invoice discount AFTER tax (GST on the full value)
  discountReason   DiscountReason?
  discountNote     String?
  priceHoldReasons String[]            // why it is / was held — wording billing may read, never a cost
  priceApproval    Json?               // { by, at, note, lines: [{ itemId, rate }], discount } — covers the same or higher rates, the same or a lower discount
  // extraCharges = the freight line (posted to Settings.freightLedger, untaxed)
}

model Settings {
  /* … */
  rateCutHoldPct      Decimal @default(5)   // a rate more than this % below the price that applies → PRICE_HOLD
  minMarginPct        Decimal @default(3)   // below → warning only; below cost → PRICE_HOLD
  discountLimitAmount Decimal @default(500) // billing's discount limit: an amount …
  discountLimitPct    Decimal @default(2)   // … and a % of the invoice (taxable + GST + freight); 0 = not used; the lower applies
  discountLedger      String                // CTL "Trade Discount", FS "DISCOUNT ALLOWED"
  freightLedger       String                // CTL "CARRIAGE OUTWARDS", FS "PACKING AND FORWARDING" (FS has no CARRIAGE OUTWARDS)
}
```

**Totals.** `taxable = Σ round2(qty × rate)`; CGST / SGST per line (IGST inter-state) as before; `raw = taxable + GST + freight − discount`; `grandTotal = Math.round(raw)`; `roundOff = grandTotal − raw`. `round2(n) = Math.round(Number((n × 100).toPrecision(12))) / 100` (Tally rounds the decimal value: 175.80 × 2.5% = 4.395 → 4.40).

**Rules at submit** (and on every edit before release; drafts may be saved without them):
1. Every line whose rate differs from the price that applies (the customer's price, else the order's level, else none) needs `rateReason` (`OTHER` with a note of 3+ characters); a discount needs `discountReason`. Missing → 400 `PRICE_REASON`. Each such line is audited once per order as `RATE_OVERRIDE` (rate, price, %, reason).
2. `PRICE_HOLD` when any line is more than `rateCutHoldPct` below its price, or below cost, or the discount exceeds billing's limit — unless `priceApproval` covers it. Stock stays reserved. `POST /orders/:id/price-approve` (supervisor, note) stores the approval and runs the credit check (→ `CREDIT_HOLD`, `PENDING_INVENTORY`, or back to `LOADING` / `VERIFIED` after an edit); `…/price-reject` returns it to `DRAFT` and releases the stock. An instant counter sale that needs approval is refused (409 `PRICE_APPROVAL_NEEDED`).
3. Below `minMarginPct` (margin = (rate − cost) / rate) is a warning only.

**Cost** = the latest purchase rate in the book (supplier bill lines, not OPENING / CANCELLED; accepted receiving-note lines at their PO rate), else `StockItem.lastPurchaseRate`. Only `ADMIN`, `MANAGEMENT` and `PURCHASE` read it — by the role a person acts as when they hold several (Divya R as Billing sees none). Order views omit `lastPurchaseRate` from their items.

**Compliance values.** e-Invoice `ValDtls`: `AssVal` = taxable, `Discount` = the invoice discount, `OthChrg` = freight, `RndOffAmt`, `TotInvVal` = grand total (items' `AssAmt` = their taxable value; item `Discount` 0). e-Way Bill: taxable and tax as the invoice, `otherValue` = freight − discount + round-off, `totInvValue` = grand total.

**Real data (dataset version 3).** The builder reads the sampled sales vouchers (`exports/<CO>/vouchers/db_*.xml`): per stock item the latest rate per price-level label (`levelRates`) and overall (`rate`, `rateDate`), twins merged (latest wins); per customer ledger and product the most frequent rate (ties: the most recent) with its count, last date and label (`rates`). Lists: Institutional ← `INSTITUTIONAL`, Cash & Carry ← `Cash & Carry`, Lulu ← `S`, each else the latest at any level; Retail ← the latest at any level; never-sampled items blank. A customer mostly billed under `S` gets the Lulu level. CTL: 590 / 3,067 products priced; 2,263 customer prices on 153 customers. FS: 376 / 3,375; 1,336 on 167. A version-2 file is refused (*built before A3*).

**Demo seed (A3).** Lulu prices on every item (FORTUNE FRYOLA SUN ₹180). Customer prices: `cust-002` × `item-cuis-mayo` ₹122, `cust-008` × `item-milk-uht` ₹250, `cust-004` × `item-2m-white` ₹248 (FS: `cust-101` × `item-milk-uht` ₹252). New item `item-saus-500` *Chicken Sausages 500g* (`SAUS-500`, `CSG`, CHOICE FARMS, FROZEN MEAT PRODUCTS, Frozen chicken, Pack, HSN 1601, GST 12%, MRP ₹230, cost ₹190, reorder 10; ₹195 / ₹197 / ₹210 / ₹194; batch `SSG-201` 30 packs at `gdn-chk`, expiry 2027-02-28; invented; FS gets the item without stock). Settings as above per company.

* **Storage:** schema 14; books saved under 13 are rebuilt on first open. The A2 Lulu default (the customer's level) is replaced by the Lulu list.

### 3.16 A4: credit notes, return inspections, stock documents, office cash, petty cash (5 Nov)

Batch A4 of *Option A* (confirmed 5 Nov). From the 17 sampled Tally days: 28 CTL and 2 FS `Credit Note` vouchers (Item Invoice view, item lines to `GST SALES`, CGST / SGST, `ROUNDED OFF`), about 11% of lines without a quantity, 17 of 30 `Agst Ref` and 13 `New Ref`, 26 of 30 with an IRN, a vehicle number on about 11%; returned goods post to Main Location, Primary Batch with no good / damaged split. Cash-paid expenses come from `CASH IN HAND - OFFICE`; `Payment` to `CASH TAKEN BY MD` about 10 times in 17 days in CTL and 9 in FS, so not daily; `Contra` for cash and bank; a Stock Journal for shortages, variances and write-offs.

```prisma
enum CreditNoteKind   { GOODS_RETURN PRICE_CORRECTION ON_ACCOUNT }
enum CreditNoteStatus { AWAITING_APPROVAL ISSUED REJECTED }
enum CreditNoteReason { GOODS_RETURNED DAMAGED_IN_TRANSIT NEAR_EXPIRY WRONG_ITEM SHORT_SUPPLY RATE_CORRECTION SCHEME OTHER }

model CreditNote {
  id           String   @id
  cnNo         String?  @unique        // CTL/CN-281/26-27; null until issued, so a rejected note leaves no gap
  kind         CreditNoteKind
  status       CreditNoteStatus
  customerId   String
  orderId      String?                 // null = on account
  invoiceNo    String?
  reason       CreditNoteReason
  note         String?                 // required when reason = OTHER
  isInterState Boolean
  placeOfSupply String
  subtotal     Decimal
  cgstAmount   Decimal
  sgstAmount   Decimal
  igstAmount   Decimal
  discountAmount Decimal               // the invoice's after-tax discount, pro rata on goods
  roundOff     Decimal
  total        Decimal                 // rounded to the rupee, as Tally
  allocations  Json                    // [{ billId, ref, amount }]: Agst Ref, at issue and by later set-offs
  onAccount    Decimal                 // New Ref still unallocated. customer.currentOutstanding = Σ open bills − Σ onAccount
  refundCash   Boolean                 // cash sale only; the supervisor always approves
  cashRefunded Decimal
  approvalReasons Json                 // empty = billing issued it alone
  inspectionId String?
  einvoice     Json?                   // simulated IRN, document type CRN, for GST customers. No e-Way Bill by default
  createdBy    String
  createdAt    DateTime
  decidedBy    String?
  decidedAt    DateTime?
  decisionNote String?
  issuedAt     DateTime?
  lines        CreditNoteLine[]
}

model CreditNoteLine {
  id           String  @id
  itemId       String                  // Tally lists an item on every line
  orderItemId  String?                 // the invoice line (null on account)
  qty          Decimal?                // null = value only: no stock
  rate         Decimal?                // from the invoice; typed on an on-account note
  gstRate      Decimal
  hsnCode      String
  taxableAmount Decimal
  cgstAmount   Decimal
  sgstAmount   Decimal
  igstAmount   Decimal
  lineTotal    Decimal
  godownId     String?                 // where the goods left from (null on account)
  batchId      String?
  goodQty      Decimal?                // filled at the return inspection
  damagedQty   Decimal?
  notReceivedQty Decimal?
}

model ReturnInspection {               // one per note with goods; stock moves only when it is signed off
  id           String  @id
  creditNoteId String
  cnNo         String
  customerId   String
  status       String                  // AWAITING_INSPECTION | INSPECTED
  notReceivedQty Decimal
  inspectedBy  String?
  inspectedAt  DateTime?
  flagAckBy    String?                 // billing or the supervisor, for goods not received
  flagAckAt    DateTime?
  flagAckNote  String?
  lines        Json   // [{ id, creditNoteLineId, itemId, returnedQty, godownId, batchId, goodQty, damagedQty, notReceivedQty, note, tallyStockItem }]
}                     // tallyStockItem: the WM- name at World Market

enum StockDocKind   { ADJUSTMENT WRITE_OFF RELEASE }   // ADJ- / WO- / REL-, Tally Stock Journal
enum StockDocSource { PICK_SHORTAGE STOCK_COUNT MANUAL } // the first two post at once; MANUAL waits for the supervisor
enum StockDocStatus { AWAITING_APPROVAL POSTED REJECTED }
enum StockDocReason { PICK_SHORTAGE COUNT_VARIANCE SHORT_FOUND EXCESS_FOUND BATCH_CORRECTION DAMAGED EXPIRED PEST WRONGLY_QUARANTINED REPACKED OTHER }

model StockDoc {
  id       String @id
  docNo    String @unique
  kind     StockDocKind
  source   StockDocSource
  status   StockDocStatus
  reason   StockDocReason
  note     String?
  godownId String
  orderId  String?                       // a picking shortage
  countId  String?                       // a stock count
  createdBy String
  createdAt DateTime
  decidedBy String?
  decidedAt DateTime?
  decisionNote String?
  postedAt DateTime?
  lines    Json  // [{ id, batchId, itemId, godownId, qty, physicalBefore, physicalAfter, quarantinedBefore, quarantinedAfter, costRate, value, tallyStockItem }]
}              // ADJUSTMENT: signed qty on physical. WRITE_OFF: physical and quarantined fall. RELEASE: quarantined falls.
               // costRate and value are fixed at posting and read only by the supervisor, the MD and purchase.

enum OfficeCashKind { OPENING COUNTER_CLOSING CASH_TO_MD BANK_DEPOSIT BANK_WITHDRAWAL PETTY_CASH CREDIT_NOTE_REFUND }

model OfficeCashEntry {                // one company's book; the running balance is worked out on read and never goes below zero
  id        String @id
  at        DateTime
  date      DateTime @db.Date
  kind      OfficeCashKind
  ref       String                      // a closing's date, a voucher number, a credit note number
  cashIn    Decimal
  cashOut   Decimal
  narration String
  by        String
  closingId String?
  voucherId String?
  creditNoteId String?
}

model MdCashVoucher { id String @id; voucherNo String @unique; amount Decimal; note String?; debitLedger String; creditLedger String; createdBy String; createdAt DateTime }
model ContraVoucher { id String @id; voucherNo String @unique; type String /* DEPOSIT | WITHDRAWAL | BANK_TO_BANK */; fromBankId String?; toBankId String?; amount Decimal; reference String?; note String?; createdBy String; createdAt DateTime }
model PettyVoucher  { id String @id; voucherNo String @unique; headId String; paidTo String; amount Decimal; note String?; status String /* AWAITING_APPROVAL | PAID | REJECTED */; createdBy String; createdAt DateTime; decidedBy String?; decidedAt DateTime?; decisionNote String?; paidAt DateTime? }
model BankAccount   { id String @id; name String; tallyName String?; active Boolean }
model ExpenseHead   { id String @id; name String; tallyName String?; group String?; sampledCount Int; active Boolean }
```

* **`CounterClosing`:** `cashHandedToMd` is now `cashToOffice` (always the counted cash; it posts a `COUNTER_CLOSING` line). `expenses` holds only E's cash supplier payments; the free-text lines are gone. `expectedCash` = sales + collections + driver cash − supplier cash.
* **`Settings`** adds `creditNoteLimit` (5000), `pettyCashLimit` (2000), `officeCashLedger` (`CASH IN HAND - OFFICE`), `mdCashLedger` (`CASH TAKEN BY MD`).
* **`NumberSeries`** adds the yearly counters `ADJ`, `WO`, `REL`, `CMD`, `CTR`, `PCV` (internal, not on the numbering screen). `CN` now issues numbers and is editable there, like the other go-live series.
* **`AuditRefs`** adds `creditNoteId`, `inspectionId`, `stockDocId`, `voucherId`. New actions: `CREDIT_NOTE_RAISED / _ISSUED / _APPROVED / _REJECTED / _SET_OFF`, `RETURN_INSPECTED`, `RETURN_NOT_RECEIVED`, `RETURN_FLAG_ACKNOWLEDGED`, `STOCK_DOC_POSTED / _RAISED / _APPROVED / _REJECTED`, `CASH_TO_MD`, `CONTRA`, `PETTY_RAISED / _PAID / _REJECTED`, `BANK_LIST_CHANGED`, `EXPENSE_HEAD_CHANGED`.
* **Storage:** schema **15**. **Real dataset version 4** adds `banks: [{ tallyName }]` (ledgers under Bank Accounts, Bank OD A/c, Bank OCC A/c; names can hold account numbers, so they stay in the git-ignored dataset and `check-dist` looks for them in `dist`) and `expenseHeads: [{ tallyName, group, sampledCount }]` (ledgers under Indirect and Direct Expenses, most used in the sampled cash `Payment` vouchers first).

**Demo additions.** Office cash opens at ₹10,000.00 in CTL and FS (invented `OPENING` line). The CTL history: each closing's cash comes in, its old expense lines are paid `PCV-H` vouchers under generic heads, `CMD-H` vouchers on 3 days in 5 with the last leaving exactly ₹10,000.00, and `ADJ-H` documents for its picking shortages. Banks and ten generic expense heads per company are invented. No credit notes in the history.

**Tally mapping for A5 (not synced now).** Credit Note: Dr `GST SALES` + taxes, Cr the party with `Agst Ref` / `New Ref`, `ROUNDED OFF`; goods to Main Location, Primary Batch (World Market goods to the WM- item). Refund: a Payment against the party. Adjustment and write-off: Stock Journal out (or in). Cash to the MD: Payment, `CASH TAKEN BY MD` Dr, `CASH IN HAND - OFFICE` Cr. Deposit: Contra, bank Dr, cash Cr, `TRANSACTIONTYPE` `Cash`. Petty: Payment, the head's ledger Dr, cash Cr.

### 3.17 A5: the Tally queue and the simulated Tally (6 Nov)

Storage schema **16**, real dataset **version 5**. Nothing here reaches a real Tally: `db.tally.sim` is a stand-in in the browser.

**`Database.tally`: `TallyState`** (one per book, so each company has its own queue).

| Field | Meaning |
| :--- | :--- |
| `syncStart` | ISO moment. Only documents created on or after it are queued. A new book sets it when built |
| `baselineAt` | When the book was built: masters from before it are in Tally already, wherever the sync start is moved |
| `paused` | The connector stops sending (Send next still works; reading goes on) |
| `mapping` | `TallyMapping`: company name, voucher types, system ledgers, `tenderBanks`, batch, godown, WM prefix and stock group, price-level UDF, party groups |
| `jobs` | `TallyJob[]` |
| `nextSeq` | Job order |
| `sim` | `SimTally` |
| `differences` | `TallyDifference[]` |
| `nightly` | `NightlyRun[]`, latest 30 |
| `readWatermark`, `lastSendAt`, `lastReadAt` | The regular read, and the health strip |

**`TallyJob`:** `id, seq, ref` (`<kind>:<document id>`), `kind` (`LEDGER_CUSTOMER, LEDGER_SUPPLIER, STOCK_ITEM, WM_ITEM, SALES, RECEIPT, PURCHASE, SUPPLIER_PAYMENT, CREDIT_NOTE, CN_REFUND, STOCK_TRANSFER, STOCK_DOC, PETTY_CASH, CASH_TO_MD, CONTRA`), `action` (`CREATE, ALTER, CANCEL`), `lane` (`MASTER, VOUCHER`), `docId, docNo, docDate, party, seriesKey, seriesNo, dependsOn`, `payload { voucherType, xml }` (frozen), `key` (what can still change on the document: a new value queues an alteration), `state` (`QUEUED, HELD, SENDING, SYNCED, VERIFIED, FAILED, DLQ, DRIFT, SUPERSEDED, RESOLVED`), `heldReason, attempts, nextAttemptAt, outcomeUnknown, errorCode, errorText, problem, tallyIds { masterId, alterId, guid }, compareTo` (Tally's version, when it was brought in or accepted), `origin` (`APP, BROUGHT_IN`), `createdAt, leasedAt, syncedAt, verifiedAt, history`.

**`SimTally`:** the faults (`closed, companyClosed, backup, lockedUpTo`, one-shot `renameNextLedger, duplicateNext, loseNextReply`), `renamed`, `renameHistory`, `vouchers: SimVoucher[]` (its copy: `masterId, alterId, guid, remoteId` (null when entered directly), `origin` (`IMPORT, DIRECT`), `parsed, xml, cancelled, deleted, editNote`), `masters`, `openingDelta`, id counters.

**`TallyDifference`:** `kind` (`EDITED, DIRECT, DELETED`), `state` (`OPEN, RESENT, ACCEPTED, BROUGHT_IN, RESOLVED`), the voucher, Tally's version when found, `refusedReason, note, appEffect, settledBy, settledAt`.

**`NightlyRun`:** `at, by, compared`, rows for vouchers (type, date, counts, totals), parties (app, Tally) and items (app, Tally, unit), each with its `cause`; `verified, newDifferences, clean`; `unsent` lists each document whose job a person closed with a note (`docNo, note`), which is still counted on the app's side.

**New on documents:** `tallyOrigin { voucherId, masterId, number, at, by }` on `SalesOrder, Receipt, PurchaseBill, SupplierPayment, CreditNote, StockDoc, MdCashVoucher, ContraVoucher, PettyVoucher`: brought in from an entry made directly in Tally, never queued back. `Supplier.masterEditedAt` (queues an alteration of the ledger); `Customer.createdAt` (a customer added after the sync start; the app has no such screen yet).

**New office cash kind:** `FROM_TALLY` (*Entered in Tally*): money a brought-in receipt or supplier payment moved through the cash ledger.

**Seed.** No new demo records: every demo book starts with an empty queue and a sync start of the moment it is built. In the demo every way of being paid goes to the first invented bank (`bank-1`), and banks and expense heads go by their invented names. Masters that came with the book are taken to be in Tally already.

**Real dataset version 5:** adds `tallyMap { voucherTypes, ledgers }`: each expected name kept only if the master export holds it (a missing one is reported by the builder and keeps the default). Real bank ledger names stay in `banks`, in the git-ignored dataset only. 

**Real dataset version 6:** `tallyMap.tenderBanks` holds the one bank ledger the sampled receipts show for each way of being paid, where exactly one exists and it is a bank in `banks`. The book starts `tenderBanks` from it; a mode with none stays null, and a job needing that bank waits for the supervisor.

**Names per company** (exact spelling and spacing).

| | CTL | FS |
| :--- | :--- | :--- |
| Company | `CHOICE TRADE LINKS` | `FOOD SOLUTIONS` |
| Institutional | `Sales (I) Institutions` | `Sales ( I ) Instituitions` |
| Retail | `Sales (R) Retail` | `Sales (R) Retailers` |
| Lulu | `Sales - Lulu` | `Sales - Lulu` |
| Purchases | `LOCAL PURCHASE`, `INTERSTATE PURCHASE` | `Purchase` |
| Both | `Credit Note`, `Purchase`, `Receipt`, `Payment`, `Contra`, `Stock Journal`; `GST SALES`, `CGST`, `SGST`, `IGST`, `ROUNDED OFF`; `Main Location`, `Primary Batch` | |
| Settings (A3, A4) | `Trade Discount`, `CARRIAGE OUTWARDS` | `DISCOUNT ALLOWED`, `PACKING AND FORWARDING` |
| Settings (A4) | `CASH IN HAND - OFFICE`, `CASH TAKEN BY MD` | same |
