// A temporary password, shown once: after a person is added or a supervisor resets one. It comes from the write's answer:
// the screen that opened this dialog holds it in its state, and the write's mutation keeps it no longer than that (its
// gcTime is 0 and closing this dialog resets it), so closing drops it everywhere. Nothing writes it to storage or a log.
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { Button, Notice } from '../../components/ui';
import { formatDateTime } from '../../lib/format';

interface Props {
  title: string;
  username: string;
  temporaryPassword?: string;
  expiresAt?: string;
  invite?: { sent: boolean; status: string; expiresAt?: string | null; note?: string | null };
  onClose: () => void;
}

export function TemporaryPasswordDialog({ title, username, temporaryPassword, expiresAt, invite, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false); // the browser refused: it can still be read from the screen
    }
  };

  return (
    <Dialog
      open
      size="sm"
      title={title}
      onClose={onClose}
      footer={
        <Button onClick={onClose} data-primary offline="ok">
          Done
        </Button>
      }
    >
      {temporaryPassword ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">
            Give this to <span className="font-mono font-semibold">{username}</span> in person or by phone. It works once
            {expiresAt ? `, until ${formatDateTime(expiresAt)}` : ''}, and they choose their own password straight after.
          </p>
          <div className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3">
            <span className="flex-1 select-all font-mono text-lg font-semibold tracking-wider text-white" aria-label="Temporary password">
              {temporaryPassword}
            </span>
            <Button variant="ghost" size="sm" onClick={() => void copy()} className="text-slate-200 hover:bg-white/10 hover:text-white" offline="ok" data-autofocus>
              <Copy className="h-4 w-4" /> {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="text-xs text-slate-500">Shown only now. It is not kept anywhere in this app; if it is lost, reset the password again.</p>
        </div>
      ) : invite ? (
        invite.sent ? (
          <Notice tone="success">
            A code to set a password was e-mailed to {username}
            {invite.expiresAt ? `. It works until ${formatDateTime(invite.expiresAt)}.` : '.'}
          </Notice>
        ) : (
          <Notice>
            The account is ready, but the e-mail could not be sent ({invite.status}). Reset the password with a temporary one instead, from the person's page.
          </Notice>
        )
      ) : (
        <Notice tone="success">Done.</Notice>
      )}
    </Dialog>
  );
}
