// The customer master on the billing desk (customer:manage): add a customer, edit one from its ledger, and import a CSV of
// new and changed customers after a preview. The GSTIN is checked here as the service checks it (format, check digit,
// state). Channel, collection owner and outstanding are not edited here: the ledger's panel and the owner screen do that.
// Release 0.1.0 (D-C2): the credit limit and credit days are shown and sent only with customer:credit_terms_manage (without
// it a new customer is a cash customer); the credit cycle is set on the customer's page (CreditTerms.tsx).
import { Download } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { CUSTOMER_TYPE_LABEL, CUSTOMER_TYPES, type CustomerBody, type CustomerImportPreview, type CustomerType } from '../../api/customerMaster';
import { Badge, Button, ButtonKey, Field, Dialog, FileButton, Select, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { ErrorBox } from '../../components/messages';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useCustomerMasterActions } from '../../hooks/useCustomerMaster';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { downloadCsv } from '../../lib/csv';
import { countOf } from '../../lib/format';
import { toast } from '../../store/toast';
import { CHANNEL_LABEL, CHANNELS } from '../../domain/channels';
import type { Channel, Customer } from '../../types';
import { usePriceLevels } from '../../hooks/usePriceLevels';
import { CHANNEL_LEVEL, levelWords } from '../../domain/priceLevels';

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The service's check (common/utils/gstin.util.ts): 2 digits, 13 letters or digits, the mod-36 check digit last. */
export function isValidGstin(gstin: string): boolean {
  if (!/^\d{2}[0-9A-Z]{13}$/.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

const TYPE_OPTIONS = CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABEL[t] }));
const CHANNEL_OPTIONS = CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }));

const amount = (raw: string) => Number(raw.replace(/[₹,\s]/g, ''));
const typeOf = (t: string | undefined): CustomerType => ((CUSTOMER_TYPES as readonly string[]).includes(t ?? '') ? (t as CustomerType) : 'HORECA');

/** What the customer form holds, as typed (strings, as the inputs keep them). */
export interface CustomerFormValues {
  code: string;
  name: string;
  tallyName: string;
  type: CustomerType;
  gstin: string;
  address: string;
  area: string;
  pincode: string;
  stateCode: string;
  distance: string;
  phone: string;
  email: string;
  limit: string;
  days: string;
  /** The customer's own price level's id; '' for its channel's. */
  level: string;
  channel: Channel;
}

/** The form's starting values: the customer's, or a new customer's defaults (Kerala, 0 km, cash only). */
export function customerFormValues(customer?: Customer): CustomerFormValues {
  return {
    code: customer?.code ?? '',
    name: customer?.name ?? '',
    tallyName: customer?.tallyName ?? '',
    type: typeOf(customer?.customerType),
    gstin: customer?.gstin ?? '',
    address: customer?.address ?? '',
    area: customer?.area ?? '',
    pincode: customer?.pincode ?? '',
    stateCode: customer?.stateCode ?? '32',
    distance: customer ? String(customer.distanceKm ?? 0) : '0',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    limit: customer ? String(customer.creditLimit) : '0',
    days: customer ? String(customer.creditDays) : '0',
    level: customer?.priceLevelId ?? '',
    channel: customer?.channel ?? 'INSTITUTIONAL',
  };
}

/** True when any field differs from what the form opened with. */
export const customerFormChanged = (start: CustomerFormValues, now: CustomerFormValues) => (Object.keys(start) as (keyof CustomerFormValues)[]).some((k) => start[k] !== now[k]);

/**
 * What an edit sends (PATCH: null clears the Tally name, GSTIN or e-mail). The credit limit and credit days go only with
 * `terms`, the permission to manage credit terms (D-C2), and the price level only with `pricing`, the permission to manage
 * customer prices (P6e): without it the service refuses them, so they are not sent at all.
 */
export function customerEditBody(v: CustomerFormValues, terms: boolean, pricing = false): CustomerBody {
  return {
    name: v.name.trim(),
    tallyName: v.tallyName.trim() || null,
    customerType: v.type,
    gstin: v.gstin.trim().toUpperCase() || null,
    address: v.address.trim(),
    area: v.area.trim(),
    pincode: v.pincode.trim(),
    stateCode: v.stateCode,
    distanceKm: Number(v.distance),
    phone: v.phone.trim(),
    email: v.email.trim().toLowerCase() || null,
    ...(terms ? { creditLimit: amount(v.limit), creditDays: Number(v.days) } : {}),
    ...(pricing ? { priceLevelId: v.level || null } : {}),
  };
}

