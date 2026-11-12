// The printable cheat sheet (/help/shortcuts), built from the one key catalogue (src/keyboard/keys.ts), so it lists exactly
// the keys the app answers (rule.md, section 4). Ctrl+P prints it (the browser's own print: this page has no other printout).
import { Printer } from 'lucide-react';
import { useMemo } from 'react';
import { Button, PageHeader } from '../../components/ui';
import { GROUP_ORDER, KEYS, type KeyGroup, type KeyId } from '../../keyboard/keys';
import { KeyList } from '../../real/HelpOverlay';

const GROUP_INTRO: Record<KeyGroup, string> = {
  Everywhere: 'Work on every screen.',
  Vouchers: "TallyPrime's voucher keys. Each opens its screen for people with access to it, once that screen is on the live system (Phase 2).",
  Lists: 'In the staff, roles and device lists: Tab to the list first.',
  Forms: 'In any form or dialog with a save.',
  Dialogs: 'In any dialog.',
  Menus: 'In the account menu, the role switch and row action menus.',
  Messages: 'The messages that appear at the bottom right after an action.',
};

export function ShortcutsPage() {
  const groups = useMemo(
    () => GROUP_ORDER.map((group) => ({ group, ids: (Object.keys(KEYS) as KeyId[]).filter((id) => KEYS[id].group === group) })).filter((g) => g.ids.length),
    [],
  );
  return (
    <>
      <PageHeader
        title="Keyboard shortcuts"
        subtitle="Every key the app answers. Where TallyPrime has the same key, it means the same here."
        actions={
          <Button variant="secondary" onClick={() => window.print()} offline="ok" className="no-print">
            <Printer className="h-4 w-4" /> Print <kbd className="kbd ml-1">Ctrl+P</kbd>
          </Button>
        }
      />
      <div className="grid gap-5 lg:grid-cols-2 print:block">
        {groups.map(({ group, ids }) => (
          <section key={group} className="card p-5 print:mb-4 print:break-inside-avoid print:shadow-none">
            <h2 className="text-title-sm font-semibold text-slate-900">{group}</h2>
            <p className="mb-2 text-xs text-slate-500">{GROUP_INTRO[group]}</p>
            <KeyList ids={ids} />
          </section>
        ))}
      </div>
      <p className="mt-5 text-xs text-slate-500">
        Not used, because the browser or Windows keeps them: Ctrl+N, Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+1 to Ctrl+9, Alt+F4, F11, F12, and Ctrl+R (reload). In a text field, Ctrl+A saves the form, as in Tally:
        select text with Shift+Home or Shift+End.
      </p>
    </>
  );
}
