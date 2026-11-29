// The supplier master beyond its form (release 0.1.0, M4; procurement-payables-service suppliers.service.ts and
// supplier-import.service.ts): one supplier by id, deactivated and brought back with a reason, and the CSV: this book's
// suppliers, a sample, an import previewed first, all or nothing. purchase:supplier_manage for the writes and the files.
import { z } from 'zod';
import { request } from './client';
import { ImportPreviewSchema, type CustomerImportPreview } from './customerMaster';
import { ENDPOINTS, pathOf } from './endpoints';
import { SupplierSchema } from './procurement';

/** GET /purchase/suppliers/:id: in use or deactivated (history). */
export const getSupplier = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.purchase.supplier, { id }), { signal, schema: SupplierSchema });

export const deactivateSupplier = (id: string, reason: string) => request(pathOf(ENDPOINTS.purchase.supplierDeactivate, { id }), { body: { reason }, schema: SupplierSchema });
export const reactivateSupplier = (id: string, reason: string) => request(pathOf(ENDPOINTS.purchase.supplierReactivate, { id }), { body: { reason }, schema: SupplierSchema });

export const exportSuppliersCsv = () => request(ENDPOINTS.purchase.supplierExportCsv, { schema: z.string() });
export const suppliersSampleCsv = () => request(ENDPOINTS.purchase.supplierSampleCsv, { schema: z.string() });

/** The customers' preview shape: nothing is saved; refused rows first (the first 100 rows of the answer). */
export type SupplierImportPreview = CustomerImportPreview;
export const previewSupplierImport = (csv: string) => request(ENDPOINTS.purchase.supplierImportPreview, { body: { csv }, query: { page: 1, limit: 100 }, schema: ImportPreviewSchema });
/** All or nothing: a refused row refuses the file (400 ROWS_REFUSED). */
export const importSuppliers = (csv: string) => request(ENDPOINTS.purchase.supplierImport, { body: { csv }, schema: z.object({ created: z.number(), updated: z.number() }) });
