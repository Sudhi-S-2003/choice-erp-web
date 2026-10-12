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
      name: 'OLDSKOOL CAFE - UD',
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
      name: 'THE CHINESE BOX',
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
  ewayThreshold    Decimal @default(50000) // e-Way Bill flag for delivery invoices
  companyStateCode String  @default("32")
  invoicingCompanyCode String @default("CTL") // all invoices & receipts issued by Choice Trade Links for now
  nearExpiryDays   Int     @default(30)
}
```

### 3.2 Seed additions

| Data | Values |
| :--- | :--- |
| Company print details | State `32`, address, city Thiruvananthapuram, phone, e-mail, FSSAI, bank. **Phone, e-mail, FSSAI and bank are demo placeholders.** |
| Customer `stateCode` | `32` (Kerala) for CUST-001 … CUST-007 |
| New customer **CUST-008** | `Cape Comorin Caterers (Inter-State IGST Demo)`, HORECA, GSTIN `33AAKFC4471M1Z6`, Nagercoil (Tamil Nadu, state `33`), limit ₹2,00,000, outstanding ₹45,000, 21 days, INSTITUTIONAL |
| Bill-wise opening balances | For each customer, the bills add up to `currentOutstanding`. Bill dates are relative to seed time, so the ageing looks the same on any demo day. OLDSKOOL's `FW-05695/26-27` is the real ₹16,924 bill from the Tally extract. |
| Settings | warn 80%, grace 30 days, e-Way ₹50,000, supplier state `32`, invoicing company `CTL` (Choice Trade Links issues every invoice, whichever godown ships), near-expiry 30 days |
| Receipt series | starts at `RCT-00001/26-27` |

Credit standing that results from the seeded bills:

| Customer | Outstanding / Limit | Overdue | Standing |
| :--- | :--- | :--- | :--- |
| OLDSKOOL CAFE - UD | ₹2,86,223 / ₹3,00,000 | ₹1,70,849 (oldest 12 days) | Warn |
| ABC Food Services | ₹4,92,000 / ₹5,00,000 | ₹1,40,000 (8 days) | Warn |
| THE CHINESE BOX | ₹5,835 / ₹50,000 | — | Good |
| Lulu Hypermarket (Kottiyam) | ₹14,20,000 / ₹25,00,000 | ₹2,90,000 (7 days) | Warn |
| Hotel Sea Pearl | ₹1,20,000 / ₹3,00,000 | — | Good |
| CASH SALES (Counter) | cash only | — | Good |
| Saatvik Foods | ₹1,15,400 / ₹1,00,000 | ₹1,15,400 (oldest 47 days) | Block |
| Cape Comorin Caterers | ₹45,000 / ₹2,00,000 | — | Good |
