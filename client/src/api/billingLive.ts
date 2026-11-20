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
  listAllOrders,
  listCounterReceipts,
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
  getCustomerPrices,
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
  setOffCreditNote,
  // A2: who owes what, and the customer's channel and collection owner
  assignCustomerOwner,
  listReceivables,
  setCustomerChannel,
} from './receivables';
export { toCustomerView as liveCustomerView } from './masterViews';
export {
  getAlerts,
  getCount,
  getCountsDue,
  getPickCard,
  getPickingQueue,
  getReturn,
  getTransfer,
  getTransferVehicles,
  listDamage,
  listReturns,
  listStockDocs,
  listTransfers,
  listYards,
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
  getInspectionQueue,
  getPo,
  getReorderList,
  getRules,
  getSupplierLedger,
  listBills,
  listGrns,
  listIncoming,
  listPayments,
  listPos,
  listSuppliers,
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
export { crewApi, mergeHolders, staffApi } from './staff';
// Stage 5: dispatch, the security gate, the driver and the fleet board
export {
  claimLoadCheck,
  completeTrip,
  createTrip,
  createYard,
  deliverOrder,
  flagLoadLine,
  getCounterPickups,
  getDispatchFleet,
  getDispatchStaging,
  getDriverTrips,
  getFleetBoard,
  getLoadingTrips,
  getRunSheet,
  getTrip,
  getTrips,
  getVehicleLocations,
  markLoaded,
  releaseTrip,
  removeYard,
  renameYard,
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
  listCreditOverrides,
  rejectCount,
  rejectCredit,
  rejectCreditNote,
  rejectPetty,
  rejectPrice,
  rejectStockDoc,
  setScheduleActive,
} from './approvals';
export {
  cancelScheduledPrice,
  createGodown,
  exportPriceCsv,
  getAllSettings,
  getPriceHistory,
  importPriceCsv,
  listAdminGodowns,
  listOwners,
  listPriceLists,
  moveGodown,
  previewPriceCsv,
  priceSampleCsv,
  removeCustomerPrice,
  setCustomerPrice,
  setListPrice,
  setOwnerStaff,
  updateCompany,
  updateComplianceSettings,
  updateGodown,
  updateNumbering,
  updatePriceRules,
} from './settings';
// Stage 7: customer e-mail
export {
  getEmailMessage,
  getEmailSettings,
  getOutbox,
  listCustomersWithoutEmail,
  listEmailTemplates,
  listNotices,
  previewEmailTemplate,
  previewNotice,
  requeueEmails,
  resetEmailTemplate,
  runScheduledEmails,
  saveEmailTemplate,
  sendNotice,
  updateCustomerEmail,
  updateEmailSettings,
} from './email';
// Stage 7: the MD's figures
export { downloadActivityCsv, downloadReportCsv, getActivity, getDashboard, getReport, listReports, refreshDashboard } from './analytics';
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
  listProductGroups,
  listProductRequests,
  processDocument,
  rejectDocument,
  rejectProduct,
  requestProduct,
  uploadDocument,
} from './scan';
// Stage 7: the Tally sync
export {
  acceptDifference,
  bringInDifference,
  downloadTallyXml,
  fixTallyJob,
  getNotYetInTally,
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
  setSyncStart,
  setTenderBank,
  startNightly,
} from './tally';
// Stage 7: statutory documents and GST returns
export {
  downloadEInvoicePdf,
  downloadEwayBillPdf,
  downloadTaxInvoicePdf,
  findOrderEInvoice,
  findOrderEwayBill,
  getEInvoiceJson,
  getGstr1Summary,
  getGstr2bMatch,
  retryEInvoice,
  retryEwayBill,
} from './compliance';
// Stage 8: one page of each register (server-side paging)
export { listOrders, listOrdersFor } from './orders';
export { listOfficeCashEntries } from './receivables';
export { listBillPage, listGrnPage, listPaymentPage, listPoPage } from './procurement';
// Review 19 Nov 2026: the purchase desk's server pages and searches (suppliers, a supplier's ledger, bills, incoming, reorder)
export { findBills, findBillsFor, findPayment, getReorderListCounted, getSupplierLedgerPage, listIncomingPage, listSupplierPage, listSupplierPageFor, searchSuppliers } from './procurement';
export { getActivityPage, getReportPage } from './analytics';
// Stage 9: the supervisor's lists, World Market links, opening balances and the stock ledger
export { confirmWmLink, getCashLists, linkWm, listWorldMarketLinks, saveBank, saveExpenseHead, setItemDormant, unlinkWm } from './settings';
export { downloadOpeningSample, getOpeningStatus, markGoLive, postOpening, previewOpening } from './opening';
export { getItemMovements } from './inventory';
// The vehicle master (logistics:vehicle_manage writes): the supervisor's Vehicles pages
export { getVehicle, listExpiringPapers, listMaintenance, listVehiclePapers, listVehicles } from './vehicles';
export { listItemPage } from './itemMaster';
// Review 19 Nov 2026: the supervisor's lists paged on the server (hooks/useSupervisorPages.ts)
export { listPriceListPage, listWorldMarketPage } from './settings';
export { listCountPage } from './approvals';
// Review 19 Nov 2026: billing's customers and dues paged on the server, with the book's summary (hooks/usePagedLists.ts)
export { listReceivablesPage } from './receivables';
// The 19 Nov 2026 update: receivables filters and summaries, one receipt by id, the ledger newest first
export { findReceipt, listCreditNotePage, listReceivablesPageFor, readLedgerPeriod } from './receivables';
// Review 19 Nov 2026: the godown, driver and scan desks' reads (alerts and product requests by page, the stock by page,
// the driver's cash still held)
export { getAlertsPage, getAlertsPageCompat } from './inventory';
// The 19 Nov 2026 update: the godown's picked orders not yet released (P5)
export { listPicked } from './inventory';

export { listProductRequestPage } from './scan';
export { listItemStockPage } from './masters';
export { toItemView as liveItemView } from './masterViews';
