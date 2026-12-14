// A new product asked for from a scanned line (document-scan-service, products.service.ts): the form's own checks, the same
// the service makes first (CreateProductRequestDto), so the requester's correction (0.2.0 piece 9d) shows a problem before
// it is sent, and the body the correction sends.
import type { ProductRequestBody } from '../api/scan';

export interface RequestForm {
  name: string;
  unitId: string;
  gstRate: string;
  hsnCode: string;
  shortCode: string;
  groupId: string;
  newGroup: string;
  groupIsNew: boolean;
}

/** What is missing or wrong, in a line, or null: a name of 3 or more letters, a unit, a GST rate, an HSN of 4, 6 or 8 digits, a group, a 3-letter code if any. */
export function requestFormProblem(f: RequestForm): string | null {
  if (f.name.trim().length < 3) return 'A name of 3 letters or more is needed.';
  if (!f.unitId) return 'Choose a unit.';
  if (f.gstRate === '') return 'Choose a GST rate.';
  if (!/^(\d{4}|\d{6}|\d{8})$/.test(f.hsnCode.trim())) return 'The HSN code is 4, 6 or 8 digits.';
  if (!(f.groupIsNew ? f.newGroup.trim() : f.groupId)) return f.groupIsNew ? 'Name the group to be added.' : 'Choose a group.';
  if (f.shortCode.trim() !== '' && !/^[A-Za-z]{3}$/.test(f.shortCode.trim())) return 'The code is 3 letters, or leave it empty.';
  return null;
}

/** The PUT body: the form's fields, a group by id or by name (one of the two), and the prices as given. */
export function requestBody(f: RequestForm, prices: { purchaseRate: number | null; sellingPrice: number | null; mrp: number | null }): Omit<ProductRequestBody, 'source'> {
  return {
    name: f.name.trim(),
    unitId: f.unitId,
    gstRate: Number(f.gstRate),
    hsnCode: f.hsnCode.trim(),
    shortCode: f.shortCode.trim() ? f.shortCode.trim().toUpperCase() : null,
    ...(f.groupIsNew ? { newGroup: f.newGroup.trim() } : { groupId: f.groupId }),
    purchaseRate: prices.purchaseRate,
    sellingPrice: prices.sellingPrice,
    mrp: prices.mrp,
  };
}
