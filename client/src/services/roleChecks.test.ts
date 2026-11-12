// The demo's checks used to name roles; now they ask for permissions (data/demoAccess.ts). This proves nothing changed:
// for every converted check, the standard roles its permission set lets in are exactly the roles the old check let in,
// role by role. A person with several roles is covered too: a check on the roles they hold passes when any role passes
// (`heldCan`, `heldByName`), and a rule one role of theirs rules out passes only when every role passes (`everyRoleCan`),
// so the old "holds X or holds Y" and "holds neither X nor Y" answers carry over for any mix.
// A desk's own work is checked by name (`DEMO_BY_NAME`): the role must list the permission itself, the supervisor's
// wildcard not counting, as the backend does for separation of duties. That is what keeps the supervisor out where the
// old check did.
// The table is read once more, outside vitest, by a plain node script when the conversion is checked (Stage 2 plan).
import { describe, expect, it } from 'vitest';
import { canAny } from '../auth/can';
import { DEMO_ACCESS, DEMO_BY_NAME, type DemoAccessKey, type DemoByNameKey } from '../data/demoAccess';
import type { UserRole } from '../types';
import { everyRoleCan, heldByName, heldCan, listsByName, rolePermissions, ROLE_ORDER } from './roles';

interface Check {
  /** The file and the check. */
  where: string;
  /** The roles the old role check let in, for a person holding that one role. */
  oldAllowedRoles: UserRole[];
  /** The permission set the check asks for now, the wildcard counting (DEMO_ACCESS)… */
  access?: DemoAccessKey;
  /** …or held by name, the wildcard not counting (DEMO_BY_NAME). A check with both passes on either. */
  byName?: DemoByNameKey;
}

