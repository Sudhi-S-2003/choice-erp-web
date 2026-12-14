// F1 (also Ctrl+F1 and ?): the keys that work on this screen right now, read from the engine's live scopes and the one key
// catalogue, then the keys every dialog, menu and form answers. The full printable list is /help/shortcuts.
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Dialog } from '../components/Dialog';
import { KEYS, type KeyDef, type KeyId } from '../keyboard/keys';
import { allows } from '../auth/can';
import { allowedDesk, VOUCHER_SCREENS } from '../auth/desks';
import { useSession } from '../auth/session';

export function KeyList({ ids }: { ids: readonly KeyId[] }) {
  return (
    <dl className="divide-y divide-slate-100">
      {ids.map((id) => {
        const def: KeyDef = KEYS[id];
        return (
          <div key={id} className="flex items-start justify-between gap-4 py-2">
            <dt className="min-w-0 text-sm text-slate-700">
              {def.does}
              {/* slate-500: small text needs 4.5:1 on white (slate-400 was about 2.8:1) */}
              {def.tally ? <span className="block text-xs text-slate-500">In Tally: {def.tally}</span> : null}
            </dt>
            {/* 13 Dec 2026 (UI audit): at most 55 % of the row, so a long set of keys ("PgUp PgDn Shift+PgUp Shift+PgDn") wraps
                onto a second line on a 320 px phone instead of running past the screen's edge */}
            <dd className="flex max-w-[55%] shrink-0 flex-wrap justify-end gap-1">
              {def.keys.map((k) => (
                <kbd key={k} className="kbd">
                  {k}
                </kbd>
              ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const ALWAYS: readonly KeyId[] = ['dialogClose', 'confirmYes', 'confirmNo', 'menuOpen', 'menuMove', 'nextField', 'clearField'];

/** `ids`: the keys that worked when F1 was pressed (the overlay's own dialog blocks the scopes below it once open). */
export function HelpOverlay({ open, ids, onClose }: { open: boolean; ids: readonly KeyId[]; onClose: () => void }) {
  const screenIds = useMemo(() => ids.filter((id) => KEYS[id].group !== 'Vouchers'), [ids]);
  // Only the voucher keys that would open something for this person: the key's own rule and the desk it opens (as pressing it checks)
  const held = useSession((s) => s.permissions);
  const voucherIds = useMemo(
    () =>
      ids.filter((id) => {
        const def: KeyDef = KEYS[id];
        if (def.group !== 'Vouchers') return false;
        const target = VOUCHER_SCREENS[id];
        return (!def.needs || allows(held, def.needs)) && (!target || !!allowedDesk(held, target.desk));
      }),
    [ids, held],
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Keys on this screen"
      size="lg"
      footer={
        <Link to="/help/shortcuts" onClick={onClose} className="text-sm font-medium text-brand-700 hover:underline">
          All keys, to print
        </Link>
      }
    >
      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h3 className="mb-1 text-label-md font-semibold uppercase tracking-wider text-slate-500">Here</h3>
          <KeyList ids={screenIds} />
        </section>
        <section>
          <h3 className="mb-1 text-label-md font-semibold uppercase tracking-wider text-slate-500">In dialogs, menus and forms</h3>
          <KeyList ids={ALWAYS} />
          {voucherIds.length > 0 && (
            <>
              <h3 className="mb-1 mt-5 text-label-md font-semibold uppercase tracking-wider text-slate-500">Vouchers</h3>
              <KeyList ids={voucherIds} />
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}