/** What adding a customer sends: what is empty left out. Without `terms` no credit field goes, so it is a cash customer. */
export function newCustomerBody(v: CustomerFormValues, terms: boolean, pricing = false): CustomerBody & { code: string; channel: Channel } {
  const { tallyName, gstin, email, ...rest } = customerEditBody(v, terms, pricing);
  return { ...rest, code: v.code.trim(), channel: v.channel, ...(tallyName ? { tallyName } : {}), ...(gstin ? { gstin } : {}), ...(email ? { email } : {}) };
}

/** Add a customer (no `customer`), or edit one. `onSaved` gets the saved customer's id. */
export function CustomerForm({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved?: (id: string) => void }) {
  const actions = useCustomerMasterActions();
  // The credit limit and days are shown, checked and sent only to someone allowed to manage credit terms (D-C2)
  const actor = useActor();
  const terms = actor.can(DESK_ACCESS.creditTermsManage);
  // The price level decides what the customer pays: set by whoever manages customer prices, read by everyone
  const pricing = actor.can(DESK_ACCESS.customerPrices);
  const { data: levels } = usePriceLevels();
  const [start] = useState(() => customerFormValues(customer));
  const [code, setCode] = useState(start.code);
  const [name, setName] = useState(start.name);
  const [tallyName, setTallyName] = useState(start.tallyName);
  const [type, setType] = useState<CustomerType>(start.type);
  const [gstin, setGstin] = useState(start.gstin);
  const [address, setAddress] = useState(start.address);
  const [area, setArea] = useState(start.area);
  const [pincode, setPincode] = useState(start.pincode);
  const [stateCode, setStateCode] = useState(start.stateCode);
  const [distance, setDistance] = useState(start.distance);
  const [phone, setPhone] = useState(start.phone);
  const [email, setEmail] = useState(start.email);
  const [limit, setLimit] = useState(start.limit);
  const [days, setDays] = useState(start.days);
  const [level, setLevel] = useState(start.level);
  const [channel, setChannel] = useState<Channel>(start.channel);
  const [tried, setTried] = useState(false);
  const ids = useId();
  const levelChoices = useMemo(() => {
    const all = levels ?? [];
    const channelLevel = all.find((l) => l.code === CHANNEL_LEVEL[channel]);
    const open = all.filter((l) => l.active || l.id === level).map((l) => ({ value: l.id, label: l.active ? l.name : `${l.name} (inactive)` }));
    // While the levels are not read, the customer's own stays as it is
    if (level && !open.some((o) => o.value === level)) open.unshift({ value: level, label: customer?.priceLevelCode ? levelWords(customer.priceLevelCode) : 'Its own level' });
    return [{ value: '', label: `Its channel’s (${channelLevel?.name ?? levelWords(CHANNEL_LEVEL[channel])})` }, ...open];
  }, [levels, level, channel, customer?.priceLevelCode]);

  const gst = gstin.trim().toUpperCase();
  const problems: Record<string, string> = {};
  if (!customer && !/^[A-Za-z0-9/_.-]{1,30}$/.test(code.trim())) problems.code = '1 to 30 letters, digits or / _ . -';
  if (name.trim().length < 2) problems.name = 'The customer’s name.';
  if (gst && !isValidGstin(gst)) problems.gstin = 'Not a valid GSTIN: 15 characters, the last a check digit.';
  else if (gst && gst.slice(0, 2) !== stateCode) problems.gstin = `This GSTIN is from state ${gst.slice(0, 2)}; the state code says ${stateCode}.`;
  if (!address.trim()) problems.address = 'Where goods are delivered.';
  if (!area.trim()) problems.area = 'The area or locality.';
  if (!/^[1-9][0-9]{5}$/.test(pincode.trim())) problems.pincode = '6 digits, not starting with 0.';
  if (!/^[0-9]{2}$/.test(stateCode)) problems.stateCode = '2 digits (Kerala is 32).';
  if (!(Number(distance) >= 0)) problems.distance = 'Kilometres from the godown, 0 or more.';
  if (!/^\+?[0-9][0-9 -]{5,18}[0-9]$/.test(phone.trim())) problems.phone = 'Digits, spaces or dashes.';
  if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) problems.email = 'Not an e-mail address.';
  if (terms && !(amount(limit) >= 0)) problems.limit = 'An amount, 0 for cash only.';
  if (terms && !(Number.isInteger(Number(days)) && Number(days) >= 0 && Number(days) <= 365)) problems.days = '0 to 365.';
  const show = (k: string) => (tried ? problems[k] : undefined);

  const values: CustomerFormValues = { code, name, tallyName, type, gstin, address, area, pincode, stateCode, distance, phone, email, limit, days, level, channel };
  // A new customer leaves out what is empty; an edit sends null to clear it
  const save = useAction(() => (customer ? actions.update(customer.id, customerEditBody(values, terms, pricing)) : actions.create(newCustomerBody(values, terms, pricing))));
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (saved) => {
        toast.success(customer ? `${saved.name} saved.` : `${saved.name} added as ${saved.code}.`);
        onClose();
        onSaved?.(saved.id);
      },
    });
  };
  useKeys('Customer form', [{ id: 'save', run: () => submit() }]);

  // Every field the form holds, against what it opened with: a change to any of them asks before the form closes
  const dirty = customerFormChanged(start, values);
  return (
    <Dialog
      open
      size="lg"
      title={customer ? `Edit ${customer.name}` : 'Add a customer'}
      subtitle={customer ? `${customer.code}. Channel and collection owner are changed on the ledger.` : 'Its channel picks the invoice series; it can be changed later on the ledger.'}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="customer-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            {customer ? 'Save' : 'Add customer'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="customer-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!customer && (
          <Field label="Code" problem={show('code')} hint="The book's code for the customer; it never changes.">
            <input className="input font-mono" value={code} maxLength={30} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} data-autofocus />
          </Field>
        )}
        <Field label="Name" problem={show('name')} wide={!!customer}>
          <input className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} {...(customer ? { 'data-autofocus': true } : {})} />
        </Field>
        <Field label="Tally ledger name" hint="Only when Tally names it differently.">
          <input className="input" value={tallyName} maxLength={120} onChange={(e) => setTallyName(e.target.value)} />
        </Field>
        <Field label="Type" htmlFor={`${ids}-type`}>
          <Select id={`${ids}-type`} value={type} onChange={(v) => setType(v as CustomerType)} options={TYPE_OPTIONS} />
        </Field>
        {!customer && (
          <Field label="Channel" htmlFor={`${ids}-channel`}>
            <Select id={`${ids}-channel`} value={channel} onChange={(v) => setChannel(v as Channel)} options={CHANNEL_OPTIONS} />
          </Field>
        )}
        <Field label="GSTIN" problem={show('gstin')} hint="Leave empty for an unregistered customer.">
          <input className="input font-mono uppercase" value={gstin} maxLength={15} onChange={(e) => setGstin(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="State code" problem={show('stateCode')} hint="Place of supply: the GSTIN's first two digits.">
          <input className="input font-mono" inputMode="numeric" value={stateCode} maxLength={2} onChange={(e) => setStateCode(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Address" problem={show('address')} wide>
          <input className="input" value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Area" problem={show('area')}>
          <input className="input" value={area} maxLength={80} onChange={(e) => setArea(e.target.value)} />
        </Field>
        <Field label="PIN code" problem={show('pincode')}>
          <input className="input font-mono" inputMode="numeric" value={pincode} maxLength={6} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Distance (km)" problem={show('distance')} hint="From the godown: sets the e-Way Bill's validity.">
          <input className="input text-right" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} />
        </Field>
        <Field label="Phone" problem={show('phone')}>
          <input className="input" type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="E-mail" problem={show('email')} hint="Invoice copies, receipts and statements go here.">
          <input className="input" type="email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {terms && (
          <>
            <Field label="Credit limit (₹)" problem={show('limit')} hint="0 for cash only.">
              <input className="input text-right" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
            </Field>
            <Field label="Credit days" problem={show('days')} hint={customer?.creditCycle ? 'Used only while the terms are Days: this customer pays on a cycle (Credit terms on the page).' : undefined}>
              <input className="input text-right" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </>
        )}
        <Field label="Price level" htmlFor={`${ids}-level`} hint={pricing ? 'Its own level counts on every channel. A price of its own for a product comes before it.' : 'Set by whoever manages customer prices.'}>
          <Select id={`${ids}-level`} value={level} disabled={!pricing} onChange={setLevel} options={levelChoices} />
        </Field>
        {!terms && !customer && (
          <p className="text-xs text-slate-600 sm:col-span-2">It is added as a cash customer (no credit). Someone allowed to manage credit terms can give it credit on its page.</p>
        )}
      </form>
    </Dialog>
  );
}