const CHECKS: Check[] = [
  // App and layouts. The desk gates read the acting role's permissions; the persona bar still switches a person to a
  // desk's own role when they hold it, which is persona picking, not a permission.
  { where: 'Layouts DeskGate: billing desk', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'billingDesk' },
  { where: 'Layouts DeskGate: purchase desk', oldAllowedRoles: ['PURCHASE', 'ADMIN', 'MANAGEMENT'], access: 'purchaseDesk' },
  { where: 'Layouts DeskGate: godown app', oldAllowedRoles: ['INVENTORY', 'ADMIN', 'MANAGEMENT'], access: 'inventoryDesk' },
  { where: 'Layouts DeskGate: security app', oldAllowedRoles: ['SECURITY', 'ADMIN', 'MANAGEMENT'], access: 'securityDesk' },
  { where: 'Layouts DeskGate: driver app', oldAllowedRoles: ['DRIVER', 'ADMIN', 'MANAGEMENT'], access: 'driverDesk' },
  { where: 'Layouts DeskGate: supervisor screens', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'supervisorDesk' },
  { where: 'Layouts DeskGate: MD dashboard', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'managementDesk' },
  { where: 'Layouts DesktopShell: not-yet-in-Tally count', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'tallyView' },
  { where: "Layouts DesktopShell: the supervisor's own menu items", oldAllowedRoles: ['ADMIN'], access: 'supervisorMenu' },
  { where: 'Layouts DesktopShell: purchase menu for the supervisor and the MD', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'managementDesk' },
  { where: "Layouts DesktopShell: the MD's menu last, for the supervisor", oldAllowedRoles: ['ADMIN'], access: 'supervisorMenu' },

  // Supervisor screens
  { where: 'CashLists: edit banks and heads', oldAllowedRoles: ['ADMIN'], access: 'cashLists' },
  { where: 'CashStockApprovals: decide credit notes', oldAllowedRoles: ['ADMIN'], access: 'creditNoteDecide' },
  { where: 'CashStockApprovals: acknowledge goods not received', oldAllowedRoles: ['ADMIN'], access: 'creditNoteDecide' },
  { where: 'CashStockApprovals: decide stock documents', oldAllowedRoles: ['ADMIN'], access: 'stockDocDecide' },
  { where: 'CashStockApprovals: decide petty cash', oldAllowedRoles: ['ADMIN'], access: 'pettyDecide' },
  { where: 'CollectionOwners: link an owner to a person', oldAllowedRoles: ['ADMIN'], access: 'ownerStaffLink' },
  { where: 'CompanyMaster: edit', oldAllowedRoles: ['ADMIN'], access: 'companyMaster' },
  { where: 'FleetBoard: manage yards', oldAllowedRoles: ['ADMIN'], access: 'yardManage' },
  { where: 'Godowns: edit', oldAllowedRoles: ['ADMIN'], access: 'godownsEdit' },
  { where: 'PriceApprovals: decide (roles held)', oldAllowedRoles: ['ADMIN'], access: 'priceDecide' },
  { where: 'PriceLists: edit level prices (roles held)', oldAllowedRoles: ['ADMIN', 'PURCHASE'], access: 'priceListEdit' },
  { where: 'PriceLists: edit customer prices (roles held)', oldAllowedRoles: ['ADMIN'], access: 'customerPrices' },
  { where: 'PurchaseApprovals: decide POs', oldAllowedRoles: ['ADMIN'], access: 'poDecide' },
  { where: 'PurchaseApprovals: accept bill differences', oldAllowedRoles: ['ADMIN'], access: 'billAcceptDifference' },
  { where: 'SettingsPage tab: Credit & compliance', oldAllowedRoles: ['ADMIN'], access: 'rulesSettings' },
  { where: 'SettingsPage tab: Company master', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'settingsView' },
  { where: 'SettingsPage tab: Godowns', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'settingsView' },
  { where: 'SettingsPage tab: Document numbering', oldAllowedRoles: ['ADMIN'], access: 'numbering' },
  { where: 'SettingsPage tab: Opening balances', oldAllowedRoles: ['ADMIN'], access: 'openingBalances' },
  { where: 'SettingsPage tab: World Market items', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'worldMarketView' },
  { where: 'SettingsPage tab: Collection owners', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'settingsView' },
  { where: 'SettingsPage tab: Price lists', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'settingsView' },
  { where: 'SettingsPage tab: Banks & expense heads', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'settingsView' },
  { where: 'SettingsPage tab: Tally sync', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'tallyView' },
  { where: 'SettingsPage AdminOnly: rules form', oldAllowedRoles: ['ADMIN'], access: 'rulesSettings' },
  { where: 'DocumentNumbering AdminOnly', oldAllowedRoles: ['ADMIN'], access: 'numbering' },
  { where: 'OpeningBalances AdminOnly', oldAllowedRoles: ['ADMIN'], access: 'openingBalances' },
  { where: 'StaffRoles: your own role that changes roles stays (per role)', oldAllowedRoles: ['ADMIN'], access: 'staffRoles' },
  { where: 'StaffRoles: force a handover (roles held)', oldAllowedRoles: ['ADMIN'], access: 'handoverForce' },
  { where: 'StockTake: schedules and decisions', oldAllowedRoles: ['ADMIN'], access: 'stocktakeManage' },
  { where: 'TallySync: run', oldAllowedRoles: ['ADMIN'], access: 'tallyRun' },
  { where: 'WorldMarketItems: edit', oldAllowedRoles: ['ADMIN'], access: 'worldMarketEdit' },

  // Sales desk
  { where: 'CreditNotes modal: set against bills', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'creditNoteSetOff' },
  { where: 'CreditNotes modal: acknowledge goods not received', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'returnFlagAck' },
  { where: 'CustomerLedger: set credit against bills', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'creditNoteSetOff' },
  { where: 'CustomerMasterPanel: change channel', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'customerManage' },
  { where: 'CustomerMasterPanel: change owner', oldAllowedRoles: ['ADMIN'], access: 'ownerAssign' },
  { where: 'Customers: bulk-assign owners', oldAllowedRoles: ['ADMIN'], access: 'ownerAssign' },
  { where: 'OfficeCash: cash to the MD and Contra forms', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'officeCashForms' },
  { where: 'TripOverrides: change a trip on the road', oldAllowedRoles: ['ADMIN'], access: 'tripOverride' },
  { where: 'CustomerEmail: a role held manages customers (roles held)', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'customerManage' },
  { where: 'CustomerEmail: not acting as the MD', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'notTheMd' },
  { where: 'EmailAdmin: open the screen', oldAllowedRoles: ['ADMIN'], access: 'emailSettings' },
  { where: 'Outbox: check reminders now, queue again', oldAllowedRoles: ['ADMIN'], access: 'emailQueue' },
  { where: 'Outbox: settings & templates link', oldAllowedRoles: ['ADMIN'], access: 'emailSettings' },

  // Godown, MD, reports
  { where: 'StockView: raise a PO (roles held)', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'poWork' },
  { where: 'StockView: mark dormant (desktop)', oldAllowedRoles: ['ADMIN'], access: 'itemDormant' },
  { where: 'Dashboard: not-yet-in-Tally count', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'tallyView' },
  { where: 'Dashboard: raise a PO (roles held)', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'poWork' },
  { where: 'reports.ts SALES', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'reportSales' },
  { where: 'reports.ts HSN', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'reportHsn' },
  { where: 'reports.ts COLLECTIONS', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'reportSales' },
  { where: 'reports.ts AGEING', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'reportManagement' },
  { where: 'reports.ts STOCK', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'reportManagement' },
  { where: 'reports.ts DAMAGE', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'reportManagement' },
  { where: 'reports.ts PO_LEDGER', oldAllowedRoles: ['PURCHASE', 'ADMIN', 'MANAGEMENT'], access: 'reportPurchase' },
  { where: 'reports.ts PURCHASES', oldAllowedRoles: ['PURCHASE', 'ADMIN', 'MANAGEMENT'], access: 'reportPurchase' },
  { where: 'reports.ts PAYABLES', oldAllowedRoles: ['PURCHASE', 'ADMIN', 'MANAGEMENT'], access: 'reportPurchase' },
  { where: 'reports.ts SUPPLIER_PAYMENTS', oldAllowedRoles: ['PURCHASE', 'ADMIN', 'MANAGEMENT'], access: 'reportPurchase' },
  { where: 'reports.ts STOCK_VARIANCE', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'reportManagement' },
  { where: 'reports.ts MARGIN', oldAllowedRoles: ['ADMIN', 'MANAGEMENT', 'PURCHASE'], access: 'reportMargin' },
  { where: 'reports.ts CREDIT_NOTES', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'reportCreditNotes' },
  { where: 'reports.ts OFFICE_CASH', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'reportOfficeCash' },
  { where: 'reports.ts PETTY_CASH', oldAllowedRoles: ['BILLING', 'ADMIN', 'MANAGEMENT'], access: 'reportOfficeCash' },
  { where: 'reports.ts STOCK_DOCS', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'reportStockDocs' },

  // Purchase desk (roles held)
  { where: 'Bills: enter a supplier bill', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'billWork' },
  { where: 'Bills: accept differences (acting)', oldAllowedRoles: ['ADMIN'], access: 'billAcceptDifference' },
  { where: 'Bills: cancel a bill', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'billWork' },
  { where: 'Payments: pay a supplier', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'supplierPay' },
  { where: 'PoPage: edit, send, cancel a PO', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'poWork' },
  { where: 'PoPage: approve or reject (acting)', oldAllowedRoles: ['ADMIN'], access: 'poDecide' },
  { where: 'PurchaseOrders: new PO', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'poWork' },
  { where: 'PurchaseOrders: reorder panel', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'poWork' },
  { where: 'Receiving: record goods arrived', oldAllowedRoles: ['PURCHASE', 'INVENTORY', 'ADMIN'], access: 'grnArrival' },
  { where: 'Receiving: reassign an inspection', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'grnReassign' },
  { where: 'SupplierLedger: edit the supplier', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'supplierManage' },
  { where: 'SupplierLedger: pay', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'supplierPay' },
  { where: 'Suppliers: add a supplier', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'supplierManage' },
  { where: 'NewProducts: approve or reject', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'productDecide' },
  { where: 'ScanDesk: customer orders', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'scanCustomerOrders' },
  { where: 'ScanDesk: supplier bills', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'scanSupplierBills' },
  { where: 'ScanReview: customer orders', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'scanCustomerOrders' },
  { where: 'ScanReview: supplier bills', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'scanSupplierBills' },

  // Duties (every role held must pass: the MD is kept out)
  { where: 'Handover: the hand-over button', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'handoverDuties' },
  { where: 'Handover: colleagues offered (not the MD)', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'handoverDuties' },

  // The demo's backend (services/*), roles held
  { where: 'channels.ts: change channel', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'customerManage' },
  { where: 'company.ts: company master', oldAllowedRoles: ['ADMIN'], access: 'companyMaster' },
  { where: 'godowns.ts: add, edit, move, retire', oldAllowedRoles: ['ADMIN'], access: 'godownsEdit' },
  { where: 'itemMaster.ts: dormant', oldAllowedRoles: ['ADMIN'], access: 'itemDormant' },
  { where: 'opening.ts: opening balances', oldAllowedRoles: ['ADMIN'], access: 'openingBalances' },
  { where: 'owners.ts: link an owner to a person', oldAllowedRoles: ['ADMIN'], access: 'ownerStaffLink' },
  { where: 'owners.ts: assign customers to an owner', oldAllowedRoles: ['ADMIN'], access: 'ownerAssign' },
  { where: 'settings.ts: rules & settings', oldAllowedRoles: ['ADMIN'], access: 'rulesSettings' },
  { where: 'settings.ts: document numbering', oldAllowedRoles: ['ADMIN'], access: 'numbering' },
  { where: 'worldMarket.ts: links', oldAllowedRoles: ['ADMIN'], access: 'worldMarketEdit' },
  { where: 'creditNotes.ts: approve and reject', oldAllowedRoles: ['ADMIN'], access: 'creditNoteDecide' },
  { where: 'creditNotes.ts: set off', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'creditNoteSetOff' },
  { where: 'creditNotes.ts: acknowledge a return flag', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'returnFlagAck' },
  { where: 'duties.ts: force a handover', oldAllowedRoles: ['ADMIN'], access: 'handoverForce' },
  { where: 'duties.ts: receiver is not the MD (every role)', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'handoverDuties' },
  { where: 'duties.ts: sender is not the MD (every role)', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'handoverDuties' },
  { where: 'duties.ts: eligible receivers are not the MD (every role)', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'handoverDuties' },
  { where: "email.ts: customer's e-mail address", oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'customerManage' },
  { where: 'email.ts: e-mail settings', oldAllowedRoles: ['ADMIN'], access: 'emailSettings' },
  { where: 'email.ts: e-mail templates (save, reset)', oldAllowedRoles: ['ADMIN'], access: 'emailSettings' },
  { where: 'email.ts: send notices', oldAllowedRoles: ['ADMIN'], access: 'emailNotices' },
  { where: 'email.ts: queue again', oldAllowedRoles: ['ADMIN'], access: 'emailQueue' },
  { where: 'officeCash.ts: cash to the MD', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'cashToMd' },
  { where: 'officeCash.ts: Contra', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'contra' },
  { where: 'officeCash.ts: approve and reject petty cash', oldAllowedRoles: ['ADMIN'], access: 'pettyDecide' },
  { where: 'officeCash.ts: banks and expense heads', oldAllowedRoles: ['ADMIN'], access: 'cashLists' },
  { where: 'orders.ts: approve and reject prices', oldAllowedRoles: ['ADMIN'], access: 'priceDecide' },
  { where: 'overrides.ts: change a trip on the road', oldAllowedRoles: ['ADMIN'], access: 'tripOverride' },
  { where: 'payables.ts: accept bill differences', oldAllowedRoles: ['ADMIN'], access: 'billAcceptDifference' },
  { where: 'payables.ts: enter and cancel bills', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'billWork' },
  { where: 'payables.ts: pay suppliers', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'supplierPay' },
  { where: 'pricing.ts canSeeCost (acting role, else roles held)', oldAllowedRoles: ['ADMIN', 'MANAGEMENT', 'PURCHASE'], access: 'seeCost' },
  { where: 'pricing.ts: change price lists', oldAllowedRoles: ['ADMIN', 'PURCHASE'], access: 'priceListEdit' },
  { where: 'pricing.ts: set and remove customer prices', oldAllowedRoles: ['ADMIN'], access: 'customerPrices' },
  { where: 'purchase.ts: add and edit suppliers', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'supplierManage' },
  { where: 'purchase.ts: raise, submit, send, cancel, short-close POs', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'poWork' },
  { where: 'purchase.ts: approve and reject POs', oldAllowedRoles: ['ADMIN'], access: 'poDecide' },
  { where: 'purchase.ts: record goods arrived', oldAllowedRoles: ['PURCHASE', 'INVENTORY', 'ADMIN'], access: 'grnArrival' },
  { where: 'purchase.ts: reassign an inspection', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'grnReassign' },
  { where: "intercompany.ts: receive the sister's invoice", oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'incomingReceive' },
  { where: 'scan.ts: customer-order scans', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'scanCustomerOrders' },
  { where: 'scan.ts: supplier-bill scans', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'scanSupplierBills' },
  { where: 'scan.ts: approve and reject new products', oldAllowedRoles: ['PURCHASE', 'ADMIN'], access: 'productDecide' },
  { where: 'shortcodes.ts: product shorthands', oldAllowedRoles: ['BILLING', 'ADMIN'], access: 'shortcodes' },
  { where: 'staff.ts: change who holds which role', oldAllowedRoles: ['ADMIN'], access: 'staffRoles' },
  { where: 'staff.ts: you keep a role that changes roles (per role)', oldAllowedRoles: ['ADMIN'], access: 'staffRoles' },
  { where: 'stockDocs.ts: approve and reject', oldAllowedRoles: ['ADMIN'], access: 'stockDocDecide' },
  { where: 'stocktake.ts: schedule, change, approve, reject', oldAllowedRoles: ['ADMIN'], access: 'stocktakeManage' },
  { where: 'tally/console.ts: see the console', oldAllowedRoles: ['ADMIN', 'MANAGEMENT'], access: 'tallyView' },
  { where: 'tally/console.ts: run the sync', oldAllowedRoles: ['ADMIN'], access: 'tallyRun' },
  { where: 'yards.ts: yards and vehicle yards', oldAllowedRoles: ['ADMIN'], access: 'yardManage' },
  { where: 'dispatch.ts: collectors offered (every role)', oldAllowedRoles: ['PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'collectDriverCash' },
  { where: 'dispatch.ts: collector is not the MD (every role)', oldAllowedRoles: ['BILLING', 'PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'notTheMd' },
  { where: 'dispatch.ts: collector is not billing, after the MD check (every role)', oldAllowedRoles: ['PURCHASE', 'INVENTORY', 'SECURITY', 'DRIVER', 'ADMIN'], access: 'collectDriverCash' },

  // One desk's own work, by name: the supervisor's wildcard does not count
  { where: 'Layouts DesktopShell: PO-approval count on the purchase menu (acting)', oldAllowedRoles: ['PURCHASE'], byName: 'purchaseWork' },
  { where: 'Layouts DesktopShell: Reports link on the purchase menu (acting)', oldAllowedRoles: ['PURCHASE'], byName: 'purchaseWork' },
  { where: 'Layouts DesktopShell: the purchase-only menu (acting)', oldAllowedRoles: ['PURCHASE'], byName: 'purchaseWork' },
  { where: "Layouts DesktopShell: the MD's menu first (acting)", oldAllowedRoles: ['MANAGEMENT'], byName: 'mdOwn' },
  { where: 'Layouts DesktopShell: Reports link on the sales menu (acting)', oldAllowedRoles: ['BILLING'], byName: 'billingWork' },
  { where: "Layouts DesktopShell: the MD's supervisor items (acting)", oldAllowedRoles: ['MANAGEMENT'], byName: 'mdOwn' },
  { where: "StaffRoles: the MD's role is fixed, titled and locked (per role)", oldAllowedRoles: ['MANAGEMENT'], byName: 'mdOwn' },
  { where: 'StockTake: counters offered (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'stockCounter' },
  { where: 'CreditNotes: New credit note (acting)', oldAllowedRoles: ['BILLING'], byName: 'creditNoteRaise' },
  { where: 'CustomerLedger: Credit note button (acting)', oldAllowedRoles: ['BILLING'], byName: 'creditNoteRaise' },
  { where: 'OfficeCash: petty cash form (acting)', oldAllowedRoles: ['BILLING'], byName: 'pettyRaise' },
  { where: 'OrderDetail: credit note from a delivered invoice (acting)', oldAllowedRoles: ['BILLING'], byName: 'creditNoteRaise' },
  { where: 'Dashboard: first-name greeting (roles held)', oldAllowedRoles: ['MANAGEMENT'], byName: 'mdOwn' },
  { where: 'Incoming: checkers offered (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'PoPage: record goods arrived (roles held by name, or the acting role)', oldAllowedRoles: ['PURCHASE', 'INVENTORY', 'ADMIN'], byName: 'arrivalStaff', access: 'grnArrival' },
  { where: 'PoPage: godown people offered (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'PoPage: you are the default inspector (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'Receiving: people an inspection can move to (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'duties.ts receiver, eligible receivers, Handover colleagues: billing stage (roles held)', oldAllowedRoles: ['BILLING'], byName: 'billingWork' },
  { where: 'duties.ts receiver, eligible receivers, Handover colleagues: pick stage (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'pickWork' },
  { where: 'duties.ts receiver, eligible receivers, Handover colleagues: load check stage (roles held)', oldAllowedRoles: ['SECURITY'], byName: 'gateCheck' },
  { where: 'duties.ts receiver, eligible receivers, Handover colleagues: trip stage (roles held)', oldAllowedRoles: ['DRIVER'], byName: 'driverWork' },
  { where: 'duties.ts claim gate and Handover claim button: pick (roles held)', oldAllowedRoles: ['INVENTORY'], byName: 'pickWork' },
  { where: 'duties.ts claim gate and Handover claim button: load check (roles held)', oldAllowedRoles: ['SECURITY'], byName: 'gateCheck' },
  { where: "counter.ts: open, a trip's cash, receive from a collector, close", oldAllowedRoles: ['BILLING'], byName: 'cashDesk' },
  { where: 'creditNotes.ts: raise a credit note', oldAllowedRoles: ['BILLING'], byName: 'creditNoteRaise' },
  { where: 'creditNotes.ts: inspect returned goods', oldAllowedRoles: ['INVENTORY'], byName: 'returnInspect' },
  { where: 'dashboard.ts: billing staff table', oldAllowedRoles: ['BILLING'], byName: 'billingWork' },
  { where: 'dashboard.ts: checker staff table', oldAllowedRoles: ['INVENTORY'], byName: 'pickWork' },
  { where: 'dashboard.ts: driver staff table', oldAllowedRoles: ['DRIVER'], byName: 'driverWork' },
  { where: 'dispatch.ts: drivers offered', oldAllowedRoles: ['DRIVER'], byName: 'driverWork' },
  { where: "dispatch.ts: a trip's driver is a driver", oldAllowedRoles: ['DRIVER'], byName: 'driverWork' },
  { where: "intercompany.ts: the sister invoice's inspector", oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'officeCash.ts: raise petty cash', oldAllowedRoles: ['BILLING'], byName: 'pettyRaise' },
  { where: 'purchase.ts: the arrival inspector', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'purchase.ts: reassign the inspection to', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'purchase.ts: inspect received goods', oldAllowedRoles: ['INVENTORY'], byName: 'goodsInspector' },
  { where: 'security.ts: check and sign off a load', oldAllowedRoles: ['SECURITY'], byName: 'gateCheck' },
  { where: "staff.ts: the MD's role is neither given nor taken", oldAllowedRoles: ['MANAGEMENT'], byName: 'mdOwn' },
  { where: 'stockDocs.ts: raise a stock document', oldAllowedRoles: ['INVENTORY'], byName: 'stockDocRaise' },
  { where: 'stocktake.ts: the counter given a count', oldAllowedRoles: ['INVENTORY'], byName: 'stockCounter' },
  { where: 'stocktake.ts: count stock (save and submit)', oldAllowedRoles: ['INVENTORY'], byName: 'stockCounter' },
];

/** Whether a person holding just this role passes the check now. */
const passes = (role: UserRole, { access, byName }: Check) =>
  (!!access && canAny(rolePermissions(role), DEMO_ACCESS[access])) || (!!byName && listsByName(rolePermissions(role), DEMO_BY_NAME[byName]));

describe('the demo checks, role by role', () => {
  it.each(CHECKS)('$where', (check) => {
    expect(ROLE_ORDER.filter((r) => passes(r, check))).toEqual(ROLE_ORDER.filter((r) => check.oldAllowedRoles.includes(r)));
  });

  it('uses every entry of both maps; the supervisor passes every wildcard check and no by-name one', () => {
    const used = new Set(CHECKS.flatMap((c) => [c.access, c.byName]));
    expect(Object.keys(DEMO_ACCESS).filter((k) => !used.has(k as DemoAccessKey))).toEqual([]);
    expect(Object.keys(DEMO_BY_NAME).filter((k) => !used.has(k as DemoByNameKey))).toEqual([]);
    for (const c of CHECKS) {
      expect(c.access || c.byName).toBeTruthy();
      if (c.access) expect(c.oldAllowedRoles).toContain('ADMIN');
      else expect(c.oldAllowedRoles).not.toContain('ADMIN');
    }
  });
});

describe('several roles per person', () => {
  const pairs = ROLE_ORDER.flatMap((a) => ROLE_ORDER.filter((b) => b !== a).map((b) => [a, b] as UserRole[]));
  it('passes a check on the roles held when any role passes, as "holds X or holds Y" did', () => {
    for (const { oldAllowedRoles, access, byName } of CHECKS)
      for (const roles of pairs) {
        if (access && !byName) expect(heldCan({ roles }, DEMO_ACCESS[access])).toBe(roles.some((r) => oldAllowedRoles.includes(r)));
        if (byName && !access) expect(heldByName({ roles }, DEMO_BY_NAME[byName])).toBe(roles.some((r) => oldAllowedRoles.includes(r)));
      }
  });
  it('passes an every-role rule only when every role passes, as "holds neither X nor Y" did', () => {
    for (const { oldAllowedRoles, access, byName } of CHECKS)
      if (access && !byName)
        for (const roles of pairs) expect(everyRoleCan({ roles }, DEMO_ACCESS[access])).toBe(roles.every((r) => oldAllowedRoles.includes(r)));
  });
  it('shows "record goods arrived" as before: purchase or the godown held, or acting as the supervisor', () => {
    for (const roles of pairs)
      for (const acting of roles) {
        const before = roles.includes('PURCHASE') || roles.includes('INVENTORY') || acting === 'ADMIN';
        const now = heldByName({ roles }, DEMO_BY_NAME.arrivalStaff) || canAny(rolePermissions(acting), DEMO_ACCESS.grnArrival);
        expect(now).toBe(before);
      }
  });
  it('keeps the seeded people as they were: Divya off the collectors, Biju taking duties', () => {
    expect(everyRoleCan({ roles: ['BILLING', 'PURCHASE'] }, DEMO_ACCESS.collectDriverCash)).toBe(false);
    expect(heldCan({ roles: ['BILLING', 'PURCHASE'] }, DEMO_ACCESS.poWork)).toBe(true);
    expect(everyRoleCan({ roles: ['INVENTORY', 'SECURITY'] }, DEMO_ACCESS.handoverDuties)).toBe(true);
    expect(everyRoleCan({ roles: ['MANAGEMENT'] }, DEMO_ACCESS.handoverDuties)).toBe(false);
    expect(heldByName({ roles: ['INVENTORY', 'SECURITY'] }, DEMO_BY_NAME.gateCheck)).toBe(true);
    expect(heldByName({ roles: ['ADMIN'] }, DEMO_BY_NAME.goodsInspector)).toBe(false);
  });
});
