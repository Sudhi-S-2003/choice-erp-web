// A new external app (the Tally connector of a Tally PC) and its one-time code for the installer, shown once (release 0.1.0, P6b).
// Used by Rules & settings → External apps and by the guided setup of Tally sync (0.2.0 step 3-4), which hears the new app's id.
import { Copy } from 'lucide-react';
import { useId, useState } from 'react';
import { EXTERNAL_APP_TYPES, type ApiExternalAppCreated } from '../../api/externalApps';
import { useSession } from '../../auth/session';
import { Button, Dialog, ErrorBox, confirm } from '../../components/ui';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useExternalAppActions } from '../../hooks/useExternalApps';
import { companyName } from '../../real/companies';
import { formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';

/** A new Tally connector app and its one-time code, shown once. `onMade` hears its id at once (the guided setup of Tally sync, 0.2.0 step 3-4). */
export function NewApp({ onClose, onMade }: { onClose: () => void; onMade?: (clientId: string) => void }) {
  const mine = useSession((s) => s.me?.companies) ?? [];
  const active = useSession((s) => s.activeCompany);
  const [name, setName] = useState('');
  const [books, setBooks] = useState<string[]>(active ? [active] : []);
  const [made, setMade] = useState<ApiExternalAppCreated | null>(null);
  const apps = useExternalAppActions();
  const save = useAppMutation(apps.create, { quietError: true });
  const id = useId();
  const ready = name.trim().length > 0 && books.length > 0;
  const submit = () => ready && save.mutate({ type: EXTERNAL_APP_TYPES[0].value, name: name.trim(), companies: books }, { onSuccess: (m) => (setMade(m), onMade?.(m.clientId)) });
  if (made)
    return (
      <Dialog
        open
        title={`${made.name}: the installer’s code`}
        onClose={async () => {
          if (await confirm({ title: 'Close without the code?', message: 'The code is shown this once only. Close when it is in the installer, or written down.', confirmLabel: 'Close' })) onClose();
        }}
        footer={<Button onClick={onClose}>I have the code</Button>}
      >
        <p className="text-sm text-slate-700">Do this on the Tally PC before {formatInstant(made.enrollmentExpiresAt)}. The code works once and is never shown again.</p>
        <p className="mt-3 text-sm text-slate-700">1. In the connector’s folder, run this command:</p>
        <Copyable label="Command" value={enrollCommand(made.clientId)} />
        <p className="mt-3 text-sm text-slate-700">2. When it asks for the one-time code, type or paste this code and press Enter:</p>
        <Copyable label="Code" value={made.enrollmentCode} />
        <p className="mt-3 text-sm text-slate-700">3. It says “Enrolled”. Then start the connector: <code className="font-mono text-xs">docker compose up -d</code></p>
        <Copyable label="Id" value={made.clientId} />
      </Dialog>
    );
  return (
    <Dialog
      open
      title="New external app"
      subtitle="The connector that will run on a Tally PC."
      onClose={onClose}
      dirty={!!name}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} busy={save.isPending} busyLabel="Making…" onClick={submit}>
            Make it
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorBox error={save.error} />
        <div>
          <label className="label" htmlFor={`${id}-name`}>
            Name
          </label>
          <input id={`${id}-name`} className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tally PC, accounts" data-autofocus />
        </div>
        <fieldset>
          <legend className="label">Books it may work in</legend>
          {mine.map((c) => (
            <label key={c} className="flex min-h-[40px] items-center gap-2 text-sm">
              <input type="checkbox" checked={books.includes(c)} onChange={(e) => setBooks((b) => (e.target.checked ? [...b, c] : b.filter((x) => x !== c)))} />
              {companyName(c)} ({c})
            </label>
          ))}
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/** The connector’s enrol command, the app’s id filled in. The code is never part of it: the connector asks for it. */
const enrollCommand = (clientId: string) => `docker compose run --rm connector enroll --client-id ${clientId} --code -`;

function Copyable({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="w-16 text-xs font-semibold text-slate-500">{label}</span>
      <code className="break-all rounded-lg bg-slate-50 px-3 py-2 text-base font-semibold text-slate-900 ring-1 ring-inset ring-slate-200">{value}</code>
      <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard?.writeText(value).then(() => toast.success(`${label} copied.`), () => toast.warning('It could not be copied: select it and copy it.'))}>
        <Copy className="h-4 w-4" /> Copy
      </Button>
    </div>
  );
}
