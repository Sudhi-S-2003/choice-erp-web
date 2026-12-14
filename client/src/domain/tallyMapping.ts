// The names in Tally as a form (release 0.1.0, P6b; tally-sync-service's MappingEditDto): what is typed, what is wrong with it in
// plain words, and the fields that changed alone (the service takes a partial body).
import { TALLY_OPTIONAL_LEDGER_KEYS, type ApiTallyMapping, type MappingEdit } from '../api/tallyAdmin';

const optionalLedger = (k: string) => (TALLY_OPTIONAL_LEDGER_KEYS as readonly string[]).includes(k);

export interface UnitRow {
  name: string;
  decimals: string;
  erp: string;
}
export interface MappingForm {
  tallyCompany: string;
  voucherTypes: Record<string, string>;
  ledgers: Record<string, string>;
  batch: string;
  godown: string;
  wmPrefix: string;
  wmStockGroup: string;
  priceTag: string;
  priceIndex: string;
  debtorsGroup: string;
  creditorsGroup: string;
  /** The units a person gave; the ones read from Tally stay beside them. */
  units: UnitRow[];
  backupWindows: { from: string; to: string }[];
  sendSalesCancel: boolean;
  typeCheck: ApiTallyMapping['typeCheck'];
}

const names = (m: Record<string, string | null>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v ?? '']));

export const mappingForm = (m: ApiTallyMapping): MappingForm => ({
  tallyCompany: m.tallyCompany,
  voucherTypes: names(m.voucherTypes),
  ledgers: names(m.ledgers),
  batch: m.batch,
  godown: m.godown,
  wmPrefix: m.wmPrefix,
  wmStockGroup: m.wmStockGroup,
  priceTag: m.priceUdf.tag,
  priceIndex: String(m.priceUdf.index),
  debtorsGroup: m.debtorsGroup,
  creditorsGroup: m.creditorsGroup,
  units: m.units.filter((u) => !u.auto).map((u) => ({ name: u.name, decimals: String(u.decimals), erp: u.erp ?? '' })),
  backupWindows: m.backupWindows.map((w) => ({ ...w })),
  sendSalesCancel: m.sendSalesCancel,
  typeCheck: m.typeCheck,
});

/** The first thing wrong with the form, in words; null when it can be saved. */
export function mappingProblem(f: MappingForm): string | null {
  const blank = (v: string, max = 100) => !v.trim() || v.trim().length > max;
  if (blank(f.tallyCompany, 200)) return 'Give the company’s name in Tally.';
  if (Object.values(f.voucherTypes).some((v) => blank(v))) return 'Give every voucher type’s name, at most 100 characters.';
  // An optional ledger (the credit note without reference's, D2-52) may stay empty; any name given is checked like the rest
  if (Object.entries(f.ledgers).some(([k, v]) => (optionalLedger(k) ? v.trim().length > 100 : blank(v)))) return 'Give every ledger’s name, at most 100 characters.';
  for (const [v, what, max] of [
    [f.batch, 'the batch name', 100],
    [f.godown, 'the godown', 100],
    [f.wmPrefix, 'the World Market prefix', 20],
    [f.wmStockGroup, 'the World Market stock group', 100],
    [f.debtorsGroup, 'the customers’ group', 100],
    [f.creditorsGroup, 'the suppliers’ group', 100],
  ] as const)
    if (blank(v, max)) return `Give ${what}, at most ${max} characters.`;
  if (!/^[A-Za-z0-9_]{1,60}$/.test(f.priceTag.trim())) return 'The price field’s tag takes letters, digits and underscores only, at most 60.';
  if (!/^\d{1,9}$/.test(f.priceIndex.trim())) return 'The price field’s index is a whole number.';
  for (const u of f.units) {
    if (blank(u.name)) return 'Give each unit its name in Tally, or remove the row.';
    if (!/^[0-4]$/.test(u.decimals.trim())) return `${u.name.trim()}: a unit has 0 to 4 decimals.`;
  }
  if (f.backupWindows.length > 10) return 'At most 10 backup times.';
  if (f.backupWindows.some((w) => !w.from || !w.to)) return 'Give each backup time its start and its end.';
  return null;
}

const changedNames = (now: Record<string, string>, was: Record<string, string>) => {
  const out: Record<string, string> = {};
  // A blank name is never sent (the service refuses one): an optional ledger left empty stays as it is
  for (const [k, v] of Object.entries(now)) if (v.trim() && v.trim() !== (was[k] ?? '')) out[k] = v.trim();
  return Object.keys(out).length ? out : undefined;
};

/** The fields that differ from what was read, as the service takes them; empty when nothing changed. A new company name is asked again by the screen. */
export function mappingEdit(f: MappingForm, read: ApiTallyMapping): MappingEdit {
  const was = mappingForm(read);
  const e: MappingEdit = {};
  for (const k of ['tallyCompany', 'batch', 'godown', 'wmPrefix', 'wmStockGroup', 'debtorsGroup', 'creditorsGroup'] as const) if (f[k].trim() !== was[k]) e[k] = f[k].trim();
  const voucherTypes = changedNames(f.voucherTypes, was.voucherTypes);
  if (voucherTypes) e.voucherTypes = voucherTypes;
  const ledgers = changedNames(f.ledgers, was.ledgers);
  if (ledgers) e.ledgers = ledgers;
  if (f.priceTag.trim() !== was.priceTag || f.priceIndex.trim() !== was.priceIndex) e.priceUdf = { tag: f.priceTag.trim(), index: Number(f.priceIndex) };
  if (JSON.stringify(f.units) !== JSON.stringify(was.units)) e.units = f.units.map((u) => ({ name: u.name.trim(), decimals: Number(u.decimals), erp: u.erp.trim() || null }));
  if (JSON.stringify(f.backupWindows) !== JSON.stringify(was.backupWindows)) e.backupWindows = f.backupWindows;
  if (f.sendSalesCancel !== was.sendSalesCancel) e.sendSalesCancel = f.sendSalesCancel;
  if (f.typeCheck !== was.typeCheck) e.typeCheck = f.typeCheck;
  return e;
}
