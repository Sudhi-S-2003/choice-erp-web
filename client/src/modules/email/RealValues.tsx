// Web 0.1.0 (26 Nov 2026): in the template editor, the system values a real recipient would give (POST
// /email/variables/resolve, email:outbox_view): choose a customer (a customer template) or a staff member (a staff one) and
// see `customer.name`, `company.gstin` and the rest as they would go in, with a warning for each that would be empty. The
// preview beside it draws with the examples; this answers "what will a real customer's e-mail say here?". Nothing is sent.
// The customer list searches the server (useCustomerSearch, 250 ms after the last key); the values are asked once per
// recipient chosen, never per key.
import { UserSearch } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { resolvedRows, type TemplateAudience } from '../../api/email';
import { isApiError } from '../../api/errors';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Disclosure, ErrorBox, SkeletonRows, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { useCustomerSearch } from '../../hooks/useApi';
import { useStaffOptions } from '../../hooks/useStaffPicker';
import { useResolvedValues } from '../../hooks/useScreens010';
import { shortName } from '../../lib/format';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';

/** Closed by default; the pickers and their reads start only once it is opened. */
export function RealValues({ audience }: { audience: TemplateAudience }) {
  const [open, setOpen] = useState(false);
  const may = useActor().can(DESK_ACCESS.emailResolveValues);
  const customer = audience === 'CUSTOMER';
  if (!may) return null;
  return (
    <section className="card p-5" aria-label="A real recipient's values">
    <Disclosure
      open={open}
      onOpenChange={setOpen}
      summary={
        <span className="flex items-center gap-2">
          <UserSearch className="h-4 w-4 text-slate-500" aria-hidden /> A real {customer ? 'customer' : 'staff member'}’s values
        </span>
      }
    >
      {open && <RealValuesBody audience={audience} />}
    </Disclosure>
    </section>
  );
}

function RealValuesBody({ audience }: { audience: TemplateAudience }) {
  const customer = audience === 'CUSTOMER';
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<{ id: string; label: string } | null>(null);
  const customers = useCustomerSearch(text, customer);
  // The staff searched on the server as the customers are (0.2.0 B3: no staff directory)
  const staff = useStaffOptions(text, {}, !customer);
  const options = useMemo<SelectOption[]>(
    () => (customer ? (customers.data?.rows ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.code ?? undefined })) : staff.rows.map((u) => ({ value: u.id, label: shortName(u.fullName), hint: u.username }))),
    [customer, customers.data, staff.rows],
  );
  const resolved = useResolvedValues(audience, chosen?.id ?? '');
  const rows = useMemo(() => (resolved.data ? resolvedRows(resolved.data) : []), [resolved.data]);
  const fieldId = useId();
  const refusal = resolved.error && isApiError(resolved.error) && resolved.error.code === 'RECIPIENT_NOT_ALLOWED' ? 'That recipient cannot receive this template.' : null;

  return (
    <div className="space-y-3">
        <p className="text-sm text-slate-600">The system values as they would go into this template for one real {customer ? 'customer' : 'person'}. Nothing is drawn or sent.</p>
        <div>
          <label htmlFor={fieldId} className="mb-1 block text-xs font-medium text-slate-700">
            {customer ? 'Customer' : 'Staff member'}
          </label>
          <SearchSelect
            id={fieldId}
            className="w-full sm:max-w-sm"
            value={chosen?.id ?? ''}
            selectedLabel={chosen?.label}
            options={options}
            onChange={(v) => {
              const o = options.find((x) => x.value === v);
              setChosen(o ? { id: o.value, label: o.label } : null);
            }}
            onSearch={setText}
            loading={customer ? customers.isFetching : staff.loading}
            more={customer ? moreMatches(options.length, customers.data?.total, customers.data?.capped) : moreMatches(options.length, staff.total, staff.capped)}
            placeholder={customer ? 'Find a customer…' : 'Find a person…'}
          />
        </div>
        {chosen &&
          (resolved.error && !resolved.data ? (
            <ErrorBox error={resolved.error}>{refusal ?? undefined}</ErrorBox>
          ) : !resolved.data ? (
            <SkeletonRows rows={4} columns={2} />
          ) : (
            <>
              {resolved.data.warnings.length > 0 && (
                <ul className="space-y-1 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
                  {resolved.data.warnings.map((w) => (
                    <li key={`${w.path}:${w.rule}`}>
                      <span className="font-mono">{w.path}</span>: {w.message}
                    </li>
                  ))}
                </ul>
              )}
              <TableScroll label={`Values for ${chosen.label}`} className="rounded-xl ring-1 ring-inset ring-slate-200">
                <Table density="compact" className="min-w-[420px]">
                  <THead>
                    <TH width="14rem">Value</TH>
                    <TH>For {chosen.label}</TH>
                  </THead>
                  <TBody>
                    {rows.map((r) => (
                      <TR key={r.path} hover={false}>
                        <TD className="font-mono text-xs">{r.path}</TD>
                        <TD className="break-words text-sm [overflow-wrap:anywhere]">{r.value || <span className="text-slate-500">empty</span>}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            </>
          ))}
    </div>
  );
}
