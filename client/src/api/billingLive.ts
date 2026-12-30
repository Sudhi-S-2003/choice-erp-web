// The desks' calls in one module (billing from Stage 2, the godown's reads from Stage 3, purchase from Stage 4), loaded
// the first time a desk needs one (hooks/useApi.ts, hooks/useBillingActions.ts).
export {
  adjustOrder,
  cancelOrder,
  completeCounterSale,
  createCounterSale,
  createOrder,
  getOrder,
  getOrderAudit,
  getOrderOverview,
  getPriceSettings,
  previewPrice,
  recheckOrder,
} from './orders';
export {
  cashToMd,
  checkCredit,
  closeCounter,
  createCreditNote,
  getCounterDay,
  getCreditNote,
  getCustomerLedger,
  getMyCash,
  getOfficeCashSummary,
  listCreditableInvoices,
  listCreditNotes,
  listReceipts,
  openCounter,
  previewCreditNote,
  raisePetty,
  receiveFromCollector,
  receiveHandover,
  recordCollection,
  recordContra,
  reverseOfficeVoucher,
  setOffCreditNote,
  // A2: who owes what, and the customer's channel and collection owner
  assignCustomerOwner,
  setCustomerChannel,
} from './receivables';
export { toCustomerView as liveCustomerView } from './masterViews';
export {
  getCount,
  getCountsDue,
  getPickCard,
  countPickingQueue,
  listPickingQueue,
  getReturn,
  getTransfer,
  getTransferVehicles,
  listDamage,
  listReturns,
  listStockDocs,
  listTransfers,
  listParkingYards,
  startCount,
} from './inventory';
export { request } from './client';
export { ENDPOINTS, pathOf } from './endpoints';
// Stage 4: the purchase desk (suppliers, purchase orders, receiving, the sister's invoices, bills and payments)
export {
  acceptBillDifference,
  approvePo,
  billIncoming,
  cancelBill,
  cancelPo,
  createBill,
  createSupplier,
  getBill,
  getExpectedLines,
  getGrn,
  listInspectionQueuePage,
  getPo,
  getRules,

  listUnbilledGrns,
  previewBill,
  previewReorder,
  reassignGrn,
  receiveIncoming,
  recordArrival,
  recordPayment,
  rejectPo,
  savePo,
  sendPo,
  shortClosePo,
  submitPo,
  updateSupplier,
} from './procurement';
export { crewApi, staffApi } from './staff';
// Stage 5: dispatch, the security gate, the driver and the fleet board
export {
  completeTrip,
  createTrip,
  deliverOrder,
  flagLoadLine,
  getCounterPickups,
  getDispatchFleet,
  getDispatchStaging,
  getDriverTrips,
  getFleetBoard,
  getLoadingBoard,
  getRunSheet,
  getTrip,
  getTripBoard,
  getVehicleLocations,
  markLoaded,
  releaseTrip,
  revokeFromTrip,
  setVehicleYard,
  signOffLoad,
  startTrip,
  // The supervisor's overrides on a trip on the road
  addStop,
  getOverrideOptions,
  moveStop,
  removeStop,
} from './logistics';
// Stage 6: the supervisor desk (approvals and settings)
export {
  acknowledgeReturnFlag,
  approveCount,
  approveCredit,
  approveCreditNote,
  approvePetty,
  approvePrice,
  approveStockDoc,
  createSchedule,
  getPriceReview,
  getStockTake,
  listCreditOverridePage,
  rejectCount,
  rejectCredit,
  rejectCreditNote,
  rejectPetty,
  rejectPrice,
  rejectStockDoc,
  setScheduleActive,
} from './approvals';
// Release 0.1.0 (S2): the supervisor's credit allowances
export { changeCreditAllowance, getAllowanceLeft, listCreditAllowances, revokeCreditAllowance } from './creditAllowances';
export {
  cancelScheduledPrice,
  createGodown,
  exportPriceCsv,
  getAllSettings,
  getGstStatus,
  getPriceHistory,
  importPriceCsv,
  listAdminGodowns,

  moveGodown,
  previewPriceCsv,
  priceSampleCsv,
  setListPrice,
  setOwnerStaff,
  updateCompany,
  updateComplianceSettings,
  updateGodown,
  updateNumbering,
  updatePriceRules,
} from './settings';
// E-mail loads in a chunk of its own (hooks/useEmail.ts, hooks/useEmailActions.ts import api/email.ts)
// Stage 7: the MD's figures
export { downloadActivityCsv, downloadReportCsv, getDashboard, listReports, refreshDashboard } from './analytics';
// Stage 7: scan & identify
export {
  analyseDocument,
  approveProduct,
  convertToBill,
  convertToOrder,
  countOpenDocuments,
  getDocument,
  getDocumentFile,
  listDocuments,
  processDocument,
  rejectDocument,
  rejectProduct,
  requestProduct,
  updateProductRequest,
  uploadDocument,
  withdrawProductRequest,
} from './scan';
// Stage 7: the Tally sync
export {
  acceptDifference,
  bringInDifference,
  downloadTallyXml,
  fixTallyJob,
  getNotYetInTally,
  listNightly,
  listTallyDifferences,
  listTallyJobs,
  getTallyChip,
  getTallyConsole,
  getTallyJob,
  getTallyJobXml,
  getTallySister,
  pauseTally,
  removedInTally,
  resendDifference,
  resolveDifference,
  resolveTallyJob,
  retryTallyJob,
  searchTally,
  sendNextToTally,
  previewSyncStart,
  setSyncStart,
  setTenderBank,
  startNightly,
} from './tally';
// Stage 7: statutory documents and GST returns
export {
  findOrderEInvoiceRows,
  findOrderEInvoices,
  findOrderEwayBills,
  getEInvoiceJson,
  getGstr1Summary,
  getGstr2bMatch,
  retryEInvoice,
  retryEwayBill,
} from './compliance';
// Web 0.1.0 (26 Nov 2026): the statutory registers and actions (billing > e-Invoices & e-Way Bills), GSTR-3B, exports, 2B import
export {
  cancelEInvoice,
  cancelEwayBill,
  downloadGstr1Csv,
  downloadGstr2bCsv,
  downloadGstr3bCsv,
  extendEwayBill,
  getEInvoice,
  getEwayBill,
  getGstr3bSummary,
  importGstr2b,
  listEInvoiceQueue,
  listEInvoices,
  listEwayBills,
  listEwayQueue,
  rematchGstr2b,
  updateEwayVehicle,
} from './compliance';
// Stage 8: one page of each register (server-side paging)
export { listOrders, listOrdersFor } from './orders';
export { listOfficeCashEntries } from './receivables';
export { listBillPage, listGrnPage, listPaymentPage, listPoPage } from './procurement';
// Review 19 Nov 2026: the purchase desk's server pages and searches (suppliers, a supplier's ledger, bills, incoming, reorder)
export { findBills, findBillsFor, findPayment, getReorderListCounted, getSupplierLedgerPage, listIncomingPage, listSupplierPage, listSupplierPageFor, searchSuppliers } from './procurement';
export { getActivityPage, getReportPage } from './analytics';
// Stage 9: the supervisor's lists, World Market links, opening balances and the stock ledger
export { confirmWmLink, getCashLists, linkWm, saveBank, saveExpenseHead, setItemDormant, unlinkWm } from './settings';
export { downloadOpeningSample, getOpeningStatus, markGoLive, postOpening, previewOpening } from './opening';
export { getItemMovements } from './inventory';
// The vehicle master (logistics:vehicle_manage writes): the supervisor's Vehicles pages
export { getVehicle, listExpiringPapers, listMaintenance, listVehiclePapers, listVehicles } from './vehicles';
export { listItemPage } from './itemMaster';
// Review 19 Nov 2026: the supervisor's lists paged on the server (hooks/useSupervisorPages.ts)
export { listPriceListPage, listWorldMarketPage } from './settings';
export { listCountPage, listSchedulePage, updateSchedule } from './approvals';
// Review 19 Nov 2026: billing's customers and dues paged on the server, with the book's summary (hooks/usePagedLists.ts)
export { listReceivablesPage } from './receivables';
// The 19 Nov 2026 update: receivables filters and summaries, one receipt by id, the ledger newest first
export { findReceipt, listCreditNotePage, listReceivablesPageFor, readLedgerPeriod } from './receivables';
// 0.2.0 step 2a-2 (A8): the invoice a credit note goes against, with its lines (the list rows carry lineCount only)
export { getCreditableInvoice } from './receivables';
// Review 19 Nov 2026: the godown, driver and scan desks' reads (alerts and product requests by page, the stock by page,
// the driver's cash still held)
export { getAlertsPage, getAlertsPageCompat } from './inventory';
// The 19 Nov 2026 update: the godown's picked orders not yet released (P5)
export { listPicked } from './inventory';

export { listProductRequestPage } from './scan';
export { listItemStockPage } from './masters';
export { toItemView as liveItemView } from './masterViews';
// Release 0.1.0, step 3 (A7, A8, A10): the batch picker, the near-expiry list, the wrong-batch actions and the claim tags
export { getClaimSuggestion, getOrderClaimSuggestion, pickLineAgain, tagClaim, takePickedBatch, untagClaim } from './orders';
export { listNearExpiry, listOrderBatches } from './billingStock';
