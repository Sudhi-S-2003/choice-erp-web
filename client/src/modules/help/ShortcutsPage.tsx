// The printable cheat sheet (/help/shortcuts), built from the one key catalogue (src/keyboard/keys.ts), so it lists exactly
// the keys the app answers (rule.md, section 4). Ctrl+P prints it (the browser's own print: this page has no other printout).
import { Printer } from 'lucide-react';
import { useMemo } from 'react';
import { Button, PageHeader } from '../../components/ui';
import { GROUP_ORDER, KEYS, type KeyGroup, type KeyId } from '../../keyboard/keys';
import { KeyList } from '../../real/HelpOverlay';

const GROUP_INTRO: Record<KeyGroup, string> = {
  Everywhere: 'Work on every screen.',
  'Moving around': 'The whole app works without a mouse: these reach every button, field, row and menu. Mouse and touch work as usual.',
  Dates: 'In a date box and its calendar. Every date reads like 22 Nov 2026, whatever the computer is set to.',
  Vouchers: "TallyPrime's voucher keys. Each opens its screen for people with access to it.",
  Lists: 'In lists and tables: Tab to a row first.',
  Forms: 'In the forms named below. Every form saves by Tab to its save button and Enter.',
  Dialogs: 'In any dialog.',
  Menus: 'In the account menu, the role switch and row action menus.',
  Screens: 'Keys one screen answers.',
  Messages: 'The messages that appear at the bottom right after an action.',
};

export function ShortcutsPage() {
  const groups = useMemo(
    () => GROUP_ORDER.map((group) => ({ group, ids: (Object.keys(KEYS) as KeyId[]).filter((id) => KEYS[id].group === group) })).filter((g) => g.ids.length),
    [],
  );
  return (
    // .print-page: the browser's print shows this screen (index.css hides everything not marked for print)
    <div className="print-page">
      <PageHeader
        title="Keyboard shortcuts"
        subtitle="Every key the app answers. A line starting with In Tally says what the same key does there."
        actions={
          <Button variant="secondary" onClick={() => window.print()} offline="ok" className="no-print">
            <Printer className="h-4 w-4" /> Print <kbd className="kbd ml-1">Ctrl+P</kbd>
          </Button>
        }
      />
      {/* Two columns of cards that flow down, each card as tall as its keys: a grid made a short card as tall as its
          neighbour, leaving blank space. Reading and Tab order run down the first column, then the second. */}
      <div className="gap-5 lg:columns-2 print:columns-1">
        {groups.map(({ group, ids }) => (
          <section key={group} className="card mb-5 break-inside-avoid p-5 print:mb-4 print:shadow-none">
            <h2 className="text-title-sm font-semibold text-slate-900">{group}</h2>
            <p className="mb-2 text-xs text-slate-500">{GROUP_INTRO[group]}</p>
            <KeyList ids={ids} />
          </section>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        Not used, because the browser or Windows keeps them: Ctrl+N, Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+1 to Ctrl+9, Alt+F4, F11, F12, and Ctrl+R (reload). In a text field, Ctrl+A saves the form, as in Tally:
        select text with Shift+Home or Shift+End.
      </p>
    </div>
  );
}