const ACTION_LABEL = { NEW: 'New customer', UPDATE: 'Changed', UNCHANGED: 'Unchanged' } as const;

/** Import this book's customers from a CSV, after a preview. */
export function ImportCustomers({ onClose }: { onClose: () => void }) {
  const actions = useCustomerMasterActions();
  // The service refuses a row that gives credit or changes it from anyone without this permission (D-C2)
  const terms = useActor().can(DESK_ACCESS.creditTermsManage);
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<CustomerImportPreview | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [reading, setReading] = useState(false);
  const post = useAction(() => actions.importCsv(text!));

  const sample = async () => {
    try {
      downloadCsv('customers-sample.csv', await actions.sampleCsv());
      toast.success('customers-sample.csv downloaded.');
    } catch (e) {
      toast.error(e as Error);
    }
  };
  const pick = async (file: File | undefined) => {
    if (!file) {
      // The file was removed: nothing to preview or import
      setName('');
      setText(null);
      setPreview(null);
      setError(null);
      return;
    }
    setReading(true);
    const t = await file.text();
    setName(file.name);
    setText(t);
    try {
      setPreview(await actions.preview(t));
      setError(null);
    } catch (e) {
      setPreview(null);
      setError(e as Error);
    } finally {
      setReading(false);
    }
  };
  const ready = !!preview && preview.invalid === 0 && preview.creates + preview.updates > 0;
  return (
    <Dialog
      open
      size="xl"
      title="Import customers (CSV)"
      subtitle="Download this book's customers, edit the file and upload it. A known code changes that customer (a blank cell leaves the field as it is); a new code adds one."
      dirty={!!text}
      dismissible={!post.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={post.isPending} offline="ok">
            Cancel
          </Button>
          <Button
            onClick={() => post.mutate(undefined, { onSuccess: (r) => (toast.success(`${countOf(r.created, 'customer')} added, ${countOf(r.updated, 'customer')} changed.`), onClose()) })}
            disabled={!ready}
            busy={post.isPending}
            busyLabel="Importing…"
            data-primary
          >
            Confirm import
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-start gap-2">
          <FileButton
            label={name ? 'Choose another file' : 'Choose a CSV file'}
            accept=".csv,text/csv"
            busy={reading}
            busyLabel="Reading…"
            fileName={name || null}
            autoFocus
            onFiles={([file]) => void pick(file)}
          />
          <Button variant="secondary" offline="ok" onClick={() => void sample()}>
            <Download className="h-4 w-4" /> Download sample CSV
          </Button>
        </div>
        <p className="text-xs text-slate-600">
          <b>Columns:</b> code, name, tally_name, customer_type (HORECA, RETAIL, SUPERMARKET, WALKIN), gstin, address, area, pincode, state_code, distance_km, phone, email, credit_limit, credit_days, price_level, tally_group (the Tally group that already holds the ledger: a customer with no collection owner gets that group&apos;s owner; it never moves one), active (yes or no: no deactivates the customer, yes brings it back), sister_company (shown only: the mark is set on the customer&apos;s page). A new customer
          needs every one but tally_name, gstin, email, distance_km, price_level, credit_limit, credit_days, tally_group, active and sister_company; with both credit cells blank it is a cash customer. Tally name, GSTIN and e-mail are cleared on the customer, not by the file.
          {terms
            ? ' The credit cycle is not in the file: set it under Credit terms on the customer’s page.'
            : ' Only someone allowed to manage credit terms may give credit or change a credit limit or credit days: leave those cells blank, or as downloaded.'}
        </p>
        <ErrorBox error={error} />
        {preview && (
          <>
            <div className="flex flex-wrap gap-2" role="status">
              <Badge tone="emerald">{countOf(preview.valid, 'row')} read</Badge>
              <Badge tone={preview.invalid ? 'rose' : 'slate'}>{preview.invalid} refused</Badge>
              <Badge tone="indigo">{countOf(preview.creates, 'new customer')}</Badge>
              <Badge tone="indigo">{countOf(preview.updates, 'change')}</Badge>
              <Badge tone="slate">{preview.unchanged} unchanged</Badge>
            </div>
            {preview.invalid > 0 && <p className="text-rose-700">The file is refused until every row is fixed. Refused rows come first.</p>}
            {/* No scroll box of its own: the dialog's body scrolls the rows, as it does the rest of the dialog */}
            <TableScroll label="Rows of the file" className="rounded-xl border border-slate-200">
              <Table density="compact" className="text-xs">
                <THead>
                  <TH>Line</TH>
                  <TH>Customer</TH>
                  <TH>What happens</TH>
                </THead>
                <TBody>
                  {preview.items
                    .filter((r) => !r.ok || r.action !== 'UNCHANGED')
                    .map((r) => (
                      <TR key={r.line} hover={false} className={cx('align-top', !r.ok && 'bg-rose-50')}>
                        <TD nowrap className="tabular-nums">
                          {r.line}
                        </TD>
                        <TD className="break-words">
                          {r.name || '—'}
                          <span className="block font-mono text-slate-500 [overflow-wrap:anywhere]">{r.code}</span>
                        </TD>
                        <TD className="break-words">
                          {r.ok ? (
                            <>
                              <span className="font-medium">{r.action ? ACTION_LABEL[r.action] : ''}</span>
                              {r.changes && <span className="block text-slate-600">{r.changes}</span>}
                            </>
                          ) : (
                            <span className="text-rose-700">{r.error}</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            </TableScroll>
          </>
        )}
      </div>
    </Dialog>
  );
}
