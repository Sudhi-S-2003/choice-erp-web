// The services that may send a custom template: the mail service's own list (GET /email/template-callers), ticked, never
// typed. Shared by the new template and the template's details.
import { LoadFailed } from '../../components/messages';
import { useEmailCallers } from '../../hooks/useEmail';

/** What each service is, in words; a service not listed shows its own name. */
const SERVICE_LABEL: Readonly<Record<string, string>> = {
  'auth-staff-service': 'Staff and sign-in',
  'customer-receivables-service': 'Customers and receivables',
  'order-sales-service': 'Orders and sales',
  'inventory-godown-service': 'Stock and godowns',
  'logistics-dispatch-service': 'Dispatch and delivery',
  'procurement-payables-service': 'Purchase and payables',
  'compliance-einvoice-service': 'GST documents',
  'document-scan-service': 'Scanned documents',
  'notification-email-service': 'Notifications and e-mail',
  'analytics-reporting-service': 'Reports',
  'tally-sync-service': 'Tally sync',
};
export const serviceLabel = (name: string) => SERVICE_LABEL[name] ?? name;

export function CallerPicks({ value, onChange, optional }: { value: readonly string[]; onChange: (names: string[]) => void; optional?: boolean }) {
  const callers = useEmailCallers();
  // One already allowed that the list no longer has stays shown, to be unticked
  const names = [...new Set([...(callers.data ?? []), ...value])];
  return (
    <fieldset>
      <legend className="label">Services that may send it{optional ? ' (optional)' : ''}</legend>
      {callers.error && !callers.data && <LoadFailed error={callers.error} onRetry={callers.refetch} what="the services" />}
      <div className="grid gap-1 sm:grid-cols-2">
        {names.map((name) => (
          <label key={name} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 [@media(pointer:coarse)]:min-h-[44px]">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
              checked={value.includes(name)}
              onChange={(e) => onChange(names.filter((n) => (n === name ? e.target.checked : value.includes(n))))}
            />
            <span className="min-w-0">
              {serviceLabel(name)}
              <span className="block font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere]">{name}</span>
            </span>
          </label>
        ))}
      </div>
      <span className="mt-1 block text-xs text-slate-500">A service not ticked is refused.</span>
    </fieldset>
  );
}
