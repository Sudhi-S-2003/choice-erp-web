// What a save does, read before it happens (13 Dec 2026 redesign): a new role's permissions, or an edited role's added and
// removed ones, area by area, with sensitive (override) permissions called out and the people whose access changes. The
// one confirmation of a role save: it replaces the plain "Change what this role can do?" question.
import { Minus, Plus, ShieldAlert } from 'lucide-react';
import type { CatalogueItem } from '../../api/staff';
import { Dialog } from '../../components/Dialog';
import { Button, ButtonKey, ErrorBox, Notice, cx } from '../../components/ui';
import { useKeys } from '../../keyboard/useKeys';
import { changesByArea, grantedByArea, isSensitive } from './rolePermissions';

export interface RoleReviewProps {
  isNew: boolean;
  roleName: string;
  items: readonly CatalogueItem[];
  start: ReadonlySet<string>;
  current: ReadonlySet<string>;
  /** People who hold the role now: their access changes at their next renewal. */
  people: number;
  busy: boolean;
  error?: Error | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function RoleReviewDialog({ isNew, roleName, items, start, current, people, busy, error, onClose, onConfirm }: RoleReviewProps) {
  const groups = isNew ? grantedByArea(items, current) : changesByArea(items, current, start);
  const added = groups.reduce((n, g) => n + g.changes.filter((c) => c.on).length, 0);
  const removed = groups.reduce((n, g) => n + g.changes.filter((c) => !c.on).length, 0);
  const sensitive = groups.reduce((n, g) => n + g.changes.filter((c) => c.on && isSensitive(c.item.action)).length, 0);
  useKeys('Review role', [{ id: 'save', run: () => !busy && onConfirm() }]);
  return (
    <Dialog
      open
      size="lg"
      title={isNew ? `Make ${roleName || 'the role'}?` : `Save the changes to ${roleName}?`}
      subtitle={
        isNew
          ? `${added} permission${added === 1 ? '' : 's'} in ${groups.length} area${groups.length === 1 ? '' : 's'}.`
          : [added && `${added} added`, removed && `${removed} removed`].filter(Boolean).join(' · ')
      }
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy} offline="ok">
            Back to editing
          </Button>
          <Button onClick={onConfirm} busy={busy} busyLabel="Saving…" data-primary data-autofocus>
            {isNew ? 'Make role' : 'Save the role'} <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!isNew && people > 0 && (
          <Notice>
            {people} {people === 1 ? 'person holds' : 'people hold'} this role. Their access changes at their next renewal, within a few minutes, without signing in again.
          </Notice>
        )}
        {sensitive > 0 && (
          <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-900 ring-1 ring-inset ring-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              {sensitive === 1 ? 'One permission goes' : `${sensitive} permissions go`} past a rule or a limit (marked below). Give {sensitive === 1 ? 'it' : 'them'} only to people trusted to decide.
            </span>
          </div>
        )}
        {error && <ErrorBox error={error} />}
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.module} aria-label={g.module}>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.module}</h3>
              <ul className="space-y-0.5">
                {g.changes.map(({ item, on }) => (
                  <li key={item.code} className="flex items-start gap-2 text-sm">
                    {on ? <Plus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Added" /> : <Minus className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-label="Removed" />}
                    <span className={cx('min-w-0', on ? 'text-slate-900' : 'text-slate-600 line-through decoration-rose-300')}>{item.name}</span>
                    {on && isSensitive(item.action) && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-rose-700">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden /> sensitive
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
